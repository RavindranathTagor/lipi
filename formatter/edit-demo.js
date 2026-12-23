import {icon} from "./icons.js";
import {typeset} from "./typeset.js";
import "./edit-demo.css";

// These illustrations only read the bundled sample. No simulated input events,
// hidden file inputs, history entries or changes to the real editor.
const clamp = x => Math.max(0, Math.min(1,x));
const fraction = (t,start,end) => clamp((t-start)/(end-start));
const ease = x => x*x*(3-2*x);
const between = (t,a,b) => ease(fraction(t,a,b));
function el(tag,cls, ...items) {
  const node = document.createElement(tag);
  node.className = cls;
  node.append(...items);
  return node;
}
const div = (cls,...children) => el("div",cls,...children);
const span = (cls,...children) => el("span",cls,...children);
function move(node,x,y,scale=1) {
  node.style.transform = "translate3d("+x+"px,"+y+"px,0) scale("+scale+")";
}
function reveal(node,p) {
  node.style.opacity = p;
  move(node,0,12*(1-p));
}
function type(node,text,t,start,end) {
  const next = text.slice(0,Math.round(text.length*fraction(t,start,end)));
  if (next !== node.textContent) node.textContent = next;
}
function cursor(t) {
  return Math.floor(t/360)%2 ? 0 : 1;
}
function chapter(symbol,title,tools) {
  const body = div("clipBody");
  const header = div("clipHeader",icon(symbol),span("",title),div("clipTools",...tools.map(icon)));
  const node = div("clip",header,body);
  return {node,body};
}

function writing(blocks) {
  const {node,body} = chapter("pen","Write on the page",["bold","italic","underline"]);
  const intro = blocks.find(b=>b.role==="paragraph").text;
  const split = intro.indexOf(". ")+1;
  const first = intro.slice(0,split);
  const target = span("clipText");
  const bar = span("clipCaret");
  body.append(div("clipHeading",blocks.find(b=>b.role==="heading").text),
    div("clipIntro",target,bar,intro.slice(split)));
  return {node, paint(t) {
    // Start with a short draft, select its last word and replace it.
    const lead = first.slice(0,first.indexOf(" ")+1);
    if (t < 820) {
      const selection = span("","move.");
      selection.classList.toggle("clipSelection",t>320);
      if (target.dataset.phase !== String(t>320)) {
        target.replaceChildren(lead,selection);
        target.dataset.phase = String(t>320);
      }
    } else {
      delete target.dataset.phase;
      type(target,first,t,820-lead.length*58,820+(first.length-lead.length)*58);
    }
    bar.style.opacity = t < 820 ? 0 : t < 2800 ? 1 : cursor(t);
  }};
}

function imageInsert(blocks) {
  const {node,body} = chapter("image","Insert and resize a figure",["minus","fit","plus"]);
  const image = el("img","clipPlot");
  image.src = blocks.find(b=>b.role==="figure").src;
  image.alt = "";
  const box = div("clipPicture",image,...Array.from({length:4},()=>span("clipHandle")));
  const file = div("clipFile",icon("image"),"wave.png");
  const mouse = div("clipPointer");
  const caption = div("clipCaption",blocks.find(b=>b.role==="caption").text);
  const placeholder = div("clipPlaceholder",icon("upload"),"Choose an image");
  body.append(placeholder,box,caption,file,mouse);
  return {node, paint(t) {
    const drag = between(t,260,1170), enter = between(t,1050,1370);
    const grow = between(t,2050,3120), finish = between(t,3320,3660);
    const w = 225+143*grow, h = w*.6;
    const x = 300-w/2, y = 18;
    placeholder.style.opacity = 1-between(t,500,1000);
    move(file,40+176*drag,196-126*drag,1-.13*drag);
    file.style.opacity = 1-enter;
    box.style.width = w+"px";
    box.style.opacity = enter;
    box.style.setProperty("--handles",1-finish);
    move(box,x,y,.9+enter*.1);
    caption.style.opacity = enter;
    move(caption,0,y+h+12);
    const approach = between(t,1240,1970);
    const px = 168+176*drag, py = 231-126*drag;
    move(mouse,px+(x+w-px)*approach,py+(y+h-py)*approach,1-.16*Math.sin(Math.PI*grow));
    mouse.style.opacity = 1-finish;
  }};
}

