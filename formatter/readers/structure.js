import { cleanStandaloneRows } from './pdf-furniture.js'

// Keep every body token, including section labels. Numbering is a rendering decision.
export class InputError extends Error {}

export const clean = text => text.replace(/[\u0000\u00ad\u200b]/g, '').replace(/\s+/gu, ' ').trim()

const section = /^(?:(?:[IVXLCDM]+|[ivx]+|[A-Z])\.|\d+(?:\.\d+)*[.)]?)\s+(.+)$/
const common = /^(?:introduction|related work|background|literature (?:survey|review)|experimental (?:setup|results)|experiments?|methods?|methodology|materials and methods|proposed (?:method|approach|system)|results?(?: and discussion)?|discussion|conclusions?(?: and future work)?|discussion and conclusions?|limitations?|future work|acknowledg[e]?ments?|appendix(?: [a-z])?|references|bibliography)[:.]?$/i
const byline = /@|^affiliations?\s*:|\b(?:university|faculty|institute|college|school|department|dept|center|centre|laborator(?:y|ies)|hospital|research group|foundation|academy|academia|research$)\b/i
const prose = /[.!?]["')\]]?$/
const prefix = /^(abstract|summary(?=\s*[:.–—-]|$)|key\s*words?|index terms)\b[\s:.–—-]*/i
const labelledAuthor = /^(?:authors?|written by|by)\s*(?::|[-–—])\s*\S/i
const labelledTitle = /^(?:(?:paper|article)\s+)?title\s*:\s*\S/i
const lowerName = (s,next) => s.length < 130 && /^[\p{L}][\p{L}\p{M}\d*'’.,;\s&-]+$/u.test(s) &&
  !/[.;]$|^(?:this|we|our|the|a|an|in|to|it|for)\s/i.test(s) &&
  (byline.test(next) || prefix.test(next) || /\s(?:and|&)\s|[,;]/i.test(s)) &&
  s.split(/\s*(?:[,;&]|\band\b)\s*/i).every(n=>n.trim().split(/\s+/).length<=5)
const caption = /^(?:fig(?:ure)?|table)\s*[.\-–]?\s*(?:[IVXLCDM]+|\d+(?:\.\d+)*)\b/i
const narration = /^\s+(?:shows?|illustrates?|lists?|displays?|includes?|describes?|compares?|summari[sz]es?|presents?|depicts?|reports?|gives?|provides?|is|are|can|has|have)\b/i
const isRefs = s => /^(references|bibliography)\s*[.:–—-]?$/i.test(s.replace(section, '$1'))
const entry = /^(?:\[\d{1,6}\]|\(?(?!(?:18|19|20|21)\d{2}[.)])\d{1,4}[.)](?=\s))/
const citationYear = /\b(?:18|19|20|21)\d{2}[a-z]?\b(?!\.\d)/
const dateLine = /^\(?(?:18|19|20|21)\d{2}[a-z]?\)?[.,:]\s+/
const appendix = /^(?:[A-Z][.)]?\s+)?appendi(?:x|ces)\b/i

function referenceWrap(previous, text) {
  if (entry.test(text)) return false
  if (entry.test(previous)) return true
  // Hanging indents and page breaks split unnumbered author-year entries
  // after the authors, after the date, or in the middle of a long byline.
  if (!citationYear.test(previous))
    return dateLine.test(text) || /(?:[,;]|\b\p{Lu}\.)$/u.test(previous) && citationYear.test(text)
  return /\.\s+\(?(?:18|19|20|21)\d{2}[a-z]?\)?\.$/.test(previous) && !citationYear.test(text)
}
const journal = /^(?:(?:international|european|american|asian|the)\s+){0,2}journal (?:of|for|on)\b/i
const isMeta = s => journal.test(s) || /^(?:doi\b|https?:|arxiv:|issn|published\b|copyright\b|original article|research article|open access|proceedings of\b|©)/i.test(s)

// In a draft, the line before a department or e-mail is frequently the
// author line, even if it has the same font and spacing as the title.
export function authorBoundary(text, next = '') {
  return labelledAuthor.test(text) || !byline.test(text) && lowerName(text,next) &&
    (byline.test(next) || prefix.test(next) && /\s(?:and|&)\s/i.test(text))
}

