import { paginate } from "./layout.js";
import { labelBlocks, shiftMath, equationTag } from "./export.js";
import { editorTools } from "./editor-tools.js";
import { makeEquation } from "./equation-input.js";
import { flagsOf, markNames, markedRuns, shiftMarks, sliceMarks, toggleMark } from "./marks.js";
import { formatReference } from "./readers/references.js";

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

let blocks = [], past = [], future = [], lastPoint = null, typing, caretStyle, composing = false;
let timer, count, dirty = false, activePage = 1;
const same = (a,b) => a?.i === b?.i && a?.cell === b?.cell;
const samePosition = (a,b) => same(a,b) && a?.pos === b?.pos;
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

// Read rich text from the manuscript, not the browser's transient editing
// state. A selection may cross multiple fragments of one paragraph.
function selectedText({a,b}) {
  return Array.from({length:b.i-a.i+1},(_,n) => {
    const p = {i:a.i+n, cell:a.cell};
    const text = value(p), marks = blocks[p.i].marks;
    const start = p.i === a.i ? a.pos : 0, end = p.i === b.i ? b.pos : text.length;
    return {p,text,marks,start,end};
  }).filter(part => part.end > part.start);
}
function currentFlags(p) {
  if (samePosition(caretStyle?.point,p)) return caretStyle.flags;
  const pos = Math.max(0,p.pos-1);
  return flagsOf(blocks[p.i]?.marks?.find(m => m.cell === p.cell && m.start <= pos && m.end > pos));
}
function formatState(sel) {
  const {a,b} = sel || {};
  const allowed = !!a && a.i <= b.i && (!a.cell && !b.cell || same(a,b)) &&
    !blocks.slice(a.i,b.i+1).some(block => block.src || block.role === "equation" || block.cells && !a.cell);
  const runs = !allowed ? [] : samePosition(a,b) ? [currentFlags(a)] :
    selectedText(sel).flatMap(({p,text,marks,start,end}) => markedRuns(text.slice(start,end),marks,start,p.cell));
  const flags = {};
  for (const name of markNames) {
    flags[name] = runs.length > 0 && runs.every(run => run[name]);
    $(name).disabled = !runs.length;
    $(name).setAttribute("aria-pressed",String(flags[name]));
  }
  return runs.length ? flags : null;
}
function applyFormat(name) {
  const sel = selection(), flags = formatState(sel);
  if (!flags || !contiguous(sel.a,sel.b)) return;
  const {a,b} = sel;
  typing = null;
  if (samePosition(a,b)) {
    caretStyle = {point:a, flags:{...flags,[name]:!flags[name]}};
    restore(a);
    return;
  }
  const next = blocks.slice();
  for (const {p,text,marks,start,end} of selectedText(sel)) {
    const changed = toggleMark(text,marks,start,end,name,p.cell,!flags[name]);
    next[p.i] = {...blocks[p.i], marks:changed};
  }
  try { commit(next,a,b); }
  catch (error) { $("editHint").textContent = error.message; }
}
for (const name of markNames) {
  $(name).onmousedown = e => e.preventDefault();
  $(name).onclick = () => applyFormat(name);
}

function showStyle(p) {
  if (!p || !blocks[p.i]) return;
  lastPoint = p;
  const role = blocks[p.i].role;
  style.value = p.object ? "paragraph" : role;
  style.disabled = !!p.cell || !!p.object;
  tools.select(p);
  formatState(selection());
  // A title or author is a full-width field, always preceding the columns.
  const inFront = blocks.slice(0,p.i).every(b => ["title","author","affiliation","byline"].includes(b.role));
  for (const type of ["title","author","affiliation"]) {
    style.querySelector('[value="' + type + '"]').disabled = !inFront;
  }
}
function activeMath(el) {
  const current = root.querySelector(".typeset.editing");
  const target = el?.closest(".typeset");
  if (current !== target) {
    current?.classList.remove("editing");
    target?.classList.add("editing");
  }
}
document.addEventListener("selectionchange", () => {
  if (document.querySelector("dialog[open]") || document.activeElement.closest("#imageBar,#tableBar")) return;
  const sel = selection(), p = sel?.a;
  if (caretStyle && (!samePosition(caretStyle.point,p) || !samePosition(p,sel?.b))) caretStyle = null;
  const inline = root.querySelector(".inlineFormula.editing");
  if (inline && !inline.contains(window.getSelection().anchorNode)) {
    inline.classList.remove("editing");
    inline.contentEditable = "false";
  }
  activeMath(p && field(window.getSelection().anchorNode));
  if (p && !same(p,lastPoint)) showStyle(p);
  else if (p) {
    lastPoint = p;
    formatState(sel);
  }
});