function tableInsert(blocks) {
  const {node,body} = chapter("table","Build a table",["row","column","more"]);
  const {cells} = blocks.find(b=>b.role==="table");
  const columns = cells[0].length, rows = cells.length;
  const squares = Array.from({length:8*rows},()=>span(""));
  const tally = div("clipTally");
  const picker = div("clipPicker",div("clipCells",...squares),tally);
  const title = blocks.filter(b=>b.role==="caption").at(-1).text;
  const lines = cells.map(row=>el("tr","",...row.map(cell=>el("td","",cell))));
  const result = div("clipResult",div("clipTableTitle",title),el("table","clipTable",...lines));
  const mouse = div("clipPointer");
  body.append(result,picker,mouse);
  let previous;
  return {node, paint(t) {
    const pick = between(t,220,1420), insert = between(t,1590,1960);
    const width = 1+Math.round((columns-1)*pick), height = 1+Math.round((rows-1)*pick);
    const size = width+" × "+height;
    if (previous !== size) {
      previous = size;
      tally.textContent = size;
      squares.forEach((cell,i)=>cell.classList.toggle("picked",i%8<width && Math.floor(i/8)<height));
    }
    move(mouse,160+40*(columns-1)*pick,52+40*(rows-1)*pick,1-.24*Math.sin(Math.PI*between(t,1400,1720)));
    mouse.style.opacity = 1-insert;
    picker.style.opacity = 1-insert;
    move(picker,0,-14*insert,1-.06*insert);
    reveal(result,insert);
    lines.forEach((row,i)=>reveal(row,between(t,1800+i*186,2060+i*186)));
  }};
}

function equationInsert(blocks) {
  const {node,body} = chapter("equation","Typeset an equation",[]);
  const eq = blocks.find(b=>b.role==="equation");
  const source = eq.text.replace(/\s+\(\d+\)$/,"");
  const input = span("clipText"), bar = span("clipCaret");
  const field = div("clipField",input,bar);
  const entry = div("clipInput",div("clipSymbols","a⁄b     xⁿ     xᵢ     √     ∑     ∫     π     ±     ∞"),field,
    div("clipApply","Apply equation"));
  const before = blocks[blocks.indexOf(eq)-1].text;
  const after = blocks[blocks.indexOf(eq)+1].text;
  const formula = div("clipFormula",typeset(eq) || eq.text);
  const result = div("clipMath",div("",before.split(". ").at(-1)),formula,div("",after.split(". ")[0]+"."));
  const mouse = div("clipPointer");
  body.append(result,entry,mouse);
  return {node, paint(t) {
    type(input,source,t,260,1760);
    const aim = between(t,1200,2040), apply = between(t,2200,2560);
    bar.style.opacity = t<1760 ? 1 : cursor(t);
    move(mouse,565-120*aim,302-72*aim);
    mouse.style.opacity = aim*(1-apply);
    entry.style.opacity = 1-apply;
    move(entry,0,-12*apply,1-.04*between(t,2010,2180));
    reveal(result,apply);
    reveal(formula,between(t,2420,2900));
  }};
}

function bibliography(blocks) {
  const {node,body} = chapter("help","Edit a reference",["bold","italic","underline"]);
  const books = blocks.filter(b=>b.role==="reference");
  const author = span(""), title = el("em",""), publisher = span(""), bar = span("clipCaret");
  const second = div("clipBook",author,title,publisher,bar);
  const first = books[0], mark = first.marks[0];
  const one = div("clipBook",first.text.slice(0,mark.start),
    el("em","",first.text.slice(mark.start,mark.end)),first.text.slice(mark.end));
  const book = books[1], italic = book.marks[0];
  body.append(div("clipHeading","References"),one,second);
  return {node,paint(t) {
    type(author,book.text.slice(0,italic.start),t,140,1010);
    type(title,book.text.slice(italic.start,italic.end),t,1010,1970);
    type(publisher,book.text.slice(italic.end),t,1970,3200);
    bar.style.opacity = t<3200 ? 1 : cursor(t);
    node.classList.toggle("clipItalic",t>=1010 && t<1970);
  }};
}

export function editDemo(root,blocks) {
  const film = div("clipFrame");
  root.replaceChildren(film);
  const scenes = {write:writing, image:imageInsert, table:tableInsert, equation:equationInsert, references:bibliography};
  let current;
  const fit = new ResizeObserver(([{contentRect}])=>{
    if (contentRect.width) film.style.transform = "scale("+Math.min(contentRect.width/600,contentRect.height/404)+")";
  });
  fit.observe(root);
  return function show(name,t,still) {
    if (!Object.hasOwn(scenes,name)) {
      current = undefined;
      return;
    }
    if (current?.name !== name) {
      const scene = scenes[name](blocks);
      scene.name = name;
      scene.node.dataset.scene = name;
      film.replaceChildren(scene.node);
      current = scene;
    }
    current.paint(t);
    reveal(current.node.querySelector(".clipBody"),still ? 1 : between(t,0,310));
  };
}
