// Opt-in loopback preview. The static build and ordinary Vite preview have no AI route.
import { readFile } from 'node:fs/promises'
import { preview } from 'vite'
import { classifier, loadKey, models, validLines, validRecovery } from './nvidia.mjs'

const host = '127.0.0.1'
const entry = apiOnly => new URL(apiOnly ? '../dist-api/index.html' : '../dist/index.html', import.meta.url)
async function readLines(req, limit) {
  const length = Number(req.headers['content-length'])
  if (!Number.isSafeInteger(length) || length < 1 || length > limit) return null
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export async function assistedPreview(classify, port = 3022, { apiOnly = false } = {}) {
  let busy = false
  return preview({
    mode: apiOnly ? 'api' : 'production',
    appType: 'mpa',
    preview: { host, port, strictPort: true, cors: false, open: false },
    plugins: [{
      name: 'lipi-loopback',
      configurePreviewServer(server) {
        server.middlewares.use(async (req, res, next) => {
          const address = host + ':' + req.socket.localPort
          res.setHeader('X-Frame-Options', 'DENY')
          res.setHeader('X-Content-Type-Options', 'nosniff')
          const fail = code => { res.writeHead(code); res.end() }
          if (req.headers.host !== address) return fail(403)
          const path = req.url.split('?')[0]
          const recovery = path === '/api/reconstruct'
          if (!recovery && !['/', '/index.html', '/api/headings'].includes(path)) return next()
          res.setHeader('Cache-Control', 'no-store')
          if (!recovery && path !== '/api/headings') {
            if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405)
            const html = await readFile(entry(apiOnly), 'utf8').catch(() => null)
            if (!html) return fail(503)
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            return res.end(apiOnly ? html : html.replace('<head>', '<head><meta name="lipi-assisted" content="enabled">'))
          }
          if (req.method !== 'POST') return fail(405)
          if (req.headers.origin !== 'http://' + address ||
              req.headers['x-lipi-consent'] !== (recovery ? 'regions' : 'headings') ||
              req.headers['content-type'] !== 'application/json') return fail(403)
          let lines
          try { lines = await readLines(req, recovery ? 2100000 : 16384) } catch { return fail(400) }
          if (!(recovery ? validRecovery(lines) : validLines(lines))) return fail(400)
          if (busy) return fail(429)
          const controller = new AbortController()
          res.once('close', () => controller.abort())
          busy = true
          try {
            const result = await classify(lines, controller.signal)
            if (result.status !== 200) return fail(result.status === 504 ? 504 : 502)
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ headings: result.headings, ...(recovery ? {regions:result.regions} : {}) }))
          } catch {
            fail(502)
          } finally {
            busy = false
          }
        })
      },
    }],
  })
}

if (import.meta.main) {
  const apiOnly = process.argv[2] === '--api'
  const model = process.argv[apiOnly ? 3 : 2] ?? 'nemotron'
  const key = await loadKey()
  if (!Object.hasOwn(models, model)) {
    console.error('Choose nemotron, kimi or inkling.')
    process.exitCode = 1
  } else if (!key) {
    console.error('AI is not configured. Check the NVIDIA_API_KEY entry in ~/.config/nvidia/agent.env. For browser-only formatting run npm run preview.')
    process.exitCode = 1
  } else if (!await readFile(entry(apiOnly), 'utf8').catch(() => null)) {
    console.error('Run npm run ' + (apiOnly ? 'build:api' : 'build') + ' before starting online assistance.')
    process.exitCode = 1
  } else {
    const server = await assistedPreview(classifier(key, model), apiOnly ? 3023 : 3022, { apiOnly })
    console.log('Lipi · ' + models[model] + ' · online processing requires permission for each paper.')
    server.printUrls()
  }
}
