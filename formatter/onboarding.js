const $ = id => document.getElementById(id);
const reviewKey = "lipi_feedback_prompt_state", surveyKey = "lipi_attribution";
const feedback = $("feedback"), survey = $("attribution"), result = $("printResult");
const memory = new Map();
function read(key,session = false) {
  try { return (session ? sessionStorage : localStorage).getItem(key) ?? memory.get(key); }
  catch { return memory.get(key); }
}
function save(key,value,session = false) {
  memory.set(key,value);
  try { (session ? sessionStorage : localStorage).setItem(key,value); }
  catch { /* Private browsing can disable storage. Remember the choice in this page. */ }
}

$("pauseDemo").onclick = e => {
  const paused = document.querySelector(".desk").classList.toggle("paused");
  const name = paused ? "Play example" : "Pause example";
  e.currentTarget.textContent = paused ? "▶" : "Ⅱ";
  e.currentTarget.title = name;
  e.currentTarget.setAttribute("aria-label",name);
};

const questions = [
  ["source","Where did you hear about Lipi?",["Friend","Instagram","GitHub","College","Search","Other"]],
  ["intent","What are you formatting?",["Journal paper","Conference paper","Thesis","Assignment","Other"]]
];
function ask(step,answers) {
  const [field,label,choices] = questions[step];
  $("question").textContent = label;
  $("answers").replaceChildren(...choices.map(choice => {
    const button = document.createElement("button");
    button.textContent = choice;
    button.onclick = () => {
      answers[field] = choice;
      save(surveyKey,JSON.stringify(answers));
      if (step === 0) ask(1,answers);
      else skip();
    };
    return button;
  }));
  survey.hidden = false;
  if (step) $("answers").firstChild.focus();
}
export function formatted() {
  if (read(surveyKey) || read("lipi_skip_attribution",true) || !feedback.hidden || !result.hidden) return;
  ask(0,{});
}
function skip() {
  if (!read(surveyKey)) save(surveyKey,JSON.stringify({skipped:true}));
  survey.hidden = true;
  $("viewport").focus({preventScroll:true});
}
$("skip").onclick = skip;

function dismiss(state = "dismissed",focus = true) {
  if (!feedback.hidden) save(reviewKey,state);
  feedback.hidden = result.hidden = true;
  if (focus) $("download").focus({preventScroll:true});
}

export function dismissPrompts() {
  printingPaper = false;
  survey.hidden = true;
  dismiss("dismissed",false);
}
export function downloaded() {
  result.hidden = true;
  if (read(reviewKey)) return;
  if (!survey.hidden) {
    survey.hidden = true;
    save("lipi_skip_attribution","1",true);
  }
  save(reviewKey,"shown");
  feedback.hidden = false;
  $("stars").querySelector("input").focus({preventScroll:true});
}

// A cancelled print dialog also fires afterprint. Ask before counting a PDF.
let printingPaper = false;
export function printing() {
  printingPaper = true;
  try { window.print(); }
  catch {
    printingPaper = false;
    $("exportError").hidden = false;
    $("exportError").textContent = "Could not open the print window. Use Print in your browser menu.";
  }
}
window.addEventListener("afterprint",() => {
  if (!printingPaper) return;
  printingPaper = false;
  if (read(reviewKey) || $("workspace").hidden) return;
  result.hidden = false;
  $("pdfSaved").focus();
});
$("pdfSaved").onclick = downloaded;
$("pdfCancelled").onclick = $("notNow").onclick = () => dismiss();
$("review").onsubmit = event => {
  event.preventDefault();
  const rating = new FormData(event.currentTarget).get("rating");
  if (!rating) return;
  const params = new URLSearchParams({
    title:"Lipi formatter feedback (" + rating + "/5)",
    body:"Rating " + rating + "/5\n\n" + $("feedbackText").value.trim(),
  });
  window.open("https://github.com/RavindranathTagor/lipi/issues/new?" + params,"_blank","noopener,noreferrer");
  event.currentTarget.reset();
  dismiss("submitted");
};

document.addEventListener("pointerdown",event => {
  if ((!feedback.hidden && !feedback.contains(event.target)) || (!result.hidden && !result.contains(event.target)))
    dismiss("dismissed",false);
},true);
document.addEventListener("keydown",event => {
  if (event.defaultPrevented) return;
  if (event.key === "Escape") {
    if (!feedback.hidden || !result.hidden) dismiss();
    else if (!survey.hidden && !document.querySelector("dialog[open]") && $("tableMenu").hidden) skip();
    else return;
    event.preventDefault();
  } else if (event.key === "Tab" && !feedback.hidden) {
    const first = feedback.querySelector("input:checked") || feedback.querySelector("input");
    const last = feedback.querySelector("a");
    if (!feedback.contains(document.activeElement) || document.activeElement === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }
});
