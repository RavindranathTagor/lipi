import { equationTag } from './export.js'
import { expressionParts } from './exports/math.js'
import { measurementStyle } from './readers/pdf-tables.js'

// Recover the PDF's own row boundaries and alignment anchors. A model may
// propose a missing cell but may never invent, move or silently drop a value.
function rowsOf(lines) {
  const rows = []
  for (const item of [...lines].sort((a,b) => a.y-b.y || a.x-b.x)) {
    const row = rows.at(-1)
    if (!row || Math.abs(row[0].y - item.y) > Math.min(row[0].size, item.size) * .35) rows.push([item])
    else row.push(item)
  }
  return rows.map(row => row.sort((a,b) => a.x-b.x))
}

function aligned(cell, anchor) {
  const delta = Math.min(Math.abs(cell.x-anchor.x), Math.abs(cell.right-anchor.right),
    Math.abs(cell.x+cell.right-anchor.x-anchor.right)/2)
  return delta < Math.max(3, Math.min(cell.size,anchor.size)*.7)
}

export function anchoredGrid(lines, proposed) {
  const rows = rowsOf(lines)
  const columns = Math.max(...rows.map(row => row.length))
  if (rows.length < 3 || columns < 2 || columns > 16 || rows.length > 90 ||
    rows.some(row => row.length < 2 || row.some(c => !c.text || c.text.length > 130 ||
      /[\u0000-\u0008\u000e-\u001f\ufffd]|^[╶─━]+$/.test(c.text)))) return null
  const full = rows.filter(row => row.length === columns)
  if (full.length < 2 || (proposed && proposed.length !== rows.length)) return null
  const anchor = full[1]
  const cells = []
  for (const [i,row] of rows.entries()) {
    const values = Array(columns).fill('')
    const guess = proposed?.[i]
    if (proposed && (!Array.isArray(guess) || guess.length !== columns)) return null
    let last = -1
    for (const cell of row) {
      const matches = anchor.map((a,j) => j > last && aligned(cell,a) ? j : -1).filter(j => j >= 0)
      const j = matches.length === 1 ? matches[0] : -1
      if (j < 0 || (guess && guess[j] !== cell.text)) return null
      values[j] = cell.text
      last = j
    }
    if (guess && guess.some((v,j) => v !== values[j])) return null
    // Missing values are a frequent source of shifted measurements. Require
    // independent agreement on those positions before making a sparse grid.
    if (!guess && row.length !== columns) return null
    cells.push(values)
  }
  return cells
}

