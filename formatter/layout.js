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

function fittingLength(el, text, fits) {
  let lo = 0, hi = text.length;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    el.textContent = text.slice(0, mid);
    if (fits()) lo = mid;
    else hi = mid;
  }
  const gap = text.slice(0, lo).search(/\s\S*$/);
  if (gap >= lo * .7) lo = gap + 1;
  if (/[\uD800-\uDBFF]/.test(text.charAt(lo-1))) lo--;
  return lo;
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
  function table(block, index) {
    let body;
    const startTable = () => {
      const table = create("table", "data");
      body = table.createTBody();
      column.append(table);
    };
    startTable();
    block.cells.forEach((cells, row) => {
      const tr = body.insertRow();
      cells.forEach((text, col) => {
        const td = fields(tr.insertCell(), text, index);
        td.dataset.cell = row + "-" + col;
      });
      if (!fits() && (body.rows.length > 1 || column.childElementCount > 1 || head.childElementCount)) {
        const needed = tr.offsetHeight;
        tr.remove();
        if (!body.rows.length) body.parentElement.remove();
        advance();
        if (column.clientHeight < needed && head.childElementCount) nextPage();
        startTable();
        body.append(tr);
      }
      if (!fits()) {
        // Keep tall rows fully visible. Block export if even the minimum
        // readable type would exceed a page, instead of cropping the text.
        for (let size = 7.5; !fits() && size >= 6; size -= .5)
          tr.style.fontSize = size + "pt";
        if (!fits()) throw Error("A table row is taller than a page. Split the row in the source file and try again.");
      }
    });
  }

  blocks.forEach((block,index) => {
    const { role, text } = block;
    if (front.has(role) && count === 1 && !column.childElementCount && columns.childElementCount === 1) {
      let el;
      if (role === "byline") {
        el = create("table",role);
        for (const [r,values] of block.cells.entries()) {
          const tr = el.insertRow();
          values.forEach((s,c) => { fields(tr.insertCell(),s,index).dataset.cell = r + "-" + c; });
        }
      } else if (role === "emblem") {
        el = create("img",role);
        el.src = block.src;
        el.alt = "Publisher mark";
        el.draggable = false;
      } else {
        el = fields(create("div", role), text, index);
      }
      head.append(el);
      if (columns.offsetHeight > 110) return;
      el.remove();
    }
    if (block.cells?.length) {
      table(block, index);
      return;
    }
    if (block.src) {
      const wrap = create("div","figure");
      wrap.contentEditable = "false";
      const image = create("img","");
      image.src = block.src;
      image.alt = blocks[index+1]?.role === "caption" ? blocks[index+1].text : "Paper figure";
      image.draggable = false;
      const ratio = (block.width || 1) / (block.height || 1);
      image.style.aspectRatio = String(ratio);
      image.style.width = Math.min(85.8, 152 * ratio) + "mm";
      wrap.append(image);
      column.append(wrap);
      if (remaining() < (blocks[index+1]?.role === "caption" ? 44 : 0) &&
          (column.childElementCount > 1 || head.childElementCount)) {
        const needed = wrap.offsetHeight + (blocks[index+1]?.role === "caption" ? 44 : 0);
        wrap.remove();
        advance();
        if (column.clientHeight < needed) nextPage();
        column.append(wrap);
      }
      return;
    }
    let start = 0;
    do {
      const tail = text.slice(start);
      const el = fields(create(role === "heading" ? "h2" : "div", role + (start ? " continued" : "")), tail, index, start);
      column.append(el);
      const canMove = column.childElementCount > 1 || head.childElementCount;
      const next = blocks[index+1];
      const reserve = next?.src ? 82 + 3.78 * Math.min(152, 85.8 * (next.height || 1) / (next.width || 1)) : 35;
      if (canMove && (role === "heading" || role === "subheading") && remaining() < reserve) {
        el.remove();
        advance();
        continue;
      }
      if (fits()) break;
      const split = fittingLength(el, tail, fits);
      if (canMove && (split < 80 || ["heading","subheading","equation","caption","reference"].includes(role))) {
        el.remove();
      } else if (split > 0) {
        el.textContent = tail.slice(0, split);
        el.classList.add("more");
        start += split;
      } else {
        throw Error("A section is too large to fit on the page. Try shortening it first.");
      }
      advance();
    } while (start < text.length || !text.length);
  });
  return count;
}
