import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { readManuscript } from "../formatter/import.js";
import { classify, clean, roleOf } from "../formatter/readers/structure.js";
import { arrangeFront } from "../formatter/readers/front.js";

const row = (text, style = {}) => ({ text, ...style });
const roles = rows => classify(rows).map(b => b.role);

test("credits stay attached without forcing a title and author grid into the first column", () => {
  const source = row("Journal of Materials", {role:"paragraph"});
  const badge = row("", {role:"figure",width:90,height:72,src:"data:image/png;base64,AAAA"});
  const title = row("Tracking Material Properties", {role:"title"});
  const grid = row("", {role:"table", cells:[["A. West","H. Lee"],["a@one.edu","h@two.edu"]]});
  const data = row("", {role:"table",cells:[["Sample","Temperature"],["A","23"]]});
  const input = [source,badge,title,grid,data];
  const output = arrangeFront(input);
  assert.deepEqual(output.map(b => b.role),["title","byline","source","emblem","table"]);
  assert.deepEqual(output[1].cells, grid.cells);
  assert.equal(output[2].text,source.text);
  assert.equal(output[3].src,badge.src);
  assert.equal(input[3].role,"table");
  assert.equal(arrangeFront([title,data])[1].role,"table");
  assert.equal(arrangeFront([title,row("Abstract", {role:"abstract"}),grid])[2].role,"table");
});

test("front matter follows the manuscript title and retains separately labelled summaries", () => {
  const input = [
    row("International Journal of Systems", { size: 26 }),
    row("Measuring Storm Water", { size: 18, center: true }),
    row("A. Medina"),
    row("Department of Biology, Example University"),
    row("Abstract:"),
    row("We measured twelve basins."),
    row("Index Terms—"),
    row("rainfall, soil"),
    row("I. Introduction"),
    row("The samples cover two years."),
  ];
  const result = classify(input);
  assert.deepEqual(result.map(b => b.role), [
    "paragraph", "title", "author", "affiliation", "abstract", "keywords", "heading", "paragraph",
  ]);
  assert.equal(result[4].text, "Abstract: We measured twelve basins.");
  assert.equal(result[5].text, "Index Terms— rainfall, soil");
  assert.deepEqual(result.map(b => b.id), result.map((_, i) => "b" + (i + 1)));
  assert.equal(input[4].text, "Abstract:");
});

test("numbered headings distinguish IEEE subsections, outline styles and ordinary lists", () => {
  assert.deepEqual(roles([
    row("I. Introduction"),
    row("A. Sample Preparation"),
    row("II. Experimental Design"),
    row("3. Results"),
    row("3.1. Error Analysis"),
    row("3.1.2 Repeatability"),
    row("Measurements", { level: 0 }),
    row("Winter", { level: 1 }),
    row("1. Record a reading", { list: true }),
    row("2. Close the valve."),
    row("2019 observations were included."),
  ]), [
    "heading", "subheading", "heading", "heading", "subheading", "subheading",
    "heading", "subheading", "paragraph", "paragraph", "paragraph",
  ]);
});

test("a heading style used for a title preserves the initials in its byline", () => {
  assert.deepEqual(roles([
    row("Assessment of River Water", { level: 0, size: 18 }),
    row("C. Perez"),
    row("D. Gupta"),
    row("College of Science"),
    row("Abstract: A small pilot."),
    row("I. Methods"),
    row("C. Monitoring Stations"),
  ]), ["title", "author", "author", "affiliation", "abstract", "heading", "subheading"]);
});

test("automatically numbered Word section titles remain distinct from ordinary list items", () => {
  const numbered = { list: true, bold: true };
  assert.deepEqual(roles([
    row("1. INTRODUCTION", numbered),
    row("2. INSTRUMENT CALIBRATION", numbered),
    row("1. Collect readings", numbered),
    row("2. COOL THE SAMPLE.", numbered),
    row("3. Conclusion", numbered),
    row("4. Record Results", { list: true }),
  ]), ["heading", "heading", "paragraph", "paragraph", "heading", "paragraph"]);
});

test("caption labels and references to figures in prose stay distinct", () => {
  for (const label of ["Fig. 1. Sampling point.", "Figure 2: Gauge.", "TABLE IV", "Table 2.3. Trials"])
    assert.equal(roleOf(label), "caption", label);
  for (const prose of ["Figure 2 shows the valve.", "Table IV lists all sites.", "Fig. 3 is missing."])
    assert.equal(roleOf(prose), "paragraph", prose);
  assert.equal(roleOf("Map of the site", { caption: true }), "caption");
  assert.equal(roleOf("x = y + 4"), "equation");
  assert.equal(roleOf("The parameter x = 4 here."), "paragraph");
});

