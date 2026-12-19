import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

// The dedicated build:api script skips this hook. Honor the equivalent
// process setting when a host invokes the standard build script instead.
if (process.env.VITE_LIPI_AI_MODE === 'api') process.exit(0)

const source = 'https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/751bff37182d3f1213fa05d7196b954e230abad9/'
const hashes = {
  'config.json': '7135149f7cffa1a573466c6e4d8423ed73b62fd2332c575bf738a0d033f70df7',
  'tokenizer_config.json': '9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3',
  'tokenizer.json': 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
  'onnx/model_quantized.onnx': 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
}
const assets = new URL('../formatter/public/', import.meta.url)
const packages = new URL('../node_modules/', import.meta.url)
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

async function matches(file, expected) {
  try {
    return digest(await readFile(file)) === expected
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return false
  }
}

async function writeIfChanged(file, bytes) {
  if (!await matches(file, digest(bytes))) await writeFile(file, bytes)
}

async function ensureAsset(name, expected) {
  const file = new URL('ai/' + name, assets)
  if (await matches(file, expected)) return
  console.log('Preparing ' + name)
  for (let attempt = 1; ; attempt++) {
    const temp = new URL(file.href + '.' + randomUUID() + '.tmp')
    try {
      const response = await fetch(source + name, { signal: AbortSignal.timeout(90000) })
      if (!response.ok) throw new Error(name + ' returned HTTP ' + response.status)
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (digest(bytes) !== expected) throw new Error('Checksum mismatch for ' + name)
      await writeFile(temp, bytes)
      await rename(temp, file)
      return
    } catch (error) {
      await rm(temp, { force: true })
      if (attempt === 3) throw error
      await delay(1000 * attempt)
    }
  }
}

await mkdir(new URL('ai/onnx/', assets), { recursive: true })
await mkdir(new URL('runtime/', assets), { recursive: true })
await Promise.all(Object.entries(hashes).map(([name, hash]) => ensureAsset(name, hash)))
for (const ext of ['mjs', 'wasm']) {
  const name = 'ort-wasm-simd-threaded.' + ext
  const bytes = await readFile(new URL('onnxruntime-web/dist/' + name, packages))
  await writeIfChanged(new URL('runtime/' + name, assets), bytes)
}
await writeIfChanged(new URL('ai/LICENSE.txt', assets), await readFile(new URL('@huggingface/transformers/LICENSE', packages)))
await writeIfChanged(new URL('ai/NOTICE.txt', assets),
  'Model: Xenova/all-MiniLM-L6-v2 (quantized ONNX)\nSource: ' + source +
  '\nOriginal: https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2\nLicense: Apache-2.0 (see LICENSE.txt)\n')
