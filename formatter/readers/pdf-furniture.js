// Remove publication furniture before paragraph joining, while page geometry
// and the distinction between body text and margin runs are still available.
const pageLabel = /^(?:[-–—]\s*)?(?:p(?:age)?\.?\s*)?\d{1,5}(?:\s*(?:\/|of)\s*\d{1,5})?(?:\s*[-–—])?$/i
const issue = /^(?:\d{1,5}\s+)?(?:IEEE(?:\/\w+)?\s+)?(?:transactions|journal|letters|proceedings|access|magazine)\b.{0,145}\bvol(?:ume)?\.?\s*\d+\s*[,;]?\s*(?:no|number|issue)\.?\s*\d+/i
const notice = /(?:\bpersonal use is permitted\b|\brepublication\s*\/\s*redistribution\b|\bauthorized licensed use limited to\b|\bdownloaded (?:on|from)\b.*\bieee xplore\b|\b\d{3,5}[\s-]\d{3,5}\/\d{2}\/\$\s*\d|(?:©|\(c\))\s*\d{4}\s+(?:IEEE|ACM)\b|ieee\.org\/(?:publications[_/-]standards\/publications\/)?rights\/)/i
const continuation = /^(?:see\s+(?:https?:|www\.)|(?:redistribution|republication)\b|requires?\s+(?:prior\s+)?(?:permission|IEEE)|for more information\.?$|restrictions apply\b)/i
const normalize = text => text.replace(/\s+/gu,' ').trim()
const regular = line => !line.role && !line.src && !line.cells && !line.caption && !line.reference && !line.math
const reference = /^(?:\[\d+\]|\d+[.)]\s+|references$|bibliography$|table\s+(?:[ivxlcdm]+|\d+)\b|fig(?:ure)?\.?\s+\d+)/i

// Word headers/footers live outside document.xml. Some PDF-to-Word tools paste
// them into the body instead. Only recognize complete, standalone signatures.
export function cleanStandaloneRows(rows) {
  let previousNotice = false, bibliography = false
  return rows.filter((line,i) => {
    const s = normalize(line.text || '')
    if (/^(?:(?:[IVXLCDM]+|\d+)\.?\s+)?(?:references|bibliography)\s*[:.]?$/i.test(s)) bibliography = true
    if (!regular(line) || line.page || bibliography || reference.test(s)) { previousNotice = false; return true }
    const remove = /^page\s+\d{1,5}\s+(?:of|\/)\s+\d{1,5}$/i.test(s) ||
      i < 24 && /^(?:published|received|recieved|accepted|revised)\s*[:.]?\s*(?:\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2}\s+\p{L}+\s+\d{4})\.?$/iu.test(s) ||
      s.length <= 320 && (issue.test(s) || notice.test(s) &&
        /^(?:©|\(c\)|\d{3,5}[\s-]\d|personal use is permitted|authorized licensed|downloaded on|see\s+https?:|https?:)/i.test(s) ||
        previousNotice && continuation.test(s)) ||
      pageLabel.test(s) && [rows[i-1],rows[i+1]].some(r => issue.test(r?.text || ''))
    previousNotice = remove && !pageLabel.test(s)
    return !remove
  })
}

export function removeFurniture(pages) {
  const occurrences = new Map()
  const key = (l, height) => (l.y < height / 2 ? 't' : 'b') + Math.round(l.y / height * 100) + ':' +
    normalize(l.text).toLowerCase().replace(/^\d+\s+|\s+\d+$/g, '').replace(/\bpage \d+/g,'page #')
  const edge = (l, h) => regular(l) && l.text && !l.vertical && (l.y < h * .125 || l.y > h * .865)
  for (const {items,height,page} of pages) for (const line of items) {
    if (!edge(line, height)) continue
    const k = key(line, height)
    if (!occurrences.has(k)) occurrences.set(k, new Set())
    occurrences.get(k).add(page)
  }
  return pages.map(p => {
    const {items, height, width} = p
    const candidates = items.filter(l => edge(l,height))
    const notices = candidates.filter(l => notice.test(l.text) && !reference.test(l.text))
    const outside = new Set()
    for (const l of candidates) {
      const s = normalize(l.text)
      if (reference.test(s)) continue
      const outer = l.y < height * .09 || l.y > height * .92
      if (notice.test(s) || issue.test(s) ||
          continuation.test(s) && notices.some(n => Math.abs(l.y - n.y) < Math.max(l.size,n.size)*2.5)) {
        outside.add(l)
        continue
      }
      if (pageLabel.test(s)) {
        const onEdge = l.x < width * .18 || l.right > width * .82 ||
          Math.abs((l.x + l.right) / 2 - width / 2) < width * .08
        const aligned = candidates.filter(o => o !== l && Math.abs(o.y - l.y) < Math.max(l.size, o.size) * .5)
        const paired = aligned.some(o => issue.test(o.text) || occurrences.get(key(o,height))?.size > 1 && o.text.length > 18)
        if (paired || outer && onEdge && !aligned.length && l.size <= 14) outside.add(l)
        continue
      }
      // Repetition is useful for short running titles but dangerous for a
      // repeated table heading, a formula, or the start of a bibliography.
      if (outer && s.length >= 8 && s.length <= 175 && /\p{L}/u.test(s) && !/[=∑∫<>]/.test(s) &&
          l.size <= 12 && occurrences.get(key(l,height))?.size >= Math.max(2,Math.ceil(pages.length * .32)) &&
          !candidates.some(o => o !== l && Math.abs(o.y-l.y) < 2 && !pageLabel.test(o.text))) outside.add(l)
    }
    return { ...p, items: items.filter(l => !outside.has(l)) }
  })
}
