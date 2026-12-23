import JSZip from "jszip";
import { equationTag, imageData, unnumbered } from "../export.js";
import { hasCustomWidth, imageWidthMm } from "../image-size.js";
import { displayParts, inlineParts } from "./math.js";
import { markedRuns } from "../marks.js";
import { rowGroups, tableGrid } from "../table-grid.js";

// Never insert manuscript text as a TeX command, file name or markup.
const literal = new Map(Object.entries({
  "\\": "\\textbackslash{}", "~": "\\textasciitilde{}", "^": "\\textasciicircum{}",
  "–": "--", "—": "---", "\u00a0": "~", "\u200b": "\\allowbreak{}",
  "ﬁ": "fi", "ﬂ": "fl", "ﬀ": "ff", "ﬃ": "ffi", "ﬄ": "ffl",
  "•": "\\textbullet{}", "…": "\\ldots{}", "‑": "-", "‐": "-",
}));
const mathematics = new Map(Object.entries({
  "−": "-", "°": "{}^\\circ", "≤": "\\leq", "≥": "\\geq", "×": "\\times",
  "÷": "\\div", "±": "\\pm", "∓": "\\mp", "≠": "\\neq", "≈": "\\approx",
  "∞": "\\infty", "∂": "\\partial", "∇": "\\nabla", "√": "\\surd", "∈": "\\in",
  "∑": "\\sum", "∫": "\\int", "∏": "\\prod", "∝": "\\propto", "∼": "\\sim",
  "→": "\\to", "←": "\\leftarrow", "⇒": "\\Rightarrow", "·": "\\cdot",
  "∗": "\\ast", "∧": "\\wedge", "∨": "\\vee", "∅": "\\emptyset", "∩": "\\cap",
  "∪": "\\cup", "∀": "\\forall", "∃": "\\exists", "ℝ": "\\mathbb{R}",
  "⊂": "\\subset", "⊃": "\\supset", "≪": "\\ll", "≫": "\\gg",
  "‖": "\\Vert", "◻": "\\square", "⁻": "{}^{-}", "⁺": "{}^{+}",
  "′": "\\prime", "″": "\\prime\\prime", "µ": "\\mu",
  "∮": "\\oint", "∬": "\\iint", "∭": "\\iiint", "∐": "\\coprod", "⋂": "\\bigcap",
  "⋃": "\\bigcup", "⋀": "\\bigwedge", "⋁": "\\bigvee", "⊕": "\\oplus", "⊗": "\\otimes",
  "⋅": "\\cdot", "…": "\\ldots", "⋯": "\\cdots", "⋮": "\\vdots", "⋱": "\\ddots",
  "⟨": "\\langle", "⟩": "\\rangle", "∥": "\\parallel", "∣": "\\mid", "∉": "\\notin",
  "ℂ": "\\mathbb{C}", "ℤ": "\\mathbb{Z}", "ℕ": "\\mathbb{N}", "ℚ": "\\mathbb{Q}",
  "ϕ": "\\varphi", "ϵ": "\\varepsilon", "ϑ": "\\vartheta", "ϱ": "\\varrho", "ο": "o",
}));
const greek = "αβγδεζηθικλμνξπρστυφχψωςΓΔΘΛΞΠΣΥΦΨΩ";
const names = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega varsigma Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega".split(" ");
for (const [i, c] of [...greek].entries()) mathematics.set(c, "\\" + names[i]);
for (const [i, c] of [..."⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉"].entries())
  mathematics.set(c, "{}" + (i < 10 ? "^" : "_") + i % 10);

function escapeChar(c) {
  if ("#$%&_{}".includes(c)) return "\\" + c;
  if (literal.has(c)) return literal.get(c);
  if (mathematics.has(c)) return "\\ensuremath{" + mathematics.get(c) + "}";
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(c))
    return "\\fbox{U+" + c.codePointAt(0).toString(16) + "}";
  return c;
}

