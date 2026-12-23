// Real contenteditable, range, print-area and toolbar interactions.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const server = await createServer({server:{host:"127.0.0.1",port:0,open:false,hmr:false}});
let browser;
try {
  await server.listen();
  const origin = "http://127.0.0.1:"+server.httpServer.address().port;
  browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "chrome",headless:true});
  const page = await browser.newPage({viewport:{width:1300,height:1000}});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror",e => errors.push(e.message));
  await page.route("**/*",r => r.request().url().startsWith(origin+"/") ? r.continue() : r.abort());
  await page.goto(origin);
  await page.click("#sample");
  const image = page.locator("#pages [data-object]").first();
  const png = Buffer.from((await image.getAttribute("src")).split(",")[1],"base64");
  const imageBox = () => image.evaluate(el => {
    const wrap = el.closest(".figure");
    const front = el.closest(".page").querySelector(".front").getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return {top:box.top-front.bottom,width:box.width,heading:wrap.previousElementSibling?.className,
      caption:wrap.nextElementSibling?.className};
  });
  await image.click();
  const before = await imageBox();
  await page.click("#smaller");
  const after = await imageBox();
  assert(after.width < before.width);
  assert(after.top >= 0 && after.top === before.top);
  assert.equal(after.heading,"heading");
  assert.equal(after.caption,"caption");
  await page.click("#undo");
  assert.deepEqual(await imageBox(),before);

  const paper = () => page.evaluate(async() => (await import("/editor.js")).getPaper());
  const gaps = await page.evaluate(async() => {
    const {openPaper} = await import("/editor.js");
    openPaper([
      ["title","Field measurements"],["author","A. Scholar"],["abstract","Observations from two field sites."],
      ["heading","Method"],["paragraph","First we measured the properties of the sample. ".repeat(4)],
      ["heading","Results"],["paragraph","The results showed a significant change. ".repeat(5)]
    ].map(([role,text],i) => ({id:String(i),role,text})));
    const root = document.querySelector("#pages");
    root.addEventListener("lipi-change",() => { root.dataset.changes = (+root.dataset.changes || 0)+1; });
    return [...root.querySelectorAll(".column")].map(col => col.getBoundingClientRect().bottom -
      col.lastElementChild.getBoundingClientRect().bottom);
  });
  assert.equal(gaps.length,2);
  assert.equal(await page.locator("#pages .front .abstract").count(),1);
  assert(Math.abs(gaps[0]-gaps[1]) < 80);
  const first = page.locator("#pages .paragraph").first();
  const original = await paper();
  await first.evaluate(el => {
    el.closest("#pages").focus();
    getSelection().setBaseAndExtent(el.firstChild,0,el.firstChild,5);
  });
  for (const key of ["b","i","u"]) await page.keyboard.press("Control+"+key);
  assert.deepEqual((await paper())[4].marks,[{start:0,end:5,bold:true,italic:true,underline:true}]);
  assert.equal(await first.locator(".marked").textContent(),"First");
  await page.click("#italic");
  assert.deepEqual((await paper())[4].marks,[{start:0,end:5,bold:true,underline:true}]);
  for (let i=0;i<4;i++) await page.click("#undo");
  assert.deepEqual(await paper(),original);
  assert.equal(await page.getAttribute("#pages","data-changes"),"8");
  await page.click("#redo");
  assert.equal(await first.locator(".marked").textContent(),"First");
  await page.click("#undo");

  await page.keyboard.type("Start ");
  await page.waitForTimeout(1050);
  await page.keyboard.type("after a pause. ");
  assert((await paper())[4].text.startsWith("Start after a pause. First"));
  await page.click("#undo");
  assert.deepEqual(await paper(),original);
  await page.click("#bold");
  await page.keyboard.type("New ");
  assert.deepEqual((await paper())[4].marks,[{start:0,end:4,bold:true}]);
  await page.click("#undo");
  assert.deepEqual(await paper(),original);

  await page.click("#addTable");
  await page.fill("#tableCols","3");
  await page.fill("#tableRows","3");
  await page.hover('#tablePicker [data-row="6"][data-col="8"]');
  await page.click("#tableSubmit button");
  assert.equal(await page.locator("#pages .userTable td").count(),9);
  assert.equal(await page.locator("#pages .tableLabel").textContent(),"TABLE I");
  assert.equal(await page.locator("#pages .userTable td").first().evaluate(el=>getComputedStyle(el).borderLeftStyle),"none");
  await page.keyboard.type("Average");
  await page.keyboard.press("Shift+Home");
  await page.click("#italic");
  const table = (await paper()).find(b=>b.role==="table");
  assert.deepEqual(table.marks,[{start:0,end:7,cell:"0-0",italic:true}]);
  await first.click();
  await page.click("#addImage");
  await page.setInputFiles("#imageFile",{name:"figure.png",mimeType:"image/png",buffer:png});
  await page.locator("#pages .figure + .caption").waitFor();
  assert.equal(await page.locator("#pages .figure + .caption").textContent(),"Fig. 1.");
  await page.click("#fitImage");
  const fitted = await image.evaluate(el => ({
    width:el.getBoundingClientRect().width,
    column:el.closest(".column").getBoundingClientRect().width
  }));
  assert(Math.abs(fitted.width-fitted.column) < 1);
  await page.click("#smaller");
  assert((await image.boundingBox()).width < fitted.width);
  await page.click("#clearImage");
  assert.equal(await page.locator("#pages .caption:not(.tableLabel)").count(),0);

  // A visual column break must not split the underlying style range.
  const range = await page.evaluate(async() => {
    const {openPaper} = await import("/editor.js");
    openPaper([{id:"long",role:"paragraph",text:"Field measurements were collected at noon. ".repeat(24)}]);
    const root = document.querySelector("#pages");
    const [left,right] = root.querySelectorAll(".paragraph");
    const start = left.textContent.length-8;
    root.focus();
    getSelection().setBaseAndExtent(left.firstChild,start,right.firstChild,8);
    return {start,end:start+16};
  });
  await page.keyboard.press("Control+i");
  assert.deepEqual((await paper())[0].marks,[{...range,italic:true}]);
  assert.equal((await page.locator("#pages .marked").allTextContents()).join("").length,16);
  await page.keyboard.press("Control+z");
  assert.equal(await page.locator("#pages .marked").count(),0);
  assert.deepEqual(errors,[]);
  console.log("Passed balanced short paper, image layout undo, rich text, typing history, exact table size, and captions.");
} finally {
  await browser?.close();
  await server.close();
}
