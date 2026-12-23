import JSZip from 'jszip'
import {authorBoundary, clean, InputError, roleOf} from './structure.js'
import {equationTag} from '../export.js'
import {inlineParts} from '../exports/math.js'
import {tableGrid} from '../table-grid.js'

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

// Only retain the mathematical operands and symbols. No XML, attributes or
// executable markup from the package are carried through to either exporter.
function mathParts(node, depth = 0) {
  if (!node) return []
  if (depth > 80) throw tooLarge()
  const read = n => mathParts(n, depth + 1)
  const get = name => read(child(node, name))
  const list = name => Array.from(node.children).filter(n => n.localName === name)
  const char = (path, fallback) => {
    const value = val(node, path)
    return value != null && value.length <= 2 ? value : fallback
  }
  const scripts = () => {
    const sub = get('sub'), sup = get('sup')
    return {...(sub.length ? {sub} : {}), ...(sup.length ? {sup} : {})}
  }
  switch (node.localName) {
    case 'del': case 'moveFrom': case 'instrText': case 'Fallback': return []
    case 't': return node.textContent ? [node.textContent] : []
    case 'tab': case 'br': case 'cr': return [' ']
    case 'noBreakHyphen': return ['‑']
    case 'f': return [{numerator: get('num'), denominator: get('den'),
      ...(val(node, 'fPr/type') === 'noBar' ? {noBar: true} : {})}]
    case 'rad': {
      const degree = enabled(child(child(node, 'radPr'), 'degHide')) ? [] : get('deg')
      return [{radicand: get('e'), ...(degree.length ? {degree} : {})}]
    }
    case 'sPre': case 'sSup': case 'sSub': case 'sSubSup':
      return [{base: get('e'), ...scripts(), ...(node.localName === 'sPre' ? {pre: true} : {})}]
    case 'nary': return [{op: char('naryPr/chr', '∫'), body: get('e'), ...scripts()}]
    case 'limLow': return [{base: get('e'), under: get('lim')}]
    case 'limUpp': return [{base: get('e'), over: get('lim')}]
    case 'acc': return [{base: get('e'), over: char('accPr/chr', '\u0302'), accent: 'acc'}]
    case 'bar': case 'groupChr': {
      const accent = node.localName, bar = accent === 'bar'
      const pos = val(node, accent + 'Pr/pos') ?? (bar ? 'top' : 'bot')
      const sign = bar ? '¯' : char('groupChrPr/chr', '⏟')
      return [{base: get('e'), [pos === 'top' ? 'over' : 'under']: sign, accent}]
    }
    case 'd': {
      const separator = char('dPr/sepChr', '|')
      const body = list('e').flatMap((n, i) => i ? [separator, ...read(n)] : read(n))
      return [{left: char('dPr/begChr', '('), right: char('dPr/endChr', ')'), body}]
    }
    case 'm': return [{matrix: list('mr').map(row => Array.from(row.children)
      .filter(n => n.localName === 'e').map(read))}]
    case 'eqArr': return [{matrix: list('e').map(n => [read(n)]), array: true}]
    default: return node.localName.endsWith('Pr') ? [] : Array.from(node.children).flatMap(read)
  }
}

// Linear notation remains the editable source of truth. Retain blank matrix
// slots and grouping, even when an operand contains another structure.
function mathText(parts) {
  if (typeof parts === 'string') return parts
  const script = (value, sign) => value ? sign + '(' + mathText(value) + ')' : ''
  return parts.map(p => {
    if (typeof p === 'string') return p
    if (p.numerator) return '(' + mathText(p.numerator) + ')/(' + mathText(p.denominator) + ')'
    if (p.radicand) return (p.degree ? 'root[' + mathText(p.degree) + ']' : '√') + '(' + mathText(p.radicand) + ')'
    if (p.matrix) {
      const text = p.matrix.map(row => row.map(mathText).join(', ')).join('; ')
      return p.array ? text : '[' + text + ']'
    }
    if (p.left != null) return p.left + mathText(p.body) + p.right
    const scripts = script(p.sub, '_') + script(p.sup, '^')
    if (p.op != null) return p.op + scripts + mathText(p.body)
    const base = mathText(p.base)
    if (p.accent === 'bar') return (p.over ? 'overline(' : 'underline(') + base + ')'
    if (p.accent === 'acc') return base + p.over
    return p.pre ? scripts + base : base + scripts + script(p.under, '_') + script(p.over, '^')
  }).join('')
}

