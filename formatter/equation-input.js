import { equationTag } from "./export.js";

// Translate a small math vocabulary into the same typed atoms as the Word
// reader. The input is never evaluated as TeX, XML or JavaScript.
const symbols = new Map(Object.entries({
  pm:"±", mp:"∓", times:"×", div:"÷", cdot:"·", ast:"∗", le:"≤", leq:"≤", ge:"≥", geq:"≥",
  ne:"≠", neq:"≠", approx:"≈", sim:"∼", propto:"∝", infty:"∞", partial:"∂", nabla:"∇",
  sum:"∑", prod:"∏", int:"∫", iint:"∬", iiint:"∭", oint:"∮", bigcap:"⋂", bigcup:"⋃",
  in:"∈", notin:"∉", cap:"∩", cup:"∪", emptyset:"∅", forall:"∀", exists:"∃", wedge:"∧", vee:"∨",
  rightarrow:"→", to:"→", leftarrow:"←", Rightarrow:"⇒", oplus:"⊕", otimes:"⊗", prime:"′",
  ldots:"…", dots:"…", cdots:"⋯", langle:"⟨", rangle:"⟩", mid:"∣", parallel:"∥",
  varphi:"ϕ", varepsilon:"ϵ", vartheta:"ϑ", varrho:"ϱ", varsigma:"ς",
  ",":" ", ";":" ", ":":" ", " ":" ", quad:" ", "%":"%", "{":"{", "}":"}",
}));
const greek = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega".split(" ");
for (const [i, c] of [..."αβγδεζηθικλμνξοπρστυφχψωΓΔΘΛΞΠΣΥΦΨΩ"].entries()) symbols.set(greek[i],c);
for (const name of "sin cos tan cot sec csc log ln exp max min lim det".split(" ")) symbols.set(name,name);
const accents = { hat:"\u0302", vec:"\u20d7", dot:"\u0307", ddot:"\u0308", tilde:"\u0303", bar:"¯", overline:"¯" };
const sets = { N:"ℕ", Z:"ℤ", Q:"ℚ", R:"ℝ", C:"ℂ" };
const ends = { "{":"}", "(":")", "[":"]" };
const operators = new Set("∑∏∫∬∭∮⋂⋃");

