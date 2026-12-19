import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { available, enabled, POST } from './api.mjs'
import { startEvaluation } from './evaluation.mjs'

// Amplify supplies the HTTP listener for each compute instance. HTTPS is
// terminated at the CDN. Never infer the allowed origin from a client header.
const address = process.env.AWS_LAMBDA_HTTP_ENDPOINT || '127.0.0.1:3034'
const colon = address.lastIndexOf(':')
const port = Number(address.slice(colon+1))
if (colon < 1 || !Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid compute address')

const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  const end = code => { res.writeHead(code); res.end() }
  try {
    if (req.url==='/' && req.method==='GET') return end(200)
    const status = req.url==='/api/status'
    if (!status && !['/api/headings','/api/reconstruct','/api/session'].includes(req.url)) return end(404)
    if (req.method !== (status ? 'GET' : 'POST')) return end(405)
    // Amplify can replace Host with the internal compute address. Use the
    // configured public origin. The handler independently requires an exact
    // browser Origin, the signed session and consent before sending content.
    const origin = process.env.LIPI_ORIGIN
    if (status) {
      res.setHeader('Content-Type','application/json')
      res.setHeader('Vary','Cookie')
      const ai = enabled(process.env) && available(new Request(origin+req.url,{headers:req.headers}))
      return res.end(JSON.stringify({ ai }))
    }
    if (!enabled(process.env)) return end(503)
    if (req.url==='/api/session') {
      const cookie = await startEvaluation(req,process.env)
      if (!cookie) return end(403)
      res.setHeader('Set-Cookie',cookie)
      res.setHeader('Location','/')
      return end(303)
    }
    const controller = new AbortController()
    res.once('close',()=>controller.abort())
    const request = new Request(origin+req.url, {
      method:'POST', headers:req.headers, body: Readable.toWeb(req), duplex:'half',
      signal:controller.signal,
    })
    const reply = await POST({request})
    res.writeHead(reply.status,Object.fromEntries(reply.headers))
    res.end(Buffer.from(await reply.arrayBuffer()))
  } catch {
    if (!res.headersSent) end(400)
    else res.end()
  }
})
server.requestTimeout = 15000
server.headersTimeout = 10000
server.listen(port,address.slice(0,colon))
process.once('SIGTERM',()=>{server.close(); setTimeout(()=>process.exit(0),500).unref()})
