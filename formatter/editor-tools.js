import { createTable, editTable } from "./table-edit.js";
import { makeEquation } from "./equation-input.js";
import { typeset } from "./typeset.js";
import { equationTag } from "./export.js";
import { insertCaptionedBlock, numberInsertions, pictureBlock } from "./insert.js";
import { imageWidthMm, maxWidthMm, imageAspectRatio } from "./image-size.js";

const $ = id => document.getElementById(id);
const clamp = (x,min,max) => Math.max(min,Math.min(max,x));
const hint = "Click text to edit or a picture to resize";
const corners = ["nw","ne","sw","se"];

export function editorTools({root,view,read,point,commit,restore,undo,imageSelected}) {
  const imageBar = $("imageBar"), frame = $("imageFrame"), width = $("imageWidth");
  const tableBar = $("tableBar"), menu = $("tableMenu");
  const tableDialog = $("tableDialog"), mathDialog = $("equationDialog"), source = $("mathSource");
  let active, drag, insertion, editing, scheduled = 0;

  function tell(message) { $("editHint").textContent = message; }
  function attempt(action) {
    try { action(); } catch (error) { tell(error.message); }
  }
  function objectNode() {
    if (!active) return null;
    return active.object ? root.querySelector('[data-object="'+active.i+'"]') :
      root.querySelector('td[data-index="'+active.i+'"][data-cell="'+active.cell+'"]');
  }
  function toggleMenu(open) {
    menu.hidden = !open;
    $("tableOptions").setAttribute("aria-expanded",String(open));
    if (open) position();
  }
  function clear() {
    objectNode()?.classList.remove("chosen");
    active = null;
    imageBar.hidden = frame.hidden = tableBar.hidden = true;
    toggleMenu(false);
    tell(hint);
  }
  function select(p, scroll = false) {
    // Reflow replaces the cell after a typing pause. Keep its open menu
    // anchored to the replacement instead of interrupting a pending click.
    if (!menu.hidden && p?.cell && p.i === active?.i && p.cell === active.cell && objectNode()) {
      active = p;
      objectNode().classList.add("chosen");
      position();
      return;
    }
    clear();
    if (!p || !read()[p.i]) return;
    if (!(p.object && read()[p.i].src || p.cell && read()[p.i].role==="table")) return;
    active = p;
    const el = objectNode();
    if (!el) { clear(); return; }
    if (scroll) el.scrollIntoView({block:"nearest",inline:"nearest"});
    el.classList.add("chosen");
    if (p.object) {
      imageSelected(p.i);
      tell("Drag a corner to resize the image");
      syncWidth(imageWidthMm(read()[p.i]));
    } else tell("Tab moves to the next cell");
    position();
  }
  function position() {
    const el = objectNode();
    if (!el) return;
    const bounds = view.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const bar = active.object ? imageBar : tableBar;
    const outside = r.bottom < bounds.top || r.top > bounds.bottom || r.right < bounds.left || r.left > bounds.right;
    bar.hidden = outside;
    if (active.object) {
      frame.hidden = outside;
      Object.assign(frame.style,{left:r.left+"px",top:r.top+"px",width:r.width+"px",height:r.height+"px",
        clipPath:"inset("+[bounds.top-r.top,r.right-bounds.right,r.bottom-bounds.bottom,bounds.left-r.left]
          .map(n=>Math.max(-12,n)+"px").join(" ")+")"});
    }
    if (outside) return;
    const left = clamp((r.left+r.right-bar.offsetWidth)/2,bounds.left+5,bounds.right-bar.offsetWidth-5);
    const grid = !active.object && el.closest("table");
    const table = grid && grid.getBoundingClientRect();
    const anchor = table && table.top>=bounds.top && table.height<bounds.height*.6 ? table : r;
    const previous = (grid || el.closest(".figure"))?.previousElementSibling;
    const caption = previous?.classList.contains("tableLabel") && (grid || el.closest(".tableImage"));
    const above = (caption && (anchor===table || active.object) ?
      previous.getBoundingClientRect().top : anchor.top) - bar.offsetHeight-12;
    const front = el.closest(".page").querySelector(".front:not(:empty)");
    const headerBottom = front?.getBoundingClientRect().bottom ?? bounds.top;
    const label = el.closest(".figure")?.nextElementSibling;
    const below = label?.matches(".caption:not(.tableLabel)") ? label.getBoundingClientRect().bottom : anchor.bottom;
    const y = above >= Math.max(bounds.top+5,headerBottom) ? above : below+12;
    const top = clamp(y,bounds.top+5,bounds.bottom-bar.offsetHeight-5);
    bar.style.left = left+"px";
    bar.style.top = top+"px";
    if (!menu.hidden) {
      menu.classList.toggle("up",top+bar.offsetHeight+menu.offsetHeight+8 > bounds.bottom);
      menu.style.right = Math.min(0,left+bar.offsetWidth-menu.offsetWidth-bounds.left-6)+"px";
    }
  }
  function schedule() {
    if (active && !scheduled) scheduled = requestAnimationFrame(()=>{ scheduled=0; position(); });
  }
  view.addEventListener("scroll",schedule,{passive:true});
  new ResizeObserver(schedule).observe(view);
  window.addEventListener("resize",schedule);
  function syncWidth(mm) {
    const max = maxWidthMm(read()[active.i]);
    width.min = Math.min(8,max);
    width.max = max;
    if (document.activeElement !== width || drag) width.value = mm.toFixed(1);
    $("smaller").disabled = mm <= +width.min+.01;
    $("larger").disabled = mm >= max-.01;
  }
  function changeSize(value) {
    if (!active?.object) return;
    const block = read()[active.i];
    const mm = clamp(value,Math.min(8,maxWidthMm(block)),maxWidthMm(block));
    width.value = mm.toFixed(1);
    if (Math.abs(imageWidthMm(block)-mm)<.01) return;
    const next = read().slice();
    next[active.i] = {...block,widthMm:mm};
    commit(next,active);
  }
  const sizeStep = n => attempt(()=>changeSize(imageWidthMm(read()[active.i])+n));
  $("smaller").onclick = ()=>sizeStep(-5);
  $("larger").onclick = ()=>sizeStep(5);
  $("fitImage").onclick = ()=>attempt(()=>changeSize(maxWidthMm(read()[active.i])));
  width.onchange = ()=>attempt(()=>{
    if (Number.isFinite(width.valueAsNumber)) changeSize(width.valueAsNumber);
    else width.value = imageWidthMm(read()[active.i]).toFixed(1);
  });
  width.onkeydown = e=>{ if (e.key==="Enter") width.blur(); };
  frame.onpointerdown = e=>{
    const corner = e.target.dataset.corner;
    if (!active?.object || !corners.includes(corner) || e.button!==0) return;
    e.preventDefault();
    const el = objectNode(), block = read()[active.i];
    const mm = imageWidthMm(block);
    drag = {corner,el,mm,startX:e.clientX,startY:e.clientY,width:el.getBoundingClientRect().width,
      ratio:imageAspectRatio(block),id:e.pointerId,style:el.style.width};
    frame.setPointerCapture(e.pointerId);
  };
  frame.onpointermove = e=>{
    if (e.pointerId!==drag?.id) return;
    const dx = (e.clientX-drag.startX)*(drag.corner.endsWith("e") ? 1 : -1);
    const dy = (e.clientY-drag.startY)*(drag.corner.startsWith("s") ? 1 : -1);
    const delta = Math.abs(dx)>=Math.abs(dy) ? dx : dy*drag.ratio;
    drag.value = clamp(drag.mm*(1+delta/drag.width),+width.min,+width.max);
    drag.el.style.width = drag.value+"mm";
    syncWidth(drag.value);
    position();
  };
  function finishDrag(apply) {
    if (!drag) return;
    const {el,style,value,mm} = drag;
    drag = null;
    el.style.width = style;
    syncWidth(mm);
    if (apply && value) attempt(()=>changeSize(value));
    position();
  }
  frame.onpointerup = ()=>finishDrag(true);
  frame.onpointercancel = frame.onlostpointercapture = ()=>finishDrag(false);

  function remove(index=active.i) {
    const next = read().slice();
    const [item] = next.splice(index,1);
    // Only discard the label we inserted if the author left it untouched.
    const caption = next.findIndex(b => b.captionFor && b.captionFor === item.id &&
      b.role === "caption" && b.initialLabel === b.text);
    if (caption !== -1) {
      next.splice(caption,1);
      if (caption < index) index--;
    }
    let i = Math.min(index,next.length-1);
    if (i<0 || next[i].cells || next[i].src) {
      i = index;
      next.splice(i,0,{id:crypto.randomUUID(),role:"paragraph",text:""});
    }
    commit(numberInsertions(next),{i,pos:0});
  }
  $("clearImage").onclick = ()=>attempt(remove);
  $("tableOptions").onclick = ()=>toggleMenu(menu.hidden);
  for (const button of tableBar.querySelectorAll("[data-edit]")) button.onclick = ()=>attempt(()=>{
    const action = button.dataset.edit;
    toggleMenu(false);
    if (action==="deleteTable") return remove();
    adjustGrid(action);
  });
  function adjustGrid(action) {
    const next = read().slice(), i = active.i;
    const [r,c] = active.cell.split("-").map(Number);
    const {block,row,col} = editTable(next[i],r,c,action);
    next[i] = block;
    commit(next,{i,cell:row+"-"+col,pos:0});
  }
  for (const bar of [imageBar,tableBar]) bar.onmousedown = e=>{
    if (e.target.closest("button")) e.preventDefault();
  };
  document.addEventListener("pointerdown",e=>{
    if (tableBar.contains(e.target) || imageBar.contains(e.target) || frame.contains(e.target)) return;
    toggleMenu(false);
    if (e.target.closest("#toolbar,dialog")) return;
    const image = e.target.closest("#pages [data-object]");
    if (image && e.button===0) {
      e.preventDefault();
      window.getSelection().removeAllRanges();
      image.focus({preventScroll:true});
      select({i:+image.dataset.object,object:true,pos:0});
    } else if (active && !e.target.closest("td[data-cell]")) clear();
  },true);
  root.addEventListener("focusin",e=>{
    const image=e.target.closest("[data-object]");
    if (image) select({i:+image.dataset.object,object:true,pos:0});
  });
  root.addEventListener("click",e=>{
    const td = e.target.closest("td[data-cell]");
    if (td && !active) select({i:+td.dataset.index,cell:td.dataset.cell,pos:0});
  });
  document.addEventListener("keydown",e=>{
    if (!active || e.target.closest("dialog,input,select")) return;
    if (e.key==="Escape") {
      if (drag) finishDrag(false);
      else if (!menu.hidden) toggleMenu(false);
      else clear();
      return;
    }
    if (active.object && !e.target.closest("button") && !e.altKey && !e.ctrlKey && !e.metaKey) {
      if (["Backspace","Delete"].includes(e.key)) { e.preventDefault(); attempt(remove); }
      else if (["ArrowLeft","ArrowRight","-","+","="].includes(e.key)) {
        e.preventDefault();
        sizeStep(["ArrowLeft","-"].includes(e.key) ? -2 : 2);
      }
    }
    if (!active.object && e.key==="Tab" && root.contains(e.target)) {
      const items = [...root.querySelectorAll('td[data-index="'+active.i+'"]')];
      const current = items.indexOf(objectNode()), target = items[current+(e.shiftKey?-1:1)];
      if (target) {
        e.preventDefault();
        restore({i:active.i,cell:target.dataset.cell,pos:0});
      } else if (!e.shiftKey) {
        e.preventDefault();
        attempt(()=>adjustGrid("rowBelow"));
      }
    }
  });

  function target() {
    const saved = active?.object ? active : point();
    if (saved && read()[saved.i]) return saved;
    const top = view.getBoundingClientRect().top;
    const p = [...root.querySelectorAll(".paragraph[data-index],.heading[data-index]")].find(el=>el.getBoundingClientRect().bottom>top);
    return p ? {i:+p.dataset.index,pos:+p.dataset.start+p.textContent.length} : null;
  }
  function insert(block) {
    const {blocks,at} = insertCaptionedBlock(read(),insertion,block);
    const p = {i:at,pos:0};
    if (block.cells) p.cell = "0-0";
    if (block.src) p.object = true;
    if (block.role==="equation") p.display = true;
    commit(blocks,p);
  }
  const rows = $("tableRows"), cols = $("tableCols");
  function paintGrid(r = +rows.value, c = +cols.value) {
    for (const tile of $("tablePicker").children)
      tile.classList.toggle("lit",+tile.dataset.row<=r && +tile.dataset.col<=c);
  }
  for (let r=1;r<=6;r++) for (let c=1;c<=8;c++) {
    const tile = document.createElement("span");
    tile.dataset.row = r;
    tile.dataset.col = c;
    tile.title = c+" columns, "+r+" rows";
    tile.onpointerenter = ()=>paintGrid(r,c);
    tile.onclick = ()=>{ rows.value=r; cols.value=c; $("tableForm").requestSubmit(); };
    $("tablePicker").append(tile);
  }
  $("tablePicker").onpointerleave = rows.oninput = cols.oninput = ()=>paintGrid();
  $("addTable").onclick = ()=>{
    insertion = target();
    rows.value = cols.value = 3;
    paintGrid();
    tableDialog.showModal();
    cols.select();
  };
  $("tableForm").onsubmit = e=>{
    e.preventDefault();
    const block = createTable(+rows.value,+cols.value);
    tableDialog.close();
    attempt(()=>insert(block));
  };
  for (const button of document.querySelectorAll("[data-dismiss]"))
    button.onclick = ()=>button.closest("dialog").close();

  function preview() {
    const note=$("mathNote"), box=$("mathPreview");
    box.replaceChildren();
    let parsed;
    try {
      if (source.value.trim()) {
        parsed = makeEquation(source.value);
        const formula = typeset(parsed);
        if (!formula) throw Error("This expression could not be displayed.");
        box.append(formula);
      } else box.textContent = "Your formula will appear here";
      note.textContent = "Type a formula or use the symbols above.";
      source.removeAttribute("aria-invalid");
    } catch (err) {
      parsed = undefined;
      note.textContent = err.message;
      source.setAttribute("aria-invalid","true");
      box.textContent = "Check the expression below";
    }
    return parsed;
  }
  const templates = [
    ["a⁄b","Fraction","\\frac{a}{b}"],["xⁿ","Power","x^{n}"],["xᵢ","Subscript","x_{i}"],
    ["√","Square root","\\sqrt{x}"],["∑","Sum","\\sum_{i=1}^{n} x_i"],
    ["∫","Integral","\\int_0^1 x^2\\,dx"],["π","Pi","π"],["±","Plus or minus","±"],
    ["≤","Less than or equal to","≤"],["∞","Infinity","∞"]
  ];
  for (const [label,title,text] of templates) {
    const key = document.createElement("button");
    key.type = "button";
    key.title = title;
    key.setAttribute("aria-label",title);
    key.textContent = label;
    key.onclick = ()=>{
      source.setRangeText(text,source.selectionStart,source.selectionEnd,"end");
      source.focus();
      preview();
    };
    $("mathTools").append(key);
  }
  function openFormula(index) {
    insertion = target();
    editing = index;
    const current = read()[index];
    $("equationTitle").textContent = current ? "Edit equation" : "Insert equation";
    $("removeEquation").hidden = !current;
    source.value = current?.text.replace(equationTag,"").trim() || "";
    preview();
    mathDialog.showModal();
    source.focus();
    source.select();
  }
  source.oninput = preview;
  $("removeEquation").onclick = ()=>{
    mathDialog.close();
    if (editing!=null) attempt(()=>remove(editing));
  };
  $("addEquation").onclick = ()=>openFormula();
  root.addEventListener("dblclick",e=>{
    const el = e.target.closest("[data-index]");
    if (el && read()[+el.dataset.index]?.role==="equation") {
      e.preventDefault();
      openFormula(+el.dataset.index);
    }
  });
  document.addEventListener("keydown",e=>{
    if (read().length && e.altKey && e.code==="Equal" && !document.querySelector("dialog[open]")) {
      e.preventDefault();
      openFormula();
    }
    if (read().length && !root.contains(e.target) && (e.metaKey || e.ctrlKey) && !e.target.closest("dialog,input") &&
        ["z","y"].includes(e.key.toLowerCase())) {
      e.preventDefault();
      undo(e.shiftKey || e.key.toLowerCase()==="y");
    }
  });
  $("equationForm").onsubmit = e=>{
    e.preventDefault();
    const equation = preview();
    if (!equation) return source.focus();
    const old = read()[editing];
    mathDialog.close();
    attempt(()=>{
      if (old) {
        if (old.text.replace(equationTag,"").trim()!==equation.text) {
          const next = read().slice();
          const tag = old.text.match(equationTag)?.[0];
          if (tag && !equationTag.test(equation.text)) equation.text+=tag;
          next[editing] = {...equation,id:old.id,autoNumber:old.autoNumber,preserveNumbering:old.preserveNumbering};
          commit(numberInsertions(next),{i:editing,pos:0,display:true});
        } else restore({i:editing,pos:0,display:true});
      } else insert({...equation,autoNumber:!equationTag.test(equation.text)});
    });
  };
  $("addImage").onclick = ()=>{ insertion=target(); $("imageFile").click(); };
  $("imageFile").onchange = async e=>{
    const file = e.target.files[0], current = read();
    e.target.value = "";
    if (!file) return;
    try {
      const pic = await pictureBlock(file);
      if (read()===current) insert(pic);
      else if (read().length) tell("Your paper changed. Insert the image again.");
    } catch (error) { tell(error.message); }
  };
  return {clear,select,position,current:()=>active};
}
