import { tableGrid } from "./table-grid.js";

function blankGrid(rows, cols) {
  return Array.from({ length: rows }, () => Array(cols).fill(""));
}

export function createTable(rows, cols) {
  if (!Number.isInteger(rows) || rows < 1 || rows > 30)
    throw Error("Choose between 1 and 30 rows.");
  if (!Number.isInteger(cols) || cols < 1 || cols > 12)
    throw Error("Choose between 1 and 12 columns.");
  return { id: crypto.randomUUID(), role: "table", text: "", cells: blankGrid(rows, cols) };
}

function owner(merges, row, col) {
  return merges?.find(m => row >= m.row && row < m.row + m.rowSpan &&
    col >= m.col && col < m.col + m.colSpan) ?? { row, col, rowSpan: 1, colSpan: 1 };
}

// A line inserted inside a neighboring merge extends the merge. Deleting
// its first line keeps the original content on the first surviving line.
function move(start, span, at, removing) {
  if (removing) {
    if (at < start) start--;
    else if (at < start + span) span--;
  } else {
    if (at <= start) start++;
    else if (at < start + span) span++;
  }
  return [start, span];
}

export function editTable(block, row, col, action) {
  if (block?.role !== "table" || !Array.isArray(block.cells) || !block.cells.every(Array.isArray))
    throw Error("Select an editable table first.");
  const height = block.cells.length;
  const width = block.cells.reduce((max, values) => Math.max(max, values.length), 0);
  if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || row >= height || col < 0 || col >= width)
    throw Error("Select a cell in this table.");

  const selected = owner(block.merges, row, col);
  let at, vertical;
  switch (action) {
    case "rowAbove": vertical = true; at = selected.row; break;
    case "rowBelow": vertical = true; at = selected.row + selected.rowSpan; break;
    case "colLeft": vertical = false; at = selected.col; break;
    case "colRight": vertical = false; at = selected.col + selected.colSpan; break;
    case "deleteRow": vertical = true; at = row; break;
    case "deleteCol": vertical = false; at = col; break;
    default: throw Error("Choose a row or column action.");
  }
  const removing = action === "deleteRow" || action === "deleteCol";
  const delta = removing ? -1 : 1;
  const rows = height + (vertical ? delta : 0);
  const cols = width + (vertical ? 0 : delta);
  if (!rows || !cols) throw Error("Keep at least one row and one column in the table.");
  if (!removing && vertical && rows > 200) throw Error("You can add up to 200 rows.");
  if (!removing && !vertical && cols > 16) throw Error("You can add up to 16 columns.");
  if (rows * cols > 40_000) throw Error("This table is too large. Split it into smaller tables.");

  const cells = blankGrid(rows, cols);
  const boldCells = block.boldCells && Array.from({length:rows},()=>Array(cols).fill(false));
  const merges = [], inlineMath = [], origins = new Map();
  // Move visible cell origins once, even if a span has many continuation
  // cells. This also normalizes uneven PDF rows before placing the caret.
  for (const line of tableGrid(block)) {
    for (const cell of line) {
      if (cell.continuation) continue;
      let { row: r, col: c, rowSpan, colSpan } = cell;
      if (vertical) [r, rowSpan] = move(r, rowSpan, at, removing);
      else [c, colSpan] = move(c, colSpan, at, removing);
      if (!rowSpan || !colSpan) continue;
      cells[r][c] = cell.text;
      if (block.marks) origins.set(cell.row+"-"+cell.col,r+"-"+c);
      if (boldCells) boldCells[r][c] = !!block.boldCells[cell.row]?.[cell.col];
      if (rowSpan > 1 || colSpan > 1) merges.push({ row: r, col: c, rowSpan, colSpan });
      for (const span of cell.inlineMath || []) inlineMath.push({ ...span, row: r, col: c });
    }
  }
  const next = { ...block, cells };
  if (block.marks) next.marks = block.marks.filter(m => origins.has(m.cell)).map(m => ({...m,cell:origins.get(m.cell)}));
  if (boldCells) next.boldCells = boldCells;
  if (!vertical) delete next.columnWeights;
  if (merges.length) next.merges = merges;
  else delete next.merges;
  if (inlineMath.length) next.inlineMath = inlineMath;
  else delete next.inlineMath;
  if (removing && block.cellPictures?.length) {
    const tokens = new Set(cells.flat().join("").match(/[\ue000-\uf8ff]/g));
    next.cellPictures = block.cellPictures.filter(pic => tokens.has(pic.token));
    if (!next.cellPictures.length) delete next.cellPictures;
  }
  const focus = owner(merges, vertical ? Math.min(at, rows - 1) : row,
    vertical ? col : Math.min(at, cols - 1));
  return { block: next, row: focus.row, col: focus.col };
}
