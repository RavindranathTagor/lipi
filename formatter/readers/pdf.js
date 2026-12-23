import {GlobalWorkerOptions, getDocument, OPS, Util} from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {authorBoundary, InputError, roleOf} from './structure.js'
import {attachAuthorMarkers, joinGlyphRow} from './pdf-glyphs.js'
import {removeFurniture} from './pdf-furniture.js'
import {filterPublicationMargins, publicationSidebar, recordMasthead} from './sidebar.js'
import {tableRegions} from './pdf-tables.js'
import {displayRegions, separateDisplays} from './pdf-displays.js'

GlobalWorkerOptions.workerSrc = worker
const tooLarge = () => new InputError('This PDF is too large to process safely. Try a shorter copy.')
const scanned = () => new InputError('This PDF has image-only pages. Upload a DOCX or a PDF with selectable text.')
const lineOrder = (a,b) => a.y - b.y || a.x - b.x
const sized = line => line.right - line.x
const end = /[.?!:;]["'’”)\]]*$/
const ref = /^(?:\[\d+\]|\(?\d+[.)])\s+/
const list = /^(?:[•●▪◦]|\([a-z]\)|[-–])\s+/
const textSize = lines => {
  const samples = new Map()
  for (const line of lines) {
    if (!line.text) continue
    const size = Math.round(line.size * 2) / 2
    samples.set(size, (samples.get(size) || 0) + line.text.length)
  }
  return Array.from(samples).sort((a,b) => b[1] - a[1])[0]?.[0] || 10
}

// Group glyph runs by baseline. A wide horizontal gap remains a break until
// reading order and tables are resolved, even when two columns share a baseline.
function glyphLines(content, viewport) {
  if (content.items.length > 48_000) throw tooLarge()
  const runs = []
  for (const item of content.items) {
    if (!item.str?.trim()) continue
    const [, , c, d, x, y] = Util.transform(viewport.transform, item.transform)
    const size = Math.hypot(c, d)
    if (!(size > 0) || x > viewport.width + 2 || y < 0 || y > viewport.height + 2) continue
    const font = content.styles[item.fontName]?.fontFamily || ''
    const vertical = Math.abs(c) > Math.abs(d)
    runs.push({x, y, right:x + (vertical ? size : item.width), size, raw:item.str, vertical,
      fontId:item.fontName, bold:/bold|black/i.test(font)})
  }
  const textRuns = publicationSidebar(runs, viewport.width, viewport.height).sort(lineOrder)
  const rows = []
  for (const run of textRuns) {
    const last = rows.at(-1)
    // An exponent touches its base horizontally. A differently sized heading
    // in the opposite column can otherwise swallow two nearby lines.
    const size = Math.max(last?.size || 0,run.size)
    const script = last && Math.min(last.size,run.size) < size * .8 &&
      run.y - last.y > size * .26 && last.items.length < 500 &&
      last.items.some(i=>i.right >= run.x - size * .45 && i.x <= run.right + size * .45)
    if (!last || run.y - last.y > Math.max(1.4,size * (script ? .49 : .26))) {
      rows.push({y:run.y,size:run.size,items:[run]})
    } else {
      last.items.push(run)
      if (run.size > last.size) { last.y = run.y; last.size = run.size }
    }
  }
  return rows.flatMap(row=>joinGlyphRow(row.items))
}

function gutter(lines,width) {
  // Count sustained body passages on both sides, penalizing interrupted text.
  const wide = lines.filter(l => sized(l) > width * .19 && l.text.length > 16)
  let best = 0, cut = null
  for (let i = 36; i <= 64; i++) {
    const x = width * i / 100
    let left = 0, right = 0, cross = 0
    for (const line of wide) {
      if (line.right < x - 1) left++
      else if (line.x > x + 1) right++
      else cross++
    }
    const balance = Math.min(left, right)
    const score = balance - cross * .2 - Math.abs(50 - i) * .05
    if (score > best && balance >= 3) { best = score; cut = x }
  }
  return cut
}

function bounds(matrix, box, viewport) {
  const [a,b,r,d] = Util.getAxialAlignedBoundingBox(box, matrix)
  return {x: Math.max(0,a), top:Math.max(0,b),
    right:Math.min(viewport.width,r), bottom:Math.min(viewport.height,d)}
}

function cluster(rects, padding) {
  const groups = []
  for (const rect of rects.sort((a,b) => a.top-b.top)) {
    const item = {...rect, count:1}
    for (let i=groups.length-1; i>=0; i--) {
      const g = groups[i]
      if (g.bottom + padding < item.top || g.right + padding < item.x || item.right + padding < g.x) continue
      item.x = Math.min(item.x,g.x)
      item.top = Math.min(item.top,g.top)
      item.right = Math.max(item.right,g.right)
      item.bottom = Math.max(item.bottom,g.bottom)
      item.count += g.count
      groups.splice(i,1)
    }
    groups.push(item)
  }
  return groups
}

// Read placement from the graphics state, then crop from a local page render.
// This handles clipping, rotation and raster panels without trusting image URLs.
function drawings(ops, viewport, lines) {
  const images = [], vectors = [], stack = []
  let matrix = viewport.transform
  if (ops.fnArray.length > 400_000) throw tooLarge()
  for (let i=0; i<ops.fnArray.length; i++) {
    const args = ops.argsArray[i]
    switch (ops.fnArray[i]) {
      case OPS.save: stack.push(matrix); break
      case OPS.paintFormXObjectBegin:
        stack.push(matrix)
        if (args[0]) matrix = Util.transform(matrix,args[0])
        break
      case OPS.restore: case OPS.paintFormXObjectEnd:
        matrix = stack.pop() || viewport.transform
        break
      case OPS.transform: matrix = Util.transform(matrix,args); break
      case OPS.paintImageXObject: case OPS.paintInlineImageXObject: case OPS.paintImageMaskXObject: {
        const rect = bounds(matrix,[0,0,1,1],viewport)
        if (sized(rect) > 15 && rect.bottom - rect.top > 12) images.push(rect)
        if (images.length > 1500) throw tooLarge()
        break
      }
      case OPS.constructPath:
        if (args[2] && vectors.length < 4000) {
          const rect = bounds(matrix,args[2],viewport)
          if (sized(rect) >= 0 && rect.bottom >= rect.top) vectors.push(rect)
        }
        break
    }
  }
  const captions = lines.filter(l => /^fig(?:ure)?\.?\s*\d/i.test(l.text) && roleOf(l.text)==='caption')
  // Dense diagrams may be assembled from hundreds of disconnected paths and
  // rotated axis labels. Capture the drawing above an isolated bottom caption.
  if (captions.length === 1 && vectors.length > 100 && lines.filter(l => l.vertical).length > 12) {
    const bottom = captions[0].y - captions[0].size * 1.1
    const above = lines.filter(l => l.y < bottom)
    if (bottom > viewport.height * .28 && !above.some(l => !l.vertical && l.text.length > 75)) {
      const xs = vectors.filter(v=>v.top < bottom)
      const x = Math.max(0,Math.min(...xs.map(v=>v.x), ...above.map(l=>l.x))-3)
      const right = Math.min(viewport.width,Math.max(...xs.map(v=>v.right), ...above.map(l=>l.right))+3)
      const top = Math.max(0,Math.min(...xs.map(v=>v.top), ...above.map(l=>l.y-l.size))-2)
      if (right > x+80 && bottom > top+60) return {figures:[{x,right,top,bottom}],vectors}
    }
  }
  const plots = !captions.length ? [] : cluster(vectors,4).filter(r => r.count >= 4 &&
    sized(r) > 60 && r.bottom-r.top > 36 && captions.some(c =>
      c.y > r.bottom && c.y - r.bottom < 60 && c.x < r.right && c.right > r.x))
  const figures = cluster([...images, ...plots], 3).filter(r =>
    r.top < viewport.height * .92 && r.bottom > viewport.height * .08 &&
    sized(r) * (r.bottom-r.top) < viewport.width * viewport.height * .72)
  return {figures,vectors}
}

async function addObjects(page, lines, viewport, {figures,vectors}, budget) {
  const size = textSize(lines), cut = gutter(lines,viewport.width)
  const tables = tableRegions(lines,vectors,viewport,size,cut)
  const consumed = new Set(tables.flatMap(r=>r.members))
  // Join a wrapped caption before column detection can split its short
  // last line or detach the superscripts of an inline expression.
  for (const table of tables) {
    const c = table.captionAbove
    if (!c) continue
    const tail = lines.filter(l => !consumed.has(l) && l.y>c.y+.25*c.size &&
      l.y<table.top && l.x>=Math.min(c.x,table.x)-size && l.right<=Math.max(c.right,table.right)+size)
    if (tail.length && tail.every(l=>!l.vertical && l.size<=c.size*1.12 &&
        ['paragraph','equation'].includes(roleOf(l.text)))) {
      c.text += ' ' + tail.sort(lineOrder).map(l=>l.text).join(' ')
      for (const l of tail) consumed.add(l)
    }
    table.captionAbove = true
  }
  const remaining = lines.filter(l => !consumed.has(l) && !figures.some(r =>
    l.x >= r.x - 1 && l.right <= r.right + 1 && l.y > r.top && l.y <= r.bottom))
  const displays = displayRegions(remaining,viewport,size,cut)
  for (const d of displays) for (const l of d.members) consumed.add(l)
  const result = remaining.filter(l=>!consumed.has(l))
  for (const {members,...table} of tables) {
    if (table.cells) result.push({...table,text:'',y:table.top,size:0})
  }
  const regions = [...figures,...tables.filter(t=>!t.cells),...displays]
  if (!regions.length) return result.sort(lineOrder)
  const scale = regions.length===figures.length ?
    Math.min(2.5,2400/Math.max(viewport.width,viewport.height)) :
    Math.min(4,3200/Math.max(viewport.width,viewport.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width * scale)
  canvas.height = Math.ceil(viewport.height * scale)
  const crop = document.createElement('canvas')
  try {
    const context = canvas.getContext('2d',{willReadFrequently:displays.some(d=>d.splits.length)})
    await page.render({canvasContext:context, viewport:page.getViewport({scale})}).promise
    const rects = regions.flatMap(r=>r.splits ? separateDisplays(context,r,scale) : r)
    for (const {members,...r} of rects) {
      const x = Math.floor(r.x*scale), y = Math.round(r.top*scale)
      const w = Math.ceil(r.right*scale)-x, h = Math.round(r.bottom*scale)-y
      const ratio = Math.min(1,(members ? 1600 : 2400)/Math.max(w,h))
      crop.width = Math.max(1,Math.round(w*ratio))
      crop.height = Math.max(1,Math.round(h*ratio))
      const output = crop.getContext('2d')
      output.imageSmoothingQuality = 'high'
      output.drawImage(canvas,x,y,w,h,0,0,crop.width,crop.height)
      const src = crop.toDataURL('image/png')
      budget.images += src.length
      if (budget.images > 48_000_000) throw tooLarge()
      const sourceLines = members?.map(({text,x,y,right,size,vertical,emphasis})=>
        ({text,x,y,right,size,vertical,emphasis}))
      result.push({...r, src, role:r.role || 'figure', text:'', width:crop.width, height:crop.height,
        y:r.top, size:0, ...(sourceLines ? {sourceLines} : {})})
      recordMasthead(result.at(-1), viewport, crop)
    }
    return result.sort(lineOrder)
  } finally {
    crop.width = crop.height = 0
    canvas.width = canvas.height = 0
  }
}

function groupedRows(items) {
  const rows = []
  for (const line of items) {
    const last = rows.at(-1)
    if (!last || !line.text || !last[0].text || Math.abs(line.y - last[0].y) > .28 * line.size)
      rows.push([line])
    else last.push(line)
  }
  return rows.map(row => row.sort((a,b) => a.x - b.x))
}

function aligned(a,b) {
  if (a.length !== b.length || b[0].y - a[0].y > 2.5 * a[0].size) return false
  return a.every((v,i) => Math.min(Math.abs(v.x - b[i].x), Math.abs(v.right - b[i].right),
    Math.abs((v.x + v.right - b[i].x - b[i].right) / 2)) < 6)
}

function rowContent(lines, front) {
  const rows = groupedRows(lines)
  if (front) attachAuthorMarkers(rows)
  const out = []
  for (let i=0; i<rows.length; i++) {
    const row = rows[i]
    if (row.length === 1) { out.push(row[0]); continue }
    const tableNearby = rows.slice(Math.max(0,i-3),i).some(r => /^table\s+/i.test(r[0].text))
    let j = i+1
    if (row.length >= 3 || tableNearby) while (j < rows.length && aligned(rows[j-1], rows[j])) j++
    if (j - i >= 3 || tableNearby && j-i >= 2) {
      const group = rows.slice(i,j)
      out.push({...row[0], role:'table', text:'', cells:group.map(r=>r.map(cell=>cell.text))})
      i = j-1
    } else {
      out.push({...row[0], right:row.at(-1).right, text:row.map(s=>s.text).join(' ')})
    }
  }
  return out
}

function columnBands(lines, cut, firstPage, size) {
  if (!cut) return [lines]
  let left=[],right=[],wide=[]
  const out=[]
  // Keep the introductory title and author rows together above a two-column
  // body, even when the final title line happens to end inside one column.
  const body = firstPage && lines.find(l => l.text && (
    ['abstract','heading'].includes(roleOf(l.text)) ||
    l.size < 1.18 * size && l.text.length > 31 && l.x >= cut && l.y > 120))
  for (const line of lines) {
    if (body && line.y < body.y - 1.6 * size || line.x < cut - 1 && line.right > cut + 1) {
      if (left.length || right.length) out.push(left,right)
      left=[]; right=[]
      wide.push(line)
    } else {
      if (wide.length) { out.push(wide); wide=[] }
      if (line.right <= cut+1) left.push(line)
      else right.push(line)
    }
  }
  return [...out,left,right,wide].filter(group=>group.length)
}

function paragraphs(lines, page, size) {
  const contents = rowContent(lines, page===1)
  const blocks = []
  const right = Math.max(...contents.map(s=>s.right))
  const left = Math.min(...contents.map(s=>s.x))
  let prev
  let front = page===1, afterAuthor = false
  for (const [index,line] of contents.entries()) {
    const block = blocks.at(-1)
    const role = roleOf(line.text,line)
    const step = prev && line.y - prev.y
    const indent = prev && line.x - prev.x
    line.page = page
    line.center = Math.abs(line.x + line.right - left - right) < line.size * 2
    const titleLine = page === 1 && line.size > size * 1.3 && line.y < 240
    if (index>12 || ['heading','abstract','keywords'].includes(role)) front = false
    const author = front && index>0 && authorBoundary(line.text,contents[index+1]?.text)
    const join = !author && !afterAuthor && block && line.text && block.text && step > .45*line.size && step <= 1.65*line.size &&
      Math.abs(line.size - prev.size) < line.size * .16 &&
      !list.test(line.text) && !ref.test(line.text) &&
      (role === 'paragraph' || titleLine) &&
      (titleLine || ['paragraph','abstract','keywords','caption','reference'].includes(roleOf(block.text, block))) &&
      (titleLine || !end.test(prev.text) || prev.right > right - .7*line.size && indent < .65*line.size) &&
      (titleLine || prev.right > right - 3*line.size || !/[.?!:;]$/.test(prev.text) && line.x >= prev.x && !line.center) &&
      (!line.center || !prev.center || sized(prev) >= .83*(right-left) || titleLine) &&
      (titleLine || page !== 1 || line.y > 250 || !line.center && !prev.center || line.size <= size * 1.05)
    if (join) {
      block.text += (prev.text.endsWith('-') && /^\p{Ll}/u.test(line.text) ? '' : ' ') + line.text
    } else blocks.push({...line})
    afterAuthor = author
    prev = line
  }
  return blocks
}

export async function extract(bytes, progress) {
  const loading = getDocument({data:bytes, isEvalSupported:false, enableXfa:false,
    useSystemFonts:true, maxImageSize:32_000_000, verbosity:0})
  const rawPages = [], budget={images:0}
  let chars = 0
  try {
    const pdf = await loading.promise
    if (pdf.numPages > 120) throw new InputError('Choose a PDF of up to 120 pages.')
    for (let i=1; i<=pdf.numPages; i++) {
      progress(5 + Math.round(85*(i-1)/pdf.numPages), 'Reading page ' + i + ' of ' + pdf.numPages)
      const page = await pdf.getPage(i)
      const viewport = page.getViewport({scale:1})
      try {
        const content = await page.getTextContent()
        const lines = glyphLines(content, viewport)
        if (lines.length > 3200) throw tooLarge()
        chars += lines.reduce((total,l) => total + l.text.length, 0)
        if (chars > 1_200_000) throw tooLarge()
        const ops = await page.getOperatorList()
        // Only the loaded PDF fonts carry the real weights. Avoid using
        // these as section-heading evidence outside of table cells.
        for (const line of lines) {
          const font = line.fontId && page.commonObjs.has(line.fontId) && page.commonObjs.get(line.fontId)
          line.emphasis = line.bold || /bold|black|NimbusRomNo9L-Medi/i.test(font?.name || '')
          delete line.fontId
        }
        if (!lines.length && ops.fnArray.some(op => [OPS.paintImageXObject, OPS.paintInlineImageXObject].includes(op))) throw scanned()
        const items = await addObjects(page,lines,viewport,drawings(ops,viewport,lines),budget)
        rawPages.push({items, width:viewport.width, height:viewport.height, page:i})
      } finally { page.cleanup() }
    }
  } finally { await loading.destroy() }
  const pages = removeFurniture(filterPublicationMargins(rawPages))
  const size = textSize(pages.flatMap(p=>p.items))
  const blocks = []
  for (const {items:lines,width,page} of pages) {
    const cut = gutter(lines,width)
    for (const band of columnBands(lines,cut,page === 1,size)) blocks.push(...paragraphs(band,page,size))
  }
  return blocks
}
