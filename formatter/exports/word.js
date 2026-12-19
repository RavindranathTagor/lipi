import {
  AlignmentType, BorderStyle, Document, ImageRun, Math as OfficeMath, MathRun, Packer,
  MathFraction, MathRadical, MathSubScript, MathSuperScript, MathSubSuperScript,
  Paragraph, SectionType, Tab, TabStopType, Table, TableCell, TableLayoutType,
  TableRow, TextRun, WidthType,
} from "docx";
import { equationTag, imageData } from "../export.js";
import { expressionParts } from "./math.js";

// Measurements in twips and half points, from the reference A4 conference
// document used by the desktop engine. Build an empty package for each paper.
const COLUMN = (11906 - 2 * 907 - 360) / 2;
const center = AlignmentType.CENTER;
const both = AlignmentType.JUSTIFIED;
const font = "Times New Roman";
const body = { alignment: both, indent: { firstLine: 288 }, spacing: { line: 228, after: 120 } };
const styles = {
  title: { alignment: center, spacing: { after: 120 }, keepNext: true },
  author: { alignment: center, spacing: { before: 220, after: 40 }, keepNext: true },
  affiliation: { alignment: center, spacing: { after: 40 } },
  source: { alignment: center, spacing: { before: 60, after: 40 } },
  abstract: { alignment: both, indent: { firstLine: 272 }, spacing: { after: 200 } },
  keywords: { alignment: both, indent: { firstLine: 274 }, spacing: { after: 120 } },
  heading: { alignment: center, outlineLevel: 0, keepNext: true, spacing: { before: 160, after: 80 } },
  subheading: { alignment: AlignmentType.LEFT, outlineLevel: 1, keepNext: true, spacing: { before: 120, after: 60 } },
  caption: { alignment: both, keepLines: true, spacing: { before: 80, after: 200 } },
  reference: { alignment: both, spacing: { after: 50, line: 240 }, indent: { left: 300, hanging: 300 } },
};

function runs(value, size = 20, options = {}) {
  return String(value ?? "").split(/\r\n?|\n/).map((line, index) => new TextRun({
    font, size, ...options,
    text: line.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "\ufffd"),
    ...(index ? { break: 1 } : {}),
  }));
}

function mathPart(part) {
  const run = text => [new MathRun(text)];
  if (typeof part === "string") return new MathRun(part);
  if (part.numerator) return new MathFraction({
    numerator: run(part.numerator), denominator: run(part.denominator),
  });
  if (part.radicand) return new MathRadical({ children: run(part.radicand) });
  const options = { children: run(part.base) };
  if (part.sub) options.subScript = run(part.sub);
  if (part.sup) options.superScript = run(part.sup);
  if (part.sub && part.sup) return new MathSubSuperScript(options);
  return part.sub ? new MathSubScript(options) : new MathSuperScript(options);
}

function paragraph({ role, text }) {
  const sizes = { title: 48, author: 22, abstract: 18, keywords: 18, caption: 16, reference: 16, source: 16 };
  const options = { ...styles[role] || body, widowControl: true };
  let children;
  if (role === "abstract" || role === "keywords") {
    const label = text.slice(0, text.indexOf("—") + 1);
    children = [
      ...runs(label, 18, { bold: true, italics: true }),
      ...runs(text.slice(label.length), 18, { bold: true, italics: role === "keywords" }),
    ];
  } else if (role === "equation" && text.trim()) {
    const mark = text.match(equationTag);
    const expr = text.replace(equationTag, "");
    options.alignment = AlignmentType.LEFT;
    options.indent = {};
    options.spacing = { before: 180, after: 180 };
    options.keepLines = true;
    options.tabStops = [
      { type: TabStopType.CENTER, position: Math.floor(COLUMN / 2) },
      { type: TabStopType.RIGHT, position: COLUMN },
    ];
    const tab = () => new TextRun({ children: [new Tab()] });
    const parts = expressionParts(expr) ?? [expr];
    children = [tab(), new OfficeMath({ children: parts.map(mathPart) })];
    if (mark) children.push(tab(), ...runs(`(${mark[1]})`));
  } else {
    const tableCaption = role === "caption" && /^tab(?:le|\.)\s/i.test(text);
    if (tableCaption) {
      options.alignment = center;
      options.keepNext = true;
      options.spacing = { before: 240, after: 120 };
    }
    children = runs(text, sizes[role] || 20, {
      smallCaps: role === "heading" || tableCaption,
      italics: role === "subheading" || role === "affiliation",
    });
  }
  return new Paragraph({ ...options, children });
}

