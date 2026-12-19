// Only standalone lines can change role. All other text stays in the reader.
const label = /^\p{Lu}[\p{L}-]*(?: (?:[\p{L}-]+|&)){0,5}$/u
const sentence = /\b(?:we|my|our|they|you|i|this|these|those|it|its|their|that|here|how|what|why|where|when|which|who|if|is|are|was|were|am|has|have|had|can|could|shall|should|may|might|will|would|do|did|does|not|below|above|see|used|found)\b/i
const verb = /\b(?:show|suggest|indicate|improve|confirm|demonstrate|use|compare|follow|provide|present|remain|matter|require|support|include|depend|reveal|fail|need|vary)s?\b/i
const reserved = /^(?:[ivxlcdm]+|figure|fig|table|eq|equation|appendix|section|references|bibliography|abstract|keywords|index terms|university|department|journal|proceedings|doi)\b/i

function candidates(blocks) {
  const lines = new Map()
  for (const [index, block] of blocks.entries()) {
    const text = block.text?.trim()
    if (block.role === 'reference' || /^(?:(?:[IVXLCDM]+|\d+)[.)]?\s+)?(?:references|bibliography)\s*[:.]?$/i.test(text)) break
    if (block.role !== 'paragraph' || block.list || !text || text.length > 56 ||
      !label.test(text) || reserved.test(text) || sentence.test(text) || verb.test(text)) continue
    if (!lines.has(text)) lines.set(text, [])
    lines.get(text).push(index)
    if (lines.size === 64) break
  }
  return lines
}

// Inference is optional. Missing assets, slow devices and cancellation all
// preserve the complete deterministic result without a new review step.
export async function annotate(blocks, onProgress, signal) {
  const lines = candidates(blocks)
  let progress = -1
  function report(value) {
    if (value > progress && value <= 100) {
      progress = value
      onProgress?.(value)
    }
  }
  const original = { blocks, used: false }
  report(0)
  if (!lines.size || signal?.aborted || typeof Worker === 'undefined') {
    report(100)
    return original
  }
  return new Promise(resolve => {
    let worker, done = false
    const cancel = () => finish(original)
    const timer = setTimeout(cancel, 20000)
    function finish(result) {
      if (done) return
      done = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      worker?.terminate()
      report(100)
      resolve(result)
    }
    signal?.addEventListener('abort', cancel, { once: true })
    try {
      worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' })
      worker.onerror = worker.onmessageerror = cancel
      worker.onmessage = ({ data }) => {
        if (typeof data.progress === 'number') return report(data.progress)
        if (!Array.isArray(data.headings)) return cancel()
        const output = blocks.slice()
        for (const heading of data.headings) {
          for (const i of lines.get(heading) || []) output[i] = { ...blocks[i], role: 'heading' }
        }
        finish({ blocks: output, used: true })
      }
      worker.postMessage([...lines.keys()])
    } catch {
      cancel()
    }
  })
}