function locate(p) {
  const items = [...root.querySelectorAll('[data-index="' + p.i + '"]')];
  const el = items.reverse().find(node => node.dataset.cell === p.cell && +node.dataset.start <= p.pos);
  if (!el) return null;
  if (el.classList.contains("mathInput")) activeMath(el);
  if (el.childElementCount) {
    let left = p.pos - +el.dataset.start;
    for (const [i,node] of [...el.childNodes].entries()) {
      if (left <= node.textContent.length) {
        if (node.nodeType === 3) return [node,left];
        if (node.classList.contains("marked")) return [node.firstChild,left];
        return [el,i + Number(left > 0)];
      }
      left -= node.textContent.length;
    }
    return [el,el.childNodes.length];
  }
  const text = el.firstChild;
  return text?.nodeType === 3 ? [text, Math.min(p.pos - +el.dataset.start, text.length)] : [el,0];
}
function restore(p, end = p) {
  if (!p) return;
  if (p.object || p.display) {
    const el = root.querySelector(p.object ? '[data-object="' + p.i + '"]' : '[data-index="' + p.i + '"]');
    if (!el) return;
    window.getSelection().removeAllRanges();
    activeMath(null);
    if (p.object) el.focus({preventScroll:true});
    else view.focus({preventScroll:true});
    showStyle(p);
    (el.closest(".typeset") || el).scrollIntoView({block:"nearest",inline:"nearest"});
    return;
  }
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
function changed() {
  root.dispatchEvent(new CustomEvent("lipi-change"));
}
function remember(p, group, previous = blocks) {
  // Keep a continuous typing run together, even when the writer pauses
  // to think. Moving the caret or formatting is an explicit boundary.
  if (!group || group.kind !== typing?.kind || !samePosition(p,typing.point)) {
    past.push({blocks:previous, point:p});
    if (past.length > 80) past.shift();
  }
  future = [];
  typing = group;
  dirty = true;
  historyState();
}
function step(from,to) {
  if (!from.length) return;
  to.push({blocks,point:tools.current()?.object ? tools.current() : selection()?.a ?? lastPoint});
  const state = from.pop();
  blocks = state.blocks;
  typing = caretStyle = null;
  if (!state.point) {
    lastPoint = null;
    tools.clear();
    style.disabled = true;
  }
  refresh(state.point);
  historyState();
  changed();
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
  const updated = {...old, role:style.value, text};
  if (old.marks) updated.marks = shiftMarks(old.marks,old.text,text);
  if (old.inlineMath) updated.inlineMath = shiftMath(old.inlineMath,old.text,text);
  if (style.value === "reference" && !old.inlineMath?.length && !old.inlinePictures?.length) {
    const reference = formatReference(text);
    if (reference.text !== text || !updated.marks?.length) {
      updated.text = reference.text;
      updated.marks = reference.marks;
    }
  }
  blocks = labelBlocks(blocks.map((b,i) => i === p.i ? updated : b));
  refresh(p);
  changed();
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
  tools.position();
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
  else if (tools.current()) tools.select(tools.current());
  status();
}
function redraw() {
  if (composing) return;
  const sel = selection();
  if (!sel && root.contains(document.activeElement) && !window.getSelection().isCollapsed) return;
  try {
    refresh(tools.current()?.object ? tools.current() : sel?.a,sel?.b);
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
function change(p, text, edit) {
  const b = {...blocks[p.i]};
  if (b.marks?.length || edit?.flags) b.marks = shiftMarks(b.marks,value(p),text,p.cell,edit);
  if (b.inlineMath) b.inlineMath = shiftMath(b.inlineMath, value(p), text, p.cell);
  if (p.cell) {
    const [r,c] = p.cell.split("-");
    b.cells = b.cells.slice();
    b.cells[r] = b.cells[r].slice();
    b.cells[r][c] = text;
  } else {
    b.text = text;
    if (b.role === "equation" && b.math?.expression !== text.replace(equationTag,"").trim()) {
      try {
        const math = makeEquation(text);
        b.math = math.math;
        b.equationInput = text;
      } catch {
        delete b.math;
        delete b.equationInput;
      }
    }
  }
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
// A caption and its figure can float past the beginning of a paragraph.
// A visual selection must never delete source text outside that selection.
function contiguous(a,b) {
  if (a.i > b.i) return false;
  const range = window.getSelection().getRangeAt(0);
  const first = field(range.startContainer), last = field(range.endContainer);
  if (first === last && same(a,b)) return true;
  const items = [...root.querySelectorAll("[data-index],[data-object]")];
  let start = items.indexOf(first), end = items.indexOf(last);
  // Backspace and Delete can join two fields from a collapsed caret.
  if (range.collapsed && a.i !== b.i) {
    if (+first.dataset.index === b.i) start--;
    else end++;
  }
  if (start < 0 || end >= items.length || end < start ||
      +items[start].dataset.index !== a.i || +items[end].dataset.index !== b.i) return false;
  for (let n=start+1; n<=end; n++) {
    const prev = items[n-1], next = items[n];
    const i = +prev.dataset.index, j = +next.dataset.index;
    const offset = +prev.dataset.start + prev.textContent.length;
    if (j === i && +next.dataset.start === offset) continue;
    if (j !== i+1 || +next.dataset.start !== 0 || offset !== blocks[i].text.length) return false;
  }
  return true;
}
function replace(a,b,insert) {
  if ((!same(a,b) && (a.cell || b.cell || blocks.slice(a.i,b.i+1).some(v => v.cells || v.src))) ||
      !contiguous(a,b)) {
    $("editHint").textContent = "Edit tables and figures separately.";
    return;
  }
  remember(a);
  const left = value(a).slice(0,a.pos), right = value(b).slice(b.pos);
  const parts = a.cell ? [insert] : insert.split("\n");
  const startBlock = blocks[a.i], endBlock = blocks[b.i];
  const pos = parts.at(-1).length + (parts.length === 1 ? left.length : 0);
  const flags = samePosition(caretStyle?.point,a) ? caretStyle.flags : undefined;
  change(a,left + parts[0] + (parts.length === 1 ? right : ""),{start:a.pos,end:b.pos,flags});
  const pictures = blocks.slice(a.i,b.i+1).flatMap(b => b.inlinePictures || []);
  if (pictures.length) blocks[a.i].inlinePictures = pictures;
  const added = parts.slice(1).map((text,j) => ({
    ...(pictures.length ? {inlinePictures:pictures} : {}),
    id:crypto.randomUUID(), role:"paragraph", text:text + (j === parts.length-2 ? right : "")
  }));
  if ((added.length || a.i !== b.i) && !a.cell) {
    const first = blocks[a.i], last = added.at(-1) || first;
    if (startBlock.marks || endBlock.marks) {
      first.marks = sliceMarks(startBlock.marks,0,a.pos);
      last.marks = [...(last === first ? first.marks : []), ...sliceMarks(endBlock.marks,b.pos,endBlock.text.length,pos)];
    }
    if (startBlock.inlineMath || endBlock.inlineMath) {
      first.inlineMath = (startBlock.inlineMath || []).filter(m => m.start + m.expression.length <= a.pos);
      const tail = (endBlock.inlineMath || []).filter(m => m.start >= b.pos).map(m => ({...m,start:pos+m.start-b.pos}));
      last.inlineMath = [...(last === first ? first.inlineMath : []), ...tail];
    }
  }
  blocks.splice(a.i+1,b.i-a.i,...added);
  if (a.i !== b.i) blocks = labelBlocks(blocks);
  refresh({...a, i:a.i + added.length, pos});
  changed();
}
root.addEventListener("paste", e => {
  e.preventDefault();
  const sel = selection();
  const text = e.clipboardData.getData("text/plain").replace(/\r\n?/g,"\n");
  if (sel && text) replace(sel.a,sel.b,text);
});
root.addEventListener("keydown", e => {
  if (e.key.startsWith("Arrow") || ["Home","End","PageUp","PageDown"].includes(e.key)) typing = null;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
    const name = markNames.find(n => n[0] === e.key.toLowerCase());
    if (name) { e.preventDefault(); applyFormat(name); return; }
  }
  if ((e.ctrlKey || e.metaKey) && ["z","y"].includes(e.key.toLowerCase())) {
    e.preventDefault();
    if (e.shiftKey || e.key.toLowerCase() === "y") step(future,past);
    else step(past,future);
  }
});
let pending;
function commit(next, target, end) {
  const prev = blocks;
  const current = tools.current();
  const previousPoint = current?.object ? current : selection()?.a ?? lastPoint;
  // Build the new pages offscreen. An oversized row must not commit half
  // an edit or invalidate the redo stack.
  blocks = next;
  try { refresh(target,end); }
  catch (error) { blocks = prev; throw error; }
  remember(previousPoint,false,prev);
  pending = null;
  changed();
}
const tools = editorTools({
  root,view,read:()=>blocks, point:()=>selection()?.a ?? lastPoint,
  restore,commit,undo:redo=>redo ? step(future,past) : step(past,future),
  imageSelected:i=>{lastPoint={i,pos:0,object:true};style.value="paragraph";style.disabled=true;formatState(null);}
});
root.addEventListener("beforeinput",e => {
  const type = e.inputType;
  pending = null;
  if (type === "historyUndo" || type === "historyRedo") {
    e.preventDefault();
    $(type === "historyUndo" ? "undo" : "redo").click();
    return;
  }
  const sel = selection();
  if (type.startsWith("format")) {
    e.preventDefault();
    const name = type.slice(6).toLowerCase();
    if (markNames.includes(name)) applyFormat(name);
    return;
  }
  if (!sel || type === "insertFromDrop") { e.preventDefault(); return; }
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
  pending = {el, a, b, start, type, length:el.textContent.length};
});
root.addEventListener("input",() => {
  if (!pending) { if (!composing) redraw(); return; }
  const {el,a,b,start,type,length} = pending;
  pending = null;
  if (!root.contains(el)) { redraw(); return; }
  const old = value(a);
  const updated = old.slice(0,start) + el.textContent.replace(/\u00a0/g," ") + old.slice(start+length);
  if (old !== updated) {
    const point = selection()?.a;
    const flags = samePosition(caretStyle?.point,a) ? caretStyle.flags : undefined;
    const kind = type.startsWith("delete") ? type : "typing";
    remember(a,point && {kind,point});
    change(a,updated,{start:a.pos,end:b.pos,flags});
    if (flags && point) caretStyle.point = point;
    changed();
  }
  if (!composing) defer();
});
root.addEventListener("pointerdown",e => {
  typing = null;
  const inline = e.target.closest(".inlineFormula");
  if (inline && e.button === 0 && !inline.classList.contains("editing")) {
    e.preventDefault();
    inline.classList.add("editing");
    inline.contentEditable = "inherit";
    root.focus({preventScroll:true});
    window.getSelection().setBaseAndExtent(inline.firstChild,0,inline.firstChild,inline.textContent.length);
    return;
  }
  if (e.target.closest(".typeset")) activeMath(e.target);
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
  tools.clear();
  blocks = labelBlocks(input);
  dirty = false;
  lastPoint = null;
  style.value = "paragraph";
  style.disabled = true;
  manualZoom = false;
  past = []; future = [];
  typing = caretStyle = pending = null;
  formatState(null);
  historyState();
  $("zoom").value = view.clientWidth < 825 ? "0" : "1";
  toggleOutline(false);
  refresh();
  view.scrollTo(0,0);
  view.focus({preventScroll:true});
  $("editHint").textContent = "Click text to edit or a picture to resize";
}
export function closePaper() {
  clearTimeout(timer);
  tools.clear();
  root.replaceChildren();
  $("outline").replaceChildren();
  count = 0;
  blocks = []; past = []; future = [];
  typing = caretStyle = pending = lastPoint = null;
  dirty = false;
}
export function getPaper() { return blocks; }
export function hasEdits() { return dirty; }
window.addEventListener("beforeprint",() => { if (blocks.length) redraw(); });
window.addEventListener("beforeunload", e => {
  if (dirty && root.dataset.saved !== "true") {e.preventDefault();e.returnValue = true;}
});
