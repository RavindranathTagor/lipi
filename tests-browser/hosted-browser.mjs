// Run after npm run build:api. Use Chrome's real same-origin headers and the
// Fetch handler, but serve every resource locally. No keys or provider calls.
import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow } from 'docx'
import { createHostedHandler } from '../scripts/hosted.mjs'

const origin = 'https://research.invalid'
const labels = ['Concluding observations']
const cells = [['Measure','Score'],['Trial','42']]
const region = { kind: 'table', text: cells.map(row => row.join(' | ')).join('\n') }
const body = 'This sentence belongs in the paper and must stay in the browser.'
async function draft(withTable) {
  const children = [
    new Paragraph({ heading: HeadingLevel.TITLE, text: 'Synthetic Paper for the Hosted Editor' }),
    new Paragraph('A. Writer'),
    new Paragraph('Abstract: This is a generated paper for testing.'),
    new Paragraph('Introduction'),
    new Paragraph(body),
    new Paragraph(labels[0]),
    new Paragraph('The following entry summarizes the findings.'),
  ]
  if (withTable) children.push(new Table({ rows: cells.map(row => new TableRow({
    children: row.map(value => new TableCell({ children: [new Paragraph(value)] })),
  })) }))
  return {
    name: 'synthetic.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: await Packer.toBuffer(new Document({ sections: [{ children }] })),
  }
}

await access(new URL('../dist-api/index.html', import.meta.url))
const server = await preview({ mode: 'api', appType: 'mpa',
  preview: { host: '127.0.0.1', port: 0, open: false, cors: false } })
const local = 'http://127.0.0.1:' + server.httpServer.address().port
let browser
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true })
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const page = await context.newPage()
  const posts = [], reservations = [], calls = [], errors = [], workers = []
  let hasBudget = true
  const handler = createHostedHandler({
    origin,
    reserveRequest(meta) { reservations.push(meta.path); return hasBudget },
    classify(input) {
      calls.push(input)
      return { status: 200, headings: [0], regions: [{ id: 0, cells }] }
    },
  })
  page.on('pageerror', error => errors.push(error.message))
  page.on('worker', worker => workers.push(worker.url()))
  await context.route('**/*', async route => {
    const req = route.request()
    const url = new URL(req.url())
    try {
      assert.equal(url.origin, origin, 'An external request was blocked')
      assert.doesNotMatch(url.pathname, /\/(?:ai|runtime)\/|ai-worker|\.onnx|\.wasm|ort-wasm/)
      if (req.method() === 'POST') {
        const response = await handler(new Request(req.url(), {
          method: 'POST', headers: await req.allHeaders(), body: req.postDataBuffer(),
        }))
        posts.push([url.pathname, response.status, req.postDataJSON()])
        return await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers),
          body: await response.text() })
      }
      assert.equal(req.method(), 'GET')
      // Proxy the built files from loopback, never from the simulated origin.
      const res = await fetch(local + url.pathname + url.search, { redirect: 'error' })
      assert.equal(res.status, 200, url.pathname)
      return await route.fulfill({ contentType: res.headers.get('content-type'), body: Buffer.from(await res.arrayBuffer()) })
    } catch (error) {
      errors.push(error.message)
      await route.abort()
    }
  })
  await page.goto(origin)
  await page.locator('#aiToggle input').waitFor({ state: 'attached' })
  assert.match(await page.locator('#privacyText').innerText(), /approve/i, 'Run npm run build:api first')
  const sheet = page.locator('#pages')
  const cases = [
    { name: 'approved headings', choice: 'share', table: false, status: 200 },
    { name: 'approved table', choice: 'share', table: true, status: 200 },
    { name: 'private table', choice: 'private', table: true, status: 0 },
    { name: 'quota denied', choice: 'share', table: true, status: 429 },
  ]
  for (const { name, choice, table, status } of cases) {
    hasBudget = status !== 429
    const before = [posts.length, reservations.length, calls.length]
    await page.locator('#file').setInputFiles(await draft(table))
    await page.locator('#sharing').waitFor()
    const excerpts = await page.locator('#candidates li').allTextContents()
    assert.equal(excerpts[0], labels[0])
    assert.equal(excerpts.length, table ? 2 : 1)
    if (table) assert(excerpts[1].endsWith(region.text))
    assert.deepEqual([posts.length, reservations.length, calls.length], before, 'Nothing is sent before approval')
    await page.click('#sharing button[value="' + choice + '"]')
    await sheet.waitFor()
    assert((await sheet.innerText()).includes(body))
    assert.equal(/II\. Concluding observations/i.test(await sheet.innerText()), status === 200)
    if (table) assert.deepEqual(await sheet.locator('td').allTextContents(), cells.flat())
    assert.equal(posts.length - before[0], Number(!!status))
    assert.equal(reservations.length - before[1], Number(!!status))
    assert.equal(calls.length - before[2], Number(status === 200))
    if (status) {
      const expected = table ? { labels, regions: [region] } : labels
      const path = table ? '/api/reconstruct' : '/api/headings'
      assert.deepEqual(posts.at(-1), [path, status, expected])
      assert.equal(reservations.at(-1), path)
      if (status === 200) assert.deepEqual(calls.at(-1), expected)
    }
    assert.deepEqual(errors, [])
    assert.deepEqual(workers, [])
    console.log(name, { status: status || 'no request', providerCalls: calls.length - before[2], workers: workers.length })
    await page.click('#back')
  }
} finally {
  await browser?.close()
  await server.close()
}