// Verify blank locations independently of the single-row alignment check.
// Build non-overlapping column bands from a complete header and at least
// two complete measurements. Every other row must fit those same bands.
function sparseMeasurements(block) {
  const lines = block.sourceLines
  const rows = rowsOf(lines)
  const n = rows[0]?.length
  if (rows.length < 5 || rows.length > 90 || n < 3 || n > 12 ||
      rows.some(r=>r.length !== n && r.length !== n-1) ||
      rows.filter(r=>r.length<n).length < 2 ||
      lines.some(c=>c.vertical || !(c.right > c.x && c.size > 0) ||
        /[_^]\(|[\ue000-\uf8ff]|\d\s+[+−-]?\d/u.test(c.text))) return
  const complete = rows.filter(r=>r.length===n)
  if (complete.length < 3 || !rows[0].some(c=>/\p{L}/u.test(c.text))) return
  const bands = rows[0].map((_,i)=>({
    left:Math.min(...complete.map(r=>r[i].x)),
    right:Math.max(...complete.map(r=>r[i].right)),
  }))
  if (bands.some((b,i)=>i && b.left - bands[i-1].right < 2)) return
  const grid = []
  for (const [i,row] of rows.entries()) {
    const cells = Array(n).fill(null)
    let prev = -1
    for (const c of row) {
      const col = bands.findIndex(b=>c.x>=b.left-1 && c.right<=b.right+1)
      if (col <= prev) return
      cells[col] = c
      prev = col
    }
    // Exclude continuation lines, section labels and incomplete headers.
    if (i && !cells[0]) return
    grid.push(cells)
  }
  const cells = anchoredGrid(lines,grid.map(r=>r.map(c=>c?.text ?? '')))
  if (!cells) return
  const style = measurementStyle(grid)
  if (style) return { id:block.id, role:'table', cells, text:'', ...style }
}

function equationLine(block) {
  if (block.role === 'equation') return block.text.replace(equationTag,'').trim()
  if (block.role !== 'equationImage' || !block.sourceTag || !block.sourceLines?.length) return null
  const rows = rowsOf(block.sourceLines.filter(line => line.text !== block.sourceTag))
  if (rows.length !== 1) return null
  const value = rows[0].map(line=>line.text).join(' ').trim()
  return value.endsWith(block.sourceTag) ? value.slice(0,-block.sourceTag.length).trim() : value
}

// Permit only transparent one-atom script and fraction expansions. Preserve
// complex source artwork if even one sign, grouping or operand is uncertain.
function comparable(s) {
  return s.trim().replace(/([_^])\(([\p{L}\d])\)/gu,'$1$2')
    .replace(/\(([\p{L}\d])\)\/\(([\p{L}\d])\)/gu,'$1/$2')
    .replace(/\s*([=+−*/≤≥≈])\s*/gu,'$1')
}

export function checkedExpression(block, suggestion) {
  const original = equationLine(block)
  if (!original || !suggestion || original.length > 270 || !/[=≈≡<>≤≥]/u.test(original) ||
      !expressionParts(suggestion) || comparable(original) !== comparable(suggestion)) return null
  // No stripping of source parentheses, numeric grouping, or adjacent symbols.
  if (original.replace(/ +/g,'') !== suggestion.replace(/ +/g,'') &&
      !/[_^/]/.test(original)) return null
  const tag = block.sourceTag || block.text.match(equationTag)?.[0].trim()
  return { id:block.id, role:'equation', text:suggestion + (tag ? '  ' + tag : ''),
    ...(block.preserveNumbering ? {preserveNumbering:true} : {}) }
}

export function recoverBlocks(blocks) {
  return blocks.map(block => {
    if (block.role === 'tableImage' && block.sourceLines?.length) {
      const cells = anchoredGrid(block.sourceLines)
      if (cells) return { id:block.id, role:'table', cells, text:'',
        ...measurementStyle(rowsOf(block.sourceLines)) }
      const sparse = sparseMeasurements(block)
      if (sparse) return sparse
    }
    if (block.role === 'equationImage') {
      const value = equationLine(block)
      if (value && value.length <= 64 && /^[\p{L}\d ()^_=+−×.-]+$/u.test(value) &&
          !/\p{L}{5}/u.test(value) && /[=]/.test(value) && /[\p{L}\d]\s*$/u.test(value))
        return checkedExpression(block,value) || block
    }
    return block
  })
}

function excerpt(block) {
  if (block.sourceLines?.length) {
    const rows = rowsOf(block.sourceLines)
    return rows.map(row => row.map(item => Math.round(item.x) + ':' + item.text).join(' | ')).join('\n')
  }
  if (block.role === 'table') return block.cells.map(c => c.join(' | ')).join('\n')
  return block.text
}

// Keep native Office structures authoritative. Bounded excerpts let a user
// see the entire payload in the permission dialog before anything is shared.
export function scientificExcerpts(blocks) {
  const choices = []
  for (const kind of ['equation','table']) {
    const candidates = []
    for (const [index, block] of blocks.entries()) {
      if (![kind, kind + 'Image'].includes(block.role)) continue
      const text = excerpt(block)
      if (!text || text.length > 1350 || !text.trim() || /[\ue000-\uf8ff]/u.test(text) ||
          (kind === 'table' && block.cells && block.cells.length < 2)) continue
      candidates.push({index, kind, text, priority:block.src ? 2 : (block.math || block.merges ? 0 : 1)})
    }
    candidates.sort((a,b) => b.priority-a.priority)
    choices.push(...candidates.slice(0,2))
  }
  return choices
}

export function applyScientific(blocks, choices, proposals) {
  if (!Array.isArray(proposals)) return blocks
  const output = blocks.slice()
  for (const item of proposals) {
    const index = choices[item.id]?.index
    const block = blocks[index]
    if (!block || block.math || block.inlineMath || block.merges) continue
    if (block.role === 'tableImage' && block.sourceLines && Array.isArray(item.cells)) {
      const cells = anchoredGrid(block.sourceLines,item.cells)
      if (cells) output[index] = {id:block.id,role:'table',cells,text:''}
    } else if (['equationImage','equation'].includes(block.role) && typeof item.expression === 'string') {
      output[index] = checkedExpression(block,item.expression) || block
    }
  }
  return output
}
