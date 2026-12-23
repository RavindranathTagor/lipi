import { labelBlocks } from "./export.js";

// Original demonstration, generated locally so the example works offline.
function wave() {
  const canvas = document.createElement("canvas");
  canvas.width = 1000;
  canvas.height = 650;
  const ctx = canvas.getContext("2d");
  ctx.lineJoin = "round";
  for (let i = 0; i <= 36; i++) {
    const z = (i - 18) / 9;
    ctx.beginPath();
    for (let j = 0; j <= 240; j++) {
      const x = (j - 120) / 28;
      const y = Math.cos(5 * x - z) * Math.exp(-0.28 * x ** 2 - z ** 2 * .45);
      ctx.lineTo(52 + j * 3.38 + i * 2.45, 210 + i * 8 - 226 * y);
    }
    ctx.lineWidth = 3.7;
    ctx.strokeStyle = i < 18 ? "#164a50" : "#c8502d";
    ctx.stroke();
  }
  ctx.fillStyle = "#232323"; ctx.font = "30px Times New Roman";
  for (const [x, t] of [[50,"−4"], [265,"−2"], [500,"0"], [722,"2"], [922,"4"]]) ctx.fillText(t, x, 540);
  ctx.fillText("Normalized position", 373, 600);
  return {role:"figure", src:canvas.toDataURL(), width:1000, height:650, text:""};
}

export function samplePaper() {
  function book(authors,title,publication) {
    const start = authors.length + 2;
    return {role:"reference",text:authors + ", " + title + ". " + publication + ".",
      marks:[{start,end:start+title.length,italic:true}]};
  }
  const rows = [
    ["title", "Visualizing the Motion of a Wave Packet"],
    ["author", "Anika Rao and Ellis Hart"],
    ["affiliation", "Department of Applied Physics"],
    ["abstract", "This paper illustrates how the shape of a traveling wave changes with its envelope. We use a short numerical example to distinguish the motion of the carrier from that of the pulse. Successive traces reveal both changes in phase and the local amplitude."],
    ["keywords", "wave packets, visualization, phase velocity"],
    ["heading", "Introduction"],
    ["paragraph", "Waves carry information through space. A single sinusoid is useful for studying a frequency [1], but a localized signal offers a better picture of how a disturbance moves [2]. We represent that signal as a set of oscillations within a smooth envelope."],
    ["paragraph", "Consider a pulse centered at the origin. The displacement is greatest near the center, while the edges approach zero. At each step we record the displacement along the same horizontal axis. The resulting family of curves can be read as a sequence in time."],
    ["heading", "Method"],
    ["paragraph", "We sample the signal on a regular grid and apply a Gaussian envelope. The phase is advanced in equal steps. The sampling interval is held constant, so the visible distance between successive peaks is comparable throughout the plot."],
    ["subheading", "Sampling the carrier"],
    ["paragraph", "For each value of the phase, we evaluate the cosine at every grid point. The choice of a narrow envelope limits the number of peaks visible at either edge of the signal. We retain the same scale for all traces."],
    ["subheading", "Separating the traces"],
    ["paragraph", "A small vertical offset separates neighboring curves. This translation affects only their placement on the page. Color distinguishes the two halves of the sequence in Fig. 1."],
    ["heading", "Observations"],
    wave(),
    ["caption", "Fig. 1. Successive samples of the modulated wave."],
    ["paragraph", "Peak positions move smoothly from one trace to the next. The strongest oscillations lie near the middle of the packet. Away from that region, changes in phase produce only small changes in displacement."],
    ["paragraph", "Comparing the traces at the beginning and end of the sequence shows why amplitude alone does not describe a traveling pulse. Shifting a crest relative to the envelope changes the visible profile even when the width remains fixed."],
    ["heading", "Conclusion"],
    ["paragraph", "A sequence of displaced curves provides a compact view of phase and amplitude. The plot makes the motion of individual crests visible while preserving a common coordinate system for the full signal."],
    ["heading", "Acknowledgment"],
    ["paragraph", "This fictional manuscript demonstrates the editing and export features of Lipi. Its illustration is generated from a mathematical function."],
    ["heading","References"],
    book("A. P. French","Vibrations and Waves","CRC Press, 1971"),
    book("D. Fleisch and L. Kinnaman","A Student’s Guide to Waves","Cambridge University Press, 2015")
  ];
  return labelBlocks(rows.map((r,i) => ({id:"b" + i, ...(Array.isArray(r) ? {role:r[0], text:r[1]} : r)})));
}

export function drawExample(blocks) {
  const sheet = document.getElementById("example");
  const draft = document.getElementById("original");
  const columns = document.createElement("div");
  let bodyShown = false;
  for (const {role, text, src} of blocks) {
    // The two miniature pages use the same excerpt from the editable sample.
    if (role === "heading") bodyShown = false;
    if (role === "subheading" || role === "paragraph" && bodyShown) continue;
    if (text === "Acknowledgment") { bodyShown = true; continue; }
    if (role === "paragraph") bodyShown = true;
    const el = document.createElement(src ? "img" : role === "heading" ? "h2" : "div");
    el.className = role;
    if (src) { el.src = src; el.alt = ""; }
    else el.textContent = text;
    const raw = el.cloneNode(true);
    if (!src) raw.textContent = text.replace(/^([IVX]+\. |\[\d+\] |Abstract—|Keywords—)/,"");
    draft.append(raw);
    if (["title","author","affiliation"].includes(role)) sheet.append(el);
    else columns.append(el);
  }
  columns.className = "miniColumns";
  sheet.append(columns);
}
