import { editDemo } from "./edit-demo.js";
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
  render(blocks);
  const illustrate = editDemo($("film"),blocks);
  const labels = [...stage.querySelectorAll(".stage")];
  const pages = [...stage.querySelectorAll(".proof")];
  const durations = {original:1950,example:2400,write:3860,image:4180,table:3650,equation:3840,references:4180};
  const chapters = labels.map(button=>button.dataset.view);
  // A shared chapter link opens a built-in scene without sending any data.
  const linked = location.hash.slice("#demo-".length);
  const start = location.hash.startsWith("#demo-") && chapters.includes(linked) ? linked : null;
  const cycle = [...chapters,"example"];
  let position = 0;
  let paused = false, inView = true, frame, last, elapsed = 0;
  let selected = motion.matches ? "example" : "original";

  function paint() {
    const ratio = elapsed / durations[selected];
    stage.style.setProperty("--read",ratio);
    illustrate(selected,elapsed,motion.matches);
  }
  function tick(now) {
    if (last === undefined) last = now;
    if (now-last >= 30) {
      elapsed += Math.min(100,now-last);
      last = now;
      if (elapsed >= durations[selected]) {
        select(cycle[(position+1)%cycle.length],(position+1)%cycle.length);
        return;
      }
      paint();
    }
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame);
    last = undefined;
    const running = !paused && !motion.matches && inView && !document.hidden && !$("home").hidden && !dialog.open;
    stage.dataset.playing = String(running);
    pause.querySelector('[data-icon="pause"]').hidden = paused;
    pause.querySelector('[data-icon="play"]').hidden = !paused;
    pause.title = paused ? "Play example" : "Pause example";
    pause.setAttribute("aria-label",pause.title);
    if (running) frame = requestAnimationFrame(tick);
  }
  function select(name,index = chapters.indexOf(name)) {
    position = index;
    selected = name;
    const editing = name !== "original" && name !== "example";
    elapsed = (motion.matches || paused) && editing ? durations[name]-150 : 0;
    stage.dataset.focus = name;
    stage.dataset.editing = String(editing);
    for (const page of pages) page.inert = editing;
    labels.forEach(label=>label.setAttribute("aria-pressed",String(label.dataset.view===selected)));
    paint();
    sync();
  }
  function inspect(id) {
    detail.replaceChildren(paper(id).firstElementChild.cloneNode(true));
    dialog.querySelectorAll("[data-view]").forEach(button =>
      button.setAttribute("aria-pressed",String(button.dataset.view===id)));
    if (!dialog.open) dialog.showModal();
    $("proofScroll").scrollTop = 0;
    select(id);
  }
  pause.onclick = () => { paused = !paused; sync(); };
  for (const button of labels) button.onclick = () => {
    const name = button.dataset.view;
    paused = name === "original" || name === "example";
    select(name);
  };
  for (const button of stage.querySelectorAll(".inspect")) {
    button.onclick = () => inspect(button.dataset.proof);
    button.onfocus = () => {
      if (button.matches(":focus-visible")) { paused = true; select(button.dataset.proof); }
    };
  }
  for (const button of dialog.querySelectorAll("[data-view]")) button.onclick = () => inspect(button.dataset.view);
  dialog.onclose = () => { detail.replaceChildren(); sync(); };
  motion.addEventListener("change",()=>select(motion.matches ? "example" : selected));
  document.addEventListener("visibilitychange",sync);
  new MutationObserver(sync).observe($("home"),{attributes:true,attributeFilter:["hidden"]});
  new IntersectionObserver(([entry])=>{ inView = entry.isIntersecting; sync(); }).observe(stage);
  select(start || selected);
}
