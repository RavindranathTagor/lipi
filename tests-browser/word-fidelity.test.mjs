import assert from "node:assert/strict";
import { after, test } from "node:test";
import { build } from "vite";
import { chromium } from "playwright-core";
import JSZip from "jszip";
import { makeDocx, makeLatex } from "../formatter/export.js";
import { classify } from "../formatter/readers/structure.js";
import { rowGroups, tableGrid } from "../formatter/table-grid.js";
import { resolveMetafilePositions } from "../formatter/readers/legacy-pictures.js";

test("legacy equation glyphs use the last MoveTo only when the file enables current position", () => {
  const data = new DataView(new ArrayBuffer(40+8+10+16));
  for (const [p,n,op] of [[40,8,0x012e],[48,10,0x0214],[58,16,0x0a32]]) {
    data.setUint32(p,n/2,true);
    data.setUint16(p+4,op,true);
  }
  data.setInt16(54,321,true);
  data.setInt16(56,-17,true);
  data.setUint16(46,24,true);
  resolveMetafilePositions(data,true);
  assert.equal(data.getUint32(64,true),0);
  data.setUint16(46,25,true);
  resolveMetafilePositions(data,true);
  assert.equal(data.getInt16(64,true),321);
  assert.equal(data.getInt16(66,true),-17);
  data.setUint32(58,27,true);
  assert.throws(()=>resolveMetafilePositions(data,true),/Invalid metafile/);
});

test("a numbered caption in a table appendix cannot become a manuscript title", () => {
  const doc = classify([{text:"Table-3: Observed data"}, {role:"table",text:"",cells:[["a","b"]]}]);
  assert.deepEqual(doc.map(b=>b.role),["caption","table"]);
});

test("a multi-glyph equation run retains explicit advances across other operands", () => {
  const data = new DataView(new ArrayBuffer(40+10+24));
  data.setUint32(40,5,true);
  data.setUint16(44,0x020c,true);
  data.setInt16(48,1000,true);
  data.setUint32(50,12,true);
  data.setUint16(54,0x0a32,true);
  data.setUint16(60,3,true);
  data.setInt16(68,250,true);
  data.setInt16(70,500,true);
  assert.deepEqual(resolveMetafilePositions(data,true),[[0,.25,.75]]);
});

// Run the real XML reader with the browser's native namespace and Blob APIs.
// Bundle in memory and inject it into a blank page. No server or downloads.
let browser, page;
after(async () => browser?.close());
async function reader(t) {
  if (page) return page;
  try {
    browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome", headless: true });
  } catch (error) {
    if (!/not found|doesn't exist/i.test(error.message)) throw error;
    t.skip("A local Chromium browser is required for DOCX import.");
    return;
  }
  const [bundle] = await build({ configFile: false, logLevel: "error", build: {
    write: false, lib: { entry: "formatter/readers/docx.js", formats: ["iife"], name: "docxReader" },
  } });
  page = await browser.newPage();
  await page.route("**/*", route => route.abort());
  await page.addScriptTag({ content: bundle.output[0].code });
  return page;
}

async function read(body) {
  const zip = new JSZip();
  zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><w:body>' +
    body + "</w:body></w:document>");
  return extract(await zip.generateAsync({type:"base64"}));
}

async function extract(data) {
  return classify(await page.evaluate(bytes => docxReader.extract(
    Uint8Array.from(atob(bytes), char => char.charCodeAt(0)), () => {}), data));
}

async function outputs(blocks) {
  const bytes = await (await makeDocx(blocks)).arrayBuffer();
  const doc = await JSZip.loadAsync(bytes, {checkCRC32:true});
  const zip = await JSZip.loadAsync(await (await makeLatex(blocks)).arrayBuffer(), {checkCRC32:true});
  return { word: await doc.file("word/document.xml").async("string"),
    tex: await zip.file("main.tex").async("string"), bytes: Buffer.from(bytes).toString("base64") };
}

