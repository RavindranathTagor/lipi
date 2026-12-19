import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { makeDocx, makeLatex } from "../formatter/export.js";
import { imageWidthMm, maxWidthMm } from "../formatter/image-size.js";

const landscape = {
  role: "figure", text: "", width: 2, height: 1,
  src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAAAAADRSSBWAAAAC0lEQVR4nGNgYAAAAAMAAbitOmMAAAAASUVORK5CYII=",
};
const portrait = {
  role: "figure", text: "", width: 1, height: 4,
  src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAECAAAAABqswrmAAAAC0lEQVR4nGNggAAAAAgAAbdYc5UAAAAASUVORK5CYII=",
};

async function downloads(blocks) {
  const doc = await JSZip.loadAsync(await (await makeDocx(blocks)).arrayBuffer());
  const xml = await doc.file("word/document.xml").async("string");
  const latex = await JSZip.loadAsync(await (await makeLatex(blocks)).arrayBuffer());
  const tex = await latex.file("main.tex").async("string");
  const extents = [...xml.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g)]
    .map(([,cx,cy]) => [Number(cx), Number(cy)]);
  return { extents, tex };
}

test("manual image widths override imported point sizes and fit an IEEE column", () => {
  assert.equal(maxWidthMm(landscape), 85.8);
  assert.equal(maxWidthMm(portrait), 38);
  assert.equal(imageWidthMm({ ...portrait, widthMm: 55 }), 38);
  assert.equal(imageWidthMm({ ...landscape, ptWidth: 72, widthMm: 67 }), 67);
  for (const widthMm of [undefined, NaN, Infinity, 0, -1, "30"]) {
    assert.equal(imageWidthMm({ ...landscape, ptWidth: 72, widthMm }), 25.4);
  }
});

test("both downloads respect fractional widths, proportions and both page bounds", async () => {
  const blocks = [
    { ...landscape, widthMm: 41.25, ptWidth: 32 },
    { ...landscape, role: "equationImage", widthMm: 54.1 },
    { ...portrait, role: "tableImage", widthMm: 85.8 },
    { ...landscape, widthMm: 120 },
  ];
  const sizes = [[41.25, 20.625], [54.1, 27.05], [38, 152], [85.8, 42.9]];
  const { extents, tex } = await downloads(blocks);
  // Word stores 36,000 English Metric Units per millimetre.
  assert.deepEqual(extents, sizes.map(pair => pair.map(mm => Math.round(mm * 36000))));
  const commands = [...tex.matchAll(/\\includegraphics\[width=([\d.]+)mm,height=152mm,keepaspectratio\]/g)];
  assert.deepEqual(commands.map(([,width]) => Number(width)), sizes.map(([width]) => width));
});

test("automatic downloads retain the old dimensions and reject invalid width metadata", async () => {
  const { extents, tex } = await downloads([
    { ...landscape, widthMm: "30mm]\\input{foreign}" },
    { ...portrait, role: "tableImage" },
    { ...landscape, ptWidth: 72 },
  ]);
  assert.deepEqual(extents, [[322,161],[86,344],[96,48]].map(pair => pair.map(px => px * 9525)));
  assert.ok(tex.includes("width=\\linewidth,height=.38\\textheight,keepaspectratio"));
  assert.ok(tex.includes("width=\\linewidth,height=.6\\textheight,keepaspectratio"));
  assert.ok(tex.includes("width=72.00pt,height=.38\\textheight,keepaspectratio"));
  assert.ok(!tex.includes("foreign"));
});
