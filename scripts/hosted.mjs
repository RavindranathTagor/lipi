// Server only. Mount this Fetch handler on the same HTTPS origin as dist-api.
// The host must supply a shared, atomic budget check. It should reserve one
// request across all instances only when the configured free quota allows it.
import { isAbsolute } from 'node:path'
import { classifier, loadKey, models, validLines, validRecovery } from './nvidia.mjs'

const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
const fail = status => new Response(null, { status, headers })

function trustedOrigin(origin) {
  try {
    const url = new URL(origin)
    return url.protocol === 'https:' && url.origin === origin
  } catch { return false }
}

function validExcerpts(input) {
  return validRecovery(input) && Object.keys(input).length === 2 &&
    input.regions.every(r => Object.keys(r).every(k => ['kind','text','image'].includes(k))) &&
    ['equation','table'].every(kind => input.regions.filter(r => r.kind === kind).length <= 2)
}

// Serverless adapters may omit Content-Length. Bound the actual bytes even
// if the sender supplied a shorter length or used a streamed request.
async function readBody(request, limit) {
  const declared = request.headers.get('content-length')
  if (declared !== null && !/^\d+$/.test(declared)) return { error: 400 }
  if (Number(declared) > limit) return { error: 413 }
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0, body = ''
  for await (const chunk of request.body) {
    size += chunk.byteLength
    if (size > limit) return { error: 413 }
    body += decoder.decode(chunk, { stream: true })
  }
  if (declared !== null && Number(declared) !== size) return { error: 400 }
  return { input: JSON.parse(body + decoder.decode()), size }
}

// A custom provider must return the same bounded result as the local
// classifier. Drop any additional fields, including provider diagnostics.
function responseData(result, input, recovery) {
  const count = recovery ? input.labels.length : input.length
  const { headings, regions } = result
  if (!Array.isArray(headings) || headings.length > count || new Set(headings).size !== headings.length ||
      !headings.every(i => Number.isInteger(i) && i >= 0 && i < count)) return null
  if (!recovery) return { headings }
  if (!Array.isArray(regions) || regions.length > input.regions.length) return null
  const checked = []
  for (const item of regions) {
    const { id, expression, cells } = item
    if (!Number.isInteger(id) || !input.regions[id] || checked.some(r => r.id === id)) return null
    if (input.regions[id].kind === 'equation') {
      if (typeof expression !== 'string' || !expression.trim() || expression.length > 512) return null
      checked.push({ id, expression })
    } else {
      if (!Array.isArray(cells) || !cells.length || cells.length > 90 ||
          !cells.every(row => Array.isArray(row) && row.length >= 2 && row.length <= 16 &&
            row.length === cells[0].length && row.every(v => typeof v === 'string' && v.length <= 130))) return null
      checked.push({ id, cells })
    }
  }
  return { headings, regions: checked }
}

export function createHostedHandler({ origin, reserveRequest, classify } = {}) {
  if (!trustedOrigin(origin) || typeof reserveRequest !== 'function' || typeof classify !== 'function')
    return () => fail(503)

  return async request => {
    const url = new URL(request.url)
    const recovery = url.pathname === '/api/reconstruct'
    if ((!recovery && url.pathname !== '/api/headings') || url.search || url.hash) return fail(404)
    if (request.method !== 'POST') return fail(405)
    const h = request.headers
    if (url.origin !== origin || h.get('origin') !== origin ||
        (h.has('sec-fetch-site') && h.get('sec-fetch-site') !== 'same-origin') ||
        h.get('x-lipi-consent') !== (recovery ? 'regions' : 'headings')) return fail(403)
    if (h.get('content-type') !== 'application/json' || h.has('content-encoding')) return fail(415)
    if (request.signal.aborted) return fail(408)
    const { error, input, size } = await readBody(request, recovery ? 2100000 : 16384).catch(() => ({ error: 400 }))
    if (error) return fail(error)
    if (!(recovery ? validExcerpts(input) : validLines(input))) return fail(400)
    try {
      const images = recovery ? input.regions.filter(r => r.image).length : 0
      const allowed = await reserveRequest({ path: url.pathname, bytes: size, images, signal: request.signal })
      if (allowed !== true) return fail(429)
    } catch { return fail(503) }
    if (request.signal.aborted) return fail(408)
    try {
      const result = await classify(input, request.signal)
      if (result.status !== 200) return fail(result.status === 504 ? 504 : 502)
      const data = responseData(result, input, recovery)
      return data ? Response.json(data, { headers }) : fail(502)
    } catch { return fail(502) }
  }
}

// Use a private, host-mounted file outside the public build and repository.
// The model, destination and key file are fixed by the server at startup.
export async function createNvidiaHandler({ origin, reserveRequest, secretFile, model = 'nemotron' } = {}) {
  if (!trustedOrigin(origin) || typeof reserveRequest !== 'function' || !Object.hasOwn(models, model) ||
      typeof secretFile !== 'string' || !isAbsolute(secretFile)) return () => fail(503)
  const key = await loadKey(secretFile)
  return createHostedHandler({ origin, reserveRequest, classify: key && classifier(key, model) })
}
