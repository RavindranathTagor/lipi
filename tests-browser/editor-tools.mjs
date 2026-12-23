// Run against a production build. Never send a real paper or call a provider.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";
import JSZip from "jszip";
import { Document, Packer, Paragraph, Table, TableCell, TableRow } from "docx";

const server=await preview({preview:{host:"127.0.0.1",port:0,open:false}});
const origin="http://127.0.0.1:"+server.httpServer.address().port;
let browser;
try {
  browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || "chrome",headless:true});
  const page=await browser.newPage({viewport:{width:1300,height:850}});
  page.setDefaultTimeout(7000);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{
    if (/^https?:/.test(r.url()) && (new URL(r.url()).origin!==origin || r.method()!=="GET"))
      errors.push("Unexpected remote request");
  });
  await page.goto(origin);
  await page.click("#sample");
  // Inspect every symbol, including the hidden menus. Each uses a 24-unit
  // viewBox. A relative move after a page fold can put the glyph off canvas.
  const symbols = await page.evaluate(() => {
    const seen = new Set(), bad = [];
    for (const node of document.querySelectorAll("i[data-icon]")) {
      const name = node.dataset.icon;
      if (seen.has(name)) continue;
      seen.add(name);
      const svg = node.querySelector("svg")?.cloneNode(true);
      if (!svg || node.getAttribute("aria-hidden") !== "true") { bad.push(name); continue; }
      svg.style.cssText = "position:fixed;visibility:hidden;width:24px;height:24px";
      document.body.append(svg);
      const paths = [...svg.querySelectorAll("path")];
      if (!paths.length || paths.some(path => {
        const {x,y,width,height} = path.getBBox();
        const pad = path.getAttribute("stroke")==="none" ? 0 : Number(path.getAttribute("stroke-width"))/2;
        return !path.getTotalLength() || Math.min(x,y) < pad-.01 || Math.max(x+width,y+height) > 24.01-pad;
      })) bad.push(name);
      svg.remove();
    }
    return {count:seen.size,bad};
  });
  assert(symbols.count>=30);
  assert.deepEqual(symbols.bad,[],"all icon paths fit their viewBox");
  const image=page.locator("#pages [data-object]").first();
  const width=async()=>Number(await page.inputValue("#imageWidth"));
  await image.click();
  const before=await width();
  assert.equal(before,85.8);
  await page.click("#smaller");
  assert.equal(await width(),80.8);
  await page.click("#larger");
  assert.equal(await width(),before);
  await page.selectOption("#zoom",".75");
  const handle=await page.locator('[data-corner="se"]').boundingBox();
  const start=await image.boundingBox();
  await page.mouse.move(handle.x+12,handle.y+12);
  await page.mouse.down();
  await page.mouse.move(handle.x-43,handle.y-11,{steps:5});
  await page.mouse.up();
  const end=await image.boundingBox();
  assert(end.width<start.width-40);
  assert(Math.abs(start.height/start.width-end.height/end.width)<.01);
  const dragWidth=await width();
  await page.click("#undo");
  assert.equal(await width(),before);
  await page.click("#redo");
  assert.equal(await width(),dragWidth);
  await page.click("#fitImage");
  await page.fill("#imageWidth","50");
  await page.press("#imageWidth","Enter");
  assert(Math.abs((await image.boundingBox()).width-50*96/25.4*.75)<.1);
  await page.selectOption("#zoom","1");
  const first=page.locator("#pages .paragraph").first();
  await first.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Alt+=");
  await page.fill("#mathSource","\\frac{x}{");
  await page.click("#mathSubmit button");
  assert(await page.isVisible("#equationDialog"));
  assert.equal(await page.getAttribute("#mathSource","aria-invalid"),"true");
  await page.fill("#mathSource","\\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}");
  await page.waitForSelector("#mathPreview msqrt");
  assert.equal(await page.locator("#mathPreview mo").filter({hasText:"−"}).count(),2);
  await page.click("#mathSubmit button");
  const math=page.locator("#pages .typeset").first();
  await math.locator("mfrac").waitFor({state:"attached"});
  assert.equal(await math.locator(".mathView span").textContent(),"(1)");
  await math.dblclick();
  await page.fill("#mathSource","\\frac{x^{2}+1}{\\sqrt{n}}");
  await page.click("#mathSubmit button");
  assert.equal(await page.locator("#pages .mathView msup").count(),1);
  await page.click("#addTable");
  await page.click('#tablePicker [data-row="2"][data-col="3"]');
  const table=page.locator("#pages table.data").first();
  assert.equal(await table.locator("td").count(),6);
  await page.keyboard.type("Metric");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Score");
  await page.waitForTimeout(450);
  assert.equal(await table.locator("td").nth(1).textContent(),"Score");
  await page.click('#tableBar > [data-edit="rowBelow"]');
  await page.keyboard.type("18.2");
  await page.click("#tableOptions");
  // The delayed pagination pass used to dismiss this menu mid-selection.
  await page.waitForTimeout(520);
  assert.equal(await page.getAttribute("#tableOptions","aria-expanded"),"true");
  await page.click('[data-edit="colLeft"]');
  assert.equal(await table.locator("td").count(),12);
  assert.equal(await table.locator("td").nth(6).textContent(),"18.2");
  await page.click("#tableOptions");
  await page.click('[data-edit="deleteCol"]');
  assert.equal(await table.locator("td").count(),9);
  await page.click("#undo");
  assert.equal(await table.locator("td").count(),12);
  await page.click("#redo");
  await page.click("#tableOptions");
  await page.click('[data-edit="deleteRow"]');
  assert.equal(await table.locator("td").count(),6);
  await page.click("#undo");
  const printed=await page.pdf({preferCSSPageSize:true});
  assert.match(printed.toString("latin1"),/\/MediaBox\s*\[0 0 59[45]\.\d+ 84[12]\.\d+/);
  for (const [id,path] of [["word","word/document.xml"],["tex","main.tex"]]) {
    await page.click("#download");
    const pending=page.waitForEvent("download");
    await page.click("#"+id);
    const stream=await (await pending).createReadStream();
    const chunks=[];
    for await (const chunk of stream) chunks.push(chunk);
    const zip=await JSZip.loadAsync(Buffer.concat(chunks));
    const output=await zip.file(path).async("string");
    assert(output.includes("Metric") && output.includes("18.2"));
    if (id==="word") {
      assert.match(output,/<m:f>/);
      assert.match(output,/<m:rad>/);
      assert.match(output,/cx="1800000"/);
    } else {
      assert.match(output,/\\frac/);
      assert.match(output,/width=50(?:\.0+)?mm/);
    }
  }
  const png=Buffer.from((await image.getAttribute("src")).split(",")[1],"base64");
  await first.click();
  await page.click("#addImage");
  await page.setInputFiles("#imageFile",{name:"test.png",mimeType:"image/png",buffer:png});
  await page.waitForFunction(()=>document.querySelectorAll("#pages [data-object]").length===2);
  await page.click("#clearImage");
  assert.equal(await page.locator("#pages [data-object]").count(),1);
  await page.click("#back");
  await page.waitForSelector("#home");
  const cell=(v,opts={})=>new TableCell({...opts,children:[new Paragraph(v)]});
  const doc=new Document({sections:[{children:[
    new Paragraph("Checking a merged table"),
    new Paragraph("Introduction"),
    new Paragraph("A simple data table follows."),
    new Table({rows:[
      new TableRow({children:[cell("Pair",{columnSpan:2}),cell("Third")]}),
      new TableRow({children:[cell("A"),cell("B"),cell("C")]})
    ]})
  ]}]});
  await page.locator("#aiToggle").waitFor();
  if (await page.isChecked("#aiToggle input")) await page.locator("#aiToggle input").click({force:true});
  let release;
  const gate = new Promise(resolve=>{release=resolve;});
  await page.route("**/assets/docx-*.js",async route=>{await gate; await route.continue();});
  await page.setInputFiles("#file",{name:"merged.docx",mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",buffer:await Packer.toBuffer(doc)});
  await page.waitForSelector("#dotLoader b");
  const activeDots=()=>page.locator("#dotLoader").evaluate(el=>el.getAnimations({subtree:true}).length);
  try {
    assert.equal(await activeDots(),48);
    await page.emulateMedia({reducedMotion:"reduce"});
    await page.waitForFunction(()=>!document.querySelector("#dotLoader").getAnimations({subtree:true}).length);
    assert.equal(await page.locator("#dotLoader b").count(),48);
  } finally { release(); }
  await page.waitForSelector('#pages td[colspan="2"]');
  assert.equal(await page.locator("#dotLoader b").count(),0);
  await table.locator("td").nth(2).click();
  await page.click('#tableBar > [data-edit="colRight"]');
  assert.equal(await table.locator("td").first().getAttribute("colspan"),"3");
  await page.click("#undo");
  assert.equal(await table.locator("td").first().getAttribute("colspan"),"2");
  for (const w of [320,375,680,820,1080,1280]) {
    await page.setViewportSize({width:w,height:790});
    assert(await page.evaluate(()=>document.querySelector("#toolbar").scrollWidth<=innerWidth+1),"toolbar at "+w);
  }
  assert.deepEqual(errors,[]);
  console.log("Passed zoomed drag, sizing, undo/redo, equation insertion and editing, tables, merged cells, new images, exports and responsive layout.");
} finally {
  await browser?.close();
  await server.close();
}
