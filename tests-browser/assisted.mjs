// The default test never reads real credentials. Live mode only sends fixed synthetic labels.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { Document, HeadingLevel, Packer, Paragraph } from 'docx'
import { assistedPreview } from '../scripts/assisted.mjs'
import { classifier, loadKey, models } from '../scripts/nvidia.mjs'

const live = process.argv.includes('--live')
const apiOnly = process.argv.includes('--api')
const selected = live && process.argv[process.argv.indexOf('--live') + 1]
if (selected && !Object.hasOwn(models, selected)) throw new Error('Unknown model')
const key = live ? await loadKey() : 'offline-test-placeholder'
if (!key) throw new Error('AI is not configured')
const paper = new Document({ sections: [{ children: [
  new Paragraph({ heading: HeadingLevel.TITLE, text: 'A Synthetic Test of Document Layout' }),
  new Paragraph('A. Writer'),
  new Paragraph('Abstract: This is a generated document with no research data.'),
  new Paragraph('Introduction'),
  new Paragraph('The following paragraph is private and should never reach online processing.'),
  new Paragraph('Concluding observations'),
  new Paragraph('The document closes with a small summary of findings and possible future work.'),
  new Paragraph('References'),
  new Paragraph('[1] A. Writer, "Artificial example", 2024.'),
] }] })
const draft = { name: 'synthetic.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: await Packer.toBuffer(paper) }
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true })
let failures = 0
try {
  for (const model of selected ? [selected] : Object.keys(models)) {
    let count = 0, result, fallback = false
    const labels = ['Concluding observations']
    const mockSend = async (_, options) => {
      const payload = JSON.parse(options.body)
      assert.equal(payload.model, models[model])
      assert.deepEqual(JSON.parse(payload.messages[1].content), [{ id: 0, text: labels[0] }])
      if (fallback) return new Response('unavailable', { status: 503 })
      return Response.json({ choices: [{ message: { content: '{"headings":[0]}' } }] })
    }
    const liveSend = async (url, options) => {
      const response = await fetch(url, options)
      console.log(JSON.stringify({ model, http: response.status }))
      return response
    }
    const run = classifier(key, model, live ? liveSend : mockSend)
    const server = await assistedPreview(async (lines, signal) => {
      // Fail closed if the exact test fixture changes. No arbitrary input in live mode.
      count++
      if ((count > 1 && live) || JSON.stringify(lines) !== JSON.stringify(labels)) return { status: 400 }
      result = await run(lines, signal)
      return result
    }, 0, {apiOnly})
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port
    const page = await browser.newPage()
    let posts = 0, foreign = 0, workers = 0, apiStatus
    try {
      await page.route('**/*', route => {
        const req = route.request()
        if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== origin) {
          foreign++
          return route.abort()
        }
        if (req.method() === 'POST') posts++
        return route.continue()
      })
      // The model file can be cached across imports even with network routing enabled.
      page.on('worker', worker => { if (worker.url().includes('ai-worker')) workers++ })
      page.on('response', res => { if (res.url().endsWith('/api/headings')) apiStatus = res.status() })
      await page.goto(origin)
      const open = async () => {
        await page.locator('#file').setInputFiles(draft)
        await page.locator('#sharing').waitFor()
        assert.deepEqual(await page.locator('#candidates li').allTextContents(), labels)
      }
      const sheet = page.locator('#pages')
      const check = async () => {
        await sheet.waitFor({ timeout: 55000 })
        assert.match(await sheet.innerText(), /following paragraph is private/)
        assert.equal(foreign, 0)
      }
      await open()
      assert.equal(posts, 0)
      const start = performance.now()
      await page.click('#sharing button[value="share"]')
      await check()
      const ms = Math.round(performance.now() - start)
      const heading = /II\. Concluding observations/i.test(await sheet.innerText())
      console.log(JSON.stringify({ mode: live ? 'live' : 'offline', model, ms, posts, apiStatus, providerResult: result?.status, heading, workers }))
      assert.equal(count, 1)
      assert.equal(posts, 1)
      assert.equal(apiStatus, 200)
      assert.equal(workers, 0)
      assert.deepEqual(result, { status: 200, headings: [0] })
      assert(heading)
      if (!live) {
        await page.click('#back')
        await open()
        await page.keyboard.press('Escape')
        await check()
        assert.equal(posts, 1)
        assert.equal(workers, apiOnly ? 0 : 1)
        await page.click('#back')
        await open()
        fallback = true
        await page.click('#sharing button[value="share"]')
        await check()
        assert.equal(posts, 2)
        assert.equal(apiStatus, 502)
        assert.equal(workers, apiOnly ? 0 : 2)
        assert.equal(/II\. Concluding observations/i.test(await sheet.innerText()), !apiOnly)
        await page.click('#back')
        await page.locator('#aiToggle input').click({ force: true })
        await page.locator('#file').setInputFiles(draft)
        await check()
        assert.equal(posts, 2)
        assert.equal(workers, apiOnly ? 0 : 2)
      }
    } catch (error) {
      failures++
      if (live) console.error(model, 'live test failed', { apiStatus, providerResult: result?.status })
      else console.error(error)
    } finally {
      await page.close()
      await server.close()
    }
  }
} finally {
  await browser.close()
}
if (failures) process.exitCode = 1
