// npm run build, then node tests-browser/library.mjs. Only synthetic content
// enters this isolated Chrome profile. The same directory is reopened natively.
import assert from "node:assert/strict";
import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { Document, HeadingLevel, Packer, Paragraph } from "docx";
import { preview } from "vite";

const server = process.env.LIPI_TEST_URL ? null :
  await preview({preview:{host:"127.0.0.1",port:0,open:false}});
const url = new URL(process.env.LIPI_TEST_URL || "http://127.0.0.1:"+server.httpServer.address().port);
const profile = await mkdtempDisposable(join(tmpdir(),"lipi-library-"));
const desktop = {width:1366,height:840};
const errors = [];
let context, page;

async function launch() {
  context = await chromium.launchPersistentContext(profile.path,{
    channel:process.env.BROWSER_CHANNEL || "chrome",headless:true,serviceWorkers:"block",
    viewport:desktop,reducedMotion:"no-preference",
  });
  context.setDefaultTimeout(15000);
  await context.route("**/*",route => {
    const request = route.request(), target = new URL(request.url());
    if (target.origin === url.origin && request.method() === "GET" && !/\.(?:wasm|onnx)$/.test(target.pathname))
      return route.continue();
    errors.push(request.method()+" "+target.origin+target.pathname);
    return route.abort();
  });
  await context.routeWebSocket("**/*",socket => {
    errors.push("Unexpected WebSocket");
    socket.close();
  });
  page = context.pages()[0] || await context.newPage();
  page.on("pageerror",error => errors.push(error.message));
  await page.goto(url.href);
  await page.waitForSelector("#example .page");
  await page.evaluate(()=>document.fonts.ready);
}

async function checkSheet(parent) {
  const sheets = page.locator(parent+" .page");
  assert.equal(await sheets.count(),1);
  const result = await sheets.evaluate(node => {
    const columns = [...node.querySelectorAll(".column")];
    const ratio = node.offsetWidth/node.offsetHeight;
    const fill = columns.map(c => {
      const area = c.getBoundingClientRect();
      return (c.lastElementChild.getBoundingClientRect().bottom-area.top)/area.height;
    });
    const overflow = columns.some(c=>c.scrollHeight>c.clientHeight+1 || c.scrollWidth>c.clientWidth+1);
    const contents = [".title",".abstract",".heading",".equation",".figure img","table",".reference"];
    return {ratio,fill,overflow,complete:contents.every(selector=>!!node.querySelector(selector))};
  });
  assert(result.complete && !result.overflow,parent+" incomplete or overflowing");
  assert(Math.abs(result.ratio-210/297)<.002,parent+" is not A4");
  assert.equal(result.fill.length,2);
  assert(result.fill.every(n=>n>=.88 && n<=1.002),parent+" column fill "+result.fill);
  assert(Math.abs(result.fill[0]-result.fill[1])<.05,parent+" unbalanced "+result.fill);
  return result.fill;
}
async function checkMobile() {
  for (const [width,height] of [[320,568],[390,844]]) {
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:"reduce"});
    await page.waitForSelector("#pauseDemo",{state:"hidden"});
    await page.waitForFunction(()=>["original","example"].every(id=>{
      const el = document.getElementById(id);
      return Math.abs(el.clientWidth-el.querySelector("article").getBoundingClientRect().width)<2;
    }));
    const offscreen = await page.evaluate(() => {
      const selectors = ["#mast","#start","#original","#example","#choose","#mobileSample","#recent",
        "#recentList .openPaper","#recentList .removePaper","#clearRecent"];
      return selectors.filter(selector=>[...document.querySelectorAll(selector)].some(el=>{
        const r=el.getBoundingClientRect();
        return r.left < -1 || r.right > innerWidth+1;
      }));
    });
    assert.deepEqual(offscreen,[],"Mobile overflow at "+width);
    for (const id of ["choose","mobileSample"]) {
      const button = await page.locator("#"+id).boundingBox();
      assert(button && button.y+button.height<=height+1,id+" clipped at "+width);
    }
    await checkSheet("#example");
    const bar = page.locator(".demoControls");
    const positions = () => bar.locator(".stage").evaluateAll(buttons=>buttons.map(b=>b.getBoundingClientRect().x));
    const start = await positions();
    for (const name of ["write","image","table","equation","references"]) {
      await bar.locator('[data-view="'+name+'"]').click();
      assert.deepEqual(await positions(),start,"chapter buttons moved on "+name);
      const scene = page.locator('#film [data-scene="'+name+'"]');
      assert(await scene.isVisible());
      assert(await scene.locator(".clipBody").evaluate(node=>node.scrollWidth<=node.clientWidth+1 &&
        node.scrollHeight<=node.clientHeight+1),name+" clipped");
      assert.equal(await page.locator(".desk").getAttribute("data-playing"),"false");
    }
    assert.match(await page.locator(".clipBook").last().textContent(),/Cambridge University Press, 2015/);
    await bar.locator('[data-view="example"]').click();
  }
  await page.setViewportSize(desktop);
  await page.emulateMedia({reducedMotion:"no-preference"});
}
const count = n => page.waitForFunction(n=>document.querySelectorAll("#recentList .openPaper").length===n,n);
async function revise(suffix) {
  const title = page.locator("#pages .title").first();
  await title.click();
  await page.keyboard.press("End");
  await page.keyboard.type(suffix);
  assert((await title.textContent()).includes(suffix));
  // Go back immediately, before the debounce timer can finish.
  await page.click("#back");
  await page.waitForSelector("#home");
}

