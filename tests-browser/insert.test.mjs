import { test } from "node:test";
import assert from "node:assert/strict";
import { insertBlock, numberInsertions, pictureBlock } from "../formatter/insert.js";

const equation = {role:"equation",autoNumber:true,text:"x^2"};
const table = {role:"table",cells:[["x","y"]],text:""};

test("inserting at the caret keeps inline math and pictures on their own side of the split",()=>{
  const paragraph = {
    role:"paragraph",id:"p",text:"a x^2 b \ue001 c y",
    inlineMath:[{start:2,expression:"x^2"},{start:12,expression:"y"}],
    inlinePictures:[{token:"\ue001"}]
  };
  const input = [paragraph];
  const {blocks,at} = insertBlock(input,{i:0,pos:3},table);
  assert.equal(at,1);
  assert.equal(blocks[0].text,"a x^2");
  assert.deepEqual(blocks[0].inlineMath,[paragraph.inlineMath[0]]);
  assert.deepEqual(blocks[0].inlinePictures,[]);
  assert.equal(blocks[1],table);
  assert.equal(blocks[2].text," b \ue001 c y");
  assert.deepEqual(blocks[2].inlineMath,[{start:7,expression:"y"}]);
  assert.deepEqual(blocks[2].inlinePictures,paragraph.inlinePictures);
  assert.notEqual(blocks[2].id,paragraph.id);
  assert.equal(input.length,1);
  assert.equal(paragraph.inlineMath[1].start,12);
});

test("insertion respects front matter and paired figure and table captions",()=>{
  const input = [{role:"title"},{role:"author"},{role:"affiliation"},
    {role:"figure"},{role:"caption",text:"Fig. 1"},
    {role:"caption",text:"Table I"},table];
  assert.equal(insertBlock(input,{i:0,pos:0},equation).at,3);
  assert.equal(insertBlock(input,{i:3,object:true},equation).at,5);
  const {blocks,at} = insertBlock(input,{i:5,pos:1},equation);
  assert.equal(at,7);
  assert.equal(blocks[at].text,"x^2  (1)");
  assert.equal(blocks[at+1].role,"paragraph");
  assert.equal(blocks[at+1].text,"");
});

test("new equations reserve imported labels without rewriting source references",()=>{
  const original={role:"equation",text:"x=y (1)"};
  const crop={role:"equationImage",sourceTag:"(3)"};
  const large={role:"equation",text:"x (9999999999999999999999999)"};
  const result=numberInsertions([original,equation,crop,large,equation]);
  assert.equal(result[0],original);
  assert.equal(result[1].text,"x^2  (2)");
  assert.equal(result[2],crop);
  assert.equal(result[4].text,"x^2  (4)");
  assert.deepEqual(numberInsertions(result),result);
});

test("image insertion rejects disguised content and excessive sizes before decoding",async()=>{
  await assert.rejects(pictureBlock(new File(["<svg/>"],"paper.png")),/PNG or JPEG/);
  await assert.rejects(pictureBlock({size:13000000}),/12 MB/);
  const bytes = new DataView(new ArrayBuffer(24));
  bytes.setUint32(0,0x89504e47);
  bytes.setUint32(4,0x0d0a1a0a);
  bytes.setUint32(16,8000);
  bytes.setUint32(20,5000);
  await assert.rejects(pictureBlock(new Blob([bytes])),/megapixels/);
});
