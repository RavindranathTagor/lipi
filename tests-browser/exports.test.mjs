import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { labelBlocks, makeDocx, makeLatex, shiftMath } from "../formatter/export.js";

const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const block = (role, text = "", data = {}) => ({ role, text, ...data });
test("citation years stay in the source instead of resetting numbering", () => {
  const paper = ["2023. First", "[2021] Second", "(1998) Third", "[12] Fourth", "Fifth"]
    .map(text => block("reference",text));
  const labeled = labelBlocks(paper);
  assert.deepEqual(labeled.map(b => b.text),[
    "[1] 2023. First", "[2] [2021] Second", "[3] (1998) Third", "[12] Fourth", "[13] Fifth",
  ]);
  assert.deepEqual(labelBlocks(labeled),labeled);
});
test("numbered appendix headings do not acquire a second section label", async () => {
  const blocks = [block("heading","A Appendix"),block("subheading","A.1 Model Architecture")];
  assert.deepEqual(labelBlocks(blocks),blocks);
  const zip = await JSZip.loadAsync(await (await makeLatex(blocks)).arrayBuffer());
  const source = await zip.file("main.tex").async("string");
  assert(source.includes("\\section*{A Appendix}"));
  assert(source.includes("\\subsection*{A.1 Model Architecture}"));
});
test("LaTeX exports common mathematical operators and a Cyrillic font fallback", async () => {
  const zip = await JSZip.loadAsync(await (await makeLatex([
    block("title","Вимірювання"),block("paragraph","a ⊂ b ≪ c ‖ d ◻ e⁻")
  ])).arrayBuffer());
  const source = await zip.file("main.tex").async("string");
  for (const symbol of ["\\subset","\\ll","\\Vert","\\square","{}^{-}","\\setmainfont{Liberation Serif}","Вимірювання"])
    assert(source.includes(symbol));
});
test("text styles survive labeling, math, table cells and both exports", async () => {
  const blocks = [
    block("reference","Test x Journal",{
      inlineMath:[{start:5,expression:"x",parts:["x"]}],
      marks:[{start:7,end:14,italic:true}]
    }),
    block("caption","Table 4: Speed"),
    block("table","",{userTable:true,cells:[["One","Two"],["Same","Same"]],
      marks:[{cell:"1-1",start:0,end:4,bold:true,italic:true,underline:true}]}),
  ];
  const word = await JSZip.loadAsync(await (await makeDocx(blocks)).arrayBuffer());
  const xml = await word.file("word/document.xml").async("string");
  assert.match(xml,/<m:oMath>/);
  assert.match(xml,/TABLE IV\. Speed/);
  const styled = xml.match(/<w:r>[\s\S]*?<\/w:r>/g).filter(run=>run.includes("Same"));
  assert.equal(styled.length,2);
  assert.doesNotMatch(styled[0],/<w:u\b/);
  for (const name of ["b","i","u"]) assert(styled[1].includes("<w:"+name));
  const zip = await JSZip.loadAsync(await (await makeLatex(blocks)).arrayBuffer());
  const source = await zip.file("main.tex").async("string");
  assert(source.includes("\\textit{Journal}"));
  assert(source.includes("\\underline{\\textit{\\textbf{Same}}}"));
  assert(source.includes("TABLE IV. Speed"));
});
test("Word only keeps a figure with its own caption", async () => {
  const figure = block("figure","",{src:pixel,width:1,height:1});
  const doc = await JSZip.loadAsync(await (await makeDocx([
    figure,block("caption","Fig. 1. Overview"),figure,block("caption","Table II. Scores"),
    block("table","",{cells:[["Data","Score"],["Test","42"]]})
  ])).arrayBuffer());
  const xml = await doc.file("word/document.xml").async("string");
  const images = xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g).filter(p=>p.includes("<w:drawing>"));
  assert.equal(images.length,2);
  assert.match(images[0],/<w:keepNext\s*\/>/);
  assert.doesNotMatch(images[1],/<w:keepNext\s*\/>/);
  assert(!images[1].includes("Table II"));
});
test("inline math follows prefix edits and only the edited formula loses its tree", () => {
  const text = "x + y";
  const spans = [{start:0,expression:"x",parts:["x"]},{start:4,expression:"y",parts:["y"]}];
  assert.deepEqual(shiftMath(spans,text,"z + y"),[spans[1]]);
  assert.deepEqual(shiftMath(spans,text,"a + x + y").map(s=>s.start),[4,8]);
  const [abstract] = labelBlocks([block("abstract",text,{inlineMath:spans})]);
  assert.equal(abstract.text.slice(abstract.inlineMath[1].start),"y");
});
test("one caption can contain both a legacy image and native inline math", async () => {
  const item = block("caption","Table 1. \ue000 and x",{
    inlineMath:[{start:15, expression:"x",parts:["x"]}],
    inlinePictures:[{token:"\ue000",src:pixel,ptWidth:8,ptHeight:8}],
  });
  const zip = await JSZip.loadAsync(await (await makeDocx([item])).arrayBuffer());
  const xml = await zip.file("word/document.xml").async("string");
  assert.match(xml,/<m:oMath>/);
  assert.match(xml,/<w:drawing>/);
  assert(!xml.includes("\ue000"));
});
test("legacy symbols stay in their table cell in both downloads", async () => {
  const table = block("table","",{cells:[["A","B"],["2","\ue005 units"]],
    cellPictures:[{token:"\ue005",src:pixel,ptWidth:8,ptHeight:8}]});
  const doc = await JSZip.loadAsync(await (await makeDocx([table])).arrayBuffer());
  const xml = await doc.file("word/document.xml").async("string");
  assert.match(xml,/<w:tc>[^]*<w:drawing>[^]*units[^]*<\/w:tc>/);
  assert(!xml.includes("\ue005"));
  const latex = await JSZip.loadAsync(await (await makeLatex([table])).arrayBuffer());
  const src = await latex.file("main.tex").async("string");
  assert.match(src,/includegraphics.*figures\/cell-.*units/);
  assert(!src.includes("\ue005"));
});
test("author grids and publisher emblems remain separate from numbered research data", async () => {
  const blocks = [
    block("title","A Short Paper"),
    block("byline","",{cells:[["A. Rose","E. Finch"],["a@one.edu","e@two.edu"]]}),
    block("emblem","",{src:pixel,width:1,height:1}),
    block("source","Journal credit"),
    block("paragraph","Body text")
  ];
  const doc = await JSZip.loadAsync(await (await makeDocx(blocks)).arrayBuffer());
  const word = await doc.file("word/document.xml").async("string");
  const zip = await JSZip.loadAsync(await (await makeLatex(blocks)).arrayBuffer());
  const tex = await zip.file("main.tex").async("string");
  for (const text of [word,tex]) {
    assert.match(text,/a@one\.edu/);
    assert.match(text,/E\. Finch/);
    assert.match(text,/Journal credit/);
  }
  assert.match(word, /w:val="none"/);
  assert.match(tex, /source-2\.png/);
  assert.doesNotMatch(tex,/\\begin\{(table|figure)\}/);
});
const paper = [
  block("title", "Samples & Models"),
  block("author", "A. Researcher"),
  block("affiliation", "Example Institute"),
  block("abstract", "Abstract: A compact example."),
  block("keywords", "Index Terms—sampling, methods"),
  block("heading", "1. Introduction"),
  block("subheading", "1.1 Data"),
  block("paragraph", "The updated result is 12%."),
  block("equation", "x_(i)^(n) = (α)/(β)"),
  block("equation", "y = √(t)  (5)"),
  block("equation", "E = mc^2"),
  block("figure", "", { src: pixel, width: 1, height: 1 }),
  block("caption", "Fig. 1. Input."),
  block("heading", "II. Results"),
  block("subheading", "AI. Models"),
  block("caption", "TABLE I. Counts"),
  block("table", "", { cells: [["Trial", "Value"], ["A", "12%"]] }),
  block("heading", "Acknowledgment"),
  block("heading", "References"),
  block("reference", "[7] A. Writer, 2023."),
  block("reference", "B. Author, 2019."),
].map((entry, i) => ({ ...entry, id: "b" + i }));

