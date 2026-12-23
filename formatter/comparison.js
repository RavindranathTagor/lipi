import { paginate } from "./layout.js";

const $ = id => document.getElementById(id);
const paper = id => $(id).querySelector(".sheet");

// Render the same blocks as the editor. The single-column side keeps the
// words and data but omits the formatting labels introduced on export.
function manuscript(blocks) {
  const draft = document.createElement("article");
  draft.className = "rawDraft";
  for (const {role,text,src,cells,width,height} of blocks) {
    const node = document.createElement(src ? "img" : "div");
    node.className = role;
    if (src) {
      // Reserve the plot's final aspect ratio before image decoding.
      node.style.aspectRatio = width + " / " + height;
      node.src = src;
      node.alt = "";
    }
    else if (cells) node.textContent = cells.map(row => row.join("     ")).join("\n");
    else node.textContent = text.replace(/^(?:[IVX]+\. |[AB]\. |\[\d+\] )/,"")
      .replace(/^(Abstract|Keywords)—/,"$1: ").replace(/\s+\(\d+\)$/,"");
    draft.append(node);
  }
  return draft;
}

function render(blocks) {
  // Keep the print dimensions independent of responsive scaling and motion.
  const bench = document.createElement("div");
  bench.className = "proofMeasure";
  bench.setAttribute("aria-hidden","true");
  bench.inert = true;
  document.body.append(bench);
  try {
    paginate(bench,blocks);
    paper("example").replaceChildren(bench.firstElementChild);
    const draft = manuscript(blocks);
    bench.replaceChildren(draft);
    // Account for platform font metrics without cropping any references.
    for (let size = 14.5; size >= 8; size -= .25) {
      draft.style.fontSize = size + "px";
      if (draft.lastElementChild.getBoundingClientRect().bottom <= draft.getBoundingClientRect().bottom - 44) break;
    }
    paper("original").replaceChildren(draft);
  } finally { bench.remove(); }
}

export function drawExample(blocks) {
  const stage = document.querySelector(".desk"), dialog = $("proofDialog");
  const pause = $("pauseDemo"), motion = matchMedia("(prefers-reduced-motion: reduce)");
  const detail = $("detail");
  const resize = new ResizeObserver(entries => {
    for (const {target,contentRect} of entries) {
      if (contentRect.width) target.style.setProperty("--page-scale",String(contentRect.width / (210 * 96 / 25.4)));
    }
  });
  resize.observe($("original"));
  resize.observe($("example"));
  resize.observe(detail);
  let timer, paused = false, selected = "original";
  const labels = document.querySelectorAll(".stage");
  function select(name) {
    selected = name;
    stage.dataset.focus = selected;
    stage.dataset.playing = String(!paused && !motion.matches);
    labels.forEach(label=>label.setAttribute("aria-pressed",String(label.dataset.view === selected)));
    clearTimeout(timer);
    if (motion.matches || paused || document.hidden || $("home").hidden || dialog.open) return;
    timer = setTimeout(()=>select(selected === "original" ? "example" : "original"),
      selected === "original" ? 3600 : 8400);
  }
  function playback(stop) {
    paused = stop;
    const name = paused ? "Play example" : "Pause example";
    pause.querySelector('[data-icon="pause"]').hidden = paused;
    pause.querySelector('[data-icon="play"]').hidden = !paused;
    pause.title = name;
    pause.setAttribute("aria-label",name);
    select(selected);
  }
  function inspect(id) {
    detail.replaceChildren(paper(id).firstElementChild.cloneNode(true));
    dialog.querySelectorAll("[data-view]").forEach(button =>
      button.setAttribute("aria-pressed",String(button.dataset.view === id)));
    if (!dialog.open) dialog.showModal();
    $("proofScroll").scrollTop = 0;
    select(id);
  }
  render(blocks);
  pause.onclick = () => playback(!paused);
  for (const button of labels) button.onclick = () => { playback(true); select(button.dataset.view); };
  for (const button of stage.querySelectorAll(".inspect")) button.onclick = () => inspect(button.dataset.proof);
  for (const button of dialog.querySelectorAll("[data-view]")) button.onclick = () => inspect(button.dataset.view);
  dialog.onclose = () => { detail.replaceChildren(); select(selected); };
  const resume = () => select(motion.matches ? "example" : selected);
  motion.addEventListener("change",resume);
  document.addEventListener("visibilitychange",resume);
  new MutationObserver(resume).observe($("home"),{attributes:true,attributeFilter:["hidden"]});
  resume();
}