test("bibliography joins wrapped citations through page breaks and stops at an appendix", () => {
  const result = classify([
    row("References–"),
    row("[7] A. Author,", { page: 2 }),
    row("River studies, 2020.", { page: 3 }),
    row("[8] B. Scholar, 2021."),
    row("9. Atlas of Water"),
    row("Appendix A"),
    row("Additional measurements."),
  ]);
  assert.deepEqual(result.map(b => b.role), [
    "heading", "reference", "reference", "reference", "heading", "paragraph",
  ]);
  assert.equal(result[1].text, "[7] A. Author, River studies, 2020.");
  assert.equal(result[3].text, "9. Atlas of Water");
});

test("a lettered appendix ends a bibliography before its prose and tables receive citation numbers", () => {
  const rows = [
    row("References"),
    row("[4] A. Author. Calibration studies,", {page: 4}),
    row("2022.", {page: 4}),
    row("[5] B. Author. Field measurements, 2023.", {page: 4}),
    row("A. Calibration Procedures", {page: 5}),
    row("We document the calibration steps used in the trials."),
    row("[2] and [4] describe earlier work."),
    row("Trial 1 2 3"),
    row("Table I. Raw measurements"),
  ];
  const result = classify(rows);
  assert.deepEqual(result.map(b => b.role), [
    "heading", "reference", "reference", "subheading", "paragraph", "paragraph", "paragraph", "caption",
  ]);
  assert.equal(result[1].text, "[4] A. Author. Calibration studies, 2022.");
  assert.equal(result[2].text, rows[3].text);
});

test("biographies after numbered citations stay separate from the final source", () => {
  const result = classify([
    row("REFERENCES"),
    row("[1] A. Author. Measuring tides, 2020."),
    row("AUTHORS"),
    row("A marine scientist leads this project."),
  ]);
  assert.deepEqual(result.map(b => b.role), ["heading", "reference", "heading", "paragraph"]);
  assert.equal(result[1].text, "[1] A. Author. Measuring tides, 2020.");
});

test("tables and figures retain their payloads outside numbered reference lists", () => {
  const figure = row("", { role: "figure", src: "data:image/png;base64,AA==", width: 48, height: 12 });
  const table = row("", { role: "table", cells: [["Trial", "Value"], ["A", "−2.4"]] });
  const result = classify([row("Bibliography"), row("[1] Source."), figure, row("Fig. 1. Map."), table]);
  assert.deepEqual(result[2], { id: "b3", ...figure });
  assert.equal(result[3].role, "caption");
  assert.deepEqual(result[4], { id: "b5", ...table });
});

test("empty input, control characters and incomplete labels do not create manuscript text", () => {
  assert.equal(clean("  α\u0000   β\u200b\nsoil\u00adwater "), "α β soilwater");
  assert.deepEqual(classify([]), []);
  assert.deepEqual(classify([row(""), row("----------")]), []);
  assert.deepEqual(roles([row("Abstract"), row("Introduction")]), ["abstract", "heading"]);
  assert.deepEqual(roles([row("III. Thermal Drift")]), ["heading"]);
  assert.deepEqual(roles([row("TABLE VI. Data")]), ["caption"]);
});

test("invalid, empty, oversized and unsupported uploads fail before reading bytes", async () => {
  let reads = 0;
  const file = { name: "data.pdf", size: 1, arrayBuffer() { reads++; } };
  for (const input of [null, {}, { ...file, name: null }, { ...file, size: 0 },
    { ...file, size: 32 * 1024 * 1024 + 1 }, { ...file, name: "data.pdf.exe" }]) {
    await assert.rejects(readManuscript(input), /PDF or DOCX/);
  }
  assert.equal(reads, 0);
});

test("damaged documents and unsupported declarations show a readable recovery action", async () => {
  await assert.rejects(readManuscript(new File(["broken"], "invalid.docx")), /Save a fresh copy or upload a PDF/);
  const zip = new JSZip();
  zip.file("word/document.xml", "<!DOCTYPE document><document/>");
  const file = new File([await zip.generateAsync({ type: "uint8array" })], "example.DOCX");
  await assert.rejects(readManuscript(file), /Save a new DOCX or upload a PDF/);
});