function linear(node, depth = 0, equations) {
  if (!node) return ''
  if (depth > 80) throw tooLarge()
  if (node.lipiInline) return node.lipiInline
  const join = () => Array.from(node.children, n => linear(n, depth + 1, equations)).join('')
  switch (node.localName) {
    case 'del': case 'moveFrom': case 'instrText': case 'Fallback':
    case 'pPr': case 'rPr': case 'tblPr': case 'tcPr': return ''
    case 't': return node.textContent
    case 'tab': return ' '
    case 'br': case 'cr': return '\n'
    case 'noBreakHyphen': return '‑'
    case 'r': {
      const text = join()
      const align = val(node, 'rPr/vertAlign')
      return text.trim() && ['superscript','subscript'].includes(align)
        ? (align === 'superscript' ? '^(' : '_(') + text + ')' : text
    }
    case 'oMath': {
      const parts = mathParts(node, depth)
      equations?.push(parts)
      // NUL cannot occur in XML 1.0. Mark the exact math boundaries before
      // normalizing whitespace, even when the same token occurs in prose.
      return equations ? '\0' + mathText(parts) + '\0' : mathText(parts)
    }
    case 'drawing': case 'pict': return [
      ...descendants(node, 'blip'), ...descendants(node, 'imagedata')
    ].map(pic=>pic.lipiInline || '').join('') + descendants(node, 'txbxContent').map(c => linear(c, depth+1)).join(' ')
    case 'p': return join() + ' '
    default: return join()
  }
}

function readText(node) {
  const equations = []
  const raw = linear(node, 0, equations)
  const text = clean(raw)
  if (!equations.length) return {text, lines: raw.includes('\n') ? raw.split('\n').map(clean).filter(Boolean) : undefined}
  const inlineMath = []
  let cursor = 0
  for (const [i, value] of raw.split('\0').entries()) {
    const expression = clean(value)
    if (!expression) continue
    const start = text.indexOf(expression, cursor)
    if (start < 0) return {text}
    if (i % 2) inlineMath.push({start, expression, parts: equations[(i - 1) / 2]})
    cursor = start + expression.length
  }
  return {text, inlineMath}
}

// Word permits a content control around a row or a cell. Do not descend
// into nested tables looking for more cells in the outer table.
function* members(parent, name, depth = 0) {
  if (depth > 80) throw tooLarge()
  for (const n of parent.children) {
    if (n.localName === name) yield n
    else if (['sdt','sdtContent','customXml','ins','moveTo'].includes(n.localName))
      yield* members(n, name, depth + 1)
  }
}

function readGrid(tbl) {
  const length = (raw, min) => {
    const size = Number(raw ?? min)
    if (!Number.isInteger(size) || size < min || size > 256) throw tooLarge()
    return size
  }
  const merge = (props, name) => {
    const node = child(props, name)
    return node && (attr(node, 'val') || 'continue')
  }
  const cells = [], anchors = []
  function append(target, {text, inlineMath = []}) {
    if (!text) return
    if (target.text) target.text += ' '
    for (const span of inlineMath)
      target.inlineMath.push({...span, start: span.start + target.text.length})
    target.text += text
  }
  let width = Array.from(child(tbl, 'tblGrid')?.children ?? []).filter(n => n.localName === 'gridCol').length
  let above = new Map()
  for (const tr of members(tbl, 'tr')) {
    const row = cells.length
    const values = Array(length(val(tr, 'trPr/gridBefore'), 0)).fill('')
    const entries = []
    let across
    for (const tc of members(tr, 'tc')) {
      const props = child(tc, 'tcPr')
      const col = values.length
      const span = length(val(props, 'gridSpan'), 1)
      if ((row + 1) * (col + span) > 40_000) throw tooLarge()
      values.push(...Array(span).fill(''))
      const horizontal = merge(props, 'hMerge')
      // Older documents represent a horizontal merge using separate cells.
      if (horizontal === 'continue' && across) across.anchor.colSpan += span
      else {
        across = {anchor: {row, col, rowSpan: 1, colSpan: span},
          vertical: merge(props, 'vMerge'), text: '', inlineMath: []}
        entries.push(across)
      }
      append(across, readText(tc))
      if (!horizontal) across = null
    }
    values.push(...Array(length(val(tr, 'trPr/gridAfter'), 0)).fill(''))
    width = Math.max(width, values.length)
    if ((row + 1) * width > 40_000 || row >= 40_000) throw tooLarge()
    cells.push(values)
    const active = new Map()
    for (const entry of entries) {
      const {col, colSpan} = entry.anchor
      const previous = above.get(col)
      if (entry.vertical === 'continue' && previous?.anchor.colSpan === colSpan) {
        previous.anchor.rowSpan++
        active.set(col, previous)
        // A few producers leave additional text in continuation cells.
        append(previous, entry)
      } else {
        anchors.push(entry)
        if (entry.vertical) active.set(col, entry)
      }
    }
    above = active
  }
  for (const row of cells) while (row.length < width) row.push('')
  const merges = [], inlineMath = []
  for (const {anchor, text, inlineMath: spans} of anchors) {
    const {row, col, rowSpan, colSpan} = anchor
    cells[row][col] = text
    if (rowSpan > 1 || colSpan > 1) merges.push(anchor)
    for (const span of spans) inlineMath.push({...span, row, col})
  }
  return {cells, width, merges, inlineMath}
}

