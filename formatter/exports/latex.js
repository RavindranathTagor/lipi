import JSZip from "jszip";
import { equationTag, imageData, unnumbered } from "../export.js";
import { expressionParts } from "./math.js";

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
  "′": "\\prime", "″": "\\prime\\prime", "µ": "\\mu",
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

function mathPart(part) {
  const literal = value => Array.from(value, c =>
    mathematics.has(c) ? "{" + mathematics.get(c) + "}" : escapeChar(c)).join("");
  if (typeof part === "string") return literal(part);
  if (part.numerator) return "\\frac{" + literal(part.numerator) + "}{" + literal(part.denominator) + "}";
  if (part.radicand) return "\\sqrt{" + literal(part.radicand) + "}";
  return literal(part.base) + (part.sub ? "_{" + literal(part.sub) + "}" : "") +
    (part.sup ? "^{" + literal(part.sup) + "}" : "");
}

function equation(text) {
  const tag = text.match(equationTag);
  const expression = text.replace(equationTag, "");
  const parts = expressionParts(expression);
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

function caption(block, table) {
  if (!block) return "";
  const alignment = table ? "\\centering\\scshape " : "\\noindent ";
  return "{\\par\\smallskip\\footnotesize " + alignment + tex(block.text) + "\\par\\smallskip}";
}

function table(cells, title) {
  const columns = Math.max(...cells.map(row => row.length));
  const env = columns > 5 ? "table*" : "table";
  const wrap = Math.max(3, Math.floor((columns > 5 ? 78 : 38) / columns));
  const body = [];
  // Break long tables between rows so each float has a chance to fit a page.
  let budget = 0;
  for (const [index, row] of cells.entries()) {
    const estimated = Math.max(1, ...row.map(c => Math.ceil(String(c).length / wrap)));
    if (budget && budget + estimated > 42) {
      body.push("\\end{tabularx}", "\\end{" + env + "}");
      budget = 0;
    }
    if (!budget) {
      body.push("\\begin{" + env + "}[!htbp]\\centering\\footnotesize",
        "\\setlength{\\tabcolsep}{2pt}",
        index === 0 ? caption(title, true) : "",
        "\\begin{tabularx}{\\linewidth}{|*{" + columns + "}{>{\\raggedright\\arraybackslash}X|}}\\hline");
    }
    budget += estimated;
    const fields = Array.from({ length: columns }, (_, j) => {
      const value = tex(row[j], wrap);
      return index === 0 ? "\\textbf{" + value + "}" : "{" + value + "}";
    });
    body.push(fields.join(" & ") + " \\\\ \\hline");
  }
  body.push("\\end{tabularx}", "\\end{" + env + "}");
  return body.join("\n");
}

function nearbyCaption(blocks, i, used) {
  const isTable = blocks[i].role === "table";
  const candidates = isTable ? [i - 1, i + 1] : [i + 1, i - 1];
  for (const j of candidates) {
    const block = blocks[j];
    if (block?.role !== "caption" || used.has(j)) continue;
    if (isTable ? /^fig(?:ure|\.)\s/i.test(block.text) : /^tab(?:le|\.)\s/i.test(block.text)) continue;
    used.add(j);
    return block;
  }
}

export async function latex(blocks) {
  const zip = new JSZip();
  const title = blocks.filter(b => b.role === "title").map(b => tex(b.text)).join(" ");
  const people = blocks.filter(b => ["author", "affiliation", "byline"].includes(b.role));
  const byline = people.map(b => {
    if (b.role === "byline") {
      const width = (.96 / b.cells[0].length).toFixed(3);
      const groups = b.cells[0].map((name, i) => "\\parbox[t]{" + width +
        "\\textwidth}{\\centering " + tex(name) + "\\\\{\\footnotesize\\itshape " +
        b.cells.slice(1).map(row => tex(row[i])).join("\\\\") + "}}");
      return "\\IEEEauthorblockN{" + groups.join("") + "}";
    }
    const cmd = b.role === "author" ? "\\IEEEauthorblockN" : "\\IEEEauthorblockA";
    return cmd + "{\\parbox[t]{.96\\textwidth}{\\centering " + tex(b.text) + "}}";
  });
  const lines = [
    "\\documentclass[conference,a4paper]{IEEEtran}",
    "\\usepackage{iftex}",
    "\\ifPDFTeX\\usepackage[T1]{fontenc}\\usepackage[utf8]{inputenc}\\else\\usepackage{fontspec}\\fi",
    "\\usepackage{graphicx,amsmath,amssymb,tabularx}",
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
    if (role === "source") {
      lines.push("{\\footnotesize\\noindent " + tex(text) + "\\par}");
    } else if (role === "emblem") {
      const { data, type } = imageData(b);
      const path = "figures/source-" + i + "." + type;
      zip.file(path, data);
      lines.push("\\includegraphics[width=12mm,height=6mm,keepaspectratio]{" + path + "}");
    } else if (role === "heading" || role === "subheading") {
      const cmd = role === "heading" ? "\\section" : "\\subsection";
      const label = text.replace(/^[A-Z]+\.\s+/, "");
      lines.push(cmd + (unnumbered.test(label) ? "*" : "") + "{" + tex(label) + "}");
    } else if (role === "abstract" || role === "keywords") {
      const env = role === "abstract" ? "abstract" : "IEEEkeywords";
      lines.push("\\begin{" + env + "}\\relax " + tex(text.replace(/^(?:Abstract|Keywords)—/, "")) + "\\end{" + env + "}");
    } else if (role === "figure" && b.src) {
      const { data, type } = imageData(b);
      const path = "figures/figure-" + (++figure) + "." + type;
      zip.file(path, data);
      lines.push("\\begin{figure}[!htbp]\\centering",
        "\\includegraphics[width=\\linewidth,height=.38\\textheight,keepaspectratio]{" + path + "}",
        caption(captions.get(i), false), "\\end{figure}");
    } else if (role === "table" && captions.has(i)) {
      lines.push(table(b.cells, captions.get(i)));
    } else if (role === "reference") {
      lines.push("{\\footnotesize\\hangindent=1.6em\\noindent " + tex(text) + "\\par}");
    } else if (role === "equation") {
      lines.push(equation(text));
    } else if (role === "caption") {
      lines.push(caption(b, false));
    } else {
      lines.push("{}" + tex(text) + "\\par");
    }
  }
  lines.push("\\end{document}");
  zip.file("main.tex", lines.join("\n"));
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}
