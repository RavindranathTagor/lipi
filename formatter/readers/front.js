// A publisher's running title is sometimes stored in the body of a DOCX.
// Keep its credit and small artwork, but never let them open column one.
const imprint = /\b(?:journal|conference|proceedings|permission|attribution|copyright|preprint|issn|doi|arxiv|published|grants?)\b|©/i;
const byline = /@[\w.-]+|\b(?:university|college|institute|school|department|laborator(?:y|ies)|faculty|research)\b/i;

function people(cells) {
  if (!cells || cells.length < 2 || cells.length > 5) return false;
  const width = cells[0].length;
  return width >= 2 && width <= 6 &&
    cells.every(r => r.length === width && r.every(s => s.length <= 100)) &&
    cells[0].every(s => /\p{L}/u.test(s) && !/@|\b(?:metric|method|model|table)\b/i.test(s)) &&
    cells[0].every((_,i) => cells.slice(1).some(row => byline.test(row[i])));
}

export function arrangeFront(blocks) {
  const title = blocks.findIndex(b => b.role === "title");
  if (title < 0 || title > 15) return blocks;
  const pre = blocks.slice(0,title);
  const publisher = pre.some(b => imprint.test(b.text)) &&
    pre.every(b => b.role === "paragraph" || b.role === "figure" && b.width <= 640 && b.height <= 480);
  const head = [blocks[title]];
  let i = title + 1;
  for (; i < blocks.length; i++) {
    const b = blocks[i];
    if (["author","affiliation"].includes(b.role)) head.push(b);
    else if (b.role === "table" && people(b.cells)) head.push({...b,role:"byline"});
    else break;
  }
  const notes = publisher ? pre.map(b => ({...b,role:b.src ? "emblem" : "source"})) : pre;
  return [...head,...notes,...blocks.slice(i)];
}