function parse(expression) {
  const tokens = expression
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/gu, digits => "^{" + digits.normalize("NFKC") + "}")
    .replace(/[₀₁₂₃₄₅₆₇₈₉]+/gu, digits => "_{" + digits.normalize("NFKC") + "}")
    .replace(/\\(?:left|right)(?=\s*[()[\]])/gu, "")
    .match(/\\(?:[a-zA-Z]+|.)|sqrt(?=\()|root(?=\[)|\d+(?:\.\d+)?|./gu) || [];
  let i = 0;
  function spaces() {
    while (tokens[i] === " ") i++;
  }
  function group(depth) {
    const end = ends[tokens[i++]];
    const parts = sequence(depth+1, end);
    if (tokens[i++] !== end) throw Error("Add a closing " + end + " to the equation.");
    return parts;
  }
  function argument(depth, example) {
    spaces();
    if (tokens[i] !== "{" && tokens[i] !== "(") throw Error("Use " + example + " with each argument in braces.");
    return group(depth);
  }
  function atom(depth) {
    const token = tokens[i++];
    if (token === "{" || token === "(" || token === "[") {
      i--;
      const body = group(depth);
      if (token === "{") return body;
      // Word linear notation only stacks an explicitly grouped ratio.
      if (token === "(" && tokens[i] === "/" && tokens[i+1] === "(") {
        i++;
        return { numerator:body, denominator:group(depth) };
      }
      return { left:token, right:ends[token], body };
    }
    if (token === "\\frac" || token === "\\dfrac" || token === "\\tfrac") {
      const numerator = argument(depth,"\\frac{a}{b}");
      return { numerator, denominator:argument(depth,"\\frac{a}{b}") };
    }
    if (token === "\\sqrt" || token === "sqrt" || token === "root" || token === "√") {
      spaces();
      const degree = tokens[i] === "[" && group(depth);
      return { radicand:argument(depth,"\\sqrt{x}"), ...(degree ? {degree} : {}) };
    }
    if (token.startsWith("\\")) {
      const name = token.slice(1);
      if (symbols.has(name)) return symbols.get(name);
      if (name === "mathbb") {
        const group = argument(depth,"\\mathbb{R}");
        if (group.length === 1 && Object.hasOwn(sets,group[0])) return sets[group[0]];
        throw Error("Use N, Z, Q, R or C inside \\mathbb{...}.");
      }
      if (Object.hasOwn(accents,name))
        return { base:argument(depth,token+"{x}"), accent:"acc", over:accents[name] };
      throw Error("Unsupported command " + token + ". Use a symbol or a simpler expression.");
    }
    if (["}",")","]"].includes(token)) throw Error("Check the opening bracket for " + token + ".");
    if (token === "^" || token === "_") throw Error("Enter a base before " + token + ".");
    if (token === "$") throw Error("Remove the extra $ or wrap the whole formula in matching dollar signs.");
    return token;
  }
  function term(depth) {
    if (depth > 24) throw Error("Use fewer nested groups in this equation.");
    const base = atom(depth);
    const scripts = {};
    while (tokens[i] === "_" || tokens[i] === "^") {
      const sign = tokens[i++];
      const key = sign === "_" ? "sub" : "sup";
      if (scripts[key]) throw Error("Group multiple " + sign + " terms with braces.");
      spaces();
      if (!tokens[i] || /^[=+*/)\]}]$/.test(tokens[i])) throw Error("Enter a value after " + sign + ".");
      if (tokens[i] === "{" || tokens[i] === "(") scripts[key] = group(depth);
      else {
        const negative = ["-","−"].includes(tokens[i]) ? tokens[i++] : "";
        if (!tokens[i]) throw Error("Enter a value after " + sign + ".");
        scripts[key] = [negative,atom(depth)].filter(Boolean).flat();
      }
    }
    if (operators.has(base)) {
      spaces();
      const body = i===tokens.length || /^[=+;,)\]}]$/.test(tokens[i]) ? [] : [term(depth+1)].flat();
      return { op:base, ...scripts, body };
    }
    if (!scripts.sub && !scripts.sup) return base;
    return { base:typeof base === "string" || Array.isArray(base) ? base : [base], ...scripts };
  }
  function sequence(depth, end) {
    const parts = [];
    spaces();
    while (i < tokens.length && tokens[i] !== end) {
      const part = term(depth);
      if (Array.isArray(part)) parts.push(...part);
      else if (typeof part === "string" && typeof parts.at(-1) === "string") parts[parts.length-1] += part;
      else parts.push(part);
    }
    if (!parts.length) throw Error("Enter a value inside each group.");
    return parts;
  }
  return sequence(0);
}

export function makeEquation(input) {
  if (typeof input !== "string" || !input.trim()) throw Error("Enter an equation.");
  if (input.length > 512) throw Error("Use 512 characters or fewer for one equation.");
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u.test(input))
    throw Error("Remove hidden control characters from the equation.");
  let text = input.trim().replace(/\s+/gu, " ");
  for (const [left,right] of [["$$","$$"],["$","$"],["\\(","\\)"],["\\[","\\]"]]) {
    if (text.startsWith(left) && text.endsWith(right)) {
      text = text.slice(left.length,-right.length).trim();
      break;
    }
  }
  if (!text) throw Error("Enter an equation.");
  // Keep a trailing numeric operand distinct from a right-aligned tag.
  text = text.replace(/\s*([_^])\s*/g,"$1").replace(/([=+*/−<>≤≥±-])\s+(\(\d+(?:\.\d+)*[a-z]?\))$/i,"$1$2");
  const expression = text.replace(equationTag,"").trim();
  const parts = parse(expression);
  return {role:"equation", id:crypto.randomUUID(), text, equationInput:input, math:{expression,parts}};
}
