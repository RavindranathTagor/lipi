import { tableGrid, rowGroups, tableWidths, tableFontPt } from "./table-grid.js";
import { typeset, fitExpression, inlineFormula } from "./typeset.js";
import { imageWidthMm, imageAspectRatio } from "./image-size.js";
import { markedRuns } from "./marks.js";

// Paginate in the same type and physical dimensions used for printing.
// A fragment stores its offset in the original paragraph, so a page break
// never creates a new paragraph in a downloaded file.
const create = (tag, cls) => {
  const el = document.createElement(tag);
  el.className = cls;
  return el;
};
const front = new Set(["title", "author", "affiliation", "byline", "source", "emblem"]);
const fields = (el, text, index, start = 0) => {
  el.dataset.index = index;
  el.dataset.start = start;
  if (text) el.textContent = text;
  else el.append(document.createElement("br"));
  return el;
};

function setText(el, text, {inlinePictures:pictures, inlineMath, marks}) {
  if (!pictures?.length && !inlineMath?.length && !marks?.length) { el.textContent = text; return; }
  el.replaceChildren();
  const map = new Map(pictures?.map(p => [p.token,p]));
  function append(raw, offset) {
    let pos = +el.dataset.start + offset;
    for (const value of raw.split(/([\ue000-\uf8ff])/g)) {
      if (!value) continue;
      const pic = map.get(value);
      if (!pic) {
        for (const run of markedRuns(value,marks,pos,el.dataset.cell)) {
          if (!run.bold && !run.italic && !run.underline) { el.append(run.text); continue; }
          const span = create("span","marked");
          if (run.bold) span.style.fontWeight = "bold";
          if (run.italic) span.style.fontStyle = "italic";
          if (run.underline) span.style.textDecoration = "underline";
          span.textContent = run.text;
          el.append(span);
        }
        pos += value.length;
        continue;
      }
      const slot = create("span","inlineArt");
      slot.contentEditable = "false";
      slot.setAttribute("aria-label","Source expression");
      slot.style.width = pic.ptWidth + "pt";
      slot.style.height = pic.ptHeight + "pt";
      const img = create("img","");
      img.src = pic.src;
      img.alt = "";
      slot.append(value,img);
      el.append(slot);
      pos++;
    }
  }
  let cursor = 0;
  for (const span of inlineMath || []) {
    const start = span.start - Number(el.dataset.start);
    if (start < cursor || !text.startsWith(span.expression,start) || !span.parts?.length ||
        span.expression.length > (el.dataset.cell ? 10 : 40)) continue;
    append(text.slice(cursor,start),cursor);
    el.append(inlineFormula(span));
    cursor = start + span.expression.length;
  }
  append(text.slice(cursor),cursor);
}

function fittingLength(el, text, fits, block) {
  let lo = 0, hi = text.length;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    setText(el, text.slice(0, mid), block);
    if (fits()) lo = mid;
    else hi = mid;
  }
  const gap = text.slice(0, lo).search(/\s\S*$/);
  if (gap >= lo * .7) lo = gap + 1;
  const offset = Number(el.dataset.start);
  for (const span of block.inlineMath || []) {
    const at = span.start-offset;
    if (at>=0 && at<lo && at+span.expression.length>lo) lo=at;
  }
  if (/[\uD800-\uDBFF]/.test(text.charAt(lo-1))) lo--;
  return lo;
}

function textField(block, index, start = 0) {
  const {role,text} = block;
  const tail = text.slice(start);
  const el = fields(create(role === "heading" ? "h2" : "div", role + (start ? " continued" : "")), tail, index, start);
  if (role === "caption" && /^tab(?:le\b|\.)/i.test(text)) el.classList.add("tableLabel");
  if ((block.inlinePictures || block.inlineMath || block.marks) && tail) setText(el,tail,block);
  return el;
}

function imageField(blocks, index) {
  const block = blocks[index], role = block.role;
  const wrap = create("div",role === "figure" ? role : "figure " + role);
  wrap.contentEditable = "false";
  const image = create("img","");
  image.dataset.object = index;
  image.tabIndex = 0;
  image.setAttribute("role","button");
  image.title = "Resize image";
  image.src = block.src;
  image.alt = role === "equationImage" ? ("Source equation " + (block.sourceTag || "")).trim()
    : role === "tableImage" ? (blocks[index-1]?.role === "caption" ? blocks[index-1].text : "Source table")
    : blocks[index+1]?.role === "caption" ? blocks[index+1].text : "Paper figure";
  image.draggable = false;
  image.style.aspectRatio = String(imageAspectRatio(block));
  image.style.width = imageWidthMm(block) + "mm";
  wrap.append(image);
  return wrap;
}

