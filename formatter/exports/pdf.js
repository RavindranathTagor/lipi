import {
  PDFDocument, beginText, endText, rgb, setFontAndSize, setTextMatrix, showText
} from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import regular from "@expo-google-fonts/tinos/400Regular/Tinos_400Regular.ttf?inline";
import italic from "@expo-google-fonts/tinos/400Regular_Italic/Tinos_400Regular_Italic.ttf?inline";
import bold from "@expo-google-fonts/tinos/700Bold/Tinos_700Bold.ttf?inline";
import boldItalic from "@expo-google-fonts/tinos/700Bold_Italic/Tinos_700Bold_Italic.ttf?inline";
import { paginate } from "../layout.js";
import { imageData } from "../export.js";
import { drawMath, drawUnicode } from "./pdf-art.js";

// Tinos is metrically compatible with Times New Roman. Its license travels
// with the lazy PDF module. Embed complete faces: subsetting these fonts can
// leave invisible glyphs despite correct PDF text extraction.
export { default as fontLicense } from "@expo-google-fonts/tinos/LICENSE_FONT?raw";

const A4 = [210,297].map(mm => mm*72/25.4);
const PT = 72/96;
const round = x => Math.round(x*1000)/1000;

function typefaces(pdf) {
  pdf.registerFontkit(fontkit);
  const cache = [];
  return async index => {
    if (cache[index]) return cache[index];
    const url = [regular,italic,bold,boldItalic][index];
    const font = await pdf.embedFont(url, {subset:false,features:{liga:false,kern:false}});
    return cache[index] = {font, codes:new Set(font.getCharacterSet())};
  };
}

// Resolve only text that wraps inside a word one grapheme at a time. Normal
// text takes one DOM range per word, including on justified lines.
function* fragments(node, caps, range) {
  const pattern = caps ? /\p{Ll}+|[^\s\p{Ll}]+/gu : /\S+/gu;
  for (const {0:text,index} of node.data.matchAll(pattern)) {
    range.setStart(node,index);
    range.setEnd(node,index+text.length);
    const rects = range.getClientRects();
    if (rects.length <= 1) {
      if (rects[0]?.width) yield [text,rects[0]];
      continue;
    }
    let part = "", box;
    for (const unit of new Intl.Segmenter().segment(text)) {
      range.setStart(node,index+unit.index);
      range.setEnd(node,index+unit.index+unit.segment.length);
      const r = range.getBoundingClientRect();
      if (box && Math.abs(box.top-r.top) > 1) {
        yield [part,box];
        part = "";
      }
      if (!part) box = {left:r.left,top:r.top,width:r.width,height:r.height};
      else {
        const right = Math.max(box.left+box.width,r.right);
        box.left = Math.min(box.left,r.left);
        box.width = right-box.left;
      }
      part += unit.segment;
    }
    if (part && box.width) yield [part,box];
  }
}

