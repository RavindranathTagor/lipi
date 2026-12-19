// Rasterize legacy Office previews inside a detached image. Embedded OLE
// binaries, links, macros and original SVG markup are never executed.
const symbols = {
  0x22:"∀",0x24:"∃",0x27:"∋",0x2a:"∗",0x2d:"−",0x40:"≅",0x5c:"∴",0x5e:"⊥",
  0xa3:"≤",0xa5:"∞",0xa7:"♣",0xab:"↔",0xac:"←",0xad:"↑",0xae:"→",0xaf:"↓",
  0xb0:"°",0xb1:"±",0xb3:"≥",0xb4:"×",0xb6:"∂",0xb7:"·",0xb8:"÷",0xb9:"≠",0xba:"≡",0xbb:"≈",0xbc:"…",
  0xc0:"ℵ",0xc1:"ℑ",0xc2:"ℜ",0xc3:"℘",0xc4:"⊗",0xc5:"⊕",0xc6:"∅",0xc7:"∩",0xc8:"∪",
  0xc9:"⊃",0xca:"⊇",0xcc:"⊂",0xcd:"⊆",0xce:"∈",0xcf:"∉",0xd0:"∠",0xd1:"∇",0xd2:"®",0xd5:"∏",
  0xd6:"√",0xd7:"⋅",0xd8:"¬",0xd9:"∧",0xda:"∨",0xdb:"⇔",0xde:"⇒",0xe5:"∑",0xf2:"∫",
  0xe6:"⎛",0xe7:"⎜",0xe8:"⎝",0xe9:"⎡",0xea:"⎢",0xeb:"⎣",0xec:"⎧",0xed:"⎨",0xee:"⎩",0xef:"⎪",
  0xf3:"⌠",0xf4:"⎮",0xf5:"⌡",0xf6:"⎞",0xf7:"⎟",0xf8:"⎠",0xf9:"⎤",0xfa:"⎥",0xfb:"⎦",0xfc:"⎫",0xfd:"⎬",0xfe:"⎭"
}
function symbol(s) {
  return [...s].map(c => {
    const code = c.charCodeAt(0) & 255
    if (code>=65 && code<=90) return 'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ'[code-65]
    if (code>=97 && code<=122) return 'αβχδεφγηιϕκλμνοπθρστυϖωξψζ'[code-97]
    return symbols[code] ?? c
  }).join('')
}

// TA_UPDATECP makes ExtTextOut ignore its x/y arguments. Many equation
// editors use MoveTo to place each glyph and write zeros in both fields.
// The SVG renderer consumes the explicit fields, so resolve known moves
// in the private working buffer. Do not guess an unknown advance width.
export function resolveMetafilePositions(data, wmf) {
  let pos = wmf ? 40 : 0, records = 0, update = false, move, logicalWidth
  const offsets = []
  while (pos < data.byteLength) {
    const n = wmf ? data.getUint32(pos,true)*2 : data.getUint32(pos+4,true)
    if (++records > 60000 || n < (wmf ? 6 : 8) || pos+n > data.byteLength) throw new Error('Invalid metafile')
    if (wmf) {
      const op = data.getUint16(pos+4,true)
      if (op===0x020c && n>=10) logicalWidth = data.getInt16(pos+8,true)
      if (op===0x012e && n>=8) update = !!(data.getUint16(pos+6,true)&1)
      if (op===0x0214 && n>=10) move = data.getUint32(pos+6,true)
      if (op===0x0521) offsets.push(null)
      if (op===0x0a32 && n>=14) {
        if (update && move != null) data.setUint32(pos+6,move,true)
        // A single string can place characters in unrelated parts of the
        // equation. Preserve the per-character advances of ExtTextOut.
        const count = data.getUint16(pos+10,true), flags = data.getUint16(pos+12,true)
        const dx = pos+14+(flags & 6 ? 8 : 0)+count+(count%2)
        let advances = null
        if (logicalWidth>0 && count>1 && count<=4096 && dx+count*2===pos+n) {
          advances = [0]
          for (let i=1; i<count; i++)
            advances.push(advances[i-1]+data.getInt16(dx+(i-1)*2,true)/logicalWidth)
        }
        offsets.push(advances)
        move = undefined
      }
      if ([0x0213,0x0521,0x0127].includes(op)) move = undefined
    }
    pos += n
  }
  return offsets
}

export async function decodeLegacy(blob, header) {
  const signature = new DataView(header.buffer)
  const magic = signature.getUint32(0,true)
  const wmf = magic === 0x9ac6cdd7
  const emf = magic === 1 && header.length >= 24
  const tiff = magic === 0x002a4949 || magic === 0x2a004d4d
  if (!wmf && !emf && !tiff) return null
  const bytes = await blob.arrayBuffer()
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (tiff) {
    const {default:decoder} = await import('utif')
    const [page] = decoder.decode(bytes)
    const w = page.t256[0], h = page.t257[0]
    if (!(w > 0 && h > 0 && w*h <= 16000000)) throw new Error('Image dimensions')
    canvas.width = w
    canvas.height = h
    decoder.decodeImage(bytes,page)
    ctx.putImageData(new ImageData(new Uint8ClampedArray(decoder.toRGBA8(page)),w,h),0,0)
  } else {
    const data = new DataView(bytes)
    if (emf && data.getUint32(40,true) !== 0x464d4520) return null
    const offsets = resolveMetafilePositions(data, wmf)
    const w = wmf ? data.getInt16(10,true)-data.getInt16(6,true) : data.getInt32(16,true)-data.getInt32(8,true)
    const h = wmf ? data.getInt16(12,true)-data.getInt16(8,true) : data.getInt32(20,true)-data.getInt32(12,true)
    if (w<=0 || h<=0 || w>100000 || h>100000) throw new Error('Invalid metafile dimensions')
    const scale = Math.min(1800/Math.max(w,h),wmf ? 288/(data.getUint16(14,true) || 1440) : 1)
    const width = canvas.width = Math.max(1,Math.round(w*scale))
    const height = canvas.height = Math.max(1,Math.round(h*scale))
    const lib = wmf ? await import('rtf.js/dist/WMFJS.bundle.min.js') : await import('rtf.js/dist/EMFJS.bundle.min.js')
    const api = lib.default || lib
    api.loggingEnabled(false)
    const svg = new api.Renderer(bytes).render({width:width+'px',height:height+'px',xExt:width,yExt:height,wExt:w,hExt:h,mapMode:8})
    const runs = svg.querySelectorAll('text')
    for (const [index,text] of runs.entries()) {
      const advances = runs.length === offsets.length && offsets[index]
      if (advances && advances.length === [...text.textContent].length) {
        const x = Number(text.getAttribute('x'))
        if (Number.isFinite(x)) text.setAttribute('x',advances.map(d => (x+d*width).toFixed(2)).join(' '))
      }
      if (/^symbol$/i.test(text.getAttribute('font-family'))) {
        text.textContent = symbol(text.textContent)
        text.setAttribute('font-family','Cambria Math,serif')
      }
    }
    if (!svg.querySelector('text,path,rect,polygon,polyline,line,image,ellipse')) throw new Error('Empty metafile')
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}))
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      ctx.drawImage(img,0,0)
    } finally { URL.revokeObjectURL(url) }
  }
  const png = await new Promise(resolve => canvas.toBlob(resolve,'image/png'))
  canvas.width = canvas.height = 0
  return png
}
