import {roleOf} from './structure.js'

const overlap = (a,b) => Math.min(a.right,b.right) - Math.max(a.x,b.x)
const middle = line => line.y - line.size * .32
function tableCaption(l,i,lines) {
  if (!/^table\b/i.test(l.text)) return false
  if (roleOf(l.text)==='caption') return true
  // A justified caption may put a large gap before the table number.
  const next = lines[i+1]
  return /^table$/i.test(l.text) && next && Math.abs(next.y-l.y)<l.size*.25 &&
    next.x>=l.right && roleOf(l.text+' '+next.text)==='caption'
}
const number = /\d/

function baselines(lines) {
  const rows = []
  for (const l of [...lines].sort((a,b) => a.y-b.y)) {
    const row = rows.at(-1)
    if (row && l.y - row[0].y < l.size * .25) row.push(l)
    else rows.push([l])
  }
  return rows.map(row => row.sort((a,b) => a.x-b.x))
}

// Reuse the measured label/value widths. Equal columns can break a number
// or heading in half while leaving most of the neighbouring column empty.
export function measurementStyle(rows) {
  const n = rows[0]?.length
  if (!n || n > 12 || rows.length > 90 || rows.some((r,i) =>
    r.length !== n || (i && r.slice(1).filter(c=>c && number.test(c.text)).length < 2))) return
  const columnWeights = rows[0].map((_,j)=>Math.max(2.1,...rows.map(row=>{
    const c = row[j]
    return c ? (c.right-c.x)/c.size : 0
  })) + .5)
  // One A4 conference column fits about 34 em at seven points.
  if (!(columnWeights.reduce((sum,w)=>sum+w,0) <= 34)) return
  return {columnWeights, boldCells:rows.map(row=>row.map(c=>!!c?.emphasis))}
}