function table(cells, byline = false) {
  const count = Math.max(...cells.map(row => row.length));
  if (count > 63) throw Error("Split the table into groups of at most 63 columns for Word.");
  const total = byline ? 11906 - 2 * 907 : COLUMN;
  const widths = Array.from({ length: count }, (_, i) =>
    Math.round((i + 1) * total / count) - Math.round(i * total / count));
  const dxa = size => ({ size, type: WidthType.DXA });
  return new Table({
    width: dxa(total), columnWidths: widths, layout: TableLayoutType.FIXED,
    ...(byline ? { borders: Object.fromEntries(
      ["left","right","bottom","top","insideHorizontal","insideVertical"].map(edge =>
        [edge,{ style:BorderStyle.NONE,size:0,color:"auto" }])) } : {}),
    margins: { top: 40, bottom: 40, left: 48, right: 48 },
    rows: cells.map((row, i) => new TableRow({
      tableHeader: i === 0,
      children: widths.map((width, col) => new TableCell({
        width: dxa(width),
        children: [new Paragraph({
          alignment: center, spacing: { before: 0, after: 0, line: 240 },
          children: byline ? runs(row[col],i === 0 ? 22 : 18,{ italics:i > 0 }) :
            runs(row[col], 16, { bold: i === 0 }),
        })],
      })),
    })),
  });
}

function figure(block, caption) {
  const { data, type } = imageData(block);
  const ratio = block.width > 0 && block.height > 0 ? block.width / block.height : 1;
  const width = Math.max(1, Math.floor(block.role === "emblem" ? Math.min(46,23*ratio) : Math.min(322, 344 * ratio)));
  return new Paragraph({
    alignment: center, spacing: { before: 120, after: 80 }, keepNext: !!caption,
    children: [new ImageRun({
      type, data, transformation: { width, height: Math.max(1, Math.round(width / ratio)) },
      altText: { title: "Figure", name: "Figure", description: caption || "" },
    })],
  });
}

function section(children, columns) {
  const side = columns === 2 ? 907 : 893;
  return {
    children,
    properties: {
      type: SectionType.CONTINUOUS,
      page: {
        size: { width: 11906, height: 16838, code: 9 },
        margin: { left: side, right: side, top: columns === 2 ? 1080 : 540, bottom: 1440, header: 720, footer: 720, gutter: 0 },
      },
      column: { count: columns, equalWidth: true, space: columns === 2 ? 360 : 720 },
    },
  };
}

export function word(blocks) {
  const front = [], content = [];
  for (const [i, block] of blocks.entries()) {
    if (block.role === "emblem" && block.src) {
      front.push(figure(block,"Publisher mark"));
    } else if (block.role === "byline") {
      front.push(table(block.cells,true));
    } else if (block.role === "figure" && block.src) {
      const next = blocks[i + 1];
      content.push(figure(block, next?.role === "caption" ? next.text : ""));
    } else if (block.role === "table" && block.cells?.some(row => row.length)) {
      content.push(table(block.cells));
    } else if (["title", "author", "affiliation", "source"].includes(block.role)) {
      front.push(paragraph(block));
    } else {
      content.push(paragraph(block));
    }
  }
  const sections = front.length ? [section(front, 1)] : [];
  sections.push(section(content, 2));
  const doc = new Document({
    creator: "LIPI",
    styles: { default: { document: {
      run: { font, size: 20 }, paragraph: { spacing: { line: 240, after: 0 } },
    } } },
    sections,
  });
  return Packer.toBlob(doc);
}
