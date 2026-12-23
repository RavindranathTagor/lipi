import { possibleHeading } from './heading-candidates.js'
import { fieldCase } from './readers/casing.js'
import { scientificExcerpts, applyScientific } from './recovery.js'

function candidates(blocks) {
  const lines = new Map()
  for (const [index, block] of blocks.entries()) {
    const text = block.text?.trim()
    if (block.role === 'reference' || /^(?:(?:[IVXLCDM]+|\d+)[.)]?\s+)?(?:references|bibliography)\s*[:.]?$/i.test(text)) break
    if (block.role !== 'paragraph' || block.list || !possibleHeading(text)) continue
    if (!lines.has(text)) lines.set(text, [])
    lines.get(text).push(index)
    if (lines.size === 64) break
  }
  return lines
}

// Inference is optional. Missing assets, slow devices and cancellation all
// preserve the complete deterministic result without a new review step.
export async function annotate(blocks, onProgress, signal, askToShare) {
  const lines = candidates(blocks)
  const labels = [...lines.keys()]
  const regions = askToShare ? scientificExcerpts(blocks) : []
  function apply(headings) {
    const output = blocks.slice()
    for (const heading of headings) {
      for (const i of lines.get(heading) || []) {
        const {text,inlineMath,inlinePictures} = blocks[i]
        const plain = !inlineMath && !inlinePictures && /^[a-z]/.test(text)
        output[i] = {...blocks[i], role:'heading', text:plain ? fieldCase(text) : text}
      }
    }
    return { blocks: output, used: true }
  }
  let progress = -1
  function report(value) {
    if (value > progress && value <= 100) {
      progress = value
      onProgress?.(value)
    }
  }
  const original = { blocks, used: false }
  report(0)
  if ((!lines.size && !regions.length) || signal?.aborted) {
    report(100)
    return original
  }
  const approved = askToShare && await askToShare(labels,regions,blocks)
  if (approved && !signal?.aborted) {
    try {
      const timeout = AbortSignal.timeout(regions.length ? 43000 : 23000)
      const input = regions.length ? {labels,regions:regions.map(({index,kind,text}) => {
        const src = blocks[index].src
        const image = approved === 'images' && src?.length < 500000 && src.startsWith('data:image/png;') ? src : undefined
        return {kind,text,image}
      })} : labels
      const response = await fetch(regions.length ? '/api/reconstruct' : '/api/headings', {
        method: 'POST', redirect: 'error', credentials: import.meta.env?.LIPI_HOSTED ? 'same-origin' : 'omit',
        headers: { 'Content-Type': 'application/json', 'X-Lipi-Consent': regions.length ? 'regions' : 'headings' },
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        body: JSON.stringify(input),
      })
      if (response.ok) {
        const { headings, regions:proposals } = await response.json()
        if (Array.isArray(headings) && headings.every(i => Number.isInteger(i) && i >= 0 && i < labels.length)) {
          report(100)
          const result = apply(headings.map(i => labels[i]))
          result.blocks = applyScientific(result.blocks,regions,proposals)
          return result
        }
      }
    } catch { /* Use the original blocks or the optional local model below. */ }
  }
  if (import.meta.env?.VITE_LIPI_AI_MODE === 'api' || !labels.length || signal?.aborted || typeof Worker === 'undefined') {
    report(100)
    return original
  }
  let LocalWorker
  try {
    LocalWorker = (await import('./ai-worker.js?worker')).default
  } catch { /* Browser inference is optional. */ }
  if (!LocalWorker || signal?.aborted) {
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
      worker = new LocalWorker()
      worker.onerror = worker.onmessageerror = cancel
      worker.onmessage = ({ data }) => {
        if (typeof data.progress === 'number') return report(data.progress)
        if (!Array.isArray(data.headings)) return cancel()
        finish(apply(data.headings))
      }
      worker.postMessage(labels)
    } catch {
      cancel()
    }
  })
}
