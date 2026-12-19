import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";
import { createTable, editTable } from "../formatter/table-edit.js";
import { tableGrid } from "../formatter/table-grid.js";
import { makeDocx, makeLatex } from "../formatter/export.js";

const grid = cells => ({ id: "data", role: "table", text: "", cells });
const merged = (row, col, rowSpan, colSpan) => ({ row, col, rowSpan, colSpan });
const fraction = { row: 0, col: 0, start: 0, expression: "x/y",
  parts: [{ numerator: ["x"], denominator: ["y"] }] };
const picture = { token: "\ue005", ptWidth: 8, ptHeight: 8,
  src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" };

test("new tables have independent blank cells and enforce size limits", () => {
  const a = createTable(2,3);
  assert.equal(a.role,"table");
  assert.equal(a.text,"");
  assert.notEqual(a.id,createTable(2,3).id);
  a.cells[0][0] = "A";
  assert.deepEqual(a.cells,[["A","",""],["","",""]]);
  assert.equal(createTable(30,12).cells.length,30);
  for (const n of [0,-1,1.5,NaN,Infinity,"2",31]) assert.throws(() => createTable(n,2),/rows/);
  for (const n of [0,-1,1.5,NaN,Infinity,"2",13]) assert.throws(() => createTable(2,n),/columns/);
});

test("all four insert commands focus the new cell, invert exactly and keep the undo snapshot intact", () => {
  const a = grid([["A","B"],["C","D"]]);
  const original = structuredClone(a);
  for (const [action,row,col,undo] of [
    ["rowAbove",1,1,"deleteRow"], ["rowBelow",2,1,"deleteRow"],
    ["colLeft",1,1,"deleteCol"], ["colRight",1,2,"deleteCol"]
  ]) {
    const result = editTable(a,1,1,action);
    assert.deepEqual([result.row,result.col],[row,col]);
    assert.equal(result.block.cells[row][col],"");
    result.block.cells[row][col] = "New";
    assert.deepEqual(editTable(result.block,row,col,undo).block,original);
    assert.deepEqual(a,original);
  }
});

test("insertion respects both edges of a selected merge and expands neighboring spans", () => {
  const a = { ...grid([["A","","B"],["","",""],["C","",""]]),
    merges: [merged(0,0,2,2),merged(0,2,3,1),merged(2,0,1,2)] };
  const below = editTable(a,0,0,"rowBelow");
  assert.equal(below.row,2);
  assert.deepEqual(below.block.merges,[merged(0,0,2,2),merged(0,2,4,1),merged(3,0,1,2)]);
  assert.deepEqual(editTable(below.block,2,0,"deleteRow").block,a);
  const right = editTable(a,1,1,"colRight");
  assert.equal(right.col,2);
  assert.deepEqual(right.block.merges,[merged(0,0,2,2),merged(0,3,3,1),merged(2,0,1,2)]);
  assert.deepEqual(editTable(right.block,1,2,"deleteCol").block,a);
  const b = { ...grid([["a","b"],["Header",""]]), merges:[merged(1,0,1,2)] };
  const inside = editTable(b,0,1,"colLeft");
  assert.deepEqual(inside.block.merges,[merged(1,0,1,3)]);
  assert.equal(inside.block.cells[1][0],"Header");
  assert.equal(tableGrid(inside.block)[1].length,1);
});

test("deleting a merged origin moves its content and preserves the formula and picture in both exports", async () => {
  const a = { ...grid([["x/y \ue005","","end"],["","","other"],["old","last","tail"]]),
    merges:[merged(0,0,2,2)], inlineMath:[fraction], cellPictures:[picture] };
  const original = structuredClone(a);
  const b = editTable(a,0,0,"deleteRow").block;
  assert.deepEqual(b.merges,[merged(0,0,1,2)]);
  const c = editTable(b,0,0,"deleteCol").block;
  assert.deepEqual(c.cells,[["x/y \ue005","other"],["last","tail"]]);
  assert.equal(c.merges,undefined);
  const d = editTable(editTable(c,0,0,"rowAbove").block,1,0,"colLeft").block;
  assert.deepEqual(d.inlineMath,[{...fraction,row:1,col:1}]);
  assert.deepEqual(d.cellPictures,[picture]);
  assert.deepEqual(a,original);
  const xml = await JSZip.loadAsync(await (await makeDocx([d])).arrayBuffer());
  const word = await xml.file("word/document.xml").async("string");
  assert.equal(word.match(/<m:f>/g)?.length,1);
  assert.equal(word.match(/<w:drawing>/g)?.length,1);
  const zip = await JSZip.loadAsync(await (await makeLatex([d])).arrayBuffer());
  const tex = await zip.file("main.tex").async("string");
  assert.match(tex,/\\frac/);
  assert.match(tex,/\\includegraphics.*figures\/cell-/);
  assert(!tex.includes(picture.token) && !word.includes(picture.token));
  const e = editTable(d,1,1,"deleteCol").block;
  assert.equal(e.cellPictures,undefined);
  assert.equal(e.inlineMath,undefined);
});

test("deleting a last row or column beside a merge focuses a visible cell", () => {
  const a = { ...grid([["H","","A"],["","","B"],["x","y","z"]]), merges:[merged(0,0,2,2)] };
  for (const [row,col,action] of [[2,1,"deleteRow"],[1,2,"deleteCol"]]) {
    const next = editTable(a,row,col,action);
    assert.deepEqual([next.row,next.col],[0,0]);
  }
  const uneven = editTable(grid([["A","B"],["C"]]),1,1,"colRight");
  assert.deepEqual(uneven.block.cells,[["A","B",""],["C","",""]]);
});

test("invalid selections, overlapping merges, too large and zero-size edits are rejected", () => {
  const a = createTable(1,1);
  for (const key of ["deleteRow","deleteCol"]) assert.throws(() => editTable(a,0,0,key),/at least one/);
  for (const index of [NaN,0.5,-1,1]) assert.throws(() => editTable(a,index,0,"rowAbove"),/cell/);
  assert.throws(() => editTable(a,0,0,"unknown"),/action/);
  assert.throws(() => editTable({...a,role:"byline"},0,0,"colLeft"),/editable table/);
  assert.throws(() => editTable(grid(Array(200).fill(["A"])),0,0,"rowAbove"),/200 rows/);
  assert.throws(() => editTable(grid([Array(16).fill("")]),0,0,"colLeft"),/16 columns/);
  assert.throws(() => editTable({...grid([["A","B"]]),merges:[merged(0,0,1,2)]},0,0,"colLeft"),/cover/);
});
