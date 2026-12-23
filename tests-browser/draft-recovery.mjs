import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const server = await createServer({server:{host:"127.0.0.1",port:0,open:false,hmr:false}});
let browser;
try {
  await server.listen();
  const origin = "http://127.0.0.1:"+server.httpServer.address().port;
  browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "chrome",headless:true});
  const context = await browser.newContext({viewport:{width:1300,height:1050}});
  await context.route("**/*",r => r.request().url().startsWith(origin+"/") ? r.continue() : r.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror",error => errors.push(error.message));
  await page.goto(origin);
  await page.click("#sample");
  // Random pixels keep the actual PNG above the browser draft threshold.
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 540;
    const ctx = canvas.getContext("2d");
    const image = ctx.createImageData(canvas.width,canvas.height);
    for (let i=0;i<image.data.length;i+=4) {
      image.data[i] = Math.random()*255;
      image.data[i+1] = Math.random()*255;
      image.data[i+2] = Math.random()*255;
      image.data[i+3] = 255;
    }
    ctx.putImageData(image,0,0);
    return canvas.toDataURL().split(",")[1];
  });
  const buffer = Buffer.from(png,"base64");
  assert(buffer.length > 1000000);
  const saved = () => page.waitForFunction(() => document.querySelector("#pages")?.dataset.saved === "true");
  const stored = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("lipi_draft_v1")));
  const ids = () => page.evaluate(async() => {
    const db = await new Promise((resolve,reject) => {
      const req = indexedDB.open("lipi-editor");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      return await new Promise((resolve,reject) => {
        const req = db.transaction("drafts").objectStore("drafts").getAllKeys();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } finally { db.close(); }
  });
  const paragraph = page.locator("#pages .paragraph").first();
  await paragraph.click();
  await page.click("#addImage");
  await page.setInputFiles("#imageFile",{name:"large.png",mimeType:"image/png",buffer});
  await page.waitForFunction(() => [...document.querySelectorAll("#pages img")].some(img=>img.src.length>1000000));
  await saved();
  const pointer = await stored();
  assert(pointer.id && !pointer.blocks);
  assert.deepEqual(await ids(),[pointer.id]);
  await paragraph.click();
  await page.keyboard.press("Home");
  await page.keyboard.type("Latest edit ");
  await saved();
  await page.reload();
  await saved();
  assert.match(await paragraph.textContent(),/Latest edit/);
  assert(await page.locator("#pages img").evaluateAll(imgs=>imgs.some(img=>img.src.length>1000000)));
  assert.deepEqual(await stored(),pointer);
  // A new window starts at home and does not delete the parent's row.
  const popup = page.waitForEvent("popup");
  await page.evaluate(() => { window.open(location.href,"_blank"); });
  const other = await popup;
  await other.waitForLoadState("load");
  await other.waitForFunction(()=>sessionStorage.getItem("lipi_draft_v1")===null);
  assert.equal(await other.evaluate(()=>sessionStorage.getItem("lipi_draft_v1")),null);
  await other.close();
  assert.deepEqual(await ids(),[pointer.id]);
  await page.click("#back");
  await page.locator("#home").waitFor();
  assert.equal(await stored(),null);
  assert.deepEqual(await ids(),[pointer.id]);
  await page.locator("#recentList .openPaper").click();
  await saved();
  assert.match(await paragraph.textContent(),/Latest edit/);
  assert(await page.locator("#pages img").evaluateAll(imgs=>imgs.some(img=>img.src.length>1000000)));
  assert.deepEqual(await stored(),pointer);
  await page.click("#back");
  await page.waitForSelector("#home");
  await page.locator("#recentList .removePaper").click();
  await page.click("#confirmRemove button");
  await page.waitForSelector("#recentEmpty");
  assert.deepEqual(await ids(),[]);

  // Race a missing old row against a newer, synchronous small draft.
  const latest = await page.evaluate(async() => {
    const {saveDraft,discard,recover,clearRecent,openRecent} = await import("/draft.js");
    const key = "lipi_draft_v1";
    sessionStorage.setItem(key,JSON.stringify({id:crypto.randomUUID()}));
    const stale = recover();
    saveDraft({filename:"new",blocks:[{role:"paragraph",text:"Fresh"}]},()=>{});
    await stale;
    const record = JSON.parse(sessionStorage.getItem(key));
    const latest = record?.blocks ? record : await openRecent(record?.id);
    await discard();
    await clearRecent();
    return latest?.filename;
  });
  assert.equal(latest,"new");
  // A denied session pointer must not leave private research behind.
  const result = await page.evaluate(async() => {
    const {saveDraft} = await import("/draft.js");
    const original = Storage.prototype.setItem;
    try {
      Storage.prototype.setItem = () => { throw new DOMException("Full","QuotaExceededError"); };
      const blocks = [{role:"paragraph",text:"x".repeat(1100000)}];
      return await new Promise(resolve=>saveDraft({filename:"denied",blocks},ok=>{ if (ok !== null) resolve(ok); }));
    } finally { Storage.prototype.setItem = original; }
  });
  assert.equal(result,false);
  assert.equal(await stored(),null);
  assert.deepEqual(await ids(),[]);
  // Simulate a closed tab: only the stored IDB record survives. A later
  // visit must collect expired rows without restoring unrelated manuscripts.
  const expired = await page.evaluate(async() => {
    const {discard,saveDraft} = await import("/draft.js");
    discard();
    const original = Date.now;
    try {
      Date.now = () => original()-31*24*60*60*1000;
      const blocks = [{role:"paragraph",text:"y".repeat(1100000)}];
      await new Promise(resolve=>saveDraft({filename:"old",blocks},ok=>{ if (ok !== null) resolve(); }));
      const key = "lipi_draft_v1";
      const id = JSON.parse(sessionStorage.getItem(key)).id;
      sessionStorage.removeItem(key);
      return id;
    } finally { Date.now = original; }
  });
  assert.deepEqual(await ids(),[expired]);
  const fresh = await context.newPage();
  await fresh.goto(origin);
  await fresh.evaluate(async() => { await (await import("/draft.js")).recover(); });
  assert.deepEqual(await ids(),[]);
  await fresh.close();
  assert.deepEqual(errors,[]);
  console.log("Passed large image edit/reload, tab isolation, recent reopen and delete, stale reads, expiry and quota cleanup.");
} finally {
  await browser?.close();
  await server.close();
}