const cell = (content, props = "") =>
  "<w:tc><w:tcPr>" + props + "</w:tcPr><w:p>" + content + "</w:p></w:tc>";
const text = value => "<w:r><w:t>" + value + "</w:t></w:r>";
const atom = value => "<m:r><m:t>" + value + "</m:t></m:r>";
const math = expr => "<m:oMath>" + expr + "</m:oMath>";

test("spanning cells group connected rows, still exposing empty positions for editing", async () => {
  const cells = [["A","",""],["","B",""],["","","C"],["D","E","F"]];
  const merges = [{row:0,col:0,rowSpan:2,colSpan:1}, {row:1,col:1,rowSpan:2,colSpan:1}];
  const grid = tableGrid({cells, merges});
  assert.deepEqual([...rowGroups(grid)].map(g => g.length), [3,1]);
  assert.deepEqual(grid[1].filter(c => !c.continuation).map(c => c.col), [1,2]);
  assert.throws(() => tableGrid({cells,merges:[{row:0,col:0,rowSpan:2,colSpan:2}]}), /cover/);
  const {tex} = await outputs([{role:"table",cells,merges}]);
  assert.match(tex, /\\cline\{2-3\}/);
  assert.match(tex, /\\cline\{1-1\}\\cline\{3-3\}/);
});

test("Word spans and skipped positions survive import, edits and export", async t => {
  if (!await reader(t)) return;
  const span = '<w:gridSpan w:val="2"/>';
  const [block] = await read("<w:tbl><w:tblGrid>" + "<w:gridCol/>".repeat(5) + "</w:tblGrid>" +
    "<w:tr>" + cell(text("A"), span + '<w:vMerge w:val="restart"/>') +
    cell("") + cell(text("B"), '<w:hMerge w:val="restart"/>') + cell("", "<w:hMerge/>") + "</w:tr>" +
    "<w:tr>" + cell("", span + "<w:vMerge/>") + cell(text("C")) + cell("") + cell(text("D")) + "</w:tr>" +
    '<w:tr><w:trPr><w:gridBefore w:val="1"/><w:gridAfter w:val="2"/></w:trPr>' +
    "<w:sdt><w:sdtContent>" + cell(text("E")) + "</w:sdtContent></w:sdt>" + cell("") +
    "</w:tr></w:tbl>");
  assert.deepEqual(block.cells, [["A","","","B",""],["","","C","","D"],["","E","","",""]]);
  assert.deepEqual(block.merges, [{row:0,col:0,rowSpan:2,colSpan:2},{row:0,col:3,rowSpan:1,colSpan:2}]);
  block.cells[0][0] = "Edited";
  block.cells[1][3] = "Added";
  const {word, tex, bytes} = await outputs([block]);
  assert.equal(word.match(/<w:gridSpan w:val="2"/g)?.length, 3);
  assert.match(word, /<w:vMerge w:val="restart"/);
  assert.match(word, /<w:vMerge w:val="continue"/);
  assert.equal(tex.match(/\\multicolumn\{2\}/g)?.length, 3);
  assert.match(tex, /\\multirow\{2\}\{=\}.*Edited/);
  assert.match(tex, /\\cline\{3-5\}/);
  const [roundTrip] = await extract(bytes);
  assert.deepEqual(roundTrip.cells, block.cells);
  assert.deepEqual(roundTrip.merges, block.merges);
  await assert.rejects(read("<w:tbl><w:tr>" + cell("", '<w:gridSpan w:val="99999999"/>') +
    "</w:tr></w:tbl>"), /too complex/);
});

const script = "<m:sSubSup><m:e>" + atom("x") + "</m:e><m:sub>" + atom("i") +
  "</m:sub><m:sup>" + atom("2") + "</m:sup></m:sSubSup>";
const fraction = "<m:f><m:num>" + script + "</m:num><m:den><m:rad><m:deg>" + atom("3") +
  "</m:deg><m:e>" + atom("n") + "</m:e></m:rad></m:den></m:f>";

