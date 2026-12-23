import { equationTag, roman } from "./export.js";
import { sliceMarks } from "./marks.js";

const front = new Set(["title","author","byline","affiliation","source","emblem"]);

function originalNumber(block) {
  const tag = block.role === "equationImage" ? block.sourceTag :
    block.role === "equation" && !block.autoNumber ? block.text.match(equationTag)?.[1] : "";
  // Only an ordinary equation number can advance the counter. Very long
  // numbers in an imported expression may not be safe integers.
  return Number(tag?.match(/^\(?(\d{1,6})(?!\d)/)?.[1]) || 0;
}

// Keep original cross-references stable, including tags printed in PDF crops.
// Recompute only the labels of equations added by this editor.
export function numberInsertions(blocks) {
  const reserved = new Set(blocks.map(originalNumber));
  let last = 0;
  return blocks.map(b => {
    if (b.role === "equation" && b.autoNumber) {
      do { last++; } while (reserved.has(last));
      return {...b,text:b.text.replace(equationTag,"").trimEnd()+"  ("+last+")"};
    }
    last = Math.max(last,originalNumber(b));
    return b;
  });
}

export function insertBlock(blocks, point, block) {
  const next = blocks.slice(), item = blocks[point?.i];
  let at = item ? point.i+1 : blocks.length;
  if (item && front.has(item.role)) {
    while (front.has(blocks[at]?.role)) at++;
  } else if (item?.role === "paragraph" && point.pos < item.text.length) {
    // Never divide an inline expression into two unrelated pieces.
    let cut = point.pos;
    for (const span of item.inlineMath || [])
      if (cut > span.start && cut < span.start+span.expression.length) cut = span.start+span.expression.length;
    if (!cut) at--;
    else if (cut < item.text.length) {
      function fragment(start,end) {
        const text = item.text.slice(start,end);
        const inlineMath = item.inlineMath?.filter(s=>s.start>=start && s.start<end)
          .map(s=>({...s,start:s.start-start}));
        const inlinePictures = item.inlinePictures?.filter(pic=>text.includes(pic.token));
        const marks = item.marks && sliceMarks(item.marks,start,end);
        return {...item,id:start ? crypto.randomUUID() : item.id,text,inlineMath,inlinePictures,marks};
      }
      next.splice(point.i,1,fragment(0,cut),fragment(cut,item.text.length));
    }
  } else if (item?.role === "figure" && next[at]?.role === "caption") at++;
  else if (item?.role === "caption" && /^table/i.test(item.text) && next[at]?.role.startsWith("table")) at++;
  next.splice(at,0,block);
  // A trailing object needs a place where the author can continue writing.
  if (at === next.length-1) next.push({id:crypto.randomUUID(),role:"paragraph",text:""});
  return {blocks:numberInsertions(next),at};
}

export function insertCaptionedBlock(blocks, point, item) {
  const table = item.role === "table";
  const next = insertBlock(blocks,point,table ? {...item,userTable:true} : item);
  if (!table && item.role !== "figure") return next;
  // Existing labels may be cited in prose. Reserve those numbers without
  // changing source captions or inventing descriptions of the new material.
  const used = new Set();
  for (const block of blocks) {
    if (block.role !== "caption") continue;
    const label = block.text.match(table ? /^(?:tab\.|table)\s*([ivxlcdm]+|\d+)\b/i : /^fig(?:\.|ure)?\s*(\d+)\b/i)?.[1];
    if (label) used.add(label.toUpperCase());
  }
  let n = 1;
  while (used.has(String(n)) || table && used.has(roman(n))) n++;
  const text = table ? "TABLE " + roman(n) : "Fig. " + n + ".";
  const caption = {id:crypto.randomUUID(), role:"caption", text, captionFor:item.id, initialLabel:text};
  next.blocks.splice(next.at+(table ? 0 : 1),0,caption);
  if (table) next.at++;
  return next;
}

export async function pictureBlock(file) {
  if (!file.size || file.size>12*1024*1024) throw Error("Choose a PNG or JPEG up to 12 MB.");
  const bytes = new DataView(await file.slice(0,24).arrayBuffer());
  const png = bytes.byteLength===24 && bytes.getUint32(0)===0x89504e47 && bytes.getUint32(4)===0x0d0a1a0a;
  if (!png && !(bytes.byteLength>=3 && bytes.getUint16(0)===0xffd8 && bytes.getUint8(2)===0xff))
    throw Error("Choose a PNG or JPEG picture.");
  if (png && bytes.getUint32(16)*bytes.getUint32(20)>32000000)
    throw Error("Choose a picture smaller than 32 megapixels.");
  const bitmap = await createImageBitmap(file).catch(()=>null);
  if (!bitmap) throw Error("This picture could not be read. Try a PNG or JPEG.");
  try {
    const {width,height} = bitmap;
    if (width*height>32000000) throw Error("Choose a picture smaller than 32 megapixels.");
    const scale = Math.min(1,2600/Math.max(width,height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1,Math.round(width*scale));
    canvas.height = Math.max(1,Math.round(height*scale));
    canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height);
    const src = canvas.toDataURL(png ? "image/png" : "image/jpeg",.95);
    return {id:crypto.randomUUID(),role:"figure",text:"",src,width,height,widthMm:68};
  } finally { bitmap.close(); }
}
