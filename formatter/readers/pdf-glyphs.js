import {clean} from './structure.js'

// Font size and baseline are local to a text run. A large heading across
// the gutter must never turn unrelated table values into exponents.
export function joinGlyphRow(items) {
  const lines = []
  items.sort((a,b) => a.x - b.x)
  for (let start=0; start<items.length;) {
    let end = start+1
    let base = items[start], right = base.right
    while (end < items.length) {
      const part = items[end]
      if (part.x-right > Math.max(6, Math.max(base.size,part.size)*.97)) break
      if (part.size > base.size) base = part
      right = Math.max(right,part.right)
      end++
    }
    let text = '', edge = items[start].x
    for (let i=start; i<end; i++) {
      const part = items[i]
      if (part.x-edge > part.size*.11) text += ' '
      const script = part.size < .8*base.size && Math.abs(part.y-base.y) > .15*base.size
      text += script ? (part.y < base.y ? '^(' : '_(') + part.raw + ')' : part.raw
      edge = Math.max(edge, part.right)
    }
    text = clean(text)
    if (text) lines.push({...items[start],right,text,size:base.size,y:base.y})
    start = end
  }
  return lines
}
