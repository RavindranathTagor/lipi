const relation = /[=≠∈≈≤≥∝≡∼]/
const notation = /[=+×−±÷∫∑∏∇∂≤≥≈≡∈∝√∞∥‖∼⊤α-ωΑ-Ω]|[_^]\(/
const scripts = /[_^]\(|[\ue000-\uf8ff∑∫∏√�]/
const functions = /^(?:sin|cos|tan|cosh|sinh|tanh|log|exp|lim|min|max|arg|argmin|argmax|det|var|cov|sup|inf|mod|even|odd|otherwise)$/i
const connector = /^(?:if|or|so|by|we|in|as|to|of|is)\b[.,: ]*$/i

// Prose breaks displays even when it consists of just "where" or "and".
// Variables, named functions and case labels can share a mathematical line.
function prose(line) {
  const s = line.text
  if (line.vertical || connector.test(s)) return true
  // Letter spacing inside math fonts can look like a word boundary. A
  // relation and a radical or script with a trailing tag are stronger signals
  // than a short run of letters. For stacked operands allow indexed variables.
  if (relation.test(s) && scripts.test(s) && /\(\d{1,3}[a-z]?\)\s*$/i.test(s) &&
      !/\p{Ll}{4,}\s+\p{Ll}{3,}/u.test(s)) return false
  if (!/[a-z]{3}/.test(s) && /[A-Z]{2}/.test(s) && /[\d()_^]/.test(s)) return false
  // Eliminate function names, indexed identifiers and runs of math italic
  // variables before looking for words. Keep natural-language connectives.
  const words = s.replace(/\b[A-Z]{2,}\d*\b/g,' ')
    .replace(/(?:[_^]\(\p{Script=Greek}\)|\p{Script=Greek})[a-zA-Z]*/gu,' ')
    .replace(/[a-zA-Z]+(?=[_^]?[\[(])|\b[a-zA-Z]+(?=\s*=)|[a-zA-Z]+_[a-zA-Z]+|[_^]\([a-zA-Z]+\)/g,' ')
    .replace(/[a-z][A-Z]{2}\b|[∆∂][a-zA-Z]{1,3}\b/g,' ')
    .match(/\p{L}{3,}/gu)
  return words?.some(w=>!functions.test(w) &&
    !(w.length>=4 && functions.test(w.slice(0,-1)) && notation.test(s)) &&
    !(relation.test(s) && /^[A-Z][a-z]{2}$/.test(w) && !s.startsWith(w)))
}

function tag(line, left, right, size) {
  const m = line.text.match(/(?:^|\s)(\(\s*(?:[a-z]\.?\s*)?\d{1,3}(?:\.\d+)?[a-z]?\s*\))$/i)
  if (!m) return
  // A separate number can use a smaller font than either the formula or
  // the body. Only relax the script guard at the outer column edge.
  const isolated = !m.index && line.right >= right-size
  if (line.size < (isolated ? .5 : .76)*size) return
  if (line.right >= right - .22*(right-left) ||
      !m.index && line.x <= left + .16*(right-left)) return m[1].replace(/\s+/g,'')
}

function display(group, left, right, size, viewport) {
  if (group.length===0) return
  const markers = []
  for (const l of group) {
    const sourceTag = tag(l,left,right,size)
    if (sourceTag) markers.push({line:l,sourceTag})
  }
  const text = group.map(l=>l.text).join(' ')
  if (!notation.test(text)) return
  if (!markers.length) {
    // Leave flat, editable expressions and ordinary inline math alone.
    if (!group.some(l=>l.size>=size*.78 && relation.test(l.text)) || !scripts.test(text) &&
        !group.some(l=>Math.abs(l.y-group[0].y)>.3*size)) return
    if (group.some(l=>l.x<=left+size*.3 && l.right>=right-size*.3) &&
        /\p{L}{3,}/u.test(text)) return
  }
  const top = Math.min(...group.map(l=>l.y-l.size))
  const bottom = Math.max(...group.map(l=>l.y+.45*l.size))
  const x = Math.min(...group.map(l=>l.x))
  const end = Math.max(...group.map(l=>l.right))
  if (end-x<2*size || bottom-top>Math.max(16,markers.length*12)*size) return
  // A tag may sit on a line of its own below a long formula. Estimate the
  // next start from its first relation, then snap to the printed white gap.
  const splits = []
  for (let i=1; i<markers.length; i++) {
    const a = markers[i-1].line, b = markers[i].line
    if (b.y-a.y<size) return
    const relations = group.filter(l=>l.y>a.y+size*.65 && l.y<=b.y+size*.25 &&
      l.size>=size*.78 && relation.test(l.text))
    const centered = relations.some(l=>Math.abs(l.y-b.y)<size*.4)
    const y = centered ? b.y : relations[0]?.y || b.y
    splits.push({target:(a.y+y)/2 - size*.25, from:a.y+.1*size, to:y-.5*size})
  }
  return {
    role:'equationImage', members:group, markers, splits,
    x:Math.max(0,x-3), right:Math.min(viewport.width,end+3),
    top:Math.max(0,top-2), bottom:Math.min(viewport.height,bottom+size*.75)
  }
}

export function displayRegions(lines, viewport, size, cut) {
  const regions = []
  // Resolve each column separately. Full-width prose is a boundary in both.
  for (const [x,right] of cut ? [[0,cut],[cut,viewport.width]] : [[0,viewport.width]]) {
    const column = lines.filter(l=>l.right>x+1 && l.x<right-1).sort((a,b)=>a.y-b.y)
    const local = column.filter(l=>l.x>=x-1 && l.right<=right+1 && !l.vertical)
    if (!local.length) continue
    const leftEdge = Math.min(...local.map(l=>l.x)), rightEdge = Math.max(...local.map(l=>l.right))
    let group = []
    function flush() {
      const region = display(group,leftEdge,rightEdge,size,viewport)
      if (region) {
        // An adjacent sentence can share the height of a tall delimiter.
        // Do not clip it into the display or remove its text from the page.
        const members = new Set(group)
        const other = column.filter(l=>!members.has(l) && l.x<region.right && l.right>region.x)
        const first = group[0].y, last = group.at(-1).y
        if (!other.some(l=>l.y>=first && l.y<=last)) {
          const above = other.findLast(l=>l.y<first)
          const below = other.find(l=>l.y>last)
          if (above) region.top = Math.max(region.top,above.y+.36*above.size)
          if (below) region.bottom = Math.min(region.bottom,below.y-.97*below.size)
          if (region.bottom>last && region.top<first-.38*group[0].size) regions.push(region)
        }
      }
      group = []
    }
    // A separately printed number and a relation on the same baseline can
    // disambiguate a broken function name or a short word used as a script.
    // Never use a parenthesized citation alone as evidence of a display.
    const labels = local.filter(l=>l.text.startsWith('(') && tag(l,leftEdge,rightEdge,size))
    const anchors = local.filter(l=>l.size>=size*.76 && relation.test(l.text) &&
      !/\p{Ll}{3,}\s+\p{Ll}{2,}/u.test(l.text.replace(/[a-z]+\s+[a-z]+(?=\()/g,'f')) &&
      (scripts.test(l.text) || /[a-zA-Z]\s*\(/.test(l.text) || !prose(l)) &&
      labels.some(n=>Math.abs(n.y-l.y)<.36*size))
    const boundaries = column.filter(l=>l.x<x-1 || l.right>right+1 || l.vertical ||
      (prose(l) && !anchors.some(a=>a===l ||
        l.size<size*.8 && /^\p{L}{1,6}$/u.test(l.text) && Math.abs(a.y-l.y)<.8*size)))
    const breaks = new Set(boundaries)
    for (const line of column) {
      if (breaks.has(line)) {
        // Underbraces can carry a small explanatory label in a text font.
        const braces = group.filter(l=>/[︸︷]/.test(l.text))
        if (braces.length && line.size<size*.8 && line.y-group.at(-1).y<1.25*size &&
            line.x>=Math.min(...braces.map(l=>l.x))-size && line.right<=Math.max(...braces.map(l=>l.right))+size) {
          group.push(line)
          continue
        }
        flush()
        continue
      }
      // PDF text layers often detach a superscript from a nearby paragraph.
      // It must remain text even when a display directly follows that line.
      if (boundaries.some(p=> !p.vertical &&
        (Math.abs(line.y-p.y)<size*.24 && p.text.length>15 ||
          (line.size<size*.8 || scripts.test(line.text) && line.text.length<9) &&
          Math.abs(line.y-p.y)<size*.8 &&
          line.x<p.right+size && line.right>p.x-size))) continue
      if (group.length && line.y-group.at(-1).y>size*1.85) flush()
      group.push(line)
    }
    flush()
  }
  return regions
}

// Canvas rows are more reliable than font ascenders for tall braces, matrices
// and fractions. Split adjacent numbered displays in the nearest strip of
// blank paper, sharing a single cut so no pixels are duplicated or discarded.
function gap(context, rect, scale, {target,from,to}) {
  const x = Math.floor(rect.x*scale), width = Math.ceil(rect.right*scale)-x
  const y = Math.ceil(from*scale), height = Math.floor(to*scale)-y
  if (height<=0) return Math.round(scale*target)/scale
  const data = context.getImageData(x,y,width,height).data
  let best = Infinity, cut = target, clear = 0
  for (let i=0; i<height; i++) {
    let ink = 0
    for (let k=i*width*4; k<(i+1)*width*4; k+=4)
      if (data[k]+data[k+1]+data[k+2]<720) ink++
    // A run of whitespace between displays is stronger evidence than a
    // single empty pixel row inside a fraction or a stack of scripts.
    if (!ink) clear++
    if (clear && (ink || i===height-1)) {
      const center = y+i-(ink ? 1 : 0)-Math.floor(clear/2)
      const score = Math.abs(center-target*scale)*.4-clear
      if (score<best) { best=score; cut=center/scale }
      clear=0
    }
    const score = ink*height + Math.abs(y+i-target*scale)
    if (score<best) { best=score; cut=(y+i)/scale }
  }
  return cut
}

export function separateDisplays(context, rect, scale) {
  const edges = [rect.top,...rect.splits.map(s=>gap(context,rect,scale,s)),rect.bottom]
  return edges.slice(1).map((bottom,i)=>{
    const top = edges[i]
    return {x:rect.x,right:rect.right,top,bottom,role:rect.role,
      members:rect.members.filter(l=>l.y>=top && l.y<bottom),
      sourceTag:rect.markers[i]?.sourceTag}
  })
}
