import { shiftMarks } from "./marks.js";
// One label pass for the paper on screen and both editable downloads.
export const unnumbered = /^(?:(?:acknowledg(?:e)?ments?|references|bibliography)\s*[:.―–—-]?$|(?:[A-Z]\s+)?appendix\b|[A-Z]\.\d+(?:\.\d+)*\s+)/i;
const sectionPrefix = /^(?:[IVXLCDM]+[.)]|\d{1,3}(?:\.\d+)*[.)]?)\s+/;
const subsectionPrefix = /^(?:[A-Z][.)]|\d{1,3}(?:\.\d+)+[.)]?)\s+/;
const opening = /^(?:abstract|summary|key\s*words?|index terms)\b\s*[.:―–—-]?\s*/i;
export const equationTag = /\s+\((\d+(?:\.\d+)*[a-z]?)\)\s*$/i;

export function roman(n) {
  let result = "";
  for (const [v, mark] of [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"],
    [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"],
    [5, "V"], [4, "IV"], [1, "I"]]) {
    result += mark.repeat(Math.floor(n / v));
    n %= v;
  }
  return result;
}

function alpha(n) {
  let result = "";
  while (n > 0) {
    result = String.fromCharCode(65 + ((n - 1) % 26)) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

// Only spans outside an edited range retain their original math tree.
// Keep subsequent spans in sync when a prefix or text before them changes.
export function shiftMath(spans, before, after, cell) {
  if (!spans?.length || before === after) return spans;
  let left = 0, right = before.length;
  const delta = after.length - before.length;
  while (left < Math.min(before.length,after.length) && before[left] === after[left]) left++;
  while (right > left && right + delta > left && before[right-1] === after[right+delta-1]) right--;
  return spans.flatMap(span => {
    if (cell && cell !== span.row + "-" + span.col) return [span];
    if (!before.startsWith(span.expression,span.start)) return [];
    if (span.start + span.expression.length <= left) return [span];
    if (span.start >= right) return [{...span, start:span.start + delta}];
    return [];
  });
}

export function labelBlocks(blocks) {
  let section = 0, sub = 0, ref = 0, eq = 0;
  return blocks.map(block => {
    const { role } = block;
    let text = String(block.text ?? "");
    const sourceNumber = role === "equationImage" && /^\((\d{1,6})[a-z]?\)$/i.exec(block.sourceTag || "");
    if (sourceNumber) eq = Math.max(eq, Number(sourceNumber[1]));
    if (!text.trim()) return { ...block, text };
    if (role === "heading") {
      const title = text.trim().replace(sectionPrefix, "");
      text = unnumbered.test(title) ? title : `${roman(++section)}. ${title}`;
      sub = 0;
    } else if (role === "subheading") {
      const prefix = alpha(sub + 1) + ". ";
      const line = text.trim();
      const title = line.startsWith(prefix) ? line.slice(prefix.length) : line.replace(subsectionPrefix, "");
      if (unnumbered.test(title)) text = title;
      else {
        sub++;
        text = prefix + title;
      }
    } else if (role === "abstract" || role === "keywords") {
      const label = role === "abstract" ? "Abstract" : "Keywords";
      text = label + "—" + text.trimStart().replace(opening, "");
    } else if (role === "caption") {
      text = text.replace(/^table\s+([1-9]\d{0,2})(?:[.:]\s*|\s+|$)/i,
        (label,n) => "TABLE " + roman(Number(n)) + (label.length < text.length ? ". " : ""));
    } else if (role === "reference") {
      // Year-first citations can begin with "2023." or "[2023]". Keep
      // the year with the citation so it cannot reset the reference counter.
      let label = text.match(/^\s*(?:\[(\d{1,6})\]|\(?(\d{1,4})[.)](?=\s))\s*/);
      if (label && /^(?:18|19|20|21)\d{2}$/.test(label[1] || label[2])) label = null;
      const number = label ? label[1] || label[2] : String(ref + 1);
      ref = Math.max(ref, Number(number));
      text = `[${number}] ${text.slice(label?.[0].length || 0).trimStart()}`;
    } else if (role === "equation") {
      const tag = text.match(equationTag);
      if (!tag && !block.preserveNumbering) text = `${text.trimEnd()}  (${++eq})`;
      else if (tag && /^\d{1,6}$/.test(tag[1])) eq = Math.max(eq, Number(tag[1]));
    }
    const inlineMath = shiftMath(block.inlineMath, block.text, text);
    const marks = block.marks && shiftMarks(block.marks, block.text, text);
    return { ...block, text, ...(inlineMath ? {inlineMath} : {}), ...(marks ? {marks} : {}) };
  });
}

// A data URL is the only allowed source. Do not resolve a manuscript-supplied
// file path, fetch an image or insert source XML into either output.
export function imageData(block) {
  const header = /^data:image\/(png|jpe?g);base64,/i.exec(block.src);
  if (!header) throw Error("Use a PNG or JPEG for each figure.");
  const binary = atob(block.src.slice(header[0].length));
  const data = Uint8Array.from(binary, c => c.charCodeAt(0));
  const type = header[1].toLowerCase() === "png" ? "png" : "jpg";
  if (type === "png" ? !binary.startsWith("\x89PNG\r\n\x1a\n") : !binary.startsWith("\xff\xd8\xff"))
    throw Error("A figure could not be read. Replace it with a PNG or JPEG.");
  return { data, type };
}

export async function makeDocx(blocks,options) {
  const { word } = await import("./exports/word.js");
  return word(labelBlocks(blocks),options);
}

export async function makeLatex(blocks) {
  const { latex } = await import("./exports/latex.js");
  return latex(labelBlocks(blocks));
}
