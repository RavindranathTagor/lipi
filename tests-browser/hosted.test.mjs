import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolve } from 'node:path'
import { build } from 'vite'
import { createHostedHandler, createNvidiaHandler } from '../scripts/hosted.mjs'

// All requests use the in-process Fetch adapter. No secrets or network.
const origin = 'https://research.invalid'
const labels = ['Concluding observations']
const science = { labels, regions: [
  { kind: 'equation', text: 'a = b/2' },
  { kind: 'table', text: 'A | B\n2 | 5' },
] }
function post(input = labels, extra = {}, path = '/api/headings') {
  return new Request(origin + path, {
    method: 'POST', body: JSON.stringify(input),
    headers: { origin, 'Content-Type': 'application/json',
      'X-Lipi-Consent': path === '/api/reconstruct' ? 'regions' : 'headings', ...extra },
  })
}
const reserveRequest = () => true
const classify = () => ({ status: 200, headings: [0] })

test('the API build removes the browser model and uses only approved same-origin excerpts', async t => {
  const { output } = await build({
    mode: 'api', logLevel: 'error',
    build: { write: false, minify: false, rollupOptions: {
      input: resolve('formatter/ai.js'), preserveEntrySignatures: 'strict',
    } },
  })
  const entry = output.find(file => file.isEntry)
  assert.deepEqual(output.filter(f => !f.isEntry).map(f => f.fileName).sort(), ['lipi.svg','mark.svg'])
  assert.doesNotMatch(entry.code, /ai-worker|new Worker|NVIDIA_API_KEY|huggingface|\.onnx|\.wasm/)
  const { annotate } = await import('data:text/javascript;base64,' + Buffer.from(entry.code).toString('base64'))
  const blocks = [{ role: 'paragraph', text: labels[0] },
    { role: 'paragraph', text: 'The private body must stay in the browser.' }]
  const signal = new AbortController().signal
  const sent = []
  const handler = createHostedHandler({ origin, reserveRequest, classify: () => ({ ...classify(), regions: [] }) })
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    sent.push({ path, init })
    if (sent.length === 1) throw Error('offline')
    return handler(new Request(origin + path, { ...init, headers: { ...init.headers, origin } }))
  })
  assert.equal((await annotate(blocks,null,signal)).blocks, blocks)
  assert.equal((await annotate(blocks,null,signal,() => false)).blocks, blocks)
  assert.equal(sent.length, 0)
  assert.equal((await annotate(blocks,null,signal,() => 'text')).blocks, blocks)
  assert.equal((await annotate(blocks,null,signal,() => 'text')).blocks[0].role, 'heading')
  const withEquation = [...blocks, { role: 'equation', text: 'a = b/2' }]
  assert.equal((await annotate(withEquation,null,signal,() => 'text')).blocks[0].role, 'heading')
  assert.deepEqual(sent.map(r => r.path), ['/api/headings','/api/headings','/api/reconstruct'])
  for (const { init } of sent) {
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'error')
    assert(!init.body.includes('private body'))
  }
})

test('an absent or failing shared quota gate always prevents model calls', async () => {
  let calls = 0
  const guarded = options => createHostedHandler({ origin, classify() { calls++; return classify() }, ...options })
  for (const options of [{}, { origin: 'http://research.invalid', reserveRequest },
    { origin: origin + '/path', reserveRequest }, { reserveRequest() { throw Error('unavailable') } }])
    assert.equal((await guarded(options)(post())).status, 503)
  for (const answer of [false, undefined, 'allow', 1])
    assert.equal((await guarded({ reserveRequest: () => answer })(post())).status, 429)
  const disabled = await createNvidiaHandler({ origin, reserveRequest })
  assert.equal((await disabled(post())).status, 503)
  assert.equal(calls, 0)
})

test('unapproved origins, incorrect consent, arbitrary routes and invalid bodies never reach the budget gate', async () => {
  let attempts = 0
  const handler = createHostedHandler({ origin, classify, reserveRequest() { attempts++; return true } })
  for (const [request, status] of [
    [new Request(origin + '/api/headings'), 405],
    [post(labels, {}, '/api/other'), 404],
    [post(labels, {}, '/api/headings?model=other'), 404],
    [post(labels, { origin: 'https://external.invalid' }), 403],
    [post(labels, { 'Sec-Fetch-Site': 'cross-site' }), 403],
    [post(labels, { 'X-Lipi-Consent': '' }), 403],
    [post(science, { 'X-Lipi-Consent': 'headings' }, '/api/reconstruct'), 403],
    [post(labels, { 'Content-Type': 'text/plain' }), 415],
    [post(labels, { 'Content-Length': '1' }), 400],
    [post('x'.repeat(16384)), 413],
    [post({ labels, model: 'other' }), 400],
    [post({ ...science, prompt: 'other' }, {}, '/api/reconstruct'), 400],
    [post({ labels, regions: Array(3).fill(science.regions[0]) }, {}, '/api/reconstruct'), 400],
    [post({ labels, regions: [{ ...science.regions[0], image: 'https://external.invalid/test' }] }, {}, '/api/reconstruct'), 400],
  ]) assert.equal((await handler(request)).status, status)
  assert.equal(attempts, 0)
})

test('each accepted request consumes one reservation and returns only checked data', async () => {
  const budgets = []
  const proposals = [{ id: 0, expression: 'a = (b)/(2)' }, { id: 1, cells: [['A','B'],['2','5']] }]
  const handler = createHostedHandler({ origin,
    reserveRequest: meta => { budgets.push(meta); return true },
    classify: () => ({ ...classify(), extra: 'private', regions: proposals.map(r => ({ ...r, extra: 'private' })) }),
  })
  const headings = await handler(post())
  assert.deepEqual(await headings.json(), { headings: [0] })
  assert.equal(headings.headers.get('cache-control'), 'no-store')
  assert(!headings.headers.has('access-control-allow-origin'))
  const response = await handler(post(science, {}, '/api/reconstruct'))
  assert.deepEqual(await response.json(), { headings: [0], regions: proposals })
  assert.deepEqual(budgets.map(b => b.path), ['/api/headings','/api/reconstruct'])
  assert(!JSON.stringify(budgets).includes('observations'))
})

test('invalid model outputs and provider diagnostics are not served to clients', async () => {
  for (const result of [{ status: 401, message: 'details' }, { status: 200, headings: [-1] },
    { ...classify(), regions: [{ id: 1, cells: [['a','b'],['c']] }] },
    { ...classify(), regions: [{ id: 0, cells: [['a','b']] }] },
    { ...classify(), regions: [{ id: 0, expression: '1' }, { id: 0, expression: '2' }] }]) {
    const handler = createHostedHandler({ origin, reserveRequest, classify: () => result })
    const res = await handler(post(science, {}, '/api/reconstruct'))
    assert.equal(res.status, 502)
    assert.equal(await res.text(), '')
  }
})