async function readPicture(blob) {
  if (!blob) throw new InputError('A picture is missing. Embed linked pictures in the document before uploading.')
  const source = new Uint8Array(await blob.slice(0, 32).arrayBuffer())
  if (source[0] === 0x89 && source[1] === 0x50) {
    const png = new DataView(source.buffer)
    if (png.getUint32(16) * png.getUint32(20) > 32_000_000) throw tooLarge()
  }
  let image = await createImageBitmap(blob).catch(() => null)
  if (!image && source.length >= 4) {
    const {decodeLegacy} = await import('./legacy-pictures.js')
    const png = await decodeLegacy(blob,source).catch(() => null)
    if (png) image = await createImageBitmap(png)
  }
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
  let nextToken = 0xe000
  const used = new Set(body.textContent.match(/[\ue000-\uf8ff]/g) || [])
  let imageBytes = 0
  async function pictures(container) {
    const inlinePictures = []
    const figures = []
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
      const picture = images.get(id)
      const shape = pic.parentElement
      const style = shape?.getAttribute('style') || ''
      let anchor = shape
      while (anchor && anchor !== container && !['anchor','inline'].includes(anchor.localName))
        anchor = anchor.parentElement
      const extent = child(anchor, 'extent')
      const ptWidth = Number(/(?:^|;)\s*width:\s*([\d.]+)pt/i.exec(style)?.[1]) || Number(attr(extent,'cx'))/12700
      const ptHeight = Number(/(?:^|;)\s*height:\s*([\d.]+)pt/i.exec(style)?.[1]) || Number(attr(extent,'cy'))/12700
      // Some Word producers store small mathematical symbols as anchored
      // DrawingML metafiles. Keep the physical size at the anchor paragraph
      // so a single character cannot be enlarged into a full-column figure.
      const metafile = /\.(?:wmf|emf)$/i.test(attr(rel,'Target'))
      const small = metafile && ptHeight <= 52 || shape?.parentElement?.localName === 'object' && ptHeight <= 160
      const preview = small && ptWidth>0 && ptHeight>0 && ptWidth<2000
      if (preview && (container.localName === 'p' || container.localName === 'tbl' && ptWidth<=100)) {
        while (used.has(String.fromCharCode(nextToken))) nextToken++
        if (nextToken > 0xf8ff) throw tooLarge()
        const token = String.fromCharCode(nextToken++)
        pic.lipiInline = token
        const scale = Math.min(1,232/ptWidth)
        inlinePictures.push({...picture,token,ptWidth:ptWidth*scale,ptHeight:ptHeight*scale})
      } else figures.push({...picture,...(preview ? {ptWidth} : {})})
    }
    if (descendants(container, 'chart').length)
      throw new InputError('This document contains an editable chart. Convert the chart to an image or upload a PDF.')
    return {inlinePictures,figures}
  }

  function paragraph(p) {
    let {text, inlineMath, lines} = readText(p)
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
    if (marker && !text.startsWith(marker + ' ')) {
      text = marker + ' ' + text
      for (const span of inlineMath ?? []) span.start += marker.length + 1
    }
    const size = Number(val(child(p, 'r'), 'rPr/sz') || property('rPr/sz')) / 2
    const firstBold = enabled(child(child(child(p, 'r'), 'rPr'), 'b'))
    const level = Number(property('pPr/outlineLvl') ?? Number(/^heading\s*(\d+)/i.exec(name)?.[1]) - 1)
    const expression = text.replace(equationTag, '')
    let role, math
    if (inlineMath?.length) {
      const parts = inlineMath.flatMap(s => s.parts)
      // Word may put the number in an ordinary run after the math, or in
      // several math runs. Only discard a matching number from the latter.
      let i = parts.length
      while (i && typeof parts[i - 1] === 'string') i--
      if (i < parts.length) {
        const tail = parts.splice(i).join('').replace(equationTag, '')
        if (tail) parts.push(tail)
      }
      if (expression && clean(mathText(parts)) === expression) math = {expression, parts}
      else if (expression && (/^equation/i.test(name) || descendants(p, 'oMathPara').length ||
               expression !== text && /[=≤≥≈]/.test(expression) && !/\p{L}{3,}\s+\p{L}{3,}/u.test(expression)))
        math = {expression, parts: inlineParts(expression, inlineMath).flat()}
    }
    if (/^(?:(?:paper|document|article)\s*)?title$/i.test(name)) role = 'title'
    else if (/^author(?:s| names?)?$/i.test(name)) role = 'author'
    else if (/^affiliation/i.test(name)) role = 'affiliation'
    else if (/^equation/i.test(name) || descendants(p, 'oMathPara').length || math) role = 'equation'
    return {text, role, ...(lines?.length>1 ? {lines} : {}), ...(math ? {math} : inlineMath?.length ? {inlineMath} : {}),
      size, bold: firstBold || enabled(child(child(styles.get(styleId), 'rPr'), 'b')),
      center: property('pPr/jc') === 'center', list: !!marker,
      level: level >= 0 && level < 9 ? level : undefined,
      caption: /^(?:figure |table )?caption\b/i.test(name),
      reference: /^(?:bibliography|reference)\b/i.test(name),
      abstract: /^abstract\b/i.test(name)}
  }

  function table(tbl, cellPictures) {
    const {cells, width, merges, inlineMath} = readGrid(tbl)
    // A common Word layout places an equation in the middle of a borderless
    // table and its number at the right. Require this pattern on every row.
    if (width <= 3 && inlineMath.length && !merges.length && !cellPictures.length) {
      const equations = tableGrid({cells, inlineMath}).map(row => {
        const [formula, tag, extra] = row.filter(c => c.text)
        if (!formula?.inlineMath || !tag || extra || equationTag.exec(' ' + tag.text)?.index !== 0) return
        return {role: 'equation', text: formula.text + ' ' + tag.text,
          math: {expression: formula.text, parts: inlineParts(formula.text, formula.inlineMath).flat()}}
      })
      if (equations.every(Boolean)) {
        blocks.push(...equations)
        return
      }
    }
    // Publishers sometimes use a borderless grid for the abstract and history.
    // Unwrap only when a labelled column contains actual prose in the next row.
    const summary = cells[0]?.findIndex(s => /^abstract[:.]?$/i.test(s))
    if (!cellPictures.length && blocks.length < 16 && width <= 4 && summary >= 0 && cells[1]?.[summary]?.length > 120) {
      blocks.push({role:'abstract', text:cells[0][summary] + ' ' + cells[1][summary]})
      cells.forEach((row,i) => row.forEach((text,j) => {
        if (text && (j !== summary || i > 1)) blocks.push({text})
      }))
    } else if (cells.length && width) blocks.push({role: 'table', text: '', cells,
      ...(cellPictures.length ? {cellPictures} : {}),
      ...(merges.length ? {merges} : {}), ...(inlineMath.length ? {inlineMath} : {})})
  }

  // Some publishers wrap front matter in a group of borderless tables.
  // Require the combination of a publication banner, a prominent title and
  // a labelled abstract. Never flatten a data grid just because it comes first.
  function unwrapFront() {
    const tables = []
    for (const n of body.children) {
      if (n.localName === 'p' && !clean(linear(n)) && !descendants(n,'drawing').length) continue
      if (n.localName !== 'tbl' || tables.length === 5) break
      const paragraphs = descendants(n,'p')
      if (paragraphs.length > 85 || descendants(n,'tr').length > 12) break
      const text = paragraphs.map(p => clean(linear(p))).filter(Boolean)
      if (text.some(s => /^(?:table\s+[ivxlcdm\d]+\b|fig(?:ure)?\.?\s*\d)/i.test(s)) ||
          text.filter(s => /^[-+−]?\d+(?:[.,]\d+)?%?$/.test(s)).length > 3) break
      tables.push({n,paragraphs,text})
    }
    const lines = tables.flatMap(t => t.text)
    if (!lines.some(s => /^(?:article (?:info|history)|issn|(?:vol(?:ume)?\.?)\s*\d+.*(?:issue|no\.?)|open access|publisher$)/i.test(s))) return
    const abstract = lines.findIndex(s => /^abstract\b/i.test(s))
    if (abstract < 1 || !lines.slice(abstract,abstract+2).some(s => s.length > 100)) return
    const paras = tables.flatMap(t => t.paragraphs).filter(p => clean(linear(p)))
    const title = paras.slice(0,abstract).map((p,i) => ({i,size:Number(val(child(p,'r'),'rPr/sz')) || 0}))
      .filter(({i,size}) => size >= 24 && lines[i].length >= 20 &&
        !/https?:|journal\b|publication|article information|publisher\b/i.test(lines[i]))
      .sort((a,b) => b.size-a.size || b.i-a.i)[0]?.i
    if (title == null || title >= abstract - 1) return
    const meta = /^(?:(?:received|published|accepted|revised|submitted|edited)\s*[:.]|article (?:information|history)|check (?:for updates|scholar)|[│|]+$|open access$|issn\b)/i
    let end = 0
    for (const t of tables) {
      end += t.text.length
      if (end > abstract) break
    }
    for (let i=title; i<end; i++) {
      if (meta.test(lines[i])) continue
      const row = paragraph(paras[i])
      if (!row) continue
      if (i === title) row.role = 'title'
      else if (i === title+1 && i<abstract) row.role = 'author'
      else if (i === abstract) row.role = 'abstract'
      else if (i === abstract+1 && lines[abstract].length < 20) row.role = 'abstract'
      blocks.push(row)
    }
    let seen = 0
    const skip = new Set()
    for (const t of tables) {
      skip.add(t.n)
      seen += t.text.length
      if (seen >= end) break
    }
    return skip
  }
  const nodes = descendants(body, 'p').length
  if (nodes > 20_000) throw tooLarge()
  const frontTables = unwrapFront()
  let count = 0
  async function walk(parent, depth = 0) {
    if (depth > 80) throw tooLarge()
    for (const n of parent.children) {
      if (frontTables?.has(n)) continue
      if (['del','moveFrom','Fallback','sectPr'].includes(n.localName)) continue
      if (n.localName === 'tbl') {
        const {inlinePictures,figures} = await pictures(n)
        table(n,inlinePictures)
        blocks.push(...figures)
      } else if (n.localName === 'p') {
        const {inlinePictures,figures} = await pictures(n)
        const row = paragraph(n)
        if (row && inlinePictures.length) {
          row.inlinePictures = inlinePictures
          row.role = row.caption || roleOf(row.text) === 'caption' ? 'caption' : 'paragraph'
          row.bold = false
        }
        // Shift+Enter sometimes separates the entire front matter or even
        // the whole draft. Leave simple wrapped prose and styled runs alone.
        if (row?.lines && !row.inlinePictures && !row.list && !row.caption && !row.reference &&
            (!row.role || row.role==='title') && row.lines.some((text,i) =>
              ['heading','abstract','keywords','caption','equation'].includes(roleOf(text)) ||
              blocks.length<12 && authorBoundary(text,row.lines[i+1]))) {
          for (const [i,text] of row.lines.entries())
            blocks.push(i===0 ? {...row,text,lines:undefined} : {text,size:row.size})
        } else if (row) blocks.push(row)
        blocks.push(...figures)
      } else {
        await walk(n, depth+1)
        continue
      }
      if (++count % 60 === 0) {
        progress(Math.min(92, 10 + Math.round(82 * count / Math.max(nodes, 1))), 'Reading paragraphs and figures')
        await new Promise(resolve => setTimeout(resolve, 0))
      }
    }
  }
  await walk(body)
  return blocks
}
