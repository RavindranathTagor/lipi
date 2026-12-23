// All ranges are half-open UTF-16 offsets in the original block (or cell).
// Store only the styled ranges. Unstyled text stays plain in the DOM.
export const markNames = ["bold", "italic", "underline"];

export function flagsOf(run) {
  return Object.fromEntries(markNames.filter(name => run?.[name]).map(name => [name,true]));
}

export function markedRuns(text, marks, offset = 0, cell) {
  let cursor = offset;
  const limit = offset + text.length, runs = [];
  function append(end, mark) {
    if (end > cursor) {
      runs.push({text:text.slice(cursor-offset,end-offset), start:cursor, end, ...flagsOf(mark)});
      cursor = end;
    }
  }
  for (const m of marks || []) {
    if (m.cell !== cell || m.end <= cursor || m.start >= limit) continue;
    append(m.start);
    append(Math.min(m.end,limit),m);
  }
  append(limit);
  return runs;
}

// Retain fragments on both sides of an edit, including when dropping a
// paragraph break or splitting a marked paragraph at an insertion point.
export function sliceMarks(marks, start, end, to = 0, cell) {
  return (marks || []).filter(m => m.cell === cell && m.start < end && m.end > start)
    .map(m => ({...m, start:Math.max(m.start,start)-start+to, end:Math.min(m.end,end)-start+to}));
}
function combine(marks, cell, pieces) {
  const result = (marks || []).filter(m => m.cell !== cell);
  for (const piece of pieces) {
    const flags = flagsOf(piece);
    if (piece.start >= piece.end || !Object.keys(flags).length) continue;
    const prev = result.at(-1);
    if (prev && prev.cell === cell && prev.end === piece.start && markNames.every(k => prev[k] === flags[k]))
      prev.end = piece.end;
    else result.push({start:piece.start, end:piece.end, ...flags, ...(cell ? {cell} : {})});
  }
  return result;
}
export function toggleMark(text, marks, start, end, name, cell, enabled) {
  const runs = markedRuns(text.slice(start,end), marks, start, cell);
  enabled ??= !runs.every(run => run[name]);
  return combine(marks,cell,[
    ...sliceMarks(marks,0,start,0,cell),
    ...runs.map(run => ({...run,[name]:enabled})),
    ...sliceMarks(marks,end,text.length,end,cell)
  ]);
}
export function shiftMarks(marks, before, after, cell, edit) {
  if (before === after) return marks;
  // Prefer a known selection when possible, even between repeated letters.
  let start = 0, end = before.length, next = after.length;
  if (!edit && after.endsWith(before)) {
    // A label like "I. " can share a first letter with "Introduction".
    // Prefer the full unmodified title over a coincidental prefix match.
    end = 0;
    next = after.length-before.length;
  } else if (!edit && before.endsWith(after)) {
    end = before.length-after.length;
    next = 0;
  } else if (edit && after.startsWith(before.slice(0,edit.start)) &&
      after.endsWith(before.slice(edit.end)) && next >= edit.start+end-edit.end) {
    start = edit.start;
    next -= end-edit.end;
    end = edit.end;
  } else {
    while (start < end && before[start] === after[start]) start++;
    while (end > start && next > start && before[end-1] === after[next-1]) { end--; next--; }
  }
  const typed = edit?.flags ?? (marks || []).find(m => m.cell === cell &&
    (start === end ? m.start < start && start <= m.end : m.start <= start && end <= m.end));
  return combine(marks,cell,[
    ...sliceMarks(marks,0,start,0,cell),
    {start,end:next,...flagsOf(typed)},
    ...sliceMarks(marks,end,before.length,next,cell)
  ]);
}
