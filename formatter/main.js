import { createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { Switch } from "@astryxdesign/core/Switch";
import "@astryxdesign/core/astryx.css";
import "./paper.css";
import { readManuscript } from "./import.js";
import { annotate } from "./ai.js";
import { samplePaper, drawExample } from "./sample.js";
import { openPaper, closePaper, getPaper, hasEdits } from "./editor.js";
import { makeDocx, makeLatex } from "./export.js";

const $ = id => document.getElementById(id);
const icons = {
  down:"M6 9l6 6 6-6", arrow:"M4 12h16m-6-6 6 6-6 6",
  back:"M20 12H4m6-6-6 6 6 6", check:"m4 12 5 5L20 6",
  help:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9.3 9a2.8 2.8 0 1 1 4 2.6Q12 12 12 14m0 3h.01",
  info:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v5m0-9h.01",
  upload:"M12 16V3m-5 5 5-5 5 5M4 14v5q0 2 2 2h12q2 0 2-2v-5",
  download:"M12 3v13m-5-5 5 5 5-5M4 14v5q0 2 2 2h12q2 0 2-2v-5",
  lock:"M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 14v3",
  outline:"M4 4h16q1 0 1 1v14q0 1-1 1H4q-1 0-1-1V5q0-1 1-1ZM9 4v16",
  undo:"M4 11h10a6 6 0 0 1 6 6v1M9 6l-5 5 5 5",
  redo:"M20 11H10a6 6 0 0 0-6 6v1M15 6l5 5-5 5", close:"M6 6l12 12M6 18 18 6"
};
for (const icon of document.querySelectorAll("[data-icon]")) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox","0 0 24 24");
  svg.setAttribute("aria-hidden","true");
  const path = document.createElementNS(svg.namespaceURI,"path");
  path.setAttribute("d",icons[icon.dataset.icon]);
  svg.append(path); icon.append(svg);
}

let useAI = true;
function AssistantSwitch() {
  const [on,set] = useState(useAI);
  return createElement(Switch, {
    label:"AI formatting", size:"sm", value:on, labelPosition:"end",
    onChange: value => { useAI = value; set(value); }
  });
}
createRoot($("aiToggle")).render(createElement(AssistantSwitch));
const example = samplePaper();
drawExample(example);

for (const id of ["tools","download"]) {
  const trigger = $(id), menu = $(trigger.getAttribute("aria-controls"));
  const show = open => {
    trigger.setAttribute("aria-expanded",String(open));
    menu.hidden = !open;
  };
  trigger.onclick = () => show(menu.hidden);
  document.addEventListener("click",e => { if (!trigger.contains(e.target)) show(false); });
  document.addEventListener("focusin",e => { if (!trigger.parentNode.contains(e.target)) show(false); });
  document.addEventListener("keydown",e => {
    if (e.key === "Escape" && !menu.hidden) { show(false); trigger.focus(); }
  });
}
function about(ai) {
  $("guide").hidden = ai;
  $("aboutTitle").textContent = ai ? "How AI works" : "How it works";
  $("about").showModal();
}
$("help").onclick = () => about(false);
$("aiHelp").onclick = () => about(true);
function screen(id) {
  for (const page of ["home","busy","workspace"]) $(page).hidden = id !== page;
  $("mast").hidden = id === "workspace";
  window.scrollTo(0,0);
}

let filename, controller, illustration;
function edit(blocks,name) {
  filename = name.replace(/\.(pdf|docx)$/i,"").replace(/[<>:"/\\|?*\x00-\x1F]/g,"_").slice(0,120) || "Paper";
  $("filename").textContent = filename;
  $("filename").title = filename;
  screen("workspace");
  openPaper(blocks);
  document.title = filename + " · Lipi";
}
$("sample").onclick = $("mobileSample").onclick = () => edit(example,"Sample paper");
function home(message) {
  controller?.abort();
  controller = null;
  closePaper();
  document.title = "Lipi · IEEE paper formatter";
  $("error").hidden = !message;
  $("error").textContent = message || "";
  screen("home");
  $("choose").focus({preventScroll:true});
}
$("back").onclick = () => {
  if (hasEdits()) { $("leave").returnValue = ""; $("leave").showModal(); }
  else home();
};
$("leave").onclose = () => { if ($("leave").returnValue === "leave") home(); };
$("cancel").onclick = () => home();
const tick = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
async function format(file) {
  if (!file || controller) return;
  controller = new AbortController();
  const {signal} = controller;
  let percent = 0;
  function progress(n,title) {
    if (signal.aborted) return;
    percent = Math.max(percent,Math.round(n));
    $("bar").value = percent;
    $("percent").textContent = percent + "%";
    $("progressTitle").textContent = title;
  }
  screen("busy");
  $("cancel").focus();
  $("progressFile").textContent = file.name;
  progress(1,"Opening your paper");
  import("@lucasmarkes/hairline").then(({loupe}) => {
    if (!signal.aborted && !$("busy").hidden && !illustration)
      illustration = loupe($("loupe"),{theme:"light",play:!matchMedia("(prefers-reduced-motion: reduce)").matches});
  }).catch(() => {});
  try {
    await tick();
    const rows = await readManuscript(file,(n,t) => progress(n * .59,t));
    if (signal.aborted) return;
    const result = useAI ? await annotate(rows,n => progress(60 + n*.32,"Organizing sections with AI"),signal) : {blocks:rows};
    if (signal.aborted) return;
    progress(96,"Laying out A4 pages");
    await tick();
    if (signal.aborted) return;
    edit(result.blocks,file.name);
    controller = null;
  } catch (e) {
    if (!signal.aborted) home(e.message || "Could not open this file. Try another draft.");
  } finally {
    if ($("busy").hidden) { illustration?.destroy(); illustration = null; }
  }
}
$("choose").onclick = () => $("file").click();
$("drop").onclick = e => { if (!e.target.closest("input,button")) $("choose").click(); };
$("file").onchange = e => { format(e.target.files[0]); e.target.value = ""; };
window.addEventListener("dragover",e => {
  e.preventDefault();
  if (!$("home").hidden) $("drop").classList.add("drag");
});
window.addEventListener("dragleave",e => { if (!e.relatedTarget) $("drop").classList.remove("drag"); });
window.addEventListener("drop",e => {
  e.preventDefault();
  $("drop").classList.remove("drag");
  if (!$("home").hidden) format(e.dataTransfer.files[0]);
});
async function download(generate,extension) {
  const data = getPaper();
  const name = filename;
  $("download").disabled = true;
  $("editHint").textContent = "Preparing download…";
  try {
    const blob = await generate(data);
    const link = document.createElement("a");
    link.download = name + " - IEEE." + extension;
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),60000);
    $("editHint").textContent = "Download ready";
  } catch (e) {
    $("editHint").textContent = e.message || "Could not export this paper.";
  } finally { $("download").disabled = false; }
}
$("word").onclick = () => download(makeDocx,"docx");
$("tex").onclick = () => download(makeLatex,"zip");
$("pdf").onclick = () => window.print();