function tex(value, limit = 32) {
  return String(value ?? "").normalize("NFC").replace(/\s+/gu, " ").replace(/\S+/gu, token => {
    const chars = Array.from(token, escapeChar);
    const chunks = [];
    for (let i = 0; i < chars.length; i += limit)
      chunks.push(chars.slice(i, i + limit).join(""));
    return chunks.join("\\allowbreak{}");
  });
}

const fences = new Map(Object.entries({
  "": ".", "(": "(", ")": ")", "[": "[", "]": "]", "{": "\\{", "}": "\\}",
  "|": "|", "‖": "\\Vert", "∥": "\\Vert", "⟨": "\\langle", "⟩": "\\rangle",
  "〈": "\\langle", "〉": "\\rangle", "⌈": "\\lceil", "⌉": "\\rceil", "⌊": "\\lfloor", "⌋": "\\rfloor",
}));
const accents = new Map(Object.entries({
  "\u0302": "\\widehat", "^": "\\widehat", "\u0303": "\\widetilde", "~": "\\widetilde",
  "\u0307": "\\dot", "\u0308": "\\ddot", "\u20d7": "\\vec", "→": "\\overrightarrow",
  "¯": "\\overline", "\u0305": "\\overline", "⏞": "\\overbrace", "⏟": "\\underbrace",
}));

function mathPart(part) {
  if (Array.isArray(part)) return part.map(mathPart).join("");
  if (typeof part === "string") return Array.from(part, char => {
    const c = /[\u{1D400}-\u{1D7FF}]/u.test(char) ? char.normalize("NFKC") : char;
    if (mathematics.has(c)) return "{" + mathematics.get(c) + "}";
    if ("\\^~".includes(c)) return "\\text{" + escapeChar(c) + "}";
    return escapeChar(c);
  }).join("");
  const group = value => "{" + mathPart(value) + "}";
  if (part.numerator != null) return (part.noBar ? "\\genfrac{}{}{0pt}{}" : "\\frac") +
    group(part.numerator) + group(part.denominator);
  if (part.radicand != null) return "\\sqrt" + (part.degree ? "[" + group(part.degree) + "]" : "") +
    group(part.radicand);
  if (part.matrix) {
    const cols = part.matrix.reduce((max, row) => Math.max(max, row.length), 1);
    const env = part.array ? "gathered" : "matrix";
    const limit = cols > 10 ? "\\setcounter{MaxMatrixCols}{" + cols + "}" : "";
    return "{" + limit + "\\begin{" + env + "}" +
      part.matrix.map(row => row.map(group).join(" & ")).join(" \\\\ ") + "\\end{" + env + "}}";
  }
  if (part.left != null) {
    const left = fences.get(part.left), right = fences.get(part.right);
    return left && right ? "\\left" + left + group(part.body) + "\\right" + right + " " :
      mathPart(part.left) + mathPart(part.body) + mathPart(part.right);
  }
  const scripts = (part.sub ? "_" + group(part.sub) : "") + (part.sup ? "^" + group(part.sup) : "");
  if (part.op != null) {
    const op = mathematics.get(part.op) ?? "\\mathop" + group(part.op);
    return op + scripts + group(part.body);
  }
  if (part.accent === "bar") return (part.over ? "\\overline" : "\\underline") + group(part.base);
  const accent = part.accent && accents.get(part.over ?? part.under);
  if (accent) return accent + group(part.base);
  if (part.under != null) return "\\underset" + group(part.under) + group(part.base);
  if (part.over != null) return "\\overset" + group(part.over) + group(part.base);
  const base = typeof part.base === "string" && part.base.length === 1 ? mathPart(part.base) : group(part.base);
  return part.pre ? "{}" + scripts + base : base + scripts;
}

function equation(block) {
  const { text } = block;
  const tag = text.match(equationTag);
  const expression = text.replace(equationTag, "");
  const parts = displayParts(block);
  const value = parts ? "$\\displaystyle " + parts.map(mathPart).join("") + "$" : tex(expression);
  const number = tag ? "\\tag{" + tag[1] + "}" : "";
  return [
    "\\sbox{\\LipiExpression}{" + value + "}",
    "\\begin{equation*}",
    "\\ifdim\\wd\\LipiExpression>.83\\columnwidth",
    "\\resizebox{.83\\columnwidth}{!}{\\usebox{\\LipiExpression}}",
    "\\else\\usebox{\\LipiExpression}\\fi" + number,
    "\\end{equation*}",
  ].join("\n");
}

