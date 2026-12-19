import { displayParts } from "./exports/math.js";
import { equationTag } from "./export.js";

// Use the browser's native MathML layout. Build nodes from typed atoms only.
// In particular, no source XML or provider-generated markup enters the DOM.
function m(name, ...children) {
  const el = document.createElementNS("http://www.w3.org/1998/Math/MathML", name);
  el.append(...children);
  return el;
}

function operand(part) {
  if (typeof part === "string") {
    const tokens = part.match(/\d+(?:[.]\d+)?|\p{L}[\p{L}\p{M}]*|\s+|[^\s]/gu) || [];
    return m("mrow", ...tokens.map(t => {
      if (/^\s/.test(t)) {
        const space = m("mspace");
        space.setAttribute("width", "0.22em");
        return space;
      }
      const el = m(/^\d/.test(t) ? "mn" : /^\p{L}/u.test(t) ? "mi" : "mo", t==="-" ? "−" : t);
      if (el.localName === "mo" && /[()[\]{}|]/.test(t)) el.setAttribute("stretchy","false");
      return el;
    }));
  }
  if (Array.isArray(part)) return m("mrow", ...part.map(operand));
  if (part.numerator != null) {
    const fraction = m("mfrac", operand(part.numerator), operand(part.denominator));
    if (part.noBar) fraction.setAttribute("linethickness","0");
    return fraction;
  }
  if (part.radicand != null) return part.degree
    ? m("mroot",operand(part.radicand),operand(part.degree)) : m("msqrt",operand(part.radicand));
  if (part.matrix) return m("mtable", ...part.matrix.map(row =>
    m("mtr", ...row.map(cell => m("mtd", operand(cell))))));
  if (part.left != null || part.right != null)
    return m("mrow", m("mo",part.left || ""), operand(part.body), m("mo",part.right || ""));
  const base = part.op ? m("mo",part.op) : operand(part.base);
  const below = part.under ?? part.sub, above = part.over ?? part.sup;
  if (part.pre) return m("mmultiscripts",base,m("mprescripts"),
    below ? operand(below) : m("mrow"),above ? operand(above) : m("mrow"));
  const stacked = part.under != null || part.over != null || part.op && !/[∫∬∭∮]/.test(part.op);
  const name = stacked ? (below && above ? "munderover" : below ? "munder" : "mover")
    : (below && above ? "msubsup" : below ? "msub" : "msup");
  const result = below || above ? m(name,base,...[below,above].filter(Boolean).map(operand)) : base;
  return part.op ? m("mrow",result,operand(part.body || "")) : result;
}

// Keep literal characters in the editing host so selections, undo and
// copy/paste use the same offsets as Word. Only the visual layer is MathML.
export function inlineFormula({ expression, parts }) {
  const host = document.createElement("span");
  host.className = "inlineFormula";
  host.textContent = expression;
  host.contentEditable = "false";
  const shadow = host.attachShadow({mode:"open"});
  const style = document.createElement("style");
  style.textContent = "math{font-family:'Cambria Math',math;pointer-events:none}slot{display:none}" +
    "@media screen{:host(.editing) math{display:none}:host(.editing) slot{display:contents}}";
  shadow.append(style, m("math",operand(parts)), document.createElement("slot"));
  return host;
}

export function typeset(block) {
  const parts = displayParts(block);
  if (!parts?.length) return null;
  try {
    const view = document.createElement("div");
    view.className = "mathView";
    view.contentEditable = "false";
    const math = m("math",operand(parts));
    math.setAttribute("display","block");
    const tag = document.createElement("span");
    tag.textContent = block.text.match(equationTag)?.[0].trim() || "";
    view.append(math,tag);
    return view;
  } catch {
    return null;
  }
}

// Wrap only between top-level tokens. The numerator and denominator, scripts,
// matrices and explicit delimiter groups all remain indivisible.
export function fitExpression(math, max) {
  const width = () => math.getBoundingClientRect().width;
  if (width() <= max) return true;
  const scale = max / width();
  if (scale >= .78) {
    math.style.fontSize = (scale - .015) + "em";
    if (width() <= max) return true;
    math.style.fontSize = "";
  }
  const parts = [...math.firstElementChild.children].flatMap(child =>
    child.localName === "mrow" && [...child.children].every(c => ["mo","mi","mn","mspace"].includes(c.localName))
      ? [...child.children] : [child]);
  if (parts.length > 500) return false;
  const rows = [];
  let row = [], length = 0, point = -1;
  for (const el of parts) {
    const n = el.getBoundingClientRect().width + (el.localName === "mo" ? 6 : 0);
    if (row.length && el.localName === "mo" && /^[+−=≈≤≥-]$/.test(el.textContent)) point = row.length;
    if (length + n > max * .96 && point > 0) {
      rows.push(row.splice(0,point));
      length = row.reduce((sum,child) => sum + child.getBoundingClientRect().width + 2,0);
      point = -1;
    }
    row.push(el);
    length += n;
    if (el.localName === "mo" && /^[,;]$/.test(el.textContent)) point = row.length;
  }
  if (!rows.length || rows.length > 15) return false;
  const grid = m("mtable", ...[...rows,row].map(cells => m("mtr",m("mtd",m("mrow",...cells)))));
  grid.setAttribute("columnalign","left");
  math.replaceChildren(grid);
  if (width() > max) math.style.fontSize = Math.max(.74,max / width() - .02) + "em";
  return width() <= max + 1;
}
