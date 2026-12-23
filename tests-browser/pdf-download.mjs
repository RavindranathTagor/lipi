// Exercise a real browser download and then parse and render the file in
// PDF.js. Text extraction alone cannot catch a damaged embedded glyph table.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { preview, createServer } from "vite";

const production = process.argv.includes("--built");
const remote = process.env.LIPI_TEST_URL;
const config = {host:"127.0.0.1",port:0,open:false,hmr:false};
const server = remote ? null : production ? await preview({preview:config}) :
  await createServer({server:config,optimizeDeps:{include:["pdf-lib","@pdf-lib/fontkit"]}});
let browser;
try {
  if (!remote && !production) await server.listen();
  const origin = remote || "http://127.0.0.1:"+server.httpServer.address().port;
  browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "chrome",headless:true});
  const page = await browser.newPage({viewport:{width:1300,height:890}});
  const errors = [], resources = [];
  page.setDefaultTimeout(20000);
  await page.addInitScript(() => {
    window.printCalls = 0;
    window.print = () => { window.printCalls++; };
  });
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",msg=>{if (msg.type()==="error") errors.push(msg.text().slice(0,180));});
  await page.route("**/*",route => {
    const req=route.request(),url=new URL(req.url());
    resources.push(url.pathname);
    if (url.origin === origin && req.method() === "GET") return route.continue();
    errors.push(req.method()+" "+url.origin);
    return route.abort();
  });
  await page.goto(origin);
  await page.click("#sample");
  await page.waitForSelector("#pages .title");
  assert(!resources.some(path=>path.includes("/exports/pdf.js")),"PDF dependencies loaded before export");

  async function download() {
    const pages = await page.locator("#pages .page").count();
    await page.click("#download");
    const wait = page.waitForEvent("download");
    await page.click("#pdf");
    const item = await wait;
    assert.equal(await page.evaluate(()=>window.printCalls),0);
    assert.equal(await item.failure(),null);
    assert.match(item.suggestedFilename(),/\.pdf$/i);
    const data=[];
    for await (const chunk of await item.createReadStream()) data.push(chunk);
    const bytes=Buffer.concat(data);
    assert.equal(bytes.subarray(0,5).toString(),"%PDF-");
    const pdf=await getDocument({data:new Uint8Array(bytes),isEvalSupported:false}).promise;
    assert.equal(pdf.numPages,pages);
    for (let n=1; n<=pdf.numPages;n++) {
      const sheet = await pdf.getPage(n);
      assert(Math.abs(sheet.view[2]-595.28)<.02 && Math.abs(sheet.view[3]-841.89)<.02,"Expected A4");
    }
    return pdf;
  }

  const first = await download();
  const sheet = await first.getPage(1);
  const content = await sheet.getTextContent();
  const words = content.items.map(item=>item.str).join("");
  assert.match(words,/Motion of a Wave Packet/);
  assert(content.items.some(item=>item.height===24),"24 pt title missing");
  assert(content.items.some(item=>item.height===10),"10 pt body missing");
  const view=sheet.getViewport({scale:1});
  const target=first.canvasFactory.create(Math.ceil(view.width),Math.ceil(view.height));
  await sheet.render({canvasContext:target.context,viewport:view}).promise;
  const pixels=target.context.getImageData(0,50,595,40).data;
  assert(pixels.filter(byte=>byte<120).length>3600,"The embedded title font did not paint");
  first.canvasFactory.destroy(target);
  await first.destroy();
  if (await page.isVisible("#notNow")) await page.click("#notNow");

  if (!remote && !production) {
    // Challenge the independent export layout with rich runs, inline and
    // display math, a resized image, a narrow table and several page breaks.
    await page.evaluate(async () => {
      const {openPaper,getPaper}=await import("/editor.js");
      const {makeEquation}=await import("/equation-input.js");
      const figure=getPaper().find(b=>b.role==="figure");
      const blocks=[
        {role:"title",text:"Field Measurements"},
        {role:"author",text:"M. Petrova"},
        {role:"heading",text:"Observations"},
        {role:"paragraph",text:"Дані include α, β, γ and symbols. 你好",
          marks:[{start:0,end:4,bold:true,italic:true,underline:true}]},
        {role:"paragraph",text:"Inline x+y follows.",inlineMath:[{start:7,expression:"x+y",parts:["x+y"]}]},
        makeEquation("x = \\frac{a}{\\sqrt{b}}"),
        {role:"caption",text:"TABLE I. Values"},
        {role:"table",text:"",cells:[["Label","Number"],["Winter","4087"],["Ratio","ζ=0.5"]],
          inlineMath:[{row:2,col:1,start:0,expression:"ζ=0.5",parts:["ζ=0.5"]}]},
        {...figure,widthMm:38},
        {role:"caption",text:"Fig. 1. A wave."},
        {role:"paragraph",text:"One observation per time step. ".repeat(490)+"Last observation."},
      ];
      openPaper(blocks.map((b,i)=>({...b,id:String(i)})));
    });
    await page.selectOption("#zoom",".75");
    const mathBox=el=>{
      const sheet=el.closest(".page").getBoundingClientRect();
      const r=(el.shadowRoot?.querySelector("math")||el).getBoundingClientRect();
      return [(r.x-sheet.x)/sheet.width*595.28,(r.y-sheet.y)/sheet.height*841.89,
        r.width/sheet.width*595.28,r.height/sheet.height*841.89].map(Math.round);
    };
    const expected=await page.locator("#pages .mathView math").first().evaluate(mathBox);
    const small=await page.locator("#pages td .inlineFormula").first().evaluate(mathBox);
    const doc = await download();
    assert(doc.numPages>1);
    const front=await doc.getPage(1);
    const text=(await front.getTextContent()).items.map(item=>item.str).join("");
    assert.match(text,/Дані/);
    assert.match(text,/Winter/);
    assert.match(text,/4087/);
    const last=(await (await doc.getPage(doc.numPages)).getTextContent()).items;
    assert.match(last.map(item=>item.str).join(""),/Last observation\./);
    const ops=await front.getOperatorList();
    assert(ops.fnArray.filter(op=>op===OPS.paintImageXObject).length>=4,"Missing formula, image or shaped text");
    const canvas=doc.canvasFactory.create(596,842);
    await front.render({canvasContext:canvas.context,viewport:front.getViewport({scale:1})}).promise;
    const mathPixels=canvas.context.getImageData(...expected).data;
    assert(mathPixels.filter(byte=>byte<170).length>25,"Blank displayed equation");
    // A default SVG line box can push small inline symbols down into the
    // next row. Require ink in the top half of their measured position.
    const tiny=canvas.context.getImageData(small[0],small[1],small[2],Math.ceil(small[3]/2)).data;
    assert(tiny.filter(byte=>byte<200).length>10,"Clipped inline equation");
    doc.canvasFactory.destroy(canvas);
    await doc.destroy();
  }
  assert.deepEqual(errors,[]);
  console.log("Passed direct A4 PDF download, selectable text, embedded font rendering and browser privacy checks.");
} finally {
  await browser?.close();
  await server?.close();
}
