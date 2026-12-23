import {listRecent,openRecent,removeRecent,clearRecent,subscribeRecent} from "./draft.js";
import {icon} from "./icons.js";

const $ = id => document.getElementById(id);
const el = (tag,text,cls) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
const shortDate = new Intl.DateTimeFormat(undefined,{month:"short",day:"numeric"});
const clock = new Intl.DateTimeFormat(undefined,{hour:"numeric",minute:"2-digit"});
function timestamp(value) {
  const date = new Date(value);
  const day = date.toDateString() === new Date().toDateString() ? "Today" : shortDate.format(date);
  const node = el("time",day + ", " + clock.format(date));
  node.dateTime = date.toISOString();
  node.title = date.toLocaleString();
  return node;
}

// History contains manuscript titles, so never interpolate these into HTML.
export function recentLibrary(onOpen) {
  const list = $("recentList"), state = $("historyStatus"), dialog = $("forget");
  let revision = 0, opening = false;
  async function reopen(id) {
    if (opening) return;
    opening = true;
    list.setAttribute("aria-busy","true");
    try {
      const paper = await openRecent(id);
      if (paper) onOpen(paper);
      else {
        await refresh();
        state.textContent = "That paper is no longer saved. Choose the original file to format it again.";
      }
    } catch {
      state.textContent = "Couldn’t open this copy. You can choose the original file again.";
    } finally {
      opening = false;
      list.removeAttribute("aria-busy");
    }
  }
  function confirm(entry) {
    dialog.returnValue = "";
    $("forgetTitle").textContent = entry ? "Remove this paper?" : "Clear recently opened papers?";
    $("forgetNote").textContent = (entry ? "The editable copy of “" + entry.filename + "”" :
      "All editable papers in this list") + " will be deleted from this browser. Your original files and downloads will stay on your device.";
    dialog.onclose = async () => {
      if (dialog.returnValue !== "remove") return;
      try {
        if (entry) await removeRecent(entry.id);
        else await clearRecent();
        await refresh();
        state.textContent = entry ? "Paper removed." : "History cleared.";
        (list.querySelector("button") || $("recent")).focus({preventScroll:true});
      } catch { state.textContent = "Couldn’t remove the saved copy. Try again."; }
    };
    dialog.showModal();
  }
  function item(entry) {
    const name = entry.title || entry.filename;
    const row = el("li"), open = el("button",null,"openPaper");
    open.setAttribute("aria-label","Open "+name);
    open.onclick = () => reopen(entry.id);
    const descriptor = el("span",null,"paperName");
    const type = entry.format || "Paper";
    const file = el("span",null,"sourceType");
    file.title = type;
    file.append(icon(type==="PDF" ? "pdf" : type==="DOCX" ? "word" : "sample"));
    descriptor.append(el("strong",name),el("span",entry.filename + (["PDF","DOCX"].includes(type) ? "."+type.toLowerCase() : "")));
    const pages = entry.pages ? entry.pages + (entry.pages===1 ? " page" : " pages") : "";
    open.append(file,descriptor,el("span",pages,"pageCount"),timestamp(entry.saved));
    const remove = el("button",null,"removePaper");
    remove.title = "Remove from this browser";
    remove.setAttribute("aria-label","Remove "+name);
    remove.append(icon("trash"));
    remove.onclick = () => confirm(entry);
    row.append(open,remove);
    return row;
  }
  async function refresh() {
    const version = ++revision;
    let rows = [], blocked = false;
    try { rows = await listRecent(); } catch { blocked = true; }
    if (version !== revision || $("home").hidden) return;
    const focus = [...list.querySelectorAll("button")].indexOf(document.activeElement);
    list.replaceChildren(...rows.map(item));
    $("recentEmpty").hidden = blocked || !!rows.length;
    $("clearRecent").hidden = $("historyNote").hidden = !rows.length;
    state.textContent = blocked ? "This browser has disabled paper history. Download a copy to keep your work." : "";
    if (focus >= 0) (list.querySelectorAll("button")[focus] || $("recent")).focus({preventScroll:true});
  }
  $("clearRecent").onclick = () => confirm();
  subscribeRecent(() => { if (!$("home").hidden) refresh(); });
  return {refresh};
}
