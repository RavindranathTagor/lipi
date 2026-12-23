// Lipi's 24-unit icon grid. The first layer is the ink, the second a
// translucent plane, and the third solid details that survive at 16px.
const sheet = "M7 2.75h7.4L20 8.4v10.35a2.5 2.5 0 0 1-2.5 2.5H7a2.5 2.5 0 0 1-2.5-2.5V5.25A2.5 2.5 0 0 1 7 2.75Z";
const fold = "M14 3v4a1.75 1.75 0 0 0 1.75 1.75h4";
const ring = "M21.25 12A9.25 9.25 0 1 1 2.75 12a9.25 9.25 0 1 1 18.5 0Z";
const frame = "M6 3.75h12A3.25 3.25 0 0 1 21.25 7v10A3.25 3.25 0 0 1 18 20.25H6A3.25 3.25 0 0 1 2.75 17V7A3.25 3.25 0 0 1 6 3.75Z";
const dots = [5,12,19].map(x=>"M"+x+" 10.35a1.65 1.65 0 1 1 0 3.3 1.65 1.65 0 0 1 0-3.3Z").join("");
const paths = {
  pen:["M5 14 16.1 2.9a1.7 1.7 0 0 1 2.4 0l2.6 2.6a1.7 1.7 0 0 1 0 2.4L10 19l-7 2Zm9-9 5 5M5 14l5 5M14 21h7","M14 5l5 5 3-3-5-5Z"],
  deleteRow:["M4 3.5h16v8H4ZM8.5 18h7","M4 3.5h16v8H4Z"],
  deleteCol:["M3.5 4h8v16h-8ZM14.5 12h7","M3.5 4h8v16h-8Z"],
  down:["m6.5 9.25 5.5 5.5 5.5-5.5"],
  check:["m4.75 12.25 4.7 4.75L19.5 6.75"],
  compare:["M3 3.5h7V19H3ZM14 5h7v15.5h-7ZM5.5 8h2m-2 3h2m9-1.5h2m-2 3h2","M14 5h7v15.5h-7Z"],
  verify:[sheet+fold+"M8.2 14.1l2.8 2.8 5.1-5.1",sheet],
  college:["M2 9 12 3l10 6-10 6ZM6 12v5c3.5 3 8.5 3 12 0v-5m3-1.9V17","M2 9 12 3l10 6-10 6Z"],
  clock:["M3.25 9a9.1 9.1 0 1 1 .65 7.5M3.25 4.5V9h4.5M12 7v5l3.25 2", "M12 5v7l5.8 3.4A6.75 6.75 0 0 0 12 5Z"],
  help:["M12 6.5c-2.8-1.9-6-2.3-9.5-1.4v13.2c3.5-.95 6.7-.5 9.5 1.4 2.8-1.9 6-2.35 9.5-1.4V5.1c-3.5-.9-6.7-.5-9.5 1.4v13M6 9l2.6.5M6 12.4l2.6.5","M12 6.5c2.8-1.9 6-2.3 9.5-1.4v13.2c-3.5-.95-6.7-.5-9.5 1.4Z"],
  info:[ring+"M11 11h1v5h1",ring,"M12 6.65a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 1 1 0-2.4Z"],
  upload:["M12 15V3.5m-4.7 4.7L12 3.5l4.7 4.7M3.5 14v3.75a2.75 2.75 0 0 0 2.75 2.75h11.5a2.75 2.75 0 0 0 2.75-2.75V14", "M3.5 14h4l2 3h5l2-3h4v4.5l-2 2h-13l-2-2Z"],
  download:["M12 3.5v11.75m-4.7-4.7 4.7 4.7 4.7-4.7M3.5 14.5v3.25a2.75 2.75 0 0 0 2.75 2.75h11.5a2.75 2.75 0 0 0 2.75-2.75V14.5","M3.5 15 8 18h8l4.5-3v3.5l-2 2h-13l-2-2Z"],
  paper:[sheet+fold+"M8 9h2.5M8 12.5h8M8 16h3m2.5 0H16",sheet],
  sample:["M6 6.5A2.5 2.5 0 0 1 8.5 4h9A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 6 17.5ZM3 16V6.5A5.5 5.5 0 0 1 8.5 1H15M9.5 8h7m-7 3.5h2m3 0h2m-7 3.5h2m3 0h2","M6 6h14v12H6Z"],
  lock:["M6.25 9.5h11.5a2.5 2.5 0 0 1 2.5 2.5v6.5a2.5 2.5 0 0 1-2.5 2.5H6.25a2.5 2.5 0 0 1-2.5-2.5V12a2.5 2.5 0 0 1 2.5-2.5Zm1.25 0V7a4.5 4.5 0 1 1 9 0v2.5M12 14v2.25","M4 11h16v9H4Z"],
  stack:["M3 9V6a2.25 2.25 0 0 1 2.25-2.25h4.1L12 6.5h6.75A2.25 2.25 0 0 1 21 8.75V10M2.5 10h19l-1.6 8.3a2.5 2.5 0 0 1-2.45 2H6.55a2.5 2.5 0 0 1-2.45-2Z","M2.5 10h19l-2 10h-15Z"],
  expand:["M4 10V4h6m4 16h6v-6M4 4l6 6m10 10-6-6"],
  pause:["","","M7 5.5q0-1 1-1h1.5q1 0 1 1v13q0 1-1 1H8q-1 0-1-1Zm6.5 0q0-1 1-1H16q1 0 1 1v13q0 1-1 1h-1.5q-1 0-1-1Z"],
  play:["","","M6.7 5.4q0-2 1.8-1l11 6.6q1.5 1 0 2l-11 6.6q-1.8 1-1.8-1Z"],
  back:["M20.25 12H4m6.25-6.25L4 12l6.25 6.25"],
  outline:[frame+"M9 4v16m3.5-11.5h5m-5 3.5h4m-4 3.5h3","M3 4.5h6v15H3Z"],
  undo:["M9 5 3.75 10.25 9 15.5m-5.25-5.25H15a5 5 0 0 1 0 10h-4"],
  redo:["m15 5 5.25 5.25L15 15.5m5.25-5.25H9a5 5 0 0 0 0 10h4"],
  bold:["M6.5 12h7a4 4 0 0 0 0-8h-7v16H14a4 4 0 0 0 0-8",null,null,3.1],
  italic:["M10 4h9M5 20h9m.5-16-5 16",null,null,2.25],
  underline:["M6 3.5v7a6 6 0 0 0 12 0v-7M4.5 20.5h15",null,null,2.2],
  image:[frame+"M3 16.5l4.25-4.1a2 2 0 0 1 2.8 0L14 16.3l2.1-2.1a1.9 1.9 0 0 1 2.7 0l2.4 2.4",
    "M3 17l5.6-5.3 5.4 4.6 3.45-2.7L21 17l-1.5 3h-15Z","M15.75 7.25a1.9 1.9 0 1 1 0 3.8 1.9 1.9 0 1 1 0-3.8Z"],
  table:[frame+"M3 9h18M3 14.5h18M9 9v11m6-11v11","M3 4h18v5H3Z"],
  equation:["M2 12h3l3.5 8L13 4h9M14 11l6.5 7.5M14 18.5l6.5-7.5",null,null,1.9],
  pdf:[sheet+fold+"M7.7 17.1c2.4-1.9 4.35-6.1 3.1-7.4-1.25-1.2-.4 5 5.9 6.2-1.5-1.65-8.6-1.1-9 1.2Z",sheet,null,1.55],
  word:[sheet+fold+"M7.7 11.5l1.8 5.75 2.45-4.9 2.4 4.9 1.85-5.75",sheet],
  code:[sheet+fold+"M10.1 11.25l-2.8 2.85 2.8 2.85m3.8-5.7 2.8 2.85-2.8 2.85",sheet],
  print:["M6.5 8V3.25h11V8M6 17H3.75a1.5 1.5 0 0 1-1.5-1.5v-5A2.5 2.5 0 0 1 4.75 8h14.5a2.5 2.5 0 0 1 2.5 2.5v5a1.5 1.5 0 0 1-1.5 1.5H18M6 14h12v6.75H6ZM17.5 11h.6","M3 8h18v9h-3v-3H6v3H3Z"],
  row:["M4 3.5h16v8H4Zm8 11v7M8.5 18h7","M4 3.5h16v8H4Z"],
  column:["M3.5 4h8v16h-8Zm11 8h7M18 8.5v7","M3.5 4h8v16h-8Z"],
  fit:["M3 5v14m18-14v14M6.5 12h11m-8-3-3 3 3 3m5-6 3 3-3 3"],
  trash:["M3.5 6.5h17M9 6.5V4.75q0-1.75 1.75-1.75h2.5Q15 3 15 4.75V6.5m-9.25 0 .95 12.25Q6.9 21 9 21h6q2.1 0 2.3-2.25l.95-12.25M10 10.5l.35 6.5m3.65-6.5-.35 6.5", "M6 7h12l-1 13H7Z"],
  close:["m6 6 12 12M6 18 18 6"], plus:["M4.75 12h14.5M12 4.75v14.5"], minus:["M4.75 12h14.5"],
  more:["","",dots],
  star:["M12 2.7 14.85 8.6 21.5 9.5 16.7 14.1 17.85 20.8 12 17.6 6.15 20.8 7.3 14.1 2.5 9.5 9.15 8.6Z"],
};
function paint(node) {
  const [outline,tone,solid,weight=1.8] = paths[node.dataset.icon];
  const ns="http://www.w3.org/2000/svg";
  const svg=document.createElementNS(ns,"svg");
  svg.setAttribute("viewBox","0 0 24 24");
  svg.setAttribute("focusable","false");
  node.setAttribute("aria-hidden","true");
  function add(d,fill,opacity) {
    if (!d) return;
    const path=document.createElementNS(ns,"path");
    path.setAttribute("d",d);
    path.setAttribute("fill",fill ? "currentColor" : "none");
    path.setAttribute("stroke",fill ? "none" : "currentColor");
    path.setAttribute("stroke-width",weight);
    if (opacity) path.setAttribute("opacity",opacity);
    svg.append(path);
  }
  add(tone,true,.15);
  add(solid,true);
  add(outline,false);
  node.replaceChildren(svg);
  return node;
}
export function icon(name) {
  const i = document.createElement("i");
  i.dataset.icon = name;
  return paint(i);
}
export function mountIcons() {
  document.querySelectorAll("[data-icon]").forEach(paint);
}
