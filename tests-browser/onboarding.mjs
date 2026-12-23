// Exercise the published bundle. Never send feedback or a manuscript externally.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { Document, Paragraph, Packer } from "docx";
import JSZip from "jszip";

const server = process.env.LIPI_TEST_URL ? null : await preview({preview:{host:"127.0.0.1",port:0,open:false}});
const origin = process.env.LIPI_TEST_URL || "http://127.0.0.1:"+server.httpServer.address().port;
const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "chrome"});
try {
  const page = await browser.newPage({viewport:{width:1366,height:800}});
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on("pageerror",e => errors.push(e.message));
  await page.route("**/*",route => {
    const r = route.request();
    if (new URL(r.url()).origin === origin && r.method() === "GET" && !/\.onnx|\.wasm/.test(r.url())) return route.continue();
    errors.push(r.method()+" "+r.url().split("?")[0]);
    return route.abort();
  });
  await page.addInitScript(() => {
    window.open = url => { window.testTarget = url; };
    window.print = () => window.dispatchEvent(new Event("afterprint"));
  });
  const hidden = id => page.locator("#"+id).isHidden();
  const click = id => page.locator("#"+id).click();
  const state = key => page.evaluate(k=>localStorage.getItem("lipi_"+k),key);
  const title = page.locator("#pages .title").first();
  const exerciseDownload = async id => {
    await click("download");
    const wait = page.waitForEvent("download");
    await click(id);
    const item = await wait;
    assert.equal(await item.failure(),null);
    const chunks = [];
    for await (const chunk of await item.createReadStream()) chunks.push(chunk);
    const zip = await JSZip.loadAsync(Buffer.concat(chunks));
    assert(await hidden("downloads"));
    return zip.file(id === "tex" ? "main.tex" : "word/document.xml").async("string");
  };
  await page.goto(origin);
  await page.locator("#original .title").waitFor({state:"attached"});
  assert(await hidden("attribution") && await hidden("feedback"));
  assert.equal(await page.locator(".demoPrivacy").innerText(),"Formatted in your browser. Nothing is uploaded.");
  await page.waitForSelector('.desk[data-focus=example]');
  await click("pauseDemo");
  assert.equal(await page.locator(".desk").getAttribute("data-playing"),"false");
  assert.equal(await page.locator("#pauseDemo").getAttribute("aria-label"),"Play example");
  await click("pauseDemo");
  assert.equal(await page.locator(".desk").getAttribute("data-playing"),"true");
  for (const [width,height] of [[1366,800],[390,844],[360,640],[320,568]]) {
    await page.setViewportSize({width,height});
    for (const reducedMotion of ["reduce","no-preference"]) {
      await page.emulateMedia({reducedMotion});
      for (const selector of ["#choose",width>760?"#sample":"#mobileSample",".demoPrivacy","#example","#original"]) {
        const box = await page.locator(selector).boundingBox();
        assert(box && box.y+box.height <= height+1,selector+" clipped at "+width);
      }
      if (reducedMotion==="reduce") assert(await hidden("pauseDemo"));
      assert(await page.locator(".rawDraft").evaluate(el=>el.scrollHeight<=el.clientHeight));
    }
  }
  await page.setViewportSize({width:1260,height:800});
  await page.locator("#aiToggle input").click({force:true});
  const buffer = await Packer.toBuffer(new Document({sections:[{children:[
    "confidential optics experiment", "john smith", "department of engineering",
    "Abstract: We consider a simple experiment involving a camera.",
    "introduction", "This paragraph contains enough text to demonstrate the test.",
    "L = -sum y log p", "Table 1: accuracy comparison. CNN 95%, SVM 82%, Random Forest 78%.",
    "references", "Smith J, Doe J. Article title. Journal of Testing. 2022;46(3):100-115."
  ].map(text => new Paragraph(text))}]}));
  const file = {name:"PrivateDraft.docx",mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",buffer};
  await page.locator("#file").setInputFiles(file);
  await title.waitFor();
  assert.match(await title.innerText(),/Confidential Optics Experiment/);
  assert.equal(await page.locator("#pages table").last().locator("tr").count(),4);
  assert.match(await page.locator("#pages").innerText(),/TABLE I/);
  await page.getByRole("button",{name:"College",exact:true}).click();
  await page.getByRole("button",{name:"Thesis",exact:true}).click();
  assert.deepEqual(JSON.parse(await state("attribution")),{source:"College",intent:"Thesis"});
  await title.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Backup");
  await page.keyboard.press("Shift+Control+ArrowLeft");
  await click("bold");
  await page.reload();
  await title.waitFor();
  assert.match(await title.innerText(),/Backup/);
  assert(await hidden("attribution") && await hidden("feedback"));
  for (const action of ["escape","outside","toggle"]) {
    await click("download");
    if (action==="escape") await page.keyboard.press("Escape");
    if (action==="outside") await title.click();
    if (action==="toggle") await click("download");
    assert(await hidden("downloads"));
  }
  await click("download");
  await click("print");
  await click("pdfCancelled");
  assert.equal(await state("feedback_prompt_state"),null);
  const source = await exerciseDownload("tex");
  assert.match(source,/\\textbf\{Backup\}/);
  assert.match(source,/\\begin\{tabularx\}/);
  assert.equal(await state("feedback_prompt_state"),"shown");
  await page.keyboard.press("Shift+Tab");
  assert(await page.locator("#feedback a").evaluate(el=>document.activeElement===el));
  await page.keyboard.press("Tab");
  await page.getByLabel("5 stars").check();
  await page.fill("#feedbackText","Test & feedback?");
  await page.click("#feedbackSubmit button");
  const url = new URL(await page.evaluate(()=>window.testTarget));
  assert.equal(url.origin+url.pathname,"https://github.com/RavindranathTagor/lipi/issues/new");
  assert.equal(url.searchParams.get("body"),"Rating 5/5\n\nTest & feedback?");
  assert.doesNotMatch(decodeURIComponent(url.search),/private|optics|backup|smith/i);
  assert.equal(await state("feedback_prompt_state"),"submitted");
  const xml = await exerciseDownload("word");
  assert.match(xml,/<w:b\b[^>]*\/>[^]*?Backup/);
  assert(await hidden("feedback"));
  await click("back");
  await page.waitForSelector("#home");
  await page.reload();
  await page.waitForSelector("#original .title",{state:"attached"});
  assert(await hidden("workspace"));
  await page.evaluate(()=>localStorage.clear());
  await page.locator("#file").setInputFiles(file);
  await title.waitFor();
  await exerciseDownload("tex");
  assert(await hidden("attribution"));
  await page.keyboard.press("Escape");
  assert.equal(await state("feedback_prompt_state"),"dismissed");
  await exerciseDownload("tex");
  assert(await hidden("feedback"));
  await page.evaluate(()=>localStorage.removeItem("lipi_feedback_prompt_state"));
  await page.reload();
  await title.waitFor();
  await click("download");
  await click("print");
  await click("pdfSaved");
  assert.equal(await state("feedback_prompt_state"),"shown");
  await click("notNow");
  assert.equal(await state("feedback_prompt_state"),"dismissed");
  assert.deepEqual(errors,[]);
  if (server) {
    const failed = await browser.newPage();
    await failed.route("**/assets/latex-*.js", r=>r.abort());
    await failed.goto(origin);
    await failed.click("#sample");
    await failed.evaluate(()=>document.addEventListener("click",event => {
      if (event.target.matches("a[download]")) event.preventDefault();
    },true));
    await failed.click("#download");
    await failed.click("#word");
    await failed.waitForSelector("#exportError",{timeout:9000});
    assert.match(await failed.innerText("#exportError"),/download permissions/);
    assert(await failed.isHidden("#feedback"));
    await failed.click("#download");
    await failed.click("#tex");
    await failed.getByRole("alert").filter({hasText:"ZIP"}).waitFor({timeout:5000});
    assert(await failed.isHidden("#downloads") && await failed.isHidden("#feedback"));
    await failed.click("#back");
    await failed.waitForSelector("#home");
  }
  console.log("Passed demo, mobile, privacy, reload, menu dismissal, ZIP, Word, print cancellation and feedback.");
} finally {
  await browser.close();
  await server?.close();
}