function richText({ text, inlineMath, marks }, limit = 32, offset = 0, cell, length) {
  const parts = inlineParts(text.slice(offset,length === undefined ? undefined : offset+length),
    inlineMath,offset,(plain,start) => markedRuns(plain,marks,start,cell));
  return parts.map(part => {
    if (Array.isArray(part)) return "\\(" + mathPart(part) + "\\)";
    let value = tex(part.text,limit);
    if (part.bold) value = "\\textbf{" + value + "}";
    if (part.italic) value = "\\textit{" + value + "}";
    if (part.underline) value = "\\underline{" + value + "}";
    return value;
  }).join("");
}

function caption(block, table) {
  if (!block) return "";
  const alignment = table ? "\\centering\\scshape " : "\\noindent ";
  return "{\\par\\smallskip\\footnotesize " + alignment + richText(block) + "\\par\\smallskip}";
}

// Draw the bottom rule only where it will not cross a vertical merge.
function bottomRule(next, columns) {
  let first = 1, rule = "";
  for (const cell of next ?? []) {
    if (!cell.continuation) continue;
    if (first <= cell.col) rule += "\\cline{" + first + "-" + cell.col + "}";
    first = cell.col + cell.colSpan + 1;
  }
  if (first === 1) return "\\hline";
  return rule + (first <= columns ? "\\cline{" + first + "-" + columns + "}" : "");
}

function table(block, title) {
  const { cells } = block;
  const columns = Math.max(...cells.map(row => row.length));
  const env = columns > 5 ? "table*" : "table";
  const wrap = Math.max(3, Math.floor((columns > 5 ? 78 : 38) / columns));
  const body = [];
  const rule = block.userTable ? "" : "|";
  // Break long tables between rows so each float has a chance to fit a page.
  let budget = 0;
  const rows = tableGrid(block);
  for (const group of rowGroups(rows)) {
    const estimated = group.reduce((n, row) => n + Math.max(1, ...row.map(c =>
      Math.ceil(c.text.length / (wrap * c.colSpan)))), 0);
    if (budget && budget + estimated > 42) {
      body.push("\\end{tabularx}", "\\end{" + env + "}");
      budget = 0;
    }
    if (!budget) {
      body.push("\\begin{" + env + "}[!htbp]\\centering\\footnotesize",
        "\\setlength{\\tabcolsep}{2pt}",
        group[0] === rows[0] ? caption(title, true) : "",
        "\\begin{tabularx}{\\linewidth}{" + rule + "*{" + columns + "}{>{\\raggedright\\arraybackslash}X" + rule + "}}\\hline");
    }
    budget += estimated;
    for (const row of group) {
      const fields = row.map(entry => {
        const { row, col, rowSpan, colSpan } = entry;
        const value = richText({...entry,marks:block.marks}, wrap * colSpan,0,row+"-"+col);
        let cell = row === 0 || block.boldCells?.[row]?.[col] ? "\\textbf{" + value + "}" : "{" + value + "}";
        if (rowSpan > 1) cell = "\\multirow{" + rowSpan + "}{=}{\\raggedright " + cell + "}";
        if (colSpan === 1) return cell;
        // The span includes the internal padding and rules of the columns
        // it replaces. A paragraph column lets long headings wrap normally.
        const width = "\\dimexpr(\\linewidth-" + (2 * columns) + "\\tabcolsep-" +
          (columns + 1) + "\\arrayrulewidth)/" + columns + "*" + colSpan + "+" +
          (2 * (colSpan - 1)) + "\\tabcolsep+" + (colSpan - 1) + "\\arrayrulewidth\\relax";
        return "\\multicolumn{" + colSpan + "}{" + (col ? "" : "|") +
          ">{\\raggedright\\arraybackslash}p{" + width + "}|}{" + cell + "}";
      });
      const index = row[0].row;
      const end = block.userTable && index && rows[index + 1] ? "" : bottomRule(rows[index + 1], columns);
      body.push(fields.join(" & ") + " \\\\ " + end);
    }
  }
  body.push("\\end{tabularx}", "\\end{" + env + "}");
  return body.join("\n");
}

