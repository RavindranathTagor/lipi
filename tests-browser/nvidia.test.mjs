import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { classifier, loadKey, models, validLines } from '../scripts/nvidia.mjs'
import { assistedPreview } from '../scripts/assisted.mjs'

const dummy = 'synthetic-test-value-only'
const lines = ['Concluding observations', 'Primary campus']
const reply = content => Response.json({ choices: [{ message: { content } }] })

test('read exactly one entry from the specified file without evaluating it', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'lipi-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'agent.env')
  assert.equal(await loadKey(file), null)
  for (const invalid of ["''", '"<YOUR_API_KEY>"', '$(touch invalid)', 'x'.repeat(32), dummy + '\nNVIDIA_API_KEY=duplicate']) {
    await writeFile(file, 'NVIDIA_API_KEY=' + invalid)
    assert.equal(await loadKey(file), null)
  }
  await writeFile(file, "\uFEFFNVIDIA_API_KEY='" + dummy + "'\r\nNVIDIA_GATEWAY_API_KEY=''\r\n")
  assert.equal(await loadKey(file), dummy)
})

test('allow only small, distinct candidate labels and predefined models', () => {
  assert.equal(validLines(lines), true)
  for (const invalid of [[], ['A', 'A'], ['We found no change'], ['Table One'], ['Email@x.org'],
    [null], [3], ['X'.repeat(57)], Array(65).fill('Word'), { model: 'other' }]) assert(!validLines(invalid))
  assert.throws(() => classifier(null))
  assert.throws(() => classifier(dummy, 'toString'))
})

test('default model, model-specific options and fixed destination', async () => {
  for (const choice of [undefined, 'kimi']) {
    let sent = false
    const classify = classifier(dummy, choice, async (url, init) => {
      const body = JSON.parse(init.body)
      assert.equal(url, 'https://integrate.api.nvidia.com/v1/chat/completions')
      assert.equal(init.redirect, 'error')
      assert.equal(body.model, models[choice ?? 'nemotron'])
      assert.equal(init.headers.Authorization, 'Bearer ' + dummy)
      assert(!init.body.includes(dummy))
      assert.equal(body.stream, choice === 'kimi')
      if (choice) assert.equal(body.reasoning_effort, 'low')
      else assert.equal(body.chat_template_kwargs.enable_thinking, false)
      sent = true
      return reply('{"headings":[0]}')
    })
    assert.deepEqual(await classify(lines), { status: 200, headings: [0] })
    assert(sent)
  }
})

test('streaming accepts split UTF-8 events and rejects partial or truncated results', async () => {
  const stream = data => {
    const bytes = new TextEncoder().encode(data)
    return new Response(new ReadableStream({ start(controller) {
      for (let i = 0; i < bytes.length; i += 3) controller.enqueue(bytes.slice(i, i + 3))
      controller.close()
    } }), { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } })
  }
  const event = choice => 'data: ' + JSON.stringify({ choices: [choice] }) + '\r\n\r\n'
  const body = ': keepalive\n\n' + event({ delta: { reasoning_content: 'untrusted α' } }) +
    event({ delta: { content: '{"headings":' } }) + event({ delta: { content: '[1]}' } })
  const run = tail => classifier(dummy, 'kimi', async () => stream(body + tail))(lines)
  assert.deepEqual(await run('data: [DONE]\n\n'), { status: 200, headings: [1] })
  assert.deepEqual(await run(event({ finish_reason: 'stop' })), { status: 200, headings: [1] })
  assert.deepEqual(await run(''), { status: 502 })
  assert.deepEqual(await run(event({ finish_reason: 'length' })), { status: 502 })
})

test('ignore rewrites, arbitrary ids, truncation, malformed content and upstream error details', async () => {
  for (const content of ['not JSON', 'null', '{"headings":["0"]}', '{"headings":[-1]}',
    '{"headings":[2]}', '{"headings":[0,0]}', '{"headings":[],"rewrite":"hello"}']) {
    assert.deepEqual(await classifier(dummy, 'nemotron', async () => reply(content))(lines), { status: 502 })
  }
  for (const status of [401, 429, 503]) {
    let calls = 0
    const run = classifier(dummy, 'kimi', async () => { calls++; return new Response(dummy, { status }) })
    assert.deepEqual(await run(lines), { status })
    assert.equal(calls, 1)
  }
  const truncated = { choices: [{ finish_reason: 'length', message: { content: '{"headings":[]}' } }] }
  assert.deepEqual(await classifier(dummy, 'kimi', async () => Response.json(truncated))(lines), { status: 502 })
  const timeout = async () => { throw new DOMException(dummy, 'TimeoutError') }
  assert.deepEqual(await classifier(dummy, 'kimi', timeout)(lines), { status: 504 })
})

test('loopback route requires matching origin, explicit consent and validated lines', async t => {
  let calls = 0
  const server = await assistedPreview(async () => { calls++; return { status: 200, headings: [0], extra: dummy } }, 0)
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  const post = (extra, body = JSON.stringify(lines)) => fetch(origin + '/api/headings', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Lipi-Consent': 'headings', origin, ...extra }, body,
  })
  assert.equal((await post({ origin: 'https://other.invalid' })).status, 403)
  assert.equal((await post({ 'X-Lipi-Consent': '' })).status, 403)
  assert.equal((await post({}, '[]')).status, 400)
  assert.equal((await post({}, 'x'.repeat(18000))).status, 400)
  assert.equal(calls, 0)
  assert.deepEqual(await (await post({})).json(), { headings: [0] })
  assert.equal(calls, 1)
})
