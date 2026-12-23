import { createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { Switch } from "@astryxdesign/core/Switch";
import { Button } from "@astryxdesign/core/Button";
import { dotLoader } from "./dot-loader.js";
import "@astryxdesign/core/astryx.css";
import "./paper.css";
import "./tools.css";
import "./onboarding.css";
import { formatted, downloaded, printing, dismissPrompts } from "./onboarding.js";
import { readManuscript } from "./import.js";
import { annotate } from "./ai.js";
import { samplePaper, drawExample } from "./sample.js";
import { openPaper, closePaper, getPaper, hasEdits } from "./editor.js";
import { makeDocx, makeLatex } from "./export.js";
import { recover, saveDraft, discard } from "./draft.js";

const $ = id => document.getElementById(id);
const icons = {
  image:"M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 16l5-5 5 5 3-3 5 5M16 8.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0",
  table:"M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 9h18M3 14.5h18M9 9v11M15 9v11",
  equation:"M18 7V4H6l8 8-8 8h12v-3",
  minus:"M5 12h14", plus:"M5 12h14M12 5v14", more:"M5 12h.3M12 12h.3M19 12h.3",
  trash:"M3 6h18M9 6V3h6v3m-10 0 1 14q0 1 1 1h10q1 0 1-1l1-14m-9 4v7m4-7v7",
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
let assisted = false;
function enableOnlineChecks() {
  assisted = true;
  $("privacyText").parentNode.hidden = false;
  $("privacyText").textContent = "You approve any excerpts shared online.";
  $("aiInfo").querySelector("p").textContent = "AI checks possible headings, equations and tables. You can share selected excerpts with an online AI service or keep them in your browser. If the service is unavailable, Lipi continues in your browser.";
}
function askToShare(lines,regions,blocks) {
  const dialog = $("sharing");
  $("includeCrops").checked = false;
  $("imageChoice").hidden = true;
  $("candidates").replaceChildren(...lines.map(text => {
    const item = document.createElement("li");
    item.textContent = text;
    return item;
  }));
  for (const {kind,text,index} of regions) {
    const item = document.createElement("li");
    const label = document.createElement("strong");
    label.textContent = kind === "table" ? "Table" : "Equation";
    item.append(label,document.createElement("br"),text);
    const src = blocks[index].src;
    if (src?.length < 500000 && src.startsWith("data:image/png;")) {
      const img = document.createElement("img");
      img.src = src;
      img.alt = "Optional " + kind + " excerpt";
      item.append(img);
      $("imageChoice").hidden = false;
    }
    $("candidates").append(item);
  }
  return new Promise(resolve => {
    dialog.returnValue = "private";
    dialog.onclose = () => {
      $("candidates").replaceChildren();
      resolve(dialog.returnValue === "share" && ($("includeCrops").checked ? "images" : "text"));
    };
    dialog.showModal();
  });
}
function AssistantSwitch() {
  const [on,set] = useState(useAI);
  return createElement(Switch, {
    label:"AI formatting", size:"sm", value:on, labelPosition:"end",
    onChange: value => { useAI = value; set(value); }
  });
}
createRoot($("aiToggle")).render(createElement(AssistantSwitch));
if (import.meta.env.LIPI_HOSTED) {
  // The local heading worker is available to everyone. Only offer excerpt
  // sharing after the server confirms that this session has access.
  fetch("/api/status", {cache:"no-store",credentials:"same-origin",redirect:"error",signal:AbortSignal.timeout(5000)})
    .then(response=>response.ok ? response.json() : null)
    .then(status=>{ if (status?.ai === true) enableOnlineChecks(); })
    .catch(()=>{ /* Continue in the browser. */ });
} else if (import.meta.env.VITE_LIPI_AI_MODE === "api" ||
    location.hostname === "127.0.0.1" && document.querySelector('meta[name="lipi-assisted"][content="enabled"]')) {
  enableOnlineChecks();
}
for (const [id,label] of Object.entries({tableSubmit:"Insert table",mathSubmit:"Apply equation",feedbackSubmit:"Send feedback"})) {
  const slot = $(id);
  createRoot(slot).render(createElement(Button, {
    variant:"primary", size:"md", label,
    type:"button", onClick:() => slot.closest("form").requestSubmit()
  }));
}
const loading = dotLoader($("dotLoader")), saving = dotLoader($("exportLoader"));
const example = samplePaper();
drawExample(example);

const closeMenus = [];
for (const id of ["tools","download"]) {
  const trigger = $(id), menu = $(trigger.getAttribute("aria-controls"));
  const show = open => {
    trigger.setAttribute("aria-expanded",String(open));
    menu.hidden = !open;
  };
  closeMenus.push(() => show(false));
  trigger.onclick = () => show(menu.hidden);
  trigger.onkeydown = e => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      show(true);
      menu.querySelector("button")?.focus();
    }
  };
  const outside = e => {
    if (!menu.hidden && !trigger.parentNode.contains(e.target)) show(false);
  };
  for (const type of ["pointerdown","click","focusin"]) document.addEventListener(type,outside,true);
  menu.addEventListener("click",e => {
    if (e.target.closest("button")) { show(false); trigger.focus(); }
  },true);
  document.addEventListener("keydown",e => {
    if (e.key === "Escape" && !menu.hidden) {
      e.preventDefault();
      show(false);
      trigger.focus();
    }
  },true);
}
function about(ai) {
  $("guide").hidden = ai;
  $("aboutTitle").textContent = ai ? "How AI works" : "How it works";
  $("about").showModal();
  if (!ai) import("@lucasmarkes/hairline").then(({loupe}) => {
    if ($("about").open && !$("guide").hidden && !illustration)
      illustration = loupe($("loupe"),{theme:"light",play:!matchMedia("(prefers-reduced-motion: reduce)").matches});
  }).catch(() => {});
}
$("about").onclose = () => { illustration?.destroy(); illustration = null; };
$("help").onclick = () => about(false);
$("aiHelp").onclick = () => about(true);
function screen(id) {
  closeMenus.forEach(close => close());
  if (id !== "busy") loading.stop();
  for (const page of ["home","busy","workspace"]) $(page).hidden = id !== page;
  $("mast").hidden = id === "workspace";
  window.scrollTo(0,0);
}

