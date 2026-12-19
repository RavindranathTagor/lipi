import JSZip from 'jszip'
import {clean, InputError} from './structure.js'

// Namespace prefixes vary across Word, Google Docs and LibreOffice exports.
const attr = (el, name) => el && Array.from(el.attributes).find(a => a.localName === name)?.value
const child = (el, name) => el && Array.from(el.children).find(c => c.localName === name)
const descendants = (el, name) => Array.from(el?.getElementsByTagNameNS('*', name) || [])
const val = (el, path) => attr(path.split('/').reduce(child, el), 'val')
const indexed = (xml, tag, id) => new Map(descendants(xml, tag).map(n => [attr(n, id), n]))
const enabled = node => !!node && !/^(?:false|off|0)$/.test(attr(node, 'val'))
const tooLarge = () => new InputError('This document is too complex for this device. Try a shorter copy with compressed pictures.')
const unreadable = () => new InputError('This document could not be opened. Save a new DOCX or upload a PDF.')

async function packageReader(bytes) {
  const zip = await JSZip.loadAsync(bytes)
  const files = Object.values(zip.files)
  if (files.length > 2500 || files.some(f => !f.dir && f.unsafeOriginalName !== f.name))
    throw unreadable()
  let total = 0
  // Bound the actual output, not just the sizes advertised by the archive.
  function read(path, max) {
    const file = zip.file(path)
    if (!file) return null
    return new Promise((resolve, reject) => {
      let size = 0
      const parts = []
      const stream = file.internalStream('uint8array')
      stream.on('data', part => {
        total += part.byteLength
        size += part.byteLength
        if (size > max || total > 96_000_000) {
          stream.pause()
          reject(tooLarge())
        } else parts.push(part)
      }).on('error', reject).on('end', () => resolve(new Blob(parts))).resume()
    })
  }
  async function xml(path) {
    const blob = await read(path, 12_000_000)
    if (!blob) return null
    const text = await blob.text()
    if (/<!ENTITY|<!DOCTYPE/i.test(text)) throw unreadable()
    const doc = new DOMParser().parseFromString(text, 'application/xml')
    if (doc.querySelector('parsererror')) throw unreadable()
    return doc
  }
  return {xml, read}
}

function symbol(n, kind) {
  if (/^(?:lower|upper)Letter$/.test(kind) && n > 0 && n <= 676)
    return String.fromCharCode((kind.startsWith('lower') ? 97 : 65) + (n - 1) % 26).repeat(Math.ceil(n / 26))
  if (/^(?:lower|upper)Roman$/.test(kind) && n > 0 && n < 4000) {
    let out = ''
    for (const [unit, s] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],
      [50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']]) {
      while (n >= unit) { out += s; n -= unit }
    }
    return kind.startsWith('lower') ? out.toLowerCase() : out
  }
  return String(n).padStart(kind === 'decimalZero' ? 2 : 1, '0')
}

function numbering(doc) {
  const definitions = indexed(doc, 'abstractNum', 'abstractNumId')
  const instances = indexed(doc, 'num', 'numId')
  const counters = new Map()
  return function label(id, depth = '0') {
    const num = instances.get(id)
    if (!num || id === '0' || !/^[0-8]$/.test(depth)) return ''
    const base = definitions.get(val(num, 'abstractNumId'))
    function level(i) {
      const find = (root, tag) => descendants(root, tag).find(n => attr(n, 'ilvl') === String(i))
      const override = find(num, 'lvlOverride')
      const el = child(override, 'lvl') || find(base, 'lvl')
      const start = Number(val(override, 'startOverride') ?? val(el, 'start') ?? 1)
      return { el, start: Number.isInteger(start) && start >= 0 ? start : 1, kind: val(el, 'numFmt') }
    }
    const i = Number(depth)
    const current = level(i)
    const seq = counters.get(id) || []
    for (let k = i + 1; k < seq.length; k++)
      if (Number(val(level(k).el, 'lvlRestart') ?? k) > i) delete seq[k]
    seq[i] = (seq[i] ?? current.start - 1) + 1
    counters.set(id, seq)
    if (current.kind === 'bullet') return '•'
    if (current.kind === 'none') return ''
    return (val(current.el, 'lvlText') || '').slice(0, 80).replace(/%([1-9])/g, (_, k) => {
      const j = Number(k) - 1
      const ref = level(j)
      return symbol(seq[j] ?? ref.start, child(current.el, 'isLgl') ? 'decimal' : ref.kind)
    })
  }
}

