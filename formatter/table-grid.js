export function tableFontPt(block) {
  return block.columnWeights?.reduce((sum,width)=>sum+width,0) > 28 ? 7 : 8;
}

// Round cumulative widths so the columns fill the exact available width.
export function tableWidths(block, total) {
  const count = Math.max(...block.cells.map(row=>row.length));
  const raw = block.columnWeights;
  const weights = raw?.length===count && raw.every(w=>Number.isFinite(w) && w>0)
    ? raw : Array(count).fill(1);
  const sum = weights.reduce((a,b)=>a+b,0);
  let used = 0, edge = 0;
  return weights.map(w=>{
    used += w;
    const start = edge;
    edge = Math.round(total*used/sum);
    return edge-start;
  });
}

// Keep cell addresses stable for edits, including genuine empty cells. Each
// covered row still needs a continuation cell in Word and LaTeX, but not HTML.
export function tableGrid({ cells, merges = [], inlineMath = [] }) {
  const width = cells.reduce((n, row) => Math.max(n, row.length), 0);
  const owners = cells.map(() => []);
  const math = new Map();
  for (const span of inlineMath) {
    const key = span.row * width + span.col;
    if (!math.has(key)) math.set(key, []);
    math.get(key).push(span);
  }
  for (const merge of merges) {
    const { row, col, rowSpan, colSpan } = merge;
    if (![row, col, rowSpan, colSpan].every(Number.isInteger) || row < 0 || col < 0 ||
        rowSpan < 1 || colSpan < 1 || row + rowSpan > cells.length || col + colSpan > width)
      throw Error("A merged cell extends beyond the table.");
    for (let r = row; r < row + rowSpan; r++) {
      for (let c = col; c < col + colSpan; c++) {
        if (owners[r][c] || ((r !== row || c !== col) && cells[r][c]))
          throw Error("A merged cell would cover another cell's content.");
        owners[r][c] = merge;
      }
    }
  }
  return cells.map((values, row) => {
    const line = [];
    for (let col = 0; col < width;) {
      const owner = owners[row][col];
      const colSpan = owner?.colSpan ?? 1;
      const continuation = !!owner && row !== owner.row;
      const inlineMath = math.get(row * width + col);
      line.push({ row, col, text: values[col] ?? "", colSpan, ...(inlineMath ? { inlineMath } : {}),
        rowSpan: continuation ? 1 : owner?.rowSpan ?? 1, continuation });
      col += colSpan;
    }
    return line;
  });
}

// Only break pages between groups. A merge starting inside another merge's
// row range can extend a group even further.
export function* rowGroups(rows) {
  let start = 0, end = 0;
  for (const [i, row] of rows.entries()) {
    for (const cell of row) end = Math.max(end, i + cell.rowSpan);
    if (i + 1 >= end) {
      yield rows.slice(start, i + 1);
      start = i + 1;
    }
  }
}
