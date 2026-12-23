import { equationTag } from "../export.js";

export function displayParts(block) {
  const expression = block.text.replace(equationTag, "").trim();
  return block.math?.expression?.trim() === expression && Array.isArray(block.math.parts)
    ? block.math.parts : expressionParts(expression);
}

// Use a native math run only while that precise span still matches. Edits to
// a formula or to the text before it must never resurrect an old expression.
export function inlineParts(text, spans, offset = 0, render = value => [value]) {
  if (!spans?.length) return render(text,offset);
  const parts = [];
  let cursor = 0;
  for (const { start, expression, parts: math } of spans) {
    const at = start - offset;
    if (at < cursor || !text.startsWith(expression, at)) continue;
    if (at > cursor) parts.push(...render(text.slice(cursor, at),offset+cursor));
    parts.push(math);
    cursor = at + expression.length;
  }
  if (cursor < text.length) parts.push(...render(text.slice(cursor),offset+cursor));
  return parts;
}

// Interpret just the unambiguous linear forms emitted by the Word reader.
// Each atom is either a literal, a fraction, a radical, or a scripted symbol.
// Unsupported syntax stays editable in its original linear notation.
const symbol = /[A-Za-z0-9α-ωΓΔΘΛΞΠΣΥΦΨΩ]/u;
const plain = /^[A-Za-z0-9α-ωΓΔΘΛΞΠΣΥΦΨΩ +*/=(),.:<>−≤≥×÷±∓≠≈∞∂∇∈∑∫∏∝∼→←⇒·∗∧∨∅∩∪∀∃ℝ-]+$/u;
const group = /^\(([^()]+)\)/u;

export function expressionParts(value) {
  if (!value || value.length > 512) return null;
  if (plain.test(value) && !value.includes(")/(")) return [value];
  const parts = [];
  let literal = "";
  for (let i = 0; i < value.length;) {
    let atom;
    const rest = value.slice(i);
    const fraction = /^\(([^()]+)\)\/\(([^()]+)\)/u.exec(rest);
    if (fraction && plain.test(fraction[1]) && plain.test(fraction[2])) {
      atom = { numerator: fraction[1], denominator: fraction[2] };
      i += fraction[0].length;
    } else if (rest.startsWith("√(")) {
      const root = group.exec(rest.slice(1));
      if (!root || !plain.test(root[1])) return null;
      atom = { radicand: root[1] };
      i += 1 + root[0].length;
    } else if (symbol.test(value[i]) && (value[i + 1] === "_" || value[i + 1] === "^")) {
      atom = { base: value[i++] };
      while (value[i] === "_" || value[i] === "^") {
        const key = value[i++] === "_" ? "sub" : "sup";
        if (atom[key]) return null;
        const script = group.exec(value.slice(i));
        if (script && plain.test(script[1])) {
          atom[key] = script[1];
          i += script[0].length;
        } else if (i < value.length && symbol.test(value[i]) &&
              (i + 1 === value.length || !symbol.test(value[i + 1]))) {
          atom[key] = value[i++];
        } else return null;
      }
    } else {
      if (!plain.test(value[i])) return null;
      literal += value[i++];
      continue;
    }
    if (literal) parts.push(literal);
    parts.push(atom);
    literal = "";
  }
  if (literal) parts.push(literal);
  return parts;
}
