import {
  AlignmentType, BorderStyle, BuilderElement, Document, ImageRun, Math as OfficeMath, MathRun, Packer,
  MathFraction, MathRadical, MathSubScript, MathSuperScript, MathSubSuperScript,
  MathLimitLower, MathLimitUpper, VerticalMergeType, createMathNAryProperties,
  Paragraph, SectionType, Tab, TabStopType, Table, TableCell, TableLayoutType,
  TableRow, TextRun, WidthType,
} from "docx";
import { equationTag, imageData } from "../export.js";
import { hasCustomWidth, imageAspectRatio, imageWidthMm } from "../image-size.js";
import { displayParts, inlineParts } from "./math.js";
import { tableGrid, tableWidths, tableFontPt } from "../table-grid.js";
import { markedRuns } from "../marks.js";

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

// Text extracted from embedded PDF fonts can contain characters forbidden in
// XML 1.0. Apply the same rule to math and image descriptions as to body text.
function xmlText(value) {
  return String(value ?? "").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]/gu, "\ufffd");
}

function runs(value, size = 20, options = {}) {
  return xmlText(value).split(/\r\n?|\n/).map((line, index) => new TextRun({
    font, size, ...options,
    text: line,
    ...(index ? { break: 1 } : {}),
  }));
}

function textRuns(text, spans, size, options, offset, marks, cell) {
  const parts = inlineParts(text, spans, offset, (plain,start) => markedRuns(plain,marks,start,cell));
  return parts.flatMap(part => Array.isArray(part) ?
    [new OfficeMath({ children: part.map(mathPart) })] :
    runs(part.text,size,{
      ...options,
      ...(part.bold && {bold:true}),
      ...(part.italic && {italics:true}),
      ...(part.underline && {underline:{type:"single"}}),
    }));
}

// Build only known Office Math elements. In particular, a symbol from the
// input can be an escaped attribute value but cannot become an XML tag.
const element = (name, children) => new BuilderElement({ name: "m:" + name, children });
const property = (name, value) => new BuilderElement({ name: "m:" + name,
  attributes: { value: { key: "m:val", value: xmlText(value) } } });
const operand = value => Array.isArray(value) ? value.map(mathPart) :
  value == null ? [] : [new MathRun(xmlText(value))];

function mathPart(part) {
  if (typeof part === "string") return new MathRun(xmlText(part));
  if (part.numerator != null) {
    const numerator = operand(part.numerator), denominator = operand(part.denominator);
    return part.noBar ? element("f", [element("fPr", [property("type", "noBar")]),
      element("num", numerator), element("den", denominator)]) :
      new MathFraction({ numerator, denominator });
  }
  if (part.radicand != null) return new MathRadical({ children: operand(part.radicand),
    ...(part.degree ? { degree: operand(part.degree) } : {}) });
  const base = value => element("e", operand(value));
  if (part.matrix) {
    if (part.array) return element("eqArr", part.matrix.map(row => base(row[0])));
    const count = part.matrix.reduce((max, row) => Math.max(max, row.length), 1);
    const columns = element("mcPr", [property("count", count), property("mcJc", "center")]);
    return element("m", [element("mPr", [element("mcs", [element("mc", [columns])])]),
      ...part.matrix.map(row => element("mr", row.map(base)))]);
  }
  if (part.left != null) return element("d", [
    element("dPr", [property("begChr", part.left), property("endChr", part.right)]), base(part.body)]);
  if (part.op != null) return element("nary", [
    createMathNAryProperties({ accent: xmlText(part.op), hasSubScript: !!part.sub,
      hasSuperScript: !!part.sup, limitLocationVal: /[∫-∳]/u.test(part.op) ? "subSup" : "undOvr" }),
    element("sub", operand(part.sub)), element("sup", operand(part.sup)), base(part.body)]);
  if (part.accent) {
    const name = part.accent === "bar" ? "bar" : part.accent === "groupChr" ? "groupChr" : "acc";
    const properties = [];
    if (name !== "bar") properties.push(property("chr", part.over ?? part.under));
    if (name !== "acc") properties.push(property("pos", part.over ? "top" : "bot"));
    return element(name, [element(name + "Pr", properties), base(part.base)]);
  }
  if (part.pre) return element("sPre", [element("sub", operand(part.sub)),
    element("sup", operand(part.sup)), base(part.base)]);
  const options = { children: operand(part.base) };
  if (part.under != null) return new MathLimitLower({ ...options, limit: operand(part.under) });
  if (part.over != null) return new MathLimitUpper({ ...options, limit: operand(part.over) });
  if (part.sub) options.subScript = operand(part.sub);
  if (part.sup) options.superScript = operand(part.sup);
  if (!part.sub && !part.sup) return element("box", [element("e", options.children)]);
  if (part.sub && part.sup) return new MathSubSuperScript(options);
  return part.sub ? new MathSubScript(options) : new MathSuperScript(options);
}

function pictureRuns(text, pictures, inlineMath, size, options = {}, marks, cell) {
    const map = new Map(pictures.map(p => [p.token,p]));
    let cursor = 0;
    return text.split(/([\ue000-\uf8ff])/g).flatMap(s => {
      const offset = cursor;
      cursor += s.length;
      const pic = map.get(s);
      if (!pic) return textRuns(s, inlineMath, size, options, offset, marks, cell);
      const { data, type } = imageData(pic);
      return [new ImageRun({type, data, transformation: {
        width: Math.round(pic.ptWidth*4/3), height: Math.round(pic.ptHeight*4/3)
      }})];
    });
}