async function unpack(blob) {
  return JSZip.loadAsync(await blob.arrayBuffer(), { checkCRC32: true });
}

test("invalid XML controls in PDF math and captions cannot corrupt a Word download", async () => {
  const blocks = [
    block("equation", "𝑦 = (α\u0003)/(β) + x_(i)\u0003"),
    block("figure", "", { src: pixel, width: 1, height: 1 }),
    block("caption", "Fig. 1. Plot\u000b"),
  ];
  const xml = await (await unpack(await makeDocx(blocks))).file("word/document.xml").async("string");
  assert.doesNotMatch(xml, /[\x00-\x08\x0b\x0c\x0e-\x1f]/);
  assert.match(xml, /𝑦/);
  assert.match(xml, /Plot\ufffd/);
  assert.match(xml, /α\ufffd/);
});

test("numbering is stable between the preview and export, including edited text", () => {
  const labeled = labelBlocks(paper);
  assert.deepEqual(labelBlocks(labeled), labeled);
  assert.equal(paper[5].text, "1. Introduction");
  assert.deepEqual(labeled.map(b => b.id), paper.map(b => b.id));
  assert.deepEqual(labeled.slice(3, 11).map(b => b.text), [
    "Abstract—A compact example.", "Keywords—sampling, methods",
    "I. Introduction", "A. Data", "The updated result is 12%.",
    "x_(i)^(n) = (α)/(β)  (1)", "y = √(t)  (5)", "E = mc^2  (6)",
  ]);
  assert.deepEqual(labeled.slice(13, 15).map(b => b.text), ["II. Results", "A. AI. Models"]);
  assert.deepEqual(labeled.slice(-4).map(b => b.text), [
    "Acknowledgment", "References", "[7] A. Writer, 2023.", "[8] B. Author, 2019.",
  ]);
  labeled[5].text = "I. Edited title";
  assert.equal(labelBlocks(labeled)[5].text, "I. Edited title");
});