test("nested OMML, blank matrix entries and existing equation tags round-trip without stale edits", async t => {
  if (!await reader(t)) return;
  const sum = '<m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr><m:sub>' + atom("i=1") +
    "</m:sub><m:sup>" + atom("N") + "</m:sup><m:e>" + fraction + "</m:e></m:nary>";
  const matrix = '<m:d><m:dPr><m:begChr m:val="["/><m:endChr m:val="]"/></m:dPr><m:e><m:m>' +
    "<m:mr><m:e>" + atom("a") + "</m:e><m:e/></m:mr>" +
    "<m:mr><m:e>" + atom("b") + "</m:e><m:e>" + atom("c") + "</m:e></m:mr></m:m></m:e></m:d>";
  const [block] = await read("<w:p>" + math(sum + atom(" = ") + matrix) +
    "<w:r><w:tab/></w:r>" + text("(4b)") + "</w:p>");
  assert.equal(block.role, "equation");
  assert.equal(block.math.parts[0].body[0].denominator[0].degree[0], "3");
  assert.deepEqual(block.math.parts[2].body[0].matrix[0][1], []);
  const {word, tex, bytes} = await outputs([block]);
  for (const tag of ["nary", "f", "sSubSup", "rad", "m", "d"]) assert(word.includes("<m:" + tag + ">"));
  assert.match(tex, /\\sum_\{i=1\}\^\{N\}\{\\frac/);
  assert.match(tex, /\\sqrt\[\{3\}\]\{n\}/);
  assert.match(tex, /\\begin\{matrix\}\{a\} & \{\}/);
  assert.match(tex, /\\tag\{4b\}/);
  assert.deepEqual((await extract(bytes))[0].math, block.math);
  block.text = "a = b (4b)";
  const edited = await outputs([block]);
  assert.doesNotMatch(edited.word, /<m:nary>/);
  assert.doesNotMatch(edited.tex, /\\sum/);
  assert.match(edited.tex, /a = b/);
});

test("inline math respects prose, real tables and equation numbering grids", async t => {
  if (!await reader(t)) return;
  const source = "<w:p>" + text("An Example Study") + "</w:p><w:p>" + text("Introduction") + "</w:p>" +
    "<w:p>" + text("x and ") + math(atom("x")) + text(" occur in ") + math(fraction) + text(".") + "</w:p>" +
    "<w:tbl><w:tr>" + cell("") + cell(math(fraction)) + cell(text("(6)")) + "</w:tr></w:tbl>" +
    "<w:tbl><w:tr>" + cell(text("Actual data")) + cell(math(script)) + "</w:tr></w:tbl>";
  const blocks = await read(source);
  assert.equal(blocks[2].inlineMath[0].start, 6);
  assert.equal(blocks[3].role, "equation");
  assert.equal(blocks[4].role, "table");
  const {word, tex} = await outputs(blocks);
  assert.equal(word.match(/<m:oMath>/g)?.length, 4);
  assert.equal(word.match(/<w:tbl>/g)?.length, 1);
  assert.match(tex, /x and \\\(x\\\) occur in \\\(\\frac/);
  assert.match(tex, /\\tag\{6\}/);
  assert.match(tex, /Actual data.*\\\(\{x\}_\{i\}\^\{2\}/);
});

test("preserved image blocks carry embedded labels without synthetic captions", async () => {
  const src = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const {word, tex} = await outputs([
    {role:"tableImage", src}, {role:"equationImage", src, sourceTag:"(4)"},
    {role:"equation", text:"z = 1"},
  ]);
  assert.equal(word.match(/<w:drawing>/g)?.length, 2);
  assert.match(tex, /figures\/table-0\.png/);
  assert.match(tex, /figures\/equation-1\.png/);
  assert.doesNotMatch(tex, /\\begin\{figure\}|\\tag\{4\}/);
  assert.match(tex, /\\tag\{5\}/);
});