let filename, controller, illustration, active = false, restoredEdits = false, sample = false;
function autosave() {
  const dirty = hasEdits() || restoredEdits;
  if (!active || (sample && !dirty)) return;
  saveDraft({filename,blocks:getPaper(),dirty,sample}, saved => {
    $("pages").dataset.saved = String(saved === true);
    $("saveState").textContent = saved === null ? "Saving…" : saved ? "Saved in this tab" : "Autosave unavailable. Download a copy.";
  });
}
$("pages").addEventListener("lipi-change",autosave);
function edit(blocks,name,options = {}) {
  active = false;
  restoredEdits = !!options.dirty;
  sample = !!options.sample;
  $("saveState").textContent = "";
  $("editHint").textContent = "Click text to edit or a picture to resize";
  $("pages").dataset.saved = "false";
  $("exportError").hidden = true;
  filename = name.replace(/\.(pdf|docx)$/i,"").replace(/[<>:"/\\|?*\x00-\x1F]/g,"_").slice(0,120) || "Paper";
  $("filename").textContent = filename;
  $("filename").title = filename;
  screen("workspace");
  openPaper(blocks);
  active = true;
  autosave();
  document.title = filename + " · Lipi";
}
$("sample").onclick = $("mobileSample").onclick = () => edit(example,"Sample paper",{sample:true});
function home(message) {
  dismissPrompts();
  active = false;
  discard();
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
  if (hasEdits() || restoredEdits) { $("leave").returnValue = ""; $("leave").showModal(); }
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
    loading.play(percent < 60 ? "reading" : percent < 96 ? "thinking" : "writing");
  }
  screen("busy");
  $("cancel").focus();
  $("progressFile").textContent = file.name;
  progress(1,"Opening your paper");
  try {
    await tick();
    const rows = await readManuscript(file,(n,t) => progress(n * .59,t));
    if (signal.aborted) return;
    const result = useAI ? await annotate(rows,n => progress(60 + n*.32,
      n >= 5 && n <= 50 ? "Loading AI support files" : "Checking paper structure"),
      signal,assisted ? askToShare : undefined) : {blocks:rows};
    if (signal.aborted) return;
    progress(96,"Laying out A4 pages");
    await tick();
    if (signal.aborted) return;
    edit(result.blocks,file.name);
    controller = null;
    formatted();
  } catch (e) {
    if (!signal.aborted) home(e.message || "Could not open this file. Try another draft.");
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
  let ready = false;
  try {
    $("exportError").hidden = true;
    $("download").disabled = $("back").disabled = true;
    $("exportLoader").hidden = false;
    saving.play("thinking");
    $("editHint").textContent = "Preparing download…";
    const blob = await generate(getPaper(),{wideAbstract:!!$("pages").querySelector(".front .abstract")});
    if (!blob?.size) throw Error("The export was empty.");
    const link = document.createElement("a");
    link.download = filename + " - IEEE." + extension;
    link.href = URL.createObjectURL(blob);
    link.hidden = true;
    document.body.append(link);
    try {
      let click;
      link.addEventListener("click",event => { click = event; },{once:true});
      link.click();
      if (!click || click.defaultPrevented) throw Error("Check browser download permissions and try again.");
    }
    finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href),60000);
    }
    $("editHint").textContent = "Download ready";
    ready = true;
  } catch (e) {
    $("editHint").textContent = "Download failed";
    $("exportError").hidden = false;
    $("exportError").textContent = "Could not create the " + extension.toUpperCase() + " file. " +
      (e?.message || "Try again or choose another format.");
  } finally {
    $("download").disabled = $("back").disabled = false;
    $("exportLoader").hidden = true;
    saving.stop();
    $("download").focus();
  }
  if (ready) downloaded();
}
$("word").onclick = () => download(makeDocx,"docx");
$("tex").onclick = () => download(makeLatex,"zip");
$("pdf").onclick = printing;

recover().then(draft => {
  if (!draft || controller || active) return;
  try {
    edit(draft.blocks,draft.filename,draft);
    $("editHint").textContent = "Draft restored";
  } catch { home("This draft could not be restored. Reopen the original file."); }
});
