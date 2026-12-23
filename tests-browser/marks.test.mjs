import test from "node:test";
import assert from "node:assert/strict";
import { markedRuns, shiftMarks, toggleMark } from "../formatter/marks.js";
import { insertCaptionedBlock } from "../formatter/insert.js";
import { createTable, editTable } from "../formatter/table-edit.js";
import { labelBlocks } from "../formatter/export.js";

test("overlapping formatting toggles combine and coalesce without changing history",()=>{
  const text = "Use three styles";
  const bold = toggleMark(text,[],0,9,"bold");
  const both = toggleMark(text,bold,4,16,"italic");
  const three = toggleMark(text,both,4,9,"underline");
  assert.deepEqual(markedRuns(text.slice(3,10),three,3),[
    {text:" ",start:3,end:4,bold:true},
    {text:"three",start:4,end:9,bold:true,italic:true,underline:true},
    {text:" ",start:9,end:10,italic:true}
  ]);
  assert.deepEqual(toggleMark(text,three,4,9,"underline"),both);
  assert.deepEqual(toggleMark(text,both,4,16,"italic"),bold);
  assert.deepEqual(bold,[{start:0,end:9,bold:true}]);
});

test("labels, repeated text insertion, deletion and table splits keep UTF-16 ranges",()=>{
  const marks = [{start:1,end:4,italic:true}];
  const [heading] = labelBlocks([{role:"heading",text:"Hello",marks}]);
  assert.deepEqual(heading.marks,[{start:4,end:7,italic:true}]);
  const [intro] = labelBlocks([{role:"heading",text:"Introduction",marks:[{start:0,end:12,bold:true}]}]);
  assert.deepEqual(intro.marks,[{start:3,end:15,bold:true}]);
  assert.deepEqual(shiftMarks(marks,"lllll","llllll",undefined,{start:0,end:0}),[{start:2,end:5,italic:true}]);
  assert.deepEqual(shiftMarks(marks,"Hello","Hlo"),[{start:1,end:2,italic:true}]);
  const input = [{role:"paragraph",id:"p",text:"A🌱B",marks}];
  const {blocks,at} = insertCaptionedBlock(input,{i:0,pos:3},createTable(3,3));
  assert.equal(at,2);
  assert.equal(blocks[1].text,"TABLE I");
  assert.equal(blocks[at].userTable,true);
  assert.deepEqual(blocks[0].marks,[{start:1,end:3,italic:true}]);
  assert.deepEqual(blocks[3].marks,[{start:0,end:1,italic:true}]);
  const second = insertCaptionedBlock(blocks,{i:at,pos:0},createTable(2,1));
  assert.equal(second.blocks[second.at-1].text,"TABLE II");
  const fig = insertCaptionedBlock([{role:"caption",text:"Fig. 1. Original commentary."}],null,{role:"figure",id:"f"});
  assert.equal(fig.blocks[fig.at+1].text,"Fig. 2.");
  assert.equal(fig.blocks[fig.at+1].captionFor,"f");
});

test("cell marks follow edited cells and merged origins",()=>{
  const marked = {...createTable(3,3),marks:[{cell:"1-0",start:0,end:4,bold:true}],
    merges:[{row:1,col:0,rowSpan:2,colSpan:1}]};
  marked.cells[1][0] = "Mass";
  const right = editTable(marked,1,0,"colLeft").block;
  assert.deepEqual(right.marks,[{cell:"1-1",start:0,end:4,bold:true}]);
  const removed = editTable(right,1,1,"deleteRow").block;
  assert.deepEqual(removed.marks,right.marks);
  assert.deepEqual(editTable(removed,1,1,"deleteRow").block.marks,[]);
});