function paragraph(block) {
  const { role, text } = block;
  const sizes = { title: 48, author: 22, abstract: 18, keywords: 18, caption: 16, reference: 16, source: 16 };
  const options = { ...styles[role] || body, widowControl: true };
  let children;
  if (block.inlinePictures?.length) {
    children = pictureRuns(text, block.inlinePictures, block.inlineMath, sizes[role] || 20, {}, block.marks);
  } else if (role === "abstract" || role === "keywords") {
    const label = text.slice(0, text.indexOf("—") + 1);
    children = [
      ...runs(label, 18, { bold: true, italics: true }),
      ...textRuns(text.slice(label.length), block.inlineMath, 18,
        { bold: true, italics: role === "keywords" }, label.length, block.marks),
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
    const parts = displayParts(block) ?? [expr];
    children = [tab(), new OfficeMath({ children: parts.map(mathPart) })];
    if (mark) children.push(tab(), ...runs(`(${mark[1]})`));
  } else {
    const tableCaption = role === "caption" && /^tab(?:le|\.)\s/i.test(text);
    if (tableCaption) {
      options.alignment = center;
      options.keepNext = true;
      options.spacing = { before: 240, after: 120 };
    }
    children = textRuns(text, block.inlineMath, sizes[role] || 20, {
      smallCaps: role === "heading" || tableCaption,
      italics: role === "subheading" || role === "affiliation",
    },0,block.marks);
  }
  return new Paragraph({ ...options, children });
}

function table(block, byline = false) {
  const { cells } = block;
  const count = Math.max(...cells.map(row => row.length));
  if (count > 63) throw Error("Split the table into groups of at most 63 columns for Word.");
  const total = byline ? 11906 - 2 * 907 : COLUMN;
  const widths = tableWidths(block,total);
  const size = tableFontPt(block)*2;
  const dxa = size => ({ size, type: WidthType.DXA });
  return new Table({
    width: dxa(total), columnWidths: widths, layout: TableLayoutType.FIXED,
    ...(byline || block.userTable ? { borders: Object.fromEntries(
      ["left","right","bottom","top","insideHorizontal","insideVertical"].map(edge =>
        [edge,!byline && ["top","bottom"].includes(edge) ?
          {style:BorderStyle.SINGLE,size:6,color:"auto"} : { style:BorderStyle.NONE,size:0,color:"auto" }])) } : {}),
    margins: block.columnWeights ? {top:20,bottom:20,left:10,right:10} :
      !byline && count >= 7 ? { top: 30, bottom: 30, left: 30, right: 30 } :
      { top: 40, bottom: 40, left: 48, right: 48 },
    rows: tableGrid(block).map((row, i) => new TableRow({
      tableHeader: i === 0 && !row.some(c => c.rowSpan > 1),
      children: row.map(({ col, colSpan, rowSpan, continuation, text, inlineMath }) => new TableCell({
        width: dxa(widths.slice(col, col + colSpan).reduce((sum, w) => sum + w, 0)),
        columnSpan: colSpan > 1 ? colSpan : undefined,
        ...(block.userTable && i === 0 && {borders:{bottom:{style:BorderStyle.SINGLE,size:4,color:"auto"}}}),
        verticalMerge: continuation ? VerticalMergeType.CONTINUE : rowSpan > 1 ? VerticalMergeType.RESTART : undefined,
        children: [new Paragraph({
          alignment: center, spacing: { before: 0, after: 0, line: 240 },
          children: byline ? textRuns(text,inlineMath,i === 0 ? 22 : 18,{italics:i>0},0,block.marks,i+"-"+col) :
            block.cellPictures && /[\ue000-\uf8ff]/.test(text) ?
            pictureRuns(text,block.cellPictures,inlineMath,16,{bold:i===0},block.marks,i+"-"+col) :
            textRuns(text, inlineMath, size,
              { bold: i === 0 || !!block.boldCells?.[i]?.[col] },0,block.marks,i+"-"+col),
        })],
      })),
    })),
  });
}

function figure(block, caption) {
  const { data, type } = imageData(block);
  const ratio = imageAspectRatio(block);
  const resized = block.role !== "emblem" && hasCustomWidth(block);
  // ImageRun accepts fractional 96 dpi pixels and rounds after conversion to EMUs.
  const width = resized ? imageWidthMm(block) * 96 / 25.4 :
    Math.max(1, Math.floor(block.role === "emblem" ? Math.min(46,23*ratio)
      : Math.min(322, 344 * ratio, block.ptWidth ? block.ptWidth*4/3 : Infinity)));
  const height = resized ? width / ratio : Math.max(1, Math.round(width / ratio));
  const title = block.role === "equationImage" ? "Equation" : block.role === "tableImage" ? "Table" : "Figure";
  return new Paragraph({
    alignment: center, spacing: { before: 120, after: 80 }, keepNext: !!caption,
    children: [new ImageRun({
      type, data, transformation: { width, height },
      altText: { title, name: title, description: xmlText(caption || block.sourceTag) },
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

export function word(blocks, {wideAbstract = false} = {}) {
  const front = [], content = [];
  for (const [i, block] of blocks.entries()) {
    if (block.role === "emblem" && block.src) {
      front.push(figure(block,"Publisher mark"));
    } else if (block.role === "byline") {
      front.push(table(block,true));
    } else if (["tableImage", "equationImage"].includes(block.role) && block.src) {
      content.push(figure(block));
    } else if (block.role === "figure" && block.src) {
      const next = blocks[i + 1];
      const paired = next?.role === "caption" && !/^tab(?:le\b|\.)/i.test(next.text);
      content.push(figure(block, paired ? next.text : ""));
    } else if (block.role === "table" && block.cells?.some(row => row.length)) {
      content.push(table(block));
    } else if (["title", "author", "affiliation", "source"].includes(block.role) ||
      (wideAbstract && !content.length && ["abstract","keywords"].includes(block.role))) {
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