export function roleOf(text, style = {}, inBody = false) {
  if (style.role) return style.role
  if (style.caption || caption.test(text) && !narration.test(text.replace(caption, ''))) return 'caption'
  if (isRefs(text)) return 'heading'
  if (style.reference) return 'reference'
  if (style.abstract || prefix.test(text))
    return /^(?:key\s*words?|index terms)\b/i.test(text) ? 'keywords' : 'abstract'
  if (style.level != null) return style.level > 0 ? 'subheading' : 'heading'
  if (text.length <= 125) {
    if (/^[A-Z]\.\d+(?:\.\d+)*\s+\p{Lu}/u.test(text) && !prose.test(text)) return 'subheading'
    const numbered = section.exec(text)
    const name = numbered?.[1] || text
    // A single initial in the author line is common. Treat A., B., C. etc.
    // as subsection markers only after the main text starts or when styled.
    const letter = /^(?![IVX]\.)[A-Z]\.\s/.test(text)
    const roman = /^(?:[IVX]|[IVXLCDM]{2,}|[ivx]+)\./.test(text)
    const numberedSection = roman || /^(?:\d{1,2}[.)]|\d\s)/.test(text)
    // Word also uses automatic list numbering for section titles. Keep ordinary
    // numbered steps as prose unless typography and wording signal a heading.
    const listHeading = numbered && style.bold &&
      (common.test(name) || /\p{Lu}{3}/u.test(name) && !/\p{Ll}/u.test(name))
    if ((!style.list || listHeading) && (common.test(name) || numbered && !prose.test(name) &&
      (/^\p{Lu}/u.test(name) || roman && inBody) && !/[,;@]/.test(name) &&
      (style.bold || letter && inBody || numberedSection)))
      return letter || /^\d+\.\d/.test(text) ? 'subheading' : 'heading'
    if (/^[\p{L}\d()[\]^_{}+\-−/*∂∫. ]{1,34}(?:[=≤≥≈∑≡])\s*\S/u.test(text) &&
      !/\p{L}{3,}\s+\p{L}{3,}/u.test(text)) return 'equation'
  }
  return 'paragraph'
}

function titleIndex(rows) {
  const explicit = rows.findIndex(r => r.role === 'title')
  if (explicit >= 0) return explicit
  if (!rows[0]?.role && labelledTitle.test(rows[0]?.text)) return 0
  let pick = -1, highest = -Infinity
  for (const [i, row] of rows.slice(0, 18).entries()) {
    const {text, size, bold, center, page} = row
    const role = roleOf(text, row)
    const firstHeading = i === 0 && row.level === 0 && !common.test(text) &&
      !section.test(text) && !isRefs(text) && rows.slice(1,5).some(r => byline.test(r.text) || r.role === 'author')
    if (page > 1 || !firstHeading && ['abstract','keywords','heading','subheading','reference'].includes(role)) break
    const masthead = /^[A-Z]{2,12}$/.test(text) && rows.slice(i+1,i+4).some(r=>journal.test(r.text)) ||
      i<3 && /^(?:[\p{L}&.-]+\s+){1,3}journal (?:of|for|on)\b/iu.test(text) &&
      rows[i+1]?.text?.length>12 && (rows[i+1].bold || rows[i+1].center) &&
      (rows[i+2]?.role==='author' || authorBoundary(rows[i+2]?.text || '',rows[i+3]?.text))
    if (!text || row.inlinePictures || text.length > 450 || isMeta(text) || masthead || text.includes('@') ||
      /=\s*[-−]?\s*\\?sum(?=[_({\s])/i.test(text) ||
      !firstHeading && role !== 'paragraph') continue
    const nextAuthor = rows[i+1]?.text && authorBoundary(rows[i+1].text,rows[i+2]?.text)
    const score = Math.min(36, size || 11) + 2 * !!bold + 1.5 * !!center - i * 1.2 -
      (text.length < 8 && !nextAuthor ? 4 : 0) - (text.length > 225 ? 5 : 0) - (byline.test(text) ? 2 : 0)
    if (score > highest) { highest = score; pick = i }
  }
  return pick
}

export function classify(rows) {
  rows = cleanStandaloneRows(rows).filter(row => row.src || row.cells ||
    row.text?.trim() && !/^(?:[-_=─━—–*•]\s*){8,}$/.test(row.text))
  const output = []
  const title = titleIndex(rows)
  let front = false, references = false, inBody = false
  for (let i = 0; i < rows.length; i++) {
    let row = rows[i]
    let text = row.text
    let role = roleOf(text, row, inBody)
    if (i === title) {
      role = 'title'
      front = true
    } else if (role === 'title') {
      role = 'paragraph'
    } else if (front && i > title) {
      if (['abstract', 'keywords', 'heading', 'subheading'].includes(role) ||
          i - title > 12 || row.page > 1 || text.length > 210 ||
          (text.length > 80 && prose.test(text) && !byline.test(text)))
        front = false
      if (front && labelledAuthor.test(text) && !row.src && !row.cells) role = 'author'
      if (front && role === 'paragraph' && !isMeta(text)) {
        if (byline.test(text) || row.affiliation) role = 'affiliation'
        else if (row.author || lowerName(text,rows[i+1]?.text || '') || text.length < 130 && !/[.;]$/.test(text) &&
          /^(?:[\p{Lu}\p{Lo}\d*]|\bby\b)/u.test(text)) role = 'author'
        else front = false
      }
    }
    // An appendix can start directly with "A. ..." after the bibliography.
    // End reference mode before merging unnumbered continuation lines.
    if (references && !row.reference && text.length < 120 &&
        (appendix.test(text) || /^(?:supplement(?:ary material)?|acknowledg[e]?ments?|(?:about (?:the )?)?authors?|(?:author )?biographies)[:.]?$/i.test(text)))
      role = 'heading'
    // Word often carries the outline level of the References heading into
    // all following numbered paragraphs. A citation label takes precedence.
    if (references && !row.role && entry.test(text) && !row.cells && !row.src) role = 'reference'
    if (role === 'heading') inBody = true
    if (references && (['caption','figure','table','equationImage','tableImage'].includes(role) ||
        role === 'subheading' && /^[A-Z]\.\s/.test(text))) references = false
    if (role === 'heading' && !entry.test(text)) references = isRefs(text)
    if (references && !row.role && !/^(?:appendix|supplement|acknowledg)/i.test(text) &&
        !isRefs(text) && row.level == null) role = 'reference'
    if (references && role === 'paragraph') role = 'reference'
    // A wrapped entry, even across columns or pages, keeps its original number.
    const previous = output.at(-1)
    if (role === 'reference' && previous?.role === 'reference' && !row.reference && !row.list &&
        previous.text.length < 2500 && referenceWrap(previous.text,text)) {
      previous.text += ' ' + text
      continue
    }
    if (role === 'paragraph' && row.bold && !row.list && !references &&
        text.length < 72 && !/[.!?;]$/.test(text) && !/[,=@]/.test(text) &&
        /^\p{Lu}/u.test(text) && !isMeta(text) && i > title)
      role = 'subheading'
    if (['abstract', 'keywords'].includes(role) && !text.replace(prefix, '').trim()) {
      const next = rows[i+1]
      if (next?.text && ['paragraph', role].includes(roleOf(next.text, next))) {
        if (next.inlinePictures) row = {...row,inlinePictures:[...(row.inlinePictures || []),...next.inlinePictures]}
        text += ' ' + next.text
        i++
      }
    }
    const {cells, src, width, height, merges, math, sourceTag, sourceLines} = row
    output.push({id: 'b' + (output.length + 1), role, text,
      ...(merges?.length ? {merges} : {}), ...(math ? {math} : {}),
      ...(row.inlineMath ? {inlineMath:row.inlineMath} : {}),
      ...(row.inlinePictures ? {inlinePictures:row.inlinePictures} : {}),
      ...(row.cellPictures ? {cellPictures:row.cellPictures} : {}),
      ...(sourceTag ? {sourceTag} : {}), ...(sourceLines ? {sourceLines} : {}),
      ...(row.captionAbove ? {captionAbove:true} : {}),
      ...(['equationImage','tableImage'].includes(role) ? {page:row.page} : {}),
      ...(row.ptWidth ? {ptWidth:row.ptWidth} : {}),
      ...(cells ? {cells} : {}),
      ...(cells && row.columnWeights ? {columnWeights:row.columnWeights,boldCells:row.boldCells} : {}),
      ...(src ? {src, width, height} : {})})
  }
  // A single source number can cover several aligned display paragraphs.
  // Preserve untitled members when the manuscript already has explicit tags.
  if (output.some(b => b.role === 'equationImage' && b.sourceTag ||
      b.role === 'equation' && /\s+\(\d+(?:\.\d+)*[a-z]?\)\s*$/i.test(b.text))) {
    for (const b of output) if (b.role === 'equation') b.preserveNumbering = true
  }
  // Keep cross-reference numbers. Only move a trailing table caption when
  // the table has no preceding caption. A figure caption stays below it.
  for (let i=0; i<output.length-1; i++) {
    const table = output[i], next = output[i+1], prev = output[i-1]
    if (['table','tableImage'].includes(table.role) && !table.captionAbove && next.role === 'caption' &&
        /^table\b/i.test(next.text) && !(prev?.role === 'caption' && /^table\b/i.test(prev.text))) {
      output[i] = next
      output[i+1] = table
      i++
    }
  }
  return output
}