test("Word export includes A4 sections, editable equations, a table and a figure", async () => {
  const blob = await makeDocx(labelBlocks(paper));
  assert.equal(blob.type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  const archive = await unpack(blob);
  const xml = await archive.file("word/document.xml").async("string");
  assert.match(xml, /Samples &amp; Models/);
  assert.match(xml, /<w:sz w:val="48"\/>/);
  assert.match(xml, /<w:pgSz [^>]*w:w="11906"[^>]*w:h="16838"/);
  assert.match(xml, /<w:cols [^>]*w:num="1"/);
  assert.match(xml, /<w:cols [^>]*w:space="360"[^>]*w:num="2"/);
  assert.match(xml, /<w:type w:val="continuous"/);
  assert.match(xml, /I\. Introduction/);
  assert.equal(xml.match(/<m:oMath>/g)?.length, 3);
  for (const tag of ["m:f", "m:sSubSup", "m:sSup", "m:rad", "w:tbl", "w:drawing"])
    assert.ok(xml.includes("<" + tag + ">"), tag);
  assert.match(xml, /<w:tbl>.*12%.*<\/w:tbl>/s);
  assert.equal(archive.file(/^word\/media\/.*\.png$/).length, 1);
  assert.match(xml, /\[8\] B\. Author/);
});

test("LaTeX archive uses IEEE conference A4 and contains just the source and its images", async () => {
  const archive = await unpack(await makeLatex(labelBlocks(paper)));
  assert.deepEqual(archive.file(/./).map(f => f.name).sort(), ["figures/figure-1.png", "main.tex"]);
  const tex = await archive.file("main.tex").async("string");
  assert.ok(tex.startsWith("\\documentclass[conference,a4paper]{IEEEtran}"));
  assert.ok(tex.includes("\\title{Samples \\& Models}"));
  assert.ok(tex.includes("\\section{Introduction}"));
  assert.ok(tex.includes("\\section*{References}"));
  assert.ok(tex.includes("x_{i}^{n} = \\frac{"));
  assert.ok(tex.includes("\\sqrt{t}"));
  assert.ok(tex.includes("\\tag{6}"));
  assert.ok(tex.includes("\\begin{tabularx}"));
  assert.ok(tex.includes("12\\%"));
  assert.equal(tex.match(/Fig\. 1\. Input\./g)?.length, 1);
  assert.equal(tex.match(/TABLE I\. Counts/g)?.length, 1);
  assert.match(tex, /\\includegraphics.*\{figures\/figure-1\.png\}/);
});

test("user text stays literal in XML and LaTeX, including equations and table cells", async () => {
  const source = "\\input{file} ^^5c <w:fldSimple/> \\end{document} $ & #";
  const blocks = [
    block("title", source), block("equation", source), block("table", "", { cells: [[source]] }),
  ];
  const word = await unpack(await makeDocx(blocks));
  const xml = await word.file("word/document.xml").async("string");
  assert.equal(xml.match(/&lt;w:fldSimple\/&gt;/g)?.length, 3);
  assert.ok(!xml.includes("<w:fldSimple"));
  const archive = await unpack(await makeLatex(blocks));
  const tex = await archive.file("main.tex").async("string");
  assert.equal(tex.match(/\\end\{document\}/g)?.length, 1);
  assert.equal(tex.match(/\\textbackslash\{\}input/g)?.length, 3);
  assert.doesNotMatch(tex, /\\input|\^\^/);
});

test("exports refuse externally linked figures and invalid image data", async () => {
  for (const generate of [makeDocx, makeLatex]) {
    for (const src of ["https://example.invalid/file.png", "data:image/png;base64,YQ=="])
      await assert.rejects(generate([block("figure", "", { src })]), /PNG or JPEG/);
  }
});
