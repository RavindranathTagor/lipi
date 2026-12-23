// Identify small editorial panels before their text gets joined to a body
// line on the same baseline. Never discard an entire geometric region.
const field = /^(doi|(?:academic |handling )?editor|reviewers?|submitted|received|revised|accepted|published|licen[cs]e)\s*(?::|$)/i
const resource = /^(?:software|[•●▪]\s*(?:review|repository|archive|@[\w.-]+))$/i
const rights = /^(?:authors?\b.*\bcopyright|and release\b.*\bunder\b|creative commons\b|international licen[cs]e\b|cc by\b)/i

export function publicationSidebar(runs, width, height) {
  if (!runs.some(run => field.test(run.raw.trim()))) return runs
  const body = runs.filter(r => !r.vertical && r.right-r.x >= width*.45 && r.raw.length > 30)
  if (body.length < 4) return runs
  const removed = new Set()
  for (const left of [true,false]) {
    const edge = r => left ? r.x : width-r.right
    const far = r => left ? r.right : width-r.x
    const wide = body.filter(r => edge(r) >= width*.2 && edge(r) <= width*.4)
    if (wide.length < 4) continue
    const middle = wide.sort((a,b) => edge(a)-edge(b))[Math.floor(wide.length/2)]
    const boundary = edge(middle) - middle.size*.5
    const narrow = runs.filter(r => !r.vertical && r.size < middle.size &&
      far(r) <= boundary && r.y > height*.07 && r.y < height*.91)
    narrow.sort((a,b) => a.y-b.y || a.x-b.x)
    const rows = []
    for (const run of narrow) {
      if (!rows.length || run.y - rows.at(-1).y > 1) rows.push({y:run.y, parts:[]})
      rows.at(-1).parts.push(run)
    }
    const anchors = []
    for (const row of rows) {
      row.text = row.parts.sort((a,b) => a.x-b.x).map(r => r.raw.trim()).join(' ')
      row.field = row.text.match(field)?.[1]?.toLowerCase()
      if (row.field) anchors.push(row)
    }
    const fields = new Set(anchors.map(r => r.field))
    if (fields.size < 3 ||
        !anchors.some(r => /^(?:submitted|received|accepted|published)$/.test(r.field))) continue
    const first = anchors[0].y, last = anchors.at(-1).y
    // A figure can occupy the column beside the panel. In that case require
    // stronger editorial evidence and the same aligned column above and below.
    const aligned = wide.filter(r => edge(r) >= boundary)
    const overlaps = aligned.filter(r => r.y >= first && r.y <= last).length >= 3
    if (!overlaps && !(fields.size >= 5 && aligned.some(r=>r.y<first) && aligned.some(r=>r.y>last))) continue
    const license = anchors.find(r => /^licen[cs]e$/.test(r.field))
    for (const row of rows) {
      if (row.y < first || row.y > last + 6*middle.size) continue
      if (row.field || resource.test(row.text) || license && row.y > license.y && rights.test(row.text)) {
        for (const run of row.parts) removed.add(run)
      }
    }
  }
  return removed.size ? runs.filter(r => !removed.has(r)) : runs
}

// The same masthead can be rasterized at a different scale on pages with
// equations. Retain a tiny sample, never the canvas or a second full crop.
const samples = new WeakMap()
const corner = (item, {width,height}) => item.role === 'figure' && item.src &&
  item.top < height*.05 && item.bottom < height*.12 && item.right-item.x < width*.33 &&
  (item.x < width*.08 || item.right > width*.92)

export function recordMasthead(item, viewport, crop) {
  if (!corner(item,viewport)) return
  // Average bins explicitly. Canvas interpolation can alias thin lettering
  // badly when shrinking a high-resolution page in one step.
  const {width,height} = crop
  const pixels = crop.getContext('2d').getImageData(0,0,width,height).data
  const sample = new Float32Array(16*12*3)
  const count = new Uint32Array(16*12)
  for (let y=0; y<height; y++) {
    const row = Math.floor(y*12/height)*16
    for (let x=0; x<width; x++) {
      const bin = row + Math.floor(x*16/width)
      count[bin]++
      for (let c=0; c<3; c++) sample[bin*3+c] += pixels[(y*width+x)*4+c]
    }
  }
  for (let i=0; i<sample.length; i++) sample[i] /= count[Math.floor(i/3)] || 1
  samples.set(item,sample)
}

function sameGraphic(a,b) {
  if (a.src === b.src) return true
  // At the same resolution require an exact match. Two plots with a large
  // white background can have similar thumbnails and different data.
  if (a.width === b.width && a.height === b.height) return false
  const x = samples.get(a), y = samples.get(b)
  if (!x || !y) return false
  let difference = 0
  for (let i=0; i<x.length; i++) difference += Math.abs(x[i]-y[i])
  return difference < 5*x.length
}

export function filterPublicationMargins(pages) {
  const groups = new Map()
  for (const page of pages) {
    for (const item of page.items) {
      if (!corner(item,page)) continue
      if (page.items.some(l => l.y >= item.bottom && l.y-item.bottom < 40 &&
          Math.min(item.right,l.right)-Math.max(item.x,l.x) > (item.right-item.x)*.2 &&
          /^fig(?:ure)?\.?\s*\d/i.test(l.text))) continue
      const key = [item.x,item.top,item.right,item.bottom].map(Math.round).join(',')
      const matches = groups.get(key) || []
      groups.set(key,matches)
      let group = matches.find(g => sameGraphic(item,g.first))
      if (!group) matches.push(group = {first:item,pages:new Set(),items:[]})
      group.pages.add(page)
      group.items.push(item)
    }
  }
  const repeated = new Set()
  for (const matches of groups.values()) {
    for (const group of matches) {
      if (group.pages.size < Math.max(2,Math.ceil(pages.length/2))) continue
      for (const item of group.items) repeated.add(item)
    }
  }
  return pages.map(page => ({...page,items:page.items.filter(item => !repeated.has(item))}))
}
