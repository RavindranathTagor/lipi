import { paginate } from "./layout.js";
import { labelBlocks } from "./export.js";

const $ = id => document.getElementById(id);
const root = $("pages"), view = $("viewport"), style = $("style");
const styles = {
  paragraph:"Body text", heading:"Heading", subheading:"Subheading", title:"Title",
  author:"Author", affiliation:"Affiliation", abstract:"Abstract", keywords:"Keywords",
  caption:"Caption", equation:"Equation", reference:"Reference", table:"Table cell",
  byline:"Author details", source:"Source note"
};
for (const [key, value] of Object.entries(styles)) {
  const option = new Option(value, key);
  option.disabled = ["table","byline","source"].includes(key);
  style.add(option);
}

let blocks = [], past = [], future = [], lastPoint = null, changeTime = 0, composing = false;
let timer, count, dirty = false, activePage = 1;
const same = (a,b) => a?.i === b?.i && a?.cell === b?.cell;
const element = node => node?.nodeType === 1 ? node : node?.parentElement;
const field = node => element(node)?.closest("[data-index]");
function point(node, offset) {
  const el = field(node);
  if (!el || !root.contains(el)) return null;
  const range = document.createRange();
  range.setStart(el,0);
  range.setEnd(node,offset);
  return { i:+el.dataset.index, cell:el.dataset.cell, pos:+el.dataset.start + range.toString().length };
}
function selection() {
  const sel = window.getSelection();
  if (!sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  const a = point(range.startContainer,range.startOffset);
  const b = point(range.endContainer,range.endOffset);
  return a && b ? {a,b} : null;
}

function showStyle(p) {
  if (!p || !blocks[p.i]) return;
  lastPoint = p;
  const role = blocks[p.i].role;
  style.value = role;
  style.disabled = !!p.cell;
  // A title or author is a full-width field, always preceding the columns.
  const inFront = blocks.slice(0,p.i).every(b => ["title","author","affiliation","byline"].includes(b.role));
  for (const type of ["title","author","affiliation"]) {
    style.querySelector('[value="' + type + '"]').disabled = !inFront;
  }
}
document.addEventListener("selectionchange", () => {
  const p = selection()?.a;
  if (p && !same(p,lastPoint)) showStyle(p);
  else if (p) lastPoint = p;
});

function locate(p) {
  const items = [...root.querySelectorAll('[data-index="' + p.i + '"]')];
  const el = items.reverse().find(node => node.dataset.cell === p.cell && +node.dataset.start <= p.pos);
  if (!el) return null;
  const text = el.firstChild;
  return text?.nodeType === 3 ? [text, Math.min(p.pos - +el.dataset.start, text.length)] : [el,0];
}
function restore(p, end = p) {
  if (!p) return;
  const startNode = locate(p), endNode = locate(end);
  if (!startNode || !endNode) return;
  root.focus({preventScroll:true});
  window.getSelection().setBaseAndExtent(...startNode,...endNode);
  showStyle(p);
  const caret = window.getSelection().getRangeAt(0).getBoundingClientRect();
  const bounds = view.getBoundingClientRect();
  if (caret.height && (caret.top < bounds.top || caret.bottom > bounds.bottom)) {
    view.scrollTop += caret.top - bounds.top - bounds.height / 2;
  }
}

function historyState() {
  $("undo").disabled = !past.length;
  $("redo").disabled = !future.length;
}
function remember(p, group = false) {
  const now = Date.now();
  if (!group || now-changeTime > 900 || !same(p, past.at(-1)?.point)) {
    past.push({blocks, point:p});
    if (past.length > 80) past.shift();
  }
  future = [];
  changeTime = group ? now : 0;
  dirty = true;
  historyState();
}
function step(from,to) {
  if (!from.length) return;
  to.push({blocks,point:selection()?.a ?? lastPoint});
  const state = from.pop();
  blocks = state.blocks;
  changeTime = 0;
  refresh(state.point);
  historyState();
}
$("undo").onclick = () => step(past,future);
$("redo").onclick = () => step(future,past);
for (const id of ["undo","redo"]) $(id).onmousedown = e => e.preventDefault();
style.onchange = () => {
  const p = lastPoint;
  if (!p || p.cell || !blocks[p.i]) return;
  remember(p);
  const old = blocks[p.i];
  let text = old.text;
  if (old.role === "heading") text = text.replace(/^[IVXLCDM]+\.\s+/, "");
  if (old.role === "subheading") text = text.replace(/^[A-Z]+\.\s+/, "");
  blocks = labelBlocks(blocks.map((b,i) => i === p.i ? {...b, role:style.value, text} : b));
  refresh(p);
};

function outline() {
  const links = [];
  blocks.forEach(({text,role},i) => {
    if (!["title","heading","subheading"].includes(role) || !text) return;
    const button = document.createElement("button");
    button.textContent = text;
    button.className = "jump-" + role;
    button.onclick = () => {
      if (innerWidth < 950) toggleOutline(false);
      const target = root.querySelector('[data-index="' + i + '"]');
      target?.scrollIntoView({block:"center"});
      restore({i,pos:0});
    };
    links.push(button);
  });
  $("outline").replaceChildren(...links);
  if (!links.length) $("outline").textContent = "Headings will appear here.";
}
function toggleOutline(open) {
  $("outline").hidden = !open;
  $("outlineToggle").setAttribute("aria-expanded",String(open));
  if (open) outline();
  zoom();
}
$("outlineToggle").onclick = () => toggleOutline($("outline").hidden);
function zoom() {
  if (!root.firstElementChild) return;
  const factor = +$("zoom").value || Math.min(1.5, (view.clientWidth-24) / root.firstElementChild.offsetWidth);
  root.style.transform = "scale(" + factor + ")";
  root.parentElement.style.setProperty("--sheet-width", root.offsetWidth*factor + "px");
  root.parentElement.style.setProperty("--sheet-height", root.offsetHeight*factor + "px");
}
$("zoom").onchange = zoom;
let manualZoom = false;
$("zoom").addEventListener("change", () => { manualZoom = true; });
new ResizeObserver(() => {
  if (view.clientWidth && view.clientWidth < 825 && !manualZoom) $("zoom").value = "0";
  zoom();
}).observe(view);
function status() {
  if (!count) return;
  const first = root.firstElementChild.getBoundingClientRect();
  const stride = count > 1 ? root.children[1].getBoundingClientRect().top - first.top : first.height;
  activePage = Math.max(1,Math.min(count,1+Math.floor((view.getBoundingClientRect().top + view.clientHeight*.4 - first.top)/stride)));
  $("pageStatus").textContent = "Page " + activePage + " of " + count;
}
view.addEventListener("scroll",status,{passive:true});

function refresh(p,end) {
  clearTimeout(timer);
  // Stage pagination separately so a failed edit can always be undone.
  const scratch = document.createElement("div");
  scratch.id = "measure";
  document.body.appendChild(scratch);
  try {
    count = paginate(scratch,blocks);
    root.replaceChildren(...scratch.children);
  } finally {
    scratch.remove();
  }
  zoom();
  if (!$("outline").hidden) outline();
  if (p) restore(p,end);
  status();
}
function redraw() {
  if (composing) return;
  const sel = selection();
  if (!sel && root.contains(document.activeElement) && !window.getSelection().isCollapsed) return;
  try {
    refresh(sel?.a, sel?.b);
  } catch (e) {
    $("editHint").textContent = e.message;
    step(past,future);
  }
}
function defer() {
  clearTimeout(timer);
  timer = setTimeout(redraw, 380);
}

function value(p) {
  if (!p.cell) return blocks[p.i].text;
  const [r,c] = p.cell.split("-");
  return blocks[p.i].cells[r][c];
}
function change(p, text) {
  const b = {...blocks[p.i]};
  if (p.cell) {
    const [r,c] = p.cell.split("-");
    b.cells = b.cells.slice();
    b.cells[r] = b.cells[r].slice();
    b.cells[r][c] = text;
  } else b.text = text;
  blocks = blocks.slice();
  blocks[p.i] = b;
}

// Use one native editing host for selection, spellcheck, IME and cursor
// navigation. Structural operations update the manuscript before relayout.
root.contentEditable = "true";
root.setAttribute("role","textbox");
root.setAttribute("aria-multiline","true");
root.setAttribute("aria-label","Paper text");
root.spellcheck = true;
root.addEventListener("compositionstart", () => {composing = true; clearTimeout(timer);});
root.addEventListener("compositionend", () => {composing = false; defer();});
root.addEventListener("drop",e => e.preventDefault());
root.addEventListener("dragstart",e => e.preventDefault());
function replace(a,b,insert) {
  if (!same(a,b) && (a.cell || b.cell || blocks.slice(a.i,b.i+1).some(v => v.cells || v.src))) {
    $("editHint").textContent = "Edit tables and figures separately.";
    return;
  }
  remember(a);
  const left = value(a).slice(0,a.pos), right = value(b).slice(b.pos);
  const parts = a.cell ? [insert] : insert.split("\n");
  change(a,left + parts[0] + (parts.length === 1 ? right : ""));
  const added = parts.slice(1).map((text,j) => ({
    id:crypto.randomUUID(), role:"paragraph", text:text + (j === parts.length-2 ? right : "")
  }));
  blocks.splice(a.i+1,b.i-a.i,...added);
  if (a.i !== b.i) blocks = labelBlocks(blocks);
  refresh({...a, i:a.i + added.length, pos:parts.at(-1).length + (added.length ? 0 : left.length)});
}
root.addEventListener("paste", e => {
  e.preventDefault();
  const sel = selection();
  const text = e.clipboardData.getData("text/plain").replace(/\r\n?/g,"\n");
  if (sel && text) replace(sel.a,sel.b,text);
});
root.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && ["z","y"].includes(e.key.toLowerCase())) {
    e.preventDefault();
    if (e.shiftKey || e.key.toLowerCase() === "y") step(future,past);
    else step(past,future);
  }
});
let pending;
root.addEventListener("beforeinput",e => {
  const type = e.inputType;
  pending = null;
  if (type === "historyUndo" || type === "historyRedo") {
    e.preventDefault();
    $(type === "historyUndo" ? "undo" : "redo").click();
    return;
  }
  const sel = selection();
  if (!sel || type.startsWith("format") || type === "insertFromDrop") { e.preventDefault(); return; }
  const {a,b} = sel;
  const el = field(window.getSelection().getRangeAt(0).startContainer);
  const start = +el.dataset.start;
  if (type === "insertParagraph" || type === "insertLineBreak") {
    e.preventDefault();
    replace(a,b,"\n");
    return;
  }
  if (!same(a,b) || field(window.getSelection().getRangeAt(0).endContainer) !== el) {
    e.preventDefault();
    replace(a,b,e.data ?? "");
    return;
  }
  if (type.startsWith("delete") && a.pos === b.pos) {
    const backward = type.endsWith("Backward");
    const edge = backward ? start : start + el.textContent.length;
    if (a.pos === edge) {
      e.preventDefault();
      const whole = value(a);
      if (backward && a.pos > 0) {
        const n = [...whole.slice(0,a.pos)].at(-1).length;
        replace({...a,pos:a.pos-n},a,"");
      } else if (!backward && a.pos < whole.length) {
        replace(a,{...a,pos:a.pos+[...whole.slice(a.pos)][0].length},"");
      } else {
        const i = a.i + (backward ? -1 : 1), other = blocks[i];
        if (a.cell || !other || other.cells || other.src) return;
        if (backward) replace({i,pos:other.text.length},a,"");
        else replace(a,{i,pos:0},"");
      }
      return;
    }
  }
  if (!/^(?:insertText|insertCompositionText|insertReplacementText|delete\w+)$/.test(type)) {
    e.preventDefault();
    return;
  }
  pending = {el, a, start, length:el.textContent.length};
});
root.addEventListener("input",() => {
  if (!pending) { if (!composing) redraw(); return; }
  const {el,a,start,length} = pending;
  pending = null;
  if (!root.contains(el)) { redraw(); return; }
  const old = value(a);
  const updated = old.slice(0,start) + el.textContent.replace(/\u00a0/g," ") + old.slice(start+length);
  if (old !== updated) {
    remember(a,true);
    change(a,updated);
  }
  if (!composing) defer();
});
root.addEventListener("pointerdown",e => {
  if (e.button !== 0 || field(e.target) || e.target.closest(".figure")) return;
  // Click the whitespace alongside a line or below the last line.
  const col = e.target.closest(".column, .front");
  const options = [...(col || e.target.closest(".page") || root).querySelectorAll("[data-index]")];
  if (!options.length) return;
  e.preventDefault();
  let best, distance = Infinity;
  for (const el of options) {
    const r = el.getBoundingClientRect();
    const d = Math.max(r.top-e.clientY,e.clientY-r.bottom,0) + Math.max(r.left-e.clientX,e.clientX-r.right,0);
    if (d < distance) {best = el; distance = d;}
  }
  const r = best.getBoundingClientRect();
  const after = e.clientY >= r.bottom || (e.clientY > r.top && e.clientX > r.left);
  restore({i:+best.dataset.index,cell:best.dataset.cell,pos:+best.dataset.start + (after ? best.textContent.length : 0)});
});

export function openPaper(input) {
  blocks = labelBlocks(input);
  dirty = false;
  lastPoint = null;
  style.value = "paragraph";
  style.disabled = true;
  manualZoom = false;
  past = []; future = [];
  historyState();
  $("zoom").value = view.clientWidth < 825 ? "0" : "1";
  toggleOutline(false);
  refresh();
  view.scrollTo(0,0);
  view.focus({preventScroll:true});
  $("editHint").textContent = "Click any text to edit";
}
export function closePaper() {
  clearTimeout(timer);
  root.replaceChildren();
  $("outline").replaceChildren();
  count = 0;
  blocks = []; past = []; future = [];
  pending = lastPoint = null;
  dirty = false;
}
export function getPaper() { return blocks; }
export function hasEdits() { return dirty; }
window.addEventListener("beforeprint",() => { if (blocks.length) redraw(); });
window.addEventListener("beforeunload", e => {
  if (dirty) {e.preventDefault();e.returnValue = true;}
});