// Balance the last sheet at a natural break. Do this only after pagination
// so a short last column never changes the margins or earlier page breaks.
function balanceLastPage(columns, blocks) {
  const left = columns.firstElementChild, right = columns.children[1] || create("div","column");
  const height = el => el.getBoundingClientRect().height;
  const used = col => col.lastElementChild ?
    col.lastElementChild.getBoundingClientRect().bottom - col.getBoundingClientRect().top : 0;
  const original = used(left) - used(right);
  if (original < 32) return;
  const before = [...left.children], after = [...right.children];
  const items = before.concat(after);
  // Rejoin a paragraph that currently crosses the column boundary. Keep
  // detached originals available in case rounding makes the new break worse.
  const last = before.at(-1);
  if (last.classList.contains("more") && after[0]?.dataset.index === last.dataset.index &&
      after[0].classList.contains("continued") && !after[0].classList.contains("more")) {
    const index = +last.dataset.index;
    const joined = textField(blocks[index],index,+last.dataset.start);
    left.append(joined);
    items.splice(before.length-1,2,joined);
  }
  const sizes = items.map(height);
  const half = sizes.reduce((a,b)=>a+b,0)/2;
  let sum = 0, cut = 0, best = original/2, inside;
  for (const [i,el] of items.entries()) {
    const target = half-sum;
    if (target >= 32 && sizes[i]-target >= 32 &&
        el.matches(".paragraph,.reference") && !el.classList.contains("more")) inside = {i,target};
    sum += sizes[i];
    if (!items[i+1] || el.matches(".heading,.subheading,.tableLabel") || items[i+1].matches(".keywords") ||
        items[i+1].matches(".caption:not(.tableLabel)") ||
        (el.matches(".figure") && items[i+1].matches(".figure"))) continue;
    if (Math.abs(sum-half) < best) {
      best = Math.abs(sum-half);
      cut = i+1;
    }
  }
  // A single long paragraph can span the midpoint by dozens of lines.
  if (inside && best>20) {
    const {i,target} = inside, el = items[i];
    const index = +el.dataset.index, start = +el.dataset.start, block = blocks[index];
    const part = textField(block,index,start);
    part.classList.add("more");
    left.append(part);
    const tail = block.text.slice(start);
    const split = fittingLength(part,tail,()=>height(part)<=target,block);
    if (split > 0 && split < tail.length) {
      setText(part,tail.slice(0,split),block);
      items.splice(i,1,part,textField(block,index,start+split));
      cut = i+1;
    }
  }
  if (cut) {
    if (!right.parentNode) columns.append(right);
    left.replaceChildren(...items.slice(0,cut));
    right.replaceChildren(...items.slice(cut));
    const a = used(left), b = used(right);
    if (Math.max(a,b) <= height(left)+.2 && Math.abs(a-b) < original) return;
  }
  left.replaceChildren(...before);
  if (after.length) right.replaceChildren(...after);
  else right.remove();
}