function linear(node, depth = 0) {
  if (!node) return ''
  if (depth > 80) throw tooLarge()
  const get = name => linear(child(node, name), depth + 1)
  const join = (separator = '') => Array.from(node.children, n => linear(n, depth + 1)).filter(Boolean).join(separator)
  const mark = (where, sign) => { const value = get(where); return value ? sign + '(' + value + ')' : '' }
  switch (node.localName) {
    case 'del': case 'moveFrom': case 'instrText': case 'Fallback':
    case 'pPr': case 'rPr': case 'tblPr': case 'tcPr': return ''
    case 't': return node.textContent
    case 'tab': case 'br': case 'cr': return ' '
    case 'noBreakHyphen': return '‑'
    case 'r': {
      const text = join()
      const align = val(node, 'rPr/vertAlign')
      return text.trim() && ['superscript','subscript'].includes(align)
        ? (align === 'superscript' ? '^(' : '_(') + text + ')' : text
    }
    case 'sSup': case 'sSub': case 'sSubSup': return get('e') + mark('sub','_') + mark('sup','^')
    case 'f': return '(' + get('num') + ')/(' + get('den') + ')'
    case 'rad': return (get('deg') ? 'root[' + get('deg') + ']' : '√') + '(' + get('e') + ')'
    case 'nary': return (val(node, 'naryPr/chr') || '∫') + mark('sub','_') + mark('sup','^') + get('e')
    case 'limLow': return get('e') + mark('lim','_')
    case 'limUpp': return get('e') + mark('lim','^')
    case 'acc': return get('e') + (val(node, 'accPr/chr') || '\u0302')
    case 'bar': return 'overline(' + get('e') + ')'
    case 'd': return (val(node, 'dPr/begChr') ?? '(') + join(val(node,'dPr/sepChr') ?? '|') + (val(node, 'dPr/endChr') ?? ')')
    case 'm': return '[' + join('; ') + ']'
    case 'mr': return join(', ')
    case 'eqArr': return join(' ; ')
    case 'drawing': case 'pict': return descendants(node, 'txbxContent').map(c => linear(c, depth+1)).join(' ')
    case 'p': return join() + ' '
    default: return join()
  }
}

