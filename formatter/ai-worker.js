import { env, pipeline } from '@huggingface/transformers'

// Model files and the matching WebAssembly runtime are bundled at build time.
// No model hub, CDN, server-side inference or manuscript storage.
env.allowRemoteModels = false
env.allowLocalModels = true
env.localModelPath = '/'
// The pipeline's built-in progress probe also fetches the entire local ONNX
// file for metadata. Report bytes from the single inference download instead.
env.fetch = async (url, init) => {
  const response = await fetch(url, { ...init, mode: 'same-origin', redirect: 'error' })
  if (!url.endsWith('.onnx') || !response.ok || !response.body) return response
  let bytes = 0
  const stream = response.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      bytes += chunk.byteLength
      self.postMessage({ progress: 5 + Math.round(45 * Math.min(1, bytes / 22972370)) })
      controller.enqueue(chunk)
    },
  }))
  return new Response(stream, { headers: response.headers, status: response.status })
}
const wasm = env.backends.onnx.wasm
const runtime = new URL('/runtime/ort-wasm-simd-threaded', self.location.origin).href
wasm.wasmPaths = { mjs: runtime + '.mjs', wasm: runtime + '.wasm' }
wasm.numThreads = 1
wasm.proxy = false

const sections = [
  'Research objectives', 'Problem statement', 'Prior work', 'Literature review', 'Previous studies',
  'Theoretical framework', 'Experimental design', 'Study design', 'Research design',
  'Research methodology', 'Methods and materials', 'Participants and procedures',
  'Data collection', 'Data preprocessing', 'Statistical analysis', 'Experimental procedure',
  'Proposed architecture', 'Implementation details', 'Evaluation metrics', 'Performance evaluation', 'Ablation study',
  'Experimental results', 'Simulation results', 'Results analysis', 'Summary of findings',
  'Key findings', 'Discussion of results', 'Study limitations', 'Research implications',
  'Threats to validity', 'Concluding remarks', 'Future directions', 'Data availability',
]
const others = [
  'Research paper', 'Author name', 'University department', 'Research institute',
  'Data table', 'Figure caption', 'Journal article', 'Research project', 'Model name',
  'Control group', 'Sample size', 'Experiment number', 'References', 'Supplementary figure',
]

// The vectors are normalized, so the dot product is cosine similarity.
function best(vector, examples) {
  return Math.max(...examples.map(row => row.reduce((sum, x, i) => sum + x * vector[i], 0)))
}

self.onmessage = async ({ data: labels }) => {
  try {
    self.postMessage({ progress: 5 })
    const embed = await pipeline('feature-extraction', 'ai', {
      device: 'wasm', dtype: 'q8', local_files_only: true,
    })
    self.postMessage({ progress: 55 })
    const texts = [...sections, ...others, ...labels]
    const rows = []
    for (let i = 0; i < texts.length; i += 12) {
      const result = await embed(texts.slice(i, i + 12), { pooling: 'mean', normalize: true })
      rows.push(...result.tolist())
      result.dispose()
      self.postMessage({ progress: 55 + Math.round(43 * rows.length / texts.length) })
    }
    const positive = rows.splice(0, sections.length)
    const negative = rows.splice(0, others.length)
    const headings = labels.filter((_, i) => {
      const score = best(rows[i], positive)
      return score >= 0.74 && score >= best(rows[i], negative) + 0.14
    })
    self.postMessage({ headings })
  } catch {
    self.postMessage({ failed: true })
  }
}