try {
  await launch();
  const fills = await checkSheet("#example");
  const raw = page.locator("#original .rawDraft");
  assert(await raw.evaluate(el=>el.scrollHeight<=el.clientHeight && el.scrollWidth<=el.clientWidth+1));
  assert.equal(await raw.locator(".title").innerText(),await page.locator("#example .title").innerText());
  await page.click(".stage[data-view=original]");
  await page.waitForSelector(".desk[data-focus=original][data-playing=false]");
  await page.click("#pauseDemo");
  await page.waitForSelector(".desk[data-playing=true][data-focus=example]");
  await page.click("#pauseDemo");
  assert.equal(await page.locator("#pauseDemo").getAttribute("aria-label"),"Play example");
  await page.click("#original .inspect");
  await page.waitForSelector("#detail .rawDraft");
  await page.click("#proofDialog [data-view=example]");
  await page.waitForFunction(()=>document.querySelector("#detail .page").getBoundingClientRect().width >
    1.5*document.querySelector("#example .page").getBoundingClientRect().width);
  await checkSheet("#detail");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#proofDialog",{state:"hidden"});
  await page.click("#example .inspect");
  await page.click("#editSample");
  await page.waitForSelector("#pages .page");
  const editorFill = await checkSheet("#pages");
  assert(editorFill.every((fill,i)=>Math.abs(fill-fills[i])<.01),"Sample layout diverged from preview");
  await page.click("#back");
  await page.waitForSelector("#recentEmpty");
  await count(0);
  await checkMobile();

  // A campaign link may open a particular example, never a user document.
  await page.goto(url.href+"#demo-image");
  await page.reload();
  await page.waitForSelector('[data-scene="image"] .clipPlot');
  await page.waitForFunction(()=>parseFloat(document.querySelector(".clipPicture").style.width)>230);
  await page.click("#pauseDemo");
  const width = () => page.locator(".clipPicture").evaluate(img=>img.style.width);
  const pausedWidth = await width();
  await page.waitForTimeout(400);
  assert.equal(await width(),pausedWidth);
  await page.click("#pauseDemo");
  await page.waitForSelector('[data-scene="table"] .clipCells .picked');
  await page.waitForFunction(()=>document.querySelector(".clipTally")?.textContent==="4 × 6");
  assert.equal(await page.locator(".clipTable td").count(),24);
  await page.click('.stage[data-view="equation"]');
  await page.waitForFunction(()=>document.querySelector(".clipField")?.textContent.includes("cos"));
  assert.equal(await page.locator(".clipFormula math").count(),1);
  await page.click('.stage[data-view="write"]');
  await page.waitForFunction(()=>document.querySelector(".clipIntro")?.textContent.includes("carry information"));
  await page.click('.stage[data-view="references"]');
  await page.waitForFunction(()=>document.querySelector(".clipBook em") &&
    document.querySelector(".clipBook:last-child")?.textContent.includes("Cambridge University Press"));
  await page.waitForSelector('.desk[data-focus="example"]');
  await count(0);

  await page.locator("#aiToggle input").click({force:true});
  const buffer = await Packer.toBuffer(new Document({sections:[{children:[
    new Paragraph({heading:HeadingLevel.TITLE,text:"Testing Local Recovery"}),
    new Paragraph("A. Author"),
    new Paragraph("Abstract: We measure a sample signal under fixed conditions."),
    new Paragraph("Introduction"),
    new Paragraph("This synthetic text should survive a full browser restart."),
  ]}]}));
  await page.setInputFiles("#file",{name:"local-draft.docx",buffer,
    mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
  await page.waitForSelector("#pages .title");
  if (await page.isVisible("#skip")) await page.click("#skip");
  await revise(" Revision");
  await count(1);
  await context.close();

  // Full process restart, with no exported storageState or copied session.
  await launch();
  await count(1);
  assert(await page.isHidden("#workspace"));
  await page.click("#recentJump");
  await page.locator("#recentList .openPaper").filter({hasText:"Revision"}).click();
  await page.waitForSelector("#pages .title");
  assert.match(await page.locator("#pages").innerText(),/survive a full browser restart/);
  await revise(" Two");
  await page.waitForSelector("#recentList .openPaper:has-text('Revision Two')");
  await count(1);
  await page.click("#sample");
  await revise(" Saved");
  await count(2);
  await checkMobile();

  const remove = page.locator("#recentList li").filter({hasText:"Revision Two"}).locator(".removePaper");
  await remove.click();
  await page.click("#forget button[value=cancel]");
  await count(2);
  await remove.click();
  await page.click("#confirmRemove button");
  await count(1);
  assert.match(await page.locator("#recentList").innerText(),/Saved/);
  await page.click("#clearRecent");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#forget",{state:"hidden"});
  await count(1);
  await page.click("#clearRecent");
  await page.click("#confirmRemove button");
  await page.waitForSelector("#recentEmpty");
  await count(0);
  assert.deepEqual(errors,[]);
  console.log("Passed two-sheet playback, editing chapters, deep links, pause, zoom, mobile layout, native Chrome restart, reopen, remove and clear. Column fill:",
    fills.map(value=>(value*100).toFixed(1)+"%").join(", "));
} finally {
  await context?.close();
  await server?.close();
  await profile.remove();
}
