import { createHmac, timingSafeEqual } from 'node:crypto'

const name = '__Host-lipi-evaluation'
const ttl = 8 * 60 * 60
export function privatePreview(env) {
  return env.AMPLIFY_ENVIRONMENT_NAME === 'preview' &&
    typeof env.LIPI_PREVIEW_SECRET === 'string' &&
    /^[a-f0-9]{64}$/.test(env.LIPI_PREVIEW_SECRET)
}

// Separate the right to start an evaluation from the short-lived cookie.
// Neither value contains the provider credential or the signing secret.
function sign(env, purpose) {
  return createHmac('sha256', env.LIPI_PREVIEW_SECRET)
    .update(env.LIPI_ORIGIN + '\n' + purpose).digest('hex')
}
function matches(actual, expected) {
  return /^[a-f0-9]{64}$/.test(actual) && timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
}
export function launchCode(env) {
  return sign(env, 'launch')
}
export function evaluationCookie(code, env, now = Date.now()) {
  if (!privatePreview(env) || !matches(code, launchCode(env))) return null
  const expires = Math.floor(now / 1000) + ttl
  return name + '=' + expires + '.' + sign(env, 'session:' + expires) +
    '; Max-Age=' + ttl + '; Path=/; HttpOnly; Secure; SameSite=Strict'
}
export function authorized(cookie, env, now = Date.now()) {
  if (!privatePreview(env) || typeof cookie !== 'string') return false
  const found = cookie.split(/;\s*/).filter(item => item.startsWith(name + '='))
  if (found.length !== 1) return false
  const match = /^(\d{10})\.([a-f0-9]{64})$/.exec(found[0].slice(name.length + 1))
  return !!match && Number(match[1]) > now / 1000 && matches(match[2], sign(env, 'session:' + match[1]))
}

// A private launcher posts its capability in the body, never in a URL.
export async function startEvaluation(req, env) {
  if (req.headers['content-type'] !== 'application/x-www-form-urlencoded' ||
      req.headers['content-encoding'] || !privatePreview(env)) return null
  let value = ''
  for await (const chunk of req) {
    if (value.length + chunk.length > 69) return null
    value += chunk.toString('utf8')
  }
  return value.startsWith('code=') && value.length === 69 ? evaluationCookie(value.slice(5), env) : null
}