async function readPicture(blob) {
  if (!blob) throw new InputError('A picture is missing. Embed linked pictures in the document before uploading.')
  const source = new Uint8Array(await blob.slice(0, 32).arrayBuffer())
  if (source[0] === 0x89 && source[1] === 0x50) {
    const png = new DataView(source.buffer)
    if (png.getUint32(16) * png.getUint32(20) > 32_000_000) throw tooLarge()
  }
  const image = await createImageBitmap(blob).catch(() => null)
  if (!image) throw new InputError('A picture format is unsupported. Save the image as PNG or JPEG, or upload a PDF.')
  try {
    if (image.width * image.height > 32_000_000) throw tooLarge()
    const scale = Math.min(1, 1800 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    const src = source[0] === 255 && source[1] === 216 ? canvas.toDataURL('image/jpeg', .94) : canvas.toDataURL()
    const result = {role: 'figure', text: '', src, width: canvas.width, height: canvas.height}
    canvas.width = canvas.height = 0
    return result
  } finally { image.close() }
}

export async function extract(bytes, progress) {
  const {xml, read} = await packageReader(bytes)
  const body = descendants(await xml('word/document.xml'), 'body')[0]
  if (!body) throw unreadable()
  const styles = indexed(await xml('word/styles.xml'), 'style', 'styleId')
  const rels = indexed(await xml('word/_rels/document.xml.rels'), 'Relationship', 'Id')
  const number = numbering(await xml('word/numbering.xml'))
  const blocks = []
  const images = new Map()
  let imageBytes = 0
  async function pictures(container) {
    for (const pic of [...descendants(container, 'blip'), ...descendants(container, 'imagedata')]) {
      if (pic.closest('Fallback, del, moveFrom')) continue
      const id = attr(pic, 'embed') || attr(pic, 'id')
      const rel = rels.get(id)
      if (!rel || attr(rel, 'TargetMode') === 'External')
        throw new InputError('A linked picture is unavailable. Embed pictures in the document or upload a PDF.')
      if (!images.has(id)) {
        const target = attr(rel, 'Target') || ''
        const path = target.startsWith('/') ? target.slice(1) : 'word/' + target
        const picture = await readPicture(await read(path, 25_000_000))
        imageBytes += picture.src.length
        if (imageBytes > 48_000_000) throw tooLarge()
        images.set(id, picture)
      }
      blocks.push({...images.get(id)})
    }
    if (descendants(container, 'chart').length)
      throw new InputError('This document contains an editable chart. Convert the chart to an image or upload a PDF.')
  }

  function paragraph(p) {
    let text = clean(linear(p))
    if (!text) return null
    const styleId = val(p, 'pPr/pStyle')
    const chain = [p]
    let style = styles.get(styleId)
    while (style && !chain.includes(style) && chain.length < 20) {
      chain.push(style)
      style = styles.get(val(style, 'basedOn'))
    }
    const property = path => chain.map(s => val(s, path)).find(v => v !== undefined)
    const name = property('name') || styleId || ''
    const marker = number(property('pPr/numPr/numId'), property('pPr/numPr/ilvl'))
    if (marker && !text.startsWith(marker + ' ')) text = marker + ' ' + text
    const size = Number(val(child(p, 'r'), 'rPr/sz') || property('rPr/sz')) / 2
    const firstBold = enabled(child(child(child(p, 'r'), 'rPr'), 'b'))
    const level = Number(property('pPr/outlineLvl') ?? Number(/^heading\s*(\d+)/i.exec(name)?.[1]) - 1)
    let role
    if (/^(?:(?:paper|document|article)\s*)?title$/i.test(name)) role = 'title'
    else if (/^author(?:s| names?)?$/i.test(name)) role = 'author'
    else if (/^affiliation/i.test(name)) role = 'affiliation'
    else if (/^equation/i.test(name) || descendants(p, 'oMathPara').length ||
      (descendants(p, 'oMath').length && !descendants(p, 't').some(t => !t.closest('oMath')))) role = 'equation'
    return {text, role, size, bold: firstBold || enabled(child(child(styles.get(styleId), 'rPr'), 'b')),
      center: property('pPr/jc') === 'center', list: !!marker,
      level: level >= 0 && level < 9 ? level : undefined,
      caption: /^(?:figure |table )?caption\b/i.test(name),
      reference: /^(?:bibliography|reference)\b/i.test(name),
      abstract: /^abstract\b/i.test(name)}
  }

  function table(tbl) {
    let total = 0
    const cells = Array.from(tbl.children).filter(t => t.localName === 'tr').map(row => {
      const values = []
      for (const cell of Array.from(row.children).filter(c => c.localName === 'tc')) {
        const span = Number(val(cell, 'tcPr/gridSpan') || 1)
        if (!Number.isInteger(span) || span < 1 || span > 256 || (total += span) > 40_000) throw tooLarge()
        values.push(clean(linear(cell)))
        for (let i = 1; i < span; i++) values.push('')
      }
      return values
    }).filter(r => r.length)
    const width = cells.reduce((max, r) => Math.max(max, r.length), 0)
    if (width * cells.length > 40_000) throw tooLarge()
    for (const row of cells) while (row.length < width) row.push('')
    // Publishers sometimes use a borderless grid for the abstract and history.
    // Unwrap only when a labelled column contains actual prose in the next row.
    const summary = cells[0]?.findIndex(s => /^abstract[:.]?$/i.test(s))
    if (blocks.length < 16 && width <= 4 && summary >= 0 && cells[1]?.[summary]?.length > 120) {
      blocks.push({role:'abstract', text:cells[0][summary] + ' ' + cells[1][summary]})
      cells.forEach((row,i) => row.forEach((text,j) => {
        if (text && (j !== summary || i > 1)) blocks.push({text})
      }))
    } else if (cells.length) blocks.push({role: 'table', text: '', cells})
  }

  const nodes = descendants(body, 'p').length
  if (nodes > 20_000) throw tooLarge()
  let count = 0
  async function walk(parent, depth = 0) {
    if (depth > 80) throw tooLarge()
    for (const n of parent.children) {
      if (['del','moveFrom','Fallback','sectPr'].includes(n.localName)) continue
      if (n.localName === 'tbl') table(n)
      else if (n.localName === 'p') {
        const row = paragraph(n)
        if (row) blocks.push(row)
      } else {
        await walk(n, depth+1)
        continue
      }
      await pictures(n)
      if (++count % 60 === 0) {
        progress(Math.min(92, 10 + Math.round(82 * count / Math.max(nodes, 1))), 'Reading paragraphs and figures')
        await new Promise(resolve => setTimeout(resolve, 0))
      }
    }
  }
  await walk(body)
  return blocks
}