function imageOptions(block) {
  if (hasCustomWidth(block))
    return "width=" + Number(imageWidthMm(block).toFixed(4)) + "mm,height=152mm,keepaspectratio";
  if (block.role !== "figure") return "width=\\linewidth,height=.6\\textheight,keepaspectratio";
  const width = block.ptWidth ? Math.min(232,block.ptWidth).toFixed(2) + "pt" : "\\linewidth";
  return "width=" + width + ",height=.38\\textheight,keepaspectratio";
}

function nearbyCaption(blocks, i, used) {
  const isTable = blocks[i].role === "table";
  const candidates = isTable ? [i - 1, i + 1] : [i + 1, i - 1];
  for (const j of candidates) {
    const block = blocks[j];
      if (block?.role !== "caption" || block.inlinePictures?.length || used.has(j)) continue;
    if (isTable ? /^fig(?:ure|\.)\s/i.test(block.text) : /^tab(?:le|\.)\s/i.test(block.text)) continue;
    used.add(j);
    return block;
  }
}

export async function latex(blocks) {
  const zip = new JSZip();
  const title = blocks.filter(b => b.role === "title").map(b => richText(b)).join(" ");
  const people = blocks.filter(b => ["author", "affiliation", "byline"].includes(b.role));
  const byline = people.map(b => {
    if (b.role === "byline") {
      const width = (.96 / b.cells[0].length).toFixed(3);
      const groups = b.cells[0].map((name, i) => "\\parbox[t]{" + width +
        "\\textwidth}{\\centering " + richText({text:name,marks:b.marks},32,0,"0-"+i) + "\\\\{\\footnotesize\\itshape " +
        b.cells.slice(1).map((row,j) => richText({text:row[i],marks:b.marks},32,0,(j+1)+"-"+i)).join("\\\\") + "}}");
      return "\\IEEEauthorblockN{" + groups.join("") + "}";
    }
    const cmd = b.role === "author" ? "\\IEEEauthorblockN" : "\\IEEEauthorblockA";
    return cmd + "{\\parbox[t]{.96\\textwidth}{\\centering " + richText(b) + "}}";
  });
  const lines = [
    "\\documentclass[conference,a4paper]{IEEEtran}",
    "\\usepackage{iftex}",
    "\\ifPDFTeX\\usepackage[T1]{fontenc}\\usepackage[utf8]{inputenc}\\else\\IfFileExists{fontspec.sty}{\\usepackage{fontspec}",
    ...(blocks.some(b => /\p{Script=Cyrillic}/u.test(b.text) || b.cells?.some(row =>
      row.some(cell => /\p{Script=Cyrillic}/u.test(cell)))) ? [
      "% Compile with XeLaTeX or LuaLaTeX and a font that covers Cyrillic.",
      "\\IfFontExistsTF{Times New Roman}{\\setmainfont{Times New Roman}}{%",
      "\\IfFontExistsTF{Liberation Serif}{\\setmainfont{Liberation Serif}}{%",
      "\\IfFontExistsTF{FreeSerif}{\\setmainfont{FreeSerif}}{%",
      "\\PackageWarningNoLine{Lipi}{Install a Cyrillic font and set it with setmainfont}}}}",
    ] : []),
    "}{}\\fi",
    "\\usepackage{graphicx,amsmath,amssymb,tabularx}",
    ...(blocks.some(b => b.merges?.some(m => m.rowSpan > 1)) ? ["\\usepackage{multirow}"] : []),
    "\\newsavebox{\\LipiExpression}",
    "\\begin{document}",
    "\\setlength{\\emergencystretch}{1.5em}",
    "\\title{" + title + "}",
    "\\author{" + byline.join("\n") + "}",
    "\\maketitle",
  ];
  const consumed = new Set();
  const captions = new Map();
  for (const [i, b] of blocks.entries()) {
    if ((b.role === "figure" && b.src) || (b.role === "table" && b.cells?.some(r => r.length)))
      captions.set(i, nearbyCaption(blocks, i, consumed));
  }
  let figure = 0;
  for (const [i, b] of blocks.entries()) {
    const { role, text } = b;
    if (consumed.has(i) || ["title", "author", "affiliation", "byline"].includes(role)) continue;
    if (b.inlinePictures?.length) {
      const map = new Map(b.inlinePictures.map(p => [p.token,p]));
      let cursor = 0;
      lines.push("{}" + text.split(/([\ue000-\uf8ff])/g).map(s => {
        const offset = cursor;
        cursor += s.length;
        const pic = map.get(s);
        if (!pic) return richText(b,32,offset,undefined,s.length);
        const {data,type} = imageData(pic);
        const path = "figures/inline-" + i + "-" + s.charCodeAt(0) + "." + type;
        zip.file(path,data);
        return "\\includegraphics[width=" + pic.ptWidth.toFixed(2) + "pt]{" + path + "}";
      }).join("") + "\\par");
    } else if (role === "source") {
      lines.push("{\\footnotesize\\noindent " + richText(b) + "\\par}");
    } else if (role === "emblem") {
      const { data, type } = imageData(b);
      const path = "figures/source-" + i + "." + type;
      zip.file(path, data);
      lines.push("\\includegraphics[width=12mm,height=6mm,keepaspectratio]{" + path + "}");
    } else if (role === "heading" || role === "subheading") {
      const cmd = role === "heading" ? "\\section" : "\\subsection";
      const label = text.replace(/^[A-Z]+\.\s+/, "");
      lines.push(cmd + (unnumbered.test(label) ? "*" : "") + "{" + richText(b, 32, text.length - label.length) + "}");
    } else if (role === "abstract" || role === "keywords") {
      const env = role === "abstract" ? "abstract" : "IEEEkeywords";
      const offset = /^(?:Abstract|Keywords)—/.exec(text)?.[0].length ?? 0;
      lines.push("\\begin{" + env + "}\\relax " + richText(b, 32, offset) + "\\end{" + env + "}");
    } else if (["tableImage", "equationImage"].includes(role) && b.src) {
      const { data, type } = imageData(b);
      const path = "figures/" + (role === "tableImage" ? "table-" : "equation-") + i + "." + type;
      zip.file(path, data);
      lines.push("\\par\\smallskip{\\centering\\includegraphics[" + imageOptions(b) + "]{" +
        path + "}\\par}\\smallskip");
    } else if (role === "figure" && b.src) {
      const { data, type } = imageData(b);
      const path = "figures/figure-" + (++figure) + "." + type;
      zip.file(path, data);
      lines.push("\\begin{figure}[!htbp]\\centering",
        "\\includegraphics[" + imageOptions(b) + "]{" + path + "}",
        caption(captions.get(i), false), "\\end{figure}");
    } else if (role === "table" && captions.has(i)) {
      let grid = table(b, captions.get(i));
      for (const pic of b.cellPictures || []) {
        if (!grid.includes(pic.token)) continue;
        const {data,type} = imageData(pic);
        const path = "figures/cell-" + i + "-" + pic.token.charCodeAt(0) + "." + type;
        zip.file(path,data);
        grid = grid.replaceAll(pic.token,"\\includegraphics[width=" + pic.ptWidth.toFixed(2) + "pt]{" + path + "}");
      }
      lines.push(grid);
    } else if (role === "reference") {
      lines.push("{\\footnotesize\\hangindent=1.6em\\noindent " + richText(b) + "\\par}");
    } else if (role === "equation") {
      lines.push(equation(b));
    } else if (role === "caption") {
      lines.push(caption(b, false));
    } else {
      lines.push("{}" + richText(b) + "\\par");
    }
  }
  lines.push("\\end{document}");
  zip.file("main.tex", lines.join("\n"));
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}
