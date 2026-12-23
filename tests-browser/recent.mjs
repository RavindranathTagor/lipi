// Run the persistence API in two Chrome tabs on the same Vite origin. Only
// the draft module is loaded, so a private manuscript cannot leave the browser.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const server = await createServer({server:{host:"127.0.0.1",port:0,open:false,hmr:false}});
let browser;
try {
  await server.listen();
  const origin = "http://127.0.0.1:"+server.httpServer.address().port;
  browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "chrome",headless:true});
  const ctx = await browser.newContext();
  const errors = [];
  await ctx.route("**/*",route => {
    const request = route.request();
    if (request.url().startsWith(origin+"/test")) return route.fulfill({contentType:"text/html",body:"<!doctype html><title>Test</title>"});
    if (request.url().startsWith(origin+"/draft.js") && request.method()==="GET") return route.continue();
    errors.push(request.method()+" "+request.url().split("?")[0]);
    return route.abort();
  });

  async function tab() {
    const p = await ctx.newPage();
    p.setDefaultTimeout(10000);
    p.on("pageerror",err=>errors.push(err.message));
    await p.goto(origin+"/test");
    return p;
  }
  const first = await tab();
  const second = await tab();
  const start = p => p.evaluate(async() => {
    window.drafts = await import("/draft.js");
    window.changes = 0;
    window.stop = drafts.subscribeRecent(()=>window.changes++);
    return drafts.recover();
  });
  const save = (p,data) => p.evaluate(async data => {
    const states = [];
    drafts.saveDraft(data,value=>states.push(value));
    await drafts.flushDraft();
    return states;
  },data);
  const leave = p => p.evaluate(()=>drafts.discard());
  const list = p => p.evaluate(()=>drafts.listRecent());
  const read = (p,id) => p.evaluate(id=>drafts.openRecent(id),id);
  const remove = (p,id) => p.evaluate(id=>drafts.removeRecent(id),id);
  const paper = (id,text="Only on this computer") => ({
    id,filename:"draft-"+id,format:"DOCX",pages:3,blocks:[
      {id:"t",role:"title",text:"Title "+id},
      {id:"b",role:"paragraph",text,marks:[{start:0,end:4,bold:true}]},
      {id:"c",role:"table",cells:[["Title","Value"],["A","1"]]},
    ],
  });

  // A v1 session can still be reloaded after upgrading. Old manuscripts
  // without an active tab do not suddenly become visible on the homepage.
  await first.evaluate(async() => {
    const req = indexedDB.open("lipi-editor",1);
    req.onupgradeneeded = ()=>req.result.createObjectStore("drafts").createIndex("saved","saved");
    const db = await new Promise(resolve=>req.onsuccess=()=>resolve(req.result));
    const tx = db.transaction("drafts","readwrite");
    tx.objectStore("drafts").put({filename:"v1",blocks:[{role:"paragraph",text:"Old manuscript"}],saved:Date.now()},"previous");
    await new Promise(resolve=>tx.oncomplete=resolve);
    db.close();
    sessionStorage.setItem("lipi_draft_v1",JSON.stringify({id:"previous"}));
  });
  await first.reload();
  const restored = await start(first);
  assert.equal(restored.filename,"v1");
  assert.equal(restored.id,"previous");
  assert.deepEqual(await list(first),[]);
  assert.deepEqual(await save(first,{...restored,opening:true}),[null,true]);
  assert.equal((await list(first)).length,1);
  await leave(first);
  await first.evaluate(()=>drafts.clearRecent());

  assert.equal(await start(second),undefined);
  assert.deepEqual(await save(first,{...paper("demo"),sample:true,dirty:false}),[]);
  assert.deepEqual(await list(second),[]);
  assert.deepEqual(await save(first,paper("one")),[null,true]);
  await second.waitForFunction(()=>window.changes>0);
  const items = await list(second);
  assert.equal(items[0].id,"one");
  assert.equal(items[0].filename,"draft-one");
  assert.equal(items[0].title,"Title one");
  assert.equal(items[0].format,"DOCX");
  assert.equal(items[0].pages,3);
  assert(!("writer" in items[0]) && !("version" in items[0]));
  assert(!JSON.stringify(items).includes("Only on this computer"));
  assert.equal(await second.evaluate(()=>localStorage.length),0);
  assert.deepEqual((await read(second,"one")).blocks,paper("one").blocks);
  assert.equal(await second.evaluate(()=>sessionStorage.getItem("lipi_draft_v1")),null);

  // Going home synchronously after a keystroke must flush the pending edit.
  await first.evaluate(data=>{
    drafts.saveDraft({...data,dirty:true},()=>{});
    drafts.discard();
  },paper("one","Latest edit"));
  assert.equal((await list(first)).length,1);
  assert.equal((await read(first,"one")).blocks[1].text,"Latest edit");
  assert.deepEqual(await save(first,paper("two")),[null,true]);
  await leave(first);
  const firstCopy = await read(first,"one");
  assert.deepEqual(await save(first,{...firstCopy,opening:true}),[null,true]);
  assert.deepEqual((await list(second)).map(r=>r.id),["one","two"]);
  await first.reload();
  assert.equal((await start(first)).blocks[1].text,"Latest edit");
  await save(first,{...firstCopy,opening:true});
  await first.goto(origin+"/test?intentional-return");
  assert.equal(await start(first),undefined);
  assert.equal((await list(first)).length,2);

  // Opening the same paper in a second tab does not invalidate the first.
  // Once one tab commits an edit, the older tab must not overwrite it.
  await save(first,{...await read(first,"one"),opening:true});
  await save(second,{...await read(second,"one"),opening:true});
  assert.deepEqual(await save(first,paper("one","First saves")),[null,true]);
  assert.deepEqual(await save(second,paper("one","Stale copy")),[null,false]);
  assert.equal((await read(first,"one")).blocks[1].text,"First saves");
  await leave(second);
  await remove(second,"one");
  assert.deepEqual(await save(first,paper("one","Do not resurrect")),[null,false]);
  assert.equal(await read(second,"one"),undefined);
  await leave(first);

  // A quota error must roll back both the index entry and its full draft.
  await save(first,{...await read(first,"two"),opening:true});
  const quota = await first.evaluate(async data=>{
    const put = IDBObjectStore.prototype.put;
    let result;
    try {
      IDBObjectStore.prototype.put = function(...args) {
        if (this.name==="recent") throw new DOMException("Full","QuotaExceededError");
        return put.apply(this,args);
      };
      drafts.saveDraft(data,value=>{ result=value; });
      await drafts.flushDraft();
    } finally { IDBObjectStore.prototype.put=put; }
    return result;
  },paper("two","Bad"));
  assert.equal(quota,false);
  assert.equal((await read(second,"two")).blocks[1].text,"Only on this computer");
  await leave(first);
  await first.evaluate(()=>drafts.clearRecent());
  assert.deepEqual(await list(second),[]);

  for (let i=1;i<=11;i++) {
    await save(first,paper("item"+i));
    await leave(first);
  }
  const bounded = await list(second);
  assert.equal(bounded.length,10);
  assert.equal(bounded[0].id,"item11");
  assert.equal(bounded.at(-1).id,"item2");
  assert.equal(await read(first,"item1"),undefined);
  await first.evaluate(()=>drafts.clearRecent());

  const retention = await second.evaluate(async data=>{
    const original = Date.now;
    try {
      Date.now = ()=>original()-29*86400000;
      drafts.saveDraft(data,()=>{});
      await drafts.discard();
      Date.now = original;
      const kept = await drafts.listRecent();
      Date.now = ()=>original()+2*86400000;
      const after = await drafts.listRecent();
      return [kept.length,after.length,await drafts.openRecent(data.id)];
    } finally { Date.now=original; }
  },paper("old"));
  assert.deepEqual(retention,[1,0,undefined]);

  // A private window with session storage but no IndexedDB can reload a
  // small edit in this tab, but the editor must not call it a durable save.
  const restricted = await tab();
  await restricted.addInitScript(() => {
    IDBFactory.prototype.open = () => { throw new DOMException("Disabled","SecurityError"); };
  });
  await restricted.reload();
  await start(restricted);
  assert.deepEqual(await save(restricted,paper("restricted")),[null,false]);
  await restricted.reload();
  assert.deepEqual((await start(restricted)).blocks,paper("restricted").blocks);
  assert.deepEqual(await list(first),[]);
  await restricted.close();
  assert.deepEqual(errors,[]);
  console.log("Passed recent-paper retention, order, privacy, migration, conflict protection, recovery, deletion and quota rollback.");
} finally {
  await browser?.close();
  await server.close();
}