// Only commit to cells when the SAME column guides work for every row.
// A sparse header, a merged cell or a stacked exponent needs the source.
function grid(rows) {
  const n = rows[0].length
  if (n < 2 || n > 24 || rows.some(row => row.length !== n)) return
  for (let i=0; i<n; i++) {
    const col = rows.map(row => row[i])
    if (col.some(l => l.vertical || /[_^]\(|[\u0000-\u001f\ue000-\uf8ff�]|\d\s+[+−-]?\d/.test(l.text))) return
    const spread = values => Math.max(...values) - Math.min(...values)
    if (Math.min(spread(col.map(l=>l.x)),spread(col.map(l=>l.right)),
      spread(col.map(l=>(l.x+l.right)/2))) > 4) return
    if (i && Math.max(...rows.map(row=>row[i-1].right)) >= Math.min(...col.map(l=>l.x))) return
  }
  return rows.map(row => row.map(l => l.text))
}

// Group matching horizontal strokes. Booktabs tables often have only a top,
// header and bottom rule. A caption between them starts a different table.
function ruleGroups(vectors, captions, size) {
  const groups = []
  const rules = vectors.filter(v => v.right-v.x > 5*size && v.bottom-v.top < 2)
  for (const line of rules.sort((a,b) => a.top - b.top)) {
    const g = groups.findLast(r => line.top-r.bottom < 18*size &&
      Math.abs(r.x-line.x)<1.5 && Math.abs(r.right-line.right)<1.5 &&
      !captions.some(c=>overlap(c,r)>0 && c.y>r.bottom && c.y<line.top))
    if (!g) groups.push({...line,count:1})
    else {
      if (line.top-g.bottom > size*.45) g.count++
      g.bottom = line.bottom
    }
  }
  return groups.filter(r=>r.count>=2).sort((a,b)=>b.count-a.count)
}

function region(box, members, viewport) {
  const rows = baselines(members)
  if (rows.length < 2 || !rows.some(row => row.length >= 2) &&
      !members.some(l=>/\d\s+[-+−]?\d/.test(l.text))) return
  const cells = grid(rows)
  return {
    x:Math.max(0,box.x-2), right:Math.min(viewport.width,box.right+2),
    top:Math.max(0,box.top-1.5), bottom:Math.min(viewport.height,box.bottom+1.5),
    role:cells ? 'table' : 'tableImage', cells, members,
    ...(cells && measurementStyle(rows))
  }
}

export function tableRegions(lines, vectors, viewport, size, cut) {
  const captions = lines.filter(tableCaption)
  const results = [], used = new Set()
  function accept(box, members, caption) {
    if (members.some(l=>used.has(l))) return
    const table = region(box,members,viewport)
    if (!table) return
    if (caption.y < table.top) table.captionAbove = caption
    results.push(table)
    for (const l of members) used.add(l)
    used.add(caption)
  }
  const groups = ruleGroups(vectors, captions, size)
  for (const g of groups) {
    const near = captions.filter(c=>!used.has(c) && overlap(g,c)>0)
    const after = near.find(c=>c.y>g.bottom && c.y-g.bottom < 6*size)
    const before = near.findLast(c=>c.y<g.top && g.top-c.y < 9*size)
    // Two stacked tables often have a longer caption at the top and a
    // shorter one between grids. Keep the latter for the following grid
    // when it has no other caption available.
    const nextNeedsLabel = after && before && groups.some(n =>
      n.top > after.y && n.top-after.y < 9*size && overlap(n,after)>0 &&
      !captions.some(c=>c!==after && overlap(n,c)>0 && c.y>after.y && c.y<n.bottom+6*size))
    const caption = !after || before && (nextNeedsLabel || g.top-before.y < after.y-g.bottom) ? before : after
    if (!caption) continue
    const inside = lines.filter(l => middle(l)>=g.top && l.x>=g.x-2 && l.right<=g.right+2)
    const members = inside.filter(l=>middle(l)<=g.bottom)
    // A paper may omit the bottom rule. Keep the last measurements down to
    // the caption, stopping at a prose line or a break in row spacing.
    let bottom = g.bottom
    if (caption === after) {
      for (const row of baselines(inside.filter(l=>middle(l)>g.bottom && l.y<caption.y-size*.85))) {
        if (row.length < 2 || row[0].y-bottom > 2*size) break
        members.push(...row)
        bottom = Math.max(...row.map(l=>l.y + l.size*.3))
      }
    }
    if (members.some(l=>l.size<size*.4 || roleOf(l.text)==='caption')) continue
    accept({...g,bottom},members,caption)
  }

  // For borderless tables, require repeated data rows next to a caption in
  // the same column. A paragraph mentioning a table isn't a data boundary.
  for (const caption of captions) {
    if (used.has(caption)) continue
    const adjacent = lines.filter(l=>!used.has(l) && !l.vertical &&
      (!cut || caption.x < cut && caption.right > cut ||
        (caption.x >= cut ? l.x >= cut : l.right <= cut)))
    const rows = baselines(adjacent)
    const start = rows.findIndex(row=>row.includes(caption))
    if (start<0) continue
    for (const step of [1,-1]) {
      const group = []
      let y = caption.y
      for (let i=start+step; i>=0 && i<rows.length; i+=step) {
        const row = rows[i]
        if (row.some(l=>roleOf(l.text)==='caption') || Math.abs(row[0].y-y) > 3*size) break
        y = row[0].y
        if (!group.length && step>0 && row.length===1 && i-start<=4) continue
        if (row.length<2 || row.some(l=>l.text.length>60)) break
        group.push(row)
      }
      if (group.length<3 || group.filter(row=>row.some(l=>number.test(l.text))).length<2) continue
      const members = group.flat()
      accept({
        x:Math.min(...members.map(l=>l.x)), right:Math.max(...members.map(l=>l.right)),
        top:Math.min(...members.map(l=>l.y-.9*l.size)),
        bottom:Math.max(...members.map(l=>l.y+.25*l.size))
      }, members,caption)
      if (used.has(caption)) break
    }
  }
  return results
}
