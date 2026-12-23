import {clean} from './structure.js'

// Some PDFs put an ORCID icon between each name and its superscript.
// Only reconnect a distinct raised row when all markers have a matching
// name and the next row identifies an affiliation. Never discard markers.
export function attachAuthorMarkers(rows) {
  for (let i=1; i<Math.min(10,rows.length-2); i++) {
    const markers = rows[i], names = rows[i+1], next = rows[i+2]
    if (markers.length!==names.length || !next.some(line=>
      /@|\b(?:school|university|department|institute|college|laboratory|affiliation)\b/i.test(line.text))) continue
    if (!markers.every((mark,k)=>{
      const name = names[k], gap=mark.x-name.right, height=name.y-mark.y
      return /^[\d*†‡¶§,]{1,6}$/.test(mark.text) && /\p{L}{2}/u.test(name.text) &&
        name.text.length<90 && mark.size<name.size*.85 && gap>=-1 && gap<=name.size*1.6 &&
        height>=name.size*.25 && height<=name.size*.65
    })) continue
    const merged = names.map((name,k)=>({...name,right:markers[k].right,
      text:name.text+markers[k].text.replace(/\d/g,n=>'⁰¹²³⁴⁵⁶⁷⁸⁹'[n])}))
    rows.splice(i,2,merged)
  }
  return rows
}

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
