// End-to-end check against the built app. No manuscript fixtures or cloud calls.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";
import JSZip from "jszip";
import { Document, HeadingLevel, Packer, Paragraph, Table, TableRow, TableCell } from "docx";

const server = await preview({ preview:{host:"127.0.0.1",port:0,open:false} });
const origin = "http://127.0.0.1:" + server.httpServer.address().port;
let browser;
try {
  browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "chrome",headless:true});
  const page = await browser.newPage({viewport:{width:1366,height:825}});
  const failures = [];
  const modelRequests = [];
  page.on("pageerror",e => failures.push(e.message));
  page.on("console",msg => { if (msg.type() === "error") failures.push(msg.text()); });
  page.on("request",r => {
    if (!/^https?:/.test(r.url())) return;
    if (new URL(r.url()).origin !== origin || r.method() !== "GET") failures.push(r.url());
    if (r.url().endsWith(".onnx")) modelRequests.push(r.url());
  });
  await page.goto(origin);
  await page.locator("#aiToggle input").waitFor({state:"attached"});
  const file = page.locator("#file");
  const terms = "The data illustrate the result at three scales. ";
  const document = new Document({sections:[{children:[
    new Paragraph({heading:HeadingLevel.TITLE,text:"A Test of Continuous Editing"}),
    new Paragraph("A. Writer"),
    new Paragraph("Abstract: We evaluate an example document across several pages."),
    new Paragraph("Introduction"),
    new Paragraph("This sentence exists to test editing in a short paragraph."),
    new Paragraph("Concluding observations"),
    new Paragraph(terms.repeat(130)),
    new Table({rows:["Temperature","26"].map(v => new TableRow({children:[v,"Units"].map(c =>
      new TableCell({children:[new Paragraph(c)]}))}))}),
    new Paragraph("References"),
    new Paragraph('[1] A. Researcher, "Example", 2024.')
  ]}]});
  const buffer = await Packer.toBuffer(document);
  const draft = {name:"draft.docx",mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",buffer};
  await file.setInputFiles(draft);
  const sheet = page.locator("#pages");
  await sheet.waitFor();
  assert.equal(modelRequests.length,1,"The model must run on a plausible ambiguous heading");
  assert.match(await sheet.innerText(),/II\. Concluding observations/);
  const pages = await sheet.locator(".page").count();
  assert(pages >= 2);
  assert.equal(await sheet.locator(".column").evaluateAll(items =>
    items.some(el => el.scrollHeight > el.clientHeight+2 || el.scrollWidth > el.clientWidth+2)),false);
  const typeAtEnd = async (locator,text) => {
    await locator.click();
    await page.keyboard.press("End");
    await page.keyboard.type(text);
    await page.waitForTimeout(500);
  };
  const title = sheet.locator(".title").first();
  await typeAtEnd(title," Revised");
  await page.keyboard.press("Control+z");
  assert.doesNotMatch(await title.innerText(),/Revised/);
  await page.keyboard.press("Control+y");
  assert.match(await title.innerText(),/Revised/);
  await sheet.locator(".paragraph").first().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("New paragraph");
  await page.waitForTimeout(500);
  await typeAtEnd(sheet.locator("td").first()," Celsius");
  await page.click("#outlineToggle");
  await page.click("#outline .jump-title");
  await page.selectOption("#zoom","1.25");
  for (const [id,path] of [["word","word/document.xml"],["tex","main.tex"]]) {
    await page.click("#download");
    const pending = page.waitForEvent("download");
    await page.click("#" + id);
    const stream = await (await pending).createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const output = await JSZip.loadAsync(Buffer.concat(chunks));
    const text = await output.file(path).async("string");
    for (const value of ["Revised","New paragraph","Celsius"]) assert(text.includes(value),id+" lost "+value);
    assert.equal(text.split("three scales").length-1,130);
  }
  const pdf = await page.pdf({preferCSSPageSize:true});
  const pdfText = pdf.toString("latin1");
  assert.equal((pdfText.match(/\/Type\s*\/Page\b/g) || []).length,pages);
  assert.match(pdfText,/\/MediaBox\s*\[0 0 59[45]\.\d+ 84[12]\.\d+/);
  await page.click("#back");
  await page.click('button[value="leave"]');
  await page.locator("#aiToggle").waitFor({state:"visible"});
  await page.locator("#aiToggle input").click({force:true});
  assert.equal(await page.locator("#aiToggle input").isChecked(),false);
  await file.setInputFiles({name:"download.pdf",mimeType:"application/pdf",buffer:pdf});
  await sheet.waitFor();
  assert.match(await sheet.innerText(),/New paragraph/);
  assert.equal(modelRequests.length,1);
  await page.click("#back");
  await page.setViewportSize({width:375,height:790});
  await page.click("#mobileSample");
  await sheet.waitFor();
  assert.equal(await page.locator("#zoom").inputValue(),"0");
  assert(await page.locator("#viewport").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  assert.deepEqual(failures,[]);
  console.log("Passed browser AI, DOCX, editing, undo, table, outline, A4 print, Word, LaTeX, PDF import, network and mobile checks.");
} finally {
  await browser?.close();
  await server.close();
}
