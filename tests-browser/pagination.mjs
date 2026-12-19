// Exercise the real browser line breaker and caret mapping with exact source blocks.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const server = await createServer({server:{host:"127.0.0.1",port:0,open:false,hmr:false}});
let browser;
try {
  await server.listen();
  const origin = "http://127.0.0.1:"+server.httpServer.address().port;
  browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "chrome",headless:true});
  const page = await browser.newPage({viewport:{width:1280,height:1200}});
  const errors = [];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",r=>r.request().url().startsWith(origin+"/") ? r.continue() : r.abort());
  await page.goto(origin);
  await page.click("#sample");
  const cases = await page.evaluate(async()=>{
    const {openPaper,getPaper} = await import("/editor.js");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const src = canvas.toDataURL();
    const block = (role,text,data={})=>({role,text,id:crypto.randomUUID(),...data});
    const photo = (role,widthMm)=>block(role,"",{src,width:64,height:64,widthMm});
    const lines = n=>block("paragraph",Array.from({length:n},(_,i)=>"Test line "+i).join("\n"));
    const prose = block("paragraph","Each new measurement confirms the predicted effect. ".repeat(40));
    const label = block("caption","Table II. "+ "Measured data from the experiment. ".repeat(6));
    const check = (ok,message)=>{if(!ok)throw Error(message)};
    const all = s=>[...document.querySelectorAll("#pages "+s)];
    const col = el=>el.closest(".column");
    const gap = c=>c.getBoundingClientRect().bottom-c.lastElementChild.getBoundingClientRect().bottom;
    const run = blocks=>{
      openPaper(blocks);
      for(const c of all(".column")) check(gap(c)>=-.25,"Overflow below the printable area");
      for(const [i,b] of getPaper().entries()){
        if(b.src) check(all('[data-object="'+i+'"]').length===1,"Missing or duplicated image");
        else if(!b.cells){
          const fragments = all('[data-index="'+i+'"]');
          check(fragments.length>0 && fragments.map(el=>el.textContent).join("")===b.text,"Changed text at "+i);
          let start = 0;
          for(const el of fragments) {
            check(+el.dataset.start===start,"Incorrect source offset");
            start+=el.textContent.length;
          }
        }
      }
      return all(".column");
    };
    const small = run([lines(44),label,photo("tableImage",28),prose]);
    check(col(all(".tableLabel")[0])===small[0] && col(all(".tableImage")[0])===small[0],"Small table moved too early");
    const large = run([lines(44),label,photo("tableImage",80),prose]);
    check(col(all(".tableLabel")[0])===large[1] && col(all(".tableImage")[0])===large[1],"Separated table caption");
    check(gap(large[0])<32,"Space left before a table crop");
    const cells = [["Heading","Result"],["Group","First\nSecond\nThird\nFourth\nFifth\nSixth"],["","Last"]];
    const table = block("table","",{cells,merges:[{row:1,col:0,rowSpan:2,colSpan:1}]});
    const grid = run([lines(49),label,table,prose]);
    check(gap(grid[0])<32 && col(all(".tableLabel")[0])===grid[1],"Gap before a native table");
    check(col(all("td[rowspan='2']")[0])===grid[1] && all("td").length===5,"Split merged cells");
    const refs = run([lines(32),block("reference","[1] "+"A research citation with a long title and multiple authors. ".repeat(42))]);
    check(gap(refs[0])<20 && all(".reference.continued").length>0,"Oversized reference gap");
    const end = run([lines(56),lines(56),...Array.from({length:16},()=>lines(3))]);
    const final = all(".page").at(-1).querySelectorAll(".column");
    check(end.length>2 && final.length===2 && Math.abs(gap(final[0])-gap(final[1]))<55,"Uneven final columns");
    const equation = run([lines(50),photo("equationImage",60),prose]);
    check(col(all(".equationImage")[0])===equation[1] && !equation[0].querySelector('[data-index="2"]'),"Moved prose before an equation");
    const figure = run([lines(44),photo("figure",72),block("caption","Fig. 1. "+"Panel description. ".repeat(12)),prose]);
    check(gap(figure[0])<32 && col(all(".figure")[0])===col(all(".caption")[0]),"Figure spacing or pairing");
    check(all('[data-index="3"]').length>=2,"Missing continued paragraph");
    return {text:prose.text, gap:gap(figure[0])};
  });
  // The floated caption is visually between two parts of one source paragraph.
  const text = page.locator('#pages [data-index="3"]');
  const paper = ()=>page.evaluate(async()=>JSON.stringify((await import("/editor.js")).getPaper()));
  const before = await paper();
  await page.evaluate(()=>{
    const root = document.getElementById("pages");
    root.focus();
    const p = root.querySelector('[data-index="3"]'), cap = root.querySelector(".caption");
    getSelection().setBaseAndExtent(p.firstChild,3,cap.firstChild,4);
  });
  await page.keyboard.press("Backspace");
  assert.equal(await paper(),before,"Crossing a floating caption deleted other text");
  await text.nth(1).click();
  await page.keyboard.type("INSERTED");
  await page.waitForTimeout(480);
  const joined = (await text.allTextContents()).join("");
  assert(joined.includes("INSERTED"));
  assert.equal(joined.replace("INSERTED",""),cases.text);
  await page.click("#undo");
  assert.equal(await paper(),before);
  const pdf = await page.pdf({preferCSSPageSize:true});
  assert.equal((pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)||[]).length,await page.locator("#pages .page").count());
  assert.deepEqual(errors,[]);
  console.log("Passed measured captions, resized images, float placement, references, final columns, editing, undo and print.");
} finally {
  await browser?.close();
  await server.close();
}
