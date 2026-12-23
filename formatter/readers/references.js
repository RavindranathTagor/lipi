import { fieldCase } from './casing.js'

// A partial citation is still useful. Rewrite only when all supplied fields
// have a clear boundary and can be accounted for, without a remote lookup.
const articleDOI = /(?:^|[\s,;])(?:doi\s*:?\s*)?(?:https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/[^\s<>"“”]+)$/i
const yearEnd = /(?:[,;.]?\s+|\s*[,;]\s*)\(?((?:19|20)\d{2})\)?$/
const pagesEnd = /(?:[,;:]\s*|\s+)(?:p(?:p|ages?)?\.?\s*)?([A-Z]?\d{1,7})\s*(?:[-–—−]+|\bto\b)\s*([A-Z]?\d{1,7})$/i
const issueEnd = /(?:\s*\(\s*(\d{1,4})\s*\)|(?:[,\s;]+)(?:no|number|issue)\.?\s*(\d{1,4}))$/i
const volumeEnd = /(?:[,.;:]\s*|\s+)(?:vol(?:ume)?\.?\s*)?(\d{1,4})$/i
const nameWord = /^(?:\p{L}\.){1,5}$|^\p{L}[\p{L}\p{M}]*(?:['’\-]\p{L}[\p{L}\p{M}]*)*\.?$/u
const namePart = /^(?:da|de|del|di|du|van|von|der|la)$/i
const notAuthor = /\b(?:university|society|group|conference|press|institute|journal|association|research|department|committee|team|editors?|organization|and)\b/i
const ending = /[\s,;]+$/

function person(value) {
  const [left,right,...rest] = value.split(/\s*,\s*/)
  const words = left.split(/\s+/)
  if (rest.length || notAuthor.test(value) || value.length>100) return
  let surname, given
  if (right) {
    // APA surname, initials (including multi-word surnames).
    surname = words
    given = right.split(/\s+/)
  } else if (/^(?:[A-Z]{1,3}|[A-Z]\.(?:[A-Z]\.)*)$/.test(words.at(-1)) && words.length===2 && words[0].length>2) {
    surname = [words[0]]
    given = [words[1]]
  } else {
    const start = words.findIndex(w=>namePart.test(w))
    surname = words.splice(start>=1 ? start : -1)
    given = words
  }
  if (!given.length || given.length>4 || surname.length>4 ||
      ![...given,...surname].every(w=>nameWord.test(w)) ||
      !/\p{L}{2}/u.test(surname.at(-1))) return
  const initials = given.map(w=>w.split('-').map(s=>{
    if (/^(?:\p{L}\.){2,}$/u.test(s)) return s.toUpperCase().replace(/\.(?!$)/g,'. ')
    if (/^[A-Z]{2,3}$/.test(s)) return [...s].map(c=>c+'.').join(' ')
    return [...s][0].toUpperCase()+'.'
  }).join('-')).join(' ')
  const family = surname.map((w,i)=>i<surname.length-1 && namePart.test(w) ? w : fieldCase(w,true)).join(' ').replace(/\.$/,'')
  return initials+' '+family
}

function authorLine(raw) {
  raw = raw.trim().replace(ending,'')
  if (!raw || raw.length>800) return
  const abbreviated = /,?\s+et\s+al\.?$/i.test(raw)
  const list = raw.replace(/,?\s+et\s+al\.?$/i,'').split(/(?:\s*;\s*|,?\s+(?:and|&)\s+)/i)
  const names = []
  for (const group of list) {
    const pieces = group.split(/\s*,\s*/)
    if (pieces.length>40) return
    if (pieces.every(piece=>person(piece))) names.push(...pieces.map(person))
    else if (pieces.length%2===0) {
      for (let i=0;i<pieces.length;i+=2) names.push(person(pieces[i]+', '+pieces[i+1]))
    } else if (abbreviated && list.length===1 && pieces.length===1 && nameWord.test(group)) names.push(fieldCase(group,true))
    else return
  }
  if (!names.length || names.some(n=>!n)) return
  if (names.length>6 || abbreviated && names.length===1) return names[0]+' et al.'
  if (abbreviated) return names.join(', ')+' et al.'
  if (names.length===1) return names[0]
  const last=names.pop()
  return names.join(', ')+(names.length>1?', and ':' and ')+last
}

function authorTitle(input) {
  const dated = /(?:\s*\(((?:19|20)\d{2})\)|[,;.]\s*((?:19|20)\d{2}))\s*[.,:]?\s+/.exec(input)
  if (dated) {
    const authors=authorLine(input.slice(0,dated.index))
    const title=input.slice(dated.index+dated[0].length)
    if (authors && title) return {authors,title,year:dated[1] || dated[2]}
  }
  // A dot after an initial and a comma between co-authors are not title
  // boundaries. Prefer the sentence break after the author list.
  const breaks = [...input.matchAll(/[.,]\s+/g)]
  if (breaks.length>44) return
  const ordered = breaks.filter(b=>{
    if (b[0][0]!=='.') return false
    const left = input.slice(0,b.index)
    return !/(?:^|\s)\p{L}$/u.test(left) || /(?:^|,\s*)(?!and\s)\p{L}{2,}\s+[A-Z]$/u.test(left)
  })
  ordered.push(...breaks.filter(b=>b[0][0]===',').reverse())
  for (const b of ordered) {
    const authors=authorLine(input.slice(0,b.index+(b[0][0]==='.'?1:0)).replace(/(?<!\b\p{L})\.$/u,''))
    const title=input.slice(b.index+b[0].length)
    if (authors && title && !/^(?:&|and)\s+/i.test(title)) return {authors,title}
  }
}

function article(input) {
  const quoted = /^(.*?)\s*["“]([^"“”]+)["”]\s*[,.;]?\s*(.+)$/.exec(input)
  if (quoted) {
    const prefix = quoted[1].trim().replace(ending,'')
    const date = /\s*\(((?:19|20)\d{2})\)\.?$/.exec(prefix)
    return {authors:authorLine(date?prefix.slice(0,date.index):prefix),year:date?.[1],
      title:quoted[2].replace(/[,\.]$/,''),journal:quoted[3]}
  }
  // Bare titles require separate author/title and title/journal delimiters.
  // Keep the dots inside abbreviated journal names together, e.g. J. Med.
  // Sci. and IEEE Trans. Circuits Syst. They are not title delimiters.
  const abbreviated = /[.,]\s+(?=(?:(?:IEEE|ACM|ACS|IET)|(?:J|Proc|Trans|Int|Sci|Ann|Am|Nat)\.)\s+\p{Lu}[^,()]*$)/u.exec(input)
  const boundary = abbreviated?.index ?? Math.max(input.lastIndexOf('. '),input.lastIndexOf(', '))
  if (boundary<0) return
  const journal = input.slice(boundary+2)
  const parts = authorTitle(input.slice(0,boundary))
  if (parts) return {...parts,journal}
}

export function formatReference(text) {
  if (!text || text.length>1800) return {text}
  const label = text.match(/^\s*(?:\[\d{1,6}\]|\(?(?!(?:18|19|20|21)\d{2}[.)])\d{1,4}[.)](?=\s))\s*/)?.[0] || ''
  let input = text.slice(label.length).trim().replace(/[.,;]$/,'').trimEnd()
  const doi = articleDOI.exec(input)
  if (doi) input = input.slice(0,doi.index).replace(/[\s,;.]+$/,'')
  const fallback = {text:doi && input ? label+input+', doi: '+doi[1]+'.' : text}
  const years = []
  function end(pattern) {
    const match = pattern.exec(input)
    if (match) input=input.slice(0,match.index).trimEnd()
    return match
  }
  const after = end(yearEnd)
  if (after) years.push(after[1])
  const pages = end(pagesEnd)
  if (!pages) return fallback
  const issue = end(issueEnd)
  const volume = end(volumeEnd)
  if (!volume) return fallback
  const before = end(yearEnd)
  if (before) years.push(before[1])
  const fields = article(input.replace(/[,;]$/,''))
  if (!fields?.authors || !fields.title || !fields.journal || fields.journal.length>170 ||
      !/\p{L}{2}/u.test(fields.journal) || /https?:|[<>]/i.test(fields.journal)) return fallback
  if (fields.year) years.push(fields.year)
  if (years.length!==1) return fallback
  const title = fields.title.replace(/^[a-z]/,c=>c.toUpperCase())
  const journal = fieldCase(fields.journal)
  const lead = label+fields.authors+', “'+title+',” '
  const details = [journal, 'vol. '+volume[1]]
  if (issue) details.push('no. '+(issue[1] || issue[2]))
  details.push('pp. '+pages[1]+'–'+pages[2], years[0])
  if (doi) details.push('doi: '+doi[1])
  return {text:lead+details.join(', ')+'.', marks:[{start:lead.length,end:lead.length+journal.length,italic:true}]}
}