async function writePage(pdf, sheet, fonts, graphics) {
  const page = pdf.addPage(A4);
  const bounds = sheet.getBoundingClientRect();
  if (!bounds.width || !bounds.height) throw Error("Open the paper before downloading.");
  const scale = A4[0]/bounds.width;
  const x = left => round((left-bounds.left)*scale);
  const y = top => round(A4[1]-(top-bounds.top)*scale);
  const box = r => ({x:x(r.left), y:y(r.top+r.height), width:round(r.width*scale), height:round(r.height*scale)});
  const range = document.createRange();
  const ctx = document.createElement("canvas").getContext("2d");
  const keys = new Map();
  const line = (left,right,top,thickness) =>
    page.drawLine({start:{x:x(left),y:y(top)},end:{x:x(right),y:y(top)},thickness});

  async function writeText(node) {
    if (!node.data.trim()) return;
    const s = getComputedStyle(node.parentElement);
    const size = parseFloat(s.fontSize);
    if (!size) return; // Hidden inline picture placeholders.
    const strong = Number(s.fontWeight) >= 600;
    const slant = s.fontStyle === "italic";
    const {font,codes} = await fonts(2*Number(strong)+Number(slant));
    if (!keys.has(font)) keys.set(font,page.node.newFontDictionary(font.name,font.ref));
    const caps = s.fontVariantCaps === "small-caps";
    const fontName = s.fontStyle+" "+s.fontWeight+" "+size+"px "+s.fontFamily;
    ctx.font = fontName;
    const metrics = ctx.measureText("Hy");
    const ascent = metrics.fontBoundingBoxAscent ?? size*.89;
    const descent = metrics.fontBoundingBoxDescent ?? size*.22;
    for (const [word,rect] of fragments(node,caps,range)) {
      const text = (caps ? word.toUpperCase() : word).normalize("NFC");
      const baseline = rect.top+(rect.height+(ascent-descent)*scale/PT)/2;
      const small = caps && /^\p{Ll}/u.test(word);
      const points = round(size*PT*(small ? .72 : 1));
      if ([...text].every(c=>codes.has(c.codePointAt(0))) && !/[\u0590-\u08ff]/u.test(text)) {
        // The browser, not the PDF viewer, decides the line break, kerning
        // and justified word spacing. Keep the nominal point size intact.
        const width = font.widthOfTextAtSize(text,points);
        if (!width) continue;
        page.pushOperators(beginText(),setFontAndSize(keys.get(font),points),
          setTextMatrix(round(rect.width*scale/width),0,0,1,x(rect.left),y(baseline)),
          showText(font.encodeText(text)),endText());
      } else {
        // Browser fallback fonts cover scripts absent from Tinos. Draw just
        // that word with its original shaping, without losing surrounding text.
        await drawUnicode(graphics,page,text,fontName,box(rect),y(baseline));
      }
      if (s.textDecorationLine.includes("underline")) line(rect.left,rect.left+rect.width,baseline+size*.1*PT/scale,points*.055);
    }
  }

  async function walk(el) {
    if (el.nodeType === Node.TEXT_NODE) return writeText(el);
    if (el.nodeType !== Node.ELEMENT_NODE || el.matches(".mathInput,br")) return;
    if (el.matches("math,.inlineFormula")) {
      const math = el.shadowRoot?.querySelector("math") || el;
      const literal = el.shadowRoot ? el.textContent : el.closest(".equation").querySelector(".mathInput").textContent
        .replace(/\s+\([\d.a-z]+\)\s*$/i,"");
      return drawMath(graphics,page,math,box(math.getBoundingClientRect()),literal);
    }
    if (el.matches("img")) {
      const {data,type} = imageData(el);
      const image = await (type === "png" ? pdf.embedPng(data) : pdf.embedJpg(data));
      const r = box(el.getBoundingClientRect());
      const {width,height} = image.scaleToFit(r.width,r.height);
      page.drawImage(image,{x:r.x+(r.width-width)/2,y:r.y+(r.height-height)/2,width,height});
      return;
    }
    if (el.matches("table.userTable")) {
      const r = el.getBoundingClientRect();
      line(r.left,r.right,r.top,.75);
      line(r.left,r.right,el.rows[0].getBoundingClientRect().bottom,.5);
      line(r.left,r.right,r.bottom,.75);
    } else if (el.matches("td") && el.closest("table").matches(".data:not(.userTable)")) {
      page.drawRectangle({...box(el.getBoundingClientRect()),borderColor:rgb(0,0,0),borderWidth:.5});
    }
    for (const child of el.childNodes) await walk(child);
  }
  await walk(sheet);
}

export async function makePdf(root, blocks) {
  // Reuse the editor's paginator, including a keystroke made just before
  // Download. A separate paper prevents zoom or focus from moving mid-export.
  let staging;
  try {
    await document.fonts.ready;
    if (blocks) {
      staging = document.createElement("div");
      staging.inert = true;
      staging.style.cssText = "position:fixed;left:-10000px;top:0;width:210mm;visibility:hidden";
      document.body.append(staging);
      paginate(staging,blocks);
      root = staging;
    }
    const sheets = [...root.querySelectorAll(".page")];
    if (!sheets.length) throw Error("The paper has no pages.");
    const pdf = await PDFDocument.create();
    pdf.setCreator("Lipi");
    const fonts = typefaces(pdf);
    const graphics = {pdf,cache:new Map()};
    for (const sheet of sheets) {
      await writePage(pdf,sheet,fonts,graphics);
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    return new Blob([await pdf.save()],{type:"application/pdf"});
  } finally {
    staging?.remove();
  }
}