export function paginate(root, blocks) {
  root.replaceChildren();
  let page, columns, column, area, head, count = 0;
  function nextPage() {
    page = create("article", "page");
    page.setAttribute("aria-label", "Page " + ++count);
    area = create("div", "printArea");
    head = create("div", "front");
    columns = create("div", "columns");
    column = create("div", "column");
    columns.append(column);
    area.append(head, columns);
    page.append(area);
    root.append(page);
  }
  function advance() {
    if (columns.childElementCount === 2) nextPage();
    else {
      column = create("div", "column");
      columns.append(column);
    }
  }
  nextPage();
  const remaining = () => (column.getBoundingClientRect().bottom -
    (column.lastElementChild || column).getBoundingClientRect()[column.childElementCount ? "bottom" : "top"]);
  const fits = () => remaining() >= -0.2;
  // A figure may float past some of the following prose. Only the preview
  // order changes. Keep the manuscript and the editor's source offsets intact.
  const placed = new Map();
  function fillBeforeFloat(index) {
    let subheading;
    while (remaining() >= 32) {
      const b = blocks[index];
      // Stay in the same main section and keep the first lines of a
      // subsection with its title, even when a floating panel intervenes.
      if (b?.role === "subheading" && blocks[index+1]?.role === "paragraph") {
        subheading = textField(b,index);
        column.append(subheading);
        index++;
        continue;
      }
      if (b?.role !== "paragraph" || !b.text.trim() || b.cells || b.src) break;
      const el = textField(b,index);
      column.append(el);
      let split = b.text.length;
      if (!fits()) {
        split = fittingLength(el,b.text,fits,b);
        setText(el,b.text.slice(0,split),b);
        if (!split || el.offsetHeight < 31 || !fits()) { el.remove(); break; }
        el.classList.add("more");
      }
      if (subheading) {
        placed.set(index-1,blocks[index-1].text.length);
        subheading = null;
      }
      placed.set(index,split);
      if (split < b.text.length) break;
      index++;
    }
    subheading?.remove();
  }
  function placeImage(first, index) {
    const block = blocks[index];
    const elements = [];
    if (first < index) elements.push(textField(blocks[first],first));
    elements.push(imageField(blocks,index));
    let last = index;
    // Allow a panel that fits to use the current column. If neither panel
    // fits here, a following pair may share a single caption.
    if (block.role === "figure") {
      let end = index;
      if (blocks[index+1]?.role === "figure" && blocks[index+1].src) {
        column.append(elements[0]);
        if (fits()) return true;
        end++;
      }
      const caption = blocks[end+1];
      if (caption?.role === "caption" && !/^tab(?:le\b|\.)/i.test(caption.text)) {
        for (let i=index+1; i<=end; i++) elements.push(imageField(blocks,i));
        elements.push(textField(caption,end+1));
        last = end+1;
      }
    }
    column.append(...elements);
    let needed = elements.at(-1).getBoundingClientRect().bottom - elements[0].getBoundingClientRect().top;
    // An unusually long caption or series of panels can exceed a full
    // column. Let the normal block paginator handle it in smaller parts.
    if (elements.length > 1 && needed > area.getBoundingClientRect().height) {
      elements.forEach(el=>el.remove());
      if (first !== index) return false;
      elements.length = 1;
      last = index;
      column.append(elements[0]);
      needed = elements[0].getBoundingClientRect().height;
    }
    if (!fits()) {
      elements.forEach(el=>el.remove());
      // Keep the opening illustration of a section with its heading. Filling
      // this gap with later prose changes the reading order on small resizes.
      const heading = column.lastElementChild?.matches(".heading,.subheading") ? column.lastElementChild : null;
      if (heading && needed+heading.getBoundingClientRect().height <= area.getBoundingClientRect().height) {
        needed += heading.getBoundingClientRect().height;
        elements.unshift(heading);
        heading.remove();
      } else if (block.role === "figure" || block.role === "tableImage") fillBeforeFloat(last+1);
      advance();
      if (head.childElementCount && remaining() < needed) nextPage();
      column.append(...elements);
    }
    for (let i=first+1; i<=last; i++) placed.set(i,blocks[i].text?.length || 0);
    return true;
  }
  function appendRows(body, rows, index) {
    return rows.map(cells => {
      const tr = body.insertRow();
      for (const {row,col,text,rowSpan,colSpan,continuation,inlineMath} of cells) {
        if (continuation) continue;
        const td = fields(tr.insertCell(), text, index);
        td.dataset.cell = row + "-" + col;
        if (blocks[index].boldCells?.[row]?.[col]) td.style.fontWeight = "bold";
        if (text && (inlineMath || blocks[index].marks || blocks[index].cellPictures && /[\ue000-\uf8ff]/.test(text)))
          setText(td,text,{inlineMath,inlinePictures:blocks[index].cellPictures,marks:blocks[index].marks});
        td.rowSpan = rowSpan;
        td.colSpan = colSpan;
      }
      return tr;
    });
  }
  function table(block, index) {
    let body;
    const dense = block.cells.some(row=>row.length >= 7);
    const startTable = () => {
      const table = create("table", dense ? "data dense" : "data");
      if (block.userTable) table.classList.add("userTable");
        if (block.columnWeights) {
          table.classList.add("measured");
          table.style.fontSize = tableFontPt(block)+"pt";
          const cols = table.appendChild(document.createElement("colgroup"));
          for (const width of tableWidths(block,10000))
            cols.appendChild(document.createElement("col")).style.width = width/100+"%";
        }
      body = table.createTBody();
      column.append(table);
    };
    startTable();
    const groups = [...rowGroups(tableGrid(block))];
    // Move the column headings with the first data row, and never split a merge.
    if (groups.length > 1 && groups[0].length === 1) groups[0].push(...groups.splice(1,1)[0]);
    for (const group of groups) {
      const rows = appendRows(body,group,index);
      // MathML is indivisible. In very narrow grid columns fall back to
      // wrapping the literal source rather than clipping a digit at the edge.
      if (block.inlineMath?.length) for (const tr of rows) {
        for (const host of tr.querySelectorAll(".inlineFormula")) {
          const td = host.parentElement;
          const math = host.shadowRoot.querySelector("math");
          const available = td.clientWidth - 2*parseFloat(getComputedStyle(td).paddingLeft);
          const zoom = td.getBoundingClientRect().width / Math.max(1,td.offsetWidth);
          const scale = available * zoom / Math.max(1,math.getBoundingClientRect().width);
          if (scale < .8) host.replaceWith(host.textContent);
          else {
            if (scale < 1) host.style.fontSize = (scale-.03) + "em";
            // Font hinting and MathML operator spacing are nonlinear at
            // small sizes. Measure the glyphs again in the actual cell.
            if (math.getBoundingClientRect().width > available*zoom + .1 ||
                td.scrollWidth > td.clientWidth)
              host.replaceWith(host.textContent);
          }
        }
      }
      if (!fits() && (body.rows.length > rows.length || column.childElementCount > 1 || head.childElementCount)) {
        rows.forEach(tr => tr.remove());
        let caption;
        if (!body.rows.length) {
          body.parentElement.remove();
          if (column.lastElementChild?.classList.contains("caption") && /^tab/i.test(column.lastElementChild.textContent)) {
            caption = column.lastElementChild;
            caption.remove();
          }
          fillBeforeFloat(index+1);
        }
        advance();
        if (caption) column.append(caption);
        startTable();
        body.append(...rows);
        // The first sheet can have a shorter second column below the
        // author area. Measure the actual caption and rows in that column.
        if (!fits() && head.childElementCount) {
          nextPage();
          if (caption) column.append(caption);
          column.append(body.parentElement);
        }
      }
      if (!fits()) {
        // Keep tall rows fully visible. Block export if even the minimum
        // readable type would exceed a page, instead of cropping the text.
        for (let size = 7.5; !fits() && size >= 6; size -= .5)
          rows.forEach(tr => { tr.style.fontSize = size + "pt"; });
        if (!fits()) throw Error("A table row is taller than a page. Split the row in the source file and try again.");
      }
    }
  }

  blocks.forEach((block,index) => {
    const { role, text } = block;
    let start = placed.get(index) || 0;
    if (placed.has(index) && start === (text?.length || 0)) return;
    if (front.has(role) && count === 1 && !column.childElementCount && columns.childElementCount === 1) {
      let el;
      if (role === "byline") {
        el = create("table",role);
        appendRows(el,tableGrid(block),index);
      } else if (role === "emblem") {
        el = create("img",role);
        el.src = block.src;
        el.alt = "Publisher mark";
        el.draggable = false;
      } else {
        el = textField(block,index);
      }
      head.append(el);
      if (columns.offsetHeight > 110) return;
      el.remove();
    }
    if (block.cells?.length) {
      table(block, index);
      return;
    }
    const next = blocks[index+1];
    if (role === "caption" && next?.role === "tableImage" && next.src && placeImage(index,index+1)) return;
    if (block.src) return placeImage(index,index);
    const math = role === "equation" && typeset(block);
    if (math) {
      const wrap = create("div","equation typeset");
      wrap.append(math, fields(create("div","mathInput"), text, index));
      column.append(wrap);
      const expr = math.firstElementChild;
      const max = math.clientWidth - math.lastElementChild.offsetWidth - 12;
      if (fitExpression(expr,max) && wrap.offsetHeight < 790) {
        if (!fits() && (column.childElementCount > 1 || head.childElementCount)) {
          const needed = wrap.offsetHeight;
          wrap.remove();
          advance();
          if (column.clientHeight < needed) nextPage();
          column.append(wrap);
        }
        return;
      }
      // An oversized formula remains editable and wraps without clipping.
      wrap.remove();
    }
    do {
      const tail = text.slice(start);
      const el = textField(block,index,start);
      column.append(el);
      const canMove = column.childElementCount > 1 || head.childElementCount;
      if (canMove && (role === "heading" || role === "subheading") && remaining() < 32) {
        el.remove();
        advance();
        continue;
      }
      if (fits()) break;
      // Keep short citations intact. Long bibliography blocks may occupy
      // most of a column, so let them continue like ordinary body text.
      const shortReference = role === "reference" && el.offsetHeight <= 72;
      const split = fittingLength(el, tail, fits, block);
      if (canMove && (split < 80 || shortReference || ["heading","subheading","equation","caption"].includes(role))) {
        el.remove();
      } else if (split > 0) {
        setText(el,tail.slice(0, split),block);
        el.classList.add("more");
        start += split;
      } else {
        throw Error("A section is too large to fit on the page. Try shortening it first.");
      }
      advance();
    } while (start < text.length || !text.length);
  });
  const shortPaper = count === 1 && columns.childElementCount === 1;
  if (shortPaper && column.firstElementChild?.matches(".abstract")) {
    // Use actual typeset height, including images and tables. The short
    // paper option is safe only when everything fit a single column first.
    const intro = [];
    for (const el of column.children) {
      if (!el.matches(".abstract,.keywords")) break;
      intro.push(el);
    }
    if (intro.length < column.childElementCount) {
      head.append(...intro);
      if (!fits()) column.prepend(...intro);
    }
  }
  if (count > 1 || shortPaper) balanceLastPage(columns,blocks);
  return count;
}
