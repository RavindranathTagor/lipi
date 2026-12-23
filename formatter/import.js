import { classify, InputError } from './readers/structure.js'
import { arrangeFront } from './readers/front.js'
import { recoverBlocks } from './recovery.js'
import { normalizeManuscript } from './readers/normalize.js'

export async function readManuscript(file, progress = () => {}) {
  if (!Number.isSafeInteger(file?.size) || file.size < 1 || file.size > 32 * 1024 * 1024)
    throw new Error('Choose a non-empty PDF or DOCX up to 32 MB.')
  const ext = typeof file.name === 'string' && /\.(pdf|docx)$/i.exec(file.name)?.[1].toLowerCase()
  if (!ext || typeof file.arrayBuffer !== 'function') throw new Error('Choose a PDF or DOCX file.')
  progress(2, 'Opening your manuscript')
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const reader = ext === 'pdf' ? await import('./readers/pdf.js') : await import('./readers/docx.js')
    const content = await reader.extract(bytes, progress)
    progress(96, 'Organizing sections and references')
    const result = normalizeManuscript(arrangeFront(classify(content)))
    if (!result.some(b => b.text || b.cells))
      throw new InputError('No editable text found. Try a DOCX or a PDF with selectable text.')
    if (result.length > 8000) throw new InputError('This file has too many sections. Try importing a shorter manuscript.')
    progress(100, 'Manuscript ready')
    return recoverBlocks(result)
  } catch (error) {
    if (error instanceof InputError) throw error
    if (error?.name === 'PasswordException')
      throw new Error('This PDF is locked. Save an unlocked copy and try again.')
    if (/dynamically imported module|loading chunk|worker failed/i.test(error?.message))
      throw new Error('The reader could not load. Check your connection and refresh the page.')
    throw new Error(ext === 'pdf'
      ? 'Could not read this PDF. Save a fresh copy or upload a DOCX.'
      : 'Could not read this DOCX. Save a fresh copy or upload a PDF.')
  }
}
