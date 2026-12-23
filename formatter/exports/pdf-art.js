// Rasterize only the small pieces that have no reliable selectable PDF
// representation. The rest of the paper remains text and vector rules.
const PT = 72/96;
const density = 4; // 384 dpi
const pad = 3;
const NS = "http://www.w3.org/2000/svg";

async function paint({pdf,cache},page,key,box,draw) {
  const w = box.width/PT, h = box.height/PT;
  if (!w || !h) throw Error("An expression has no visible size. Reopen the paper and try again.");
  const width = Math.ceil(w+2*pad), height = Math.ceil(h+2*pad);
  let image = cache.get(key);
  if (!image) {
    const canvas = document.createElement("canvas");
    canvas.width = density*width;
    canvas.height = density*height;
    const ctx = canvas.getContext("2d");
    await draw(ctx,w,h);
    image = await pdf.embedPng(canvas.toDataURL("image/png"));
    cache.set(key,image);
  }
  page.drawImage(image,{x:box.x-pad*PT,y:box.y+box.height-(height-pad)*PT,width:width*PT,height:height*PT});
}

export function drawUnicode(graphics,page,text,font,box,baseline) {
  const top = (box.y+box.height-baseline)/PT;
  const key = JSON.stringify([font,text,box.width,box.height,top]);
  return paint(graphics,page,key,box,(ctx,w) => {
    ctx.scale(density,density);
    ctx.font = font;
    const width = ctx.measureText(text).width;
    if (width) {
      ctx.translate(pad,pad+top);
      ctx.scale(w/width,1);
      ctx.fillText(text,0,0);
    }
  });
}

export async function drawMath(graphics,page,math,box,literal) {
  // Only the editor's generated MathML is serialized. Source text in a
  // token is XML-escaped by the browser. No uploaded HTML or SVG is used.
  const style = getComputedStyle(math);
  const copy = math.cloneNode(true);
  copy.style.cssText = "margin:0;width:max-content;line-height:normal";
  copy.style.fontFamily = style.fontFamily;
  copy.style.fontSize = style.fontSize;
  const xml = new XMLSerializer();
  const key = JSON.stringify([xml.serializeToString(copy),box.width,box.height]);
  try {
    await paint(graphics,page,key,box,async ctx => {
      const svg = document.createElementNS(NS,"svg");
      const foreign = document.createElementNS(NS,"foreignObject");
      const {width,height} = ctx.canvas;
      svg.setAttribute("width",String(width));
      svg.setAttribute("height",String(height));
      svg.setAttribute("viewBox","0 0 "+width/density+" "+height/density);
      foreign.setAttribute("x",String(pad));
      foreign.setAttribute("y",String(pad));
      foreign.setAttribute("width","100%");
      foreign.setAttribute("height","100%");
      foreign.setAttribute("overflow","visible");
      // Remove the default SVG line strut. Its 16 px baseline otherwise
      // pushes inline math down and clips subscripts in 8 pt table cells.
      foreign.style.cssText = "font-size:0;line-height:0";
      foreign.append(copy);
      svg.append(foreign);
      const img = new Image();
      img.src = "data:image/svg+xml;charset=utf-8,"+encodeURIComponent(xml.serializeToString(svg));
      await img.decode();
      ctx.drawImage(img,0,0);
      if (!ctx.getImageData(0,0,width,height).data.some(value=>value)) throw Error("Empty formula.");
    });
  } catch {
    // Some browsers block drawing SVG foreignObject into a canvas. Keep
    // the exact linear form in that case instead of leaving a blank box.
    const font = style.fontSize+" "+style.fontFamily;
    await drawUnicode(graphics,page,literal,font,box,box.y+box.height/2-parseFloat(style.fontSize)*.25);
  }
}
