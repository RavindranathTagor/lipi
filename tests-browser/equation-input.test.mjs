import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";
import { makeEquation } from "../formatter/equation-input.js";
import { labelBlocks, makeDocx, makeLatex } from "../formatter/export.js";
import { displayParts } from "../formatter/exports/math.js";

test("typed and pasted exponents retain the preceding variable and original entry", () => {
  const formula = makeEquation("  $E = mc^2$  ");
  assert.equal(formula.role,"equation");
  assert.equal(formula.equationInput,"  $E = mc^2$  ");
  assert.equal(formula.text,"E = mc^2");
  assert.deepEqual(formula.math.parts,["E = m",{base:"c",sup:["2"]}]);
  assert.notEqual(formula.id, makeEquation(formula.text).id);
  assert.deepEqual(makeEquation("E = mc²").math, {...formula.math,expression:"E = mc²"});
  assert.deepEqual(makeEquation("x₁₂²").math.parts,[{base:"x",sub:["12"],sup:["2"]}]);
  assert.deepEqual(makeEquation("x_{k+1}^{-2}").math.parts,[{base:"x",sub:["k+1"],sup:["-2"]}]);
  assert.deepEqual(makeEquation("x _ 1 ^ (2)").math.parts,[{base:"x",sub:["1"],sup:["2"]}]);
  assert.deepEqual(makeEquation("x \\in \\mathbb{R}").math.parts,["x ∈ ℝ"]);
});

test("linear ratios and square roots match the corresponding LaTeX structures", () => {
  const linear = makeEquation("r = (x_(i) + √(y^2))/(β)");
  const latex = makeEquation("r = \\frac{x_i + \\sqrt{y^2}}{\\beta}");
  assert.deepEqual(linear.math.parts,latex.math.parts);
  assert.deepEqual(makeEquation("sqrt(2)").math.parts,[{radicand:["2"]}]);
  assert.deepEqual(makeEquation("\\sqrt[3]{x}").math.parts,[{radicand:["x"],degree:["3"]}]);
  assert.deepEqual(makeEquation("root[3](x)").math.parts,[{radicand:["x"],degree:["3"]}]);
  const squared = makeEquation("\\left(\\frac{a}{b}\\right)^2");
  assert.deepEqual(squared.math.parts,[
    {base:[{left:"(",body:[{numerator:["a"],denominator:["b"]}],right:")"}],sup:["2"]},
  ]);
});

test("sum and integral bounds stay on the operator and body scripts stay on the variable", () => {
  const sum = makeEquation("\\sum_{i=1}^{n} x_i^2");
  assert.deepEqual(sum.math.parts,[{
    op:"∑",sub:["i=1"],sup:["n"],body:[{base:"x",sub:["i"],sup:["2"]}],
  }]);
  const integral = makeEquation("\\int_{0}^{\\infty} e^{-x} \\,dx");
  assert.deepEqual(integral.math.parts[0],{
    op:"∫",sub:["0"],sup:["∞"],body:[{base:"e",sup:["-x"]}],
  });
});

test("renumbering and replacing equations never revive stale expressions", () => {
  const numbered = makeEquation("x_i = \\sqrt{t}  (9)");
  const inserted = makeEquation("a = b^2");
  const [first,second] = labelBlocks([numbered,inserted]);
  assert.equal(first.math.expression,"x_i = \\sqrt{t}");
  assert.equal(second.text,"a = b^2  (10)");
  assert.equal(displayParts(first),numbered.math.parts);
  assert.equal(displayParts(second),inserted.math.parts);
  assert.deepEqual(displayParts({...second,text:"k = 3  (10)"}),["k = 3"]);
  assert.equal(labelBlocks([makeEquation("x = (2)")])[0].text, "x =(2)  (1)");
});

test("inserted structures export as Office Math and generated TeX with one number each", async () => {
  const expressions = [
    "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}",
    "\\sum_{i=1}^{n} x_i^2",
    "\\int_0^1 x^2\\,dx",
    "\\alpha = \\sqrt[3]{y}",
  ].map(makeEquation);
  const docx = await JSZip.loadAsync(await (await makeDocx(expressions)).arrayBuffer());
  const xml = await docx.file("word/document.xml").async("string");
  assert.equal(xml.match(/<m:oMath>/g)?.length,4);
  assert.equal(xml.match(/<m:nary>/g)?.length,2);
  assert.match(xml,/<m:f>.*<m:num>.*<m:rad>.*<m:sSup>.*<m:den>/s);
  assert.match(xml,/<m:sSubSup>/);
  assert.match(xml,/<m:deg>.*?>3<.*?<\/m:deg>/s);
  assert.doesNotMatch(xml,/\\(?:frac|sqrt|sum|int)/);
  const latex = await JSZip.loadAsync(await (await makeLatex(expressions)).arrayBuffer());
  const text = await latex.file("main.tex").async("string");
  assert(text.includes("\\frac{-b {\\pm} \\sqrt{b^{2} - 4ac}}{2a}"));
  assert(text.includes("\\sum_{i=1}^{n}{x_{i}^{2}}"));
  assert(text.includes("\\int_{0}^{1}{x^{2}}"));
  assert(text.includes("{\\alpha} = \\sqrt[{3}]{y}"));
  assert.deepEqual([...text.matchAll(/\\tag\{(\d+)\}/g)].map(m=>m[1]),["1","2","3","4"]);
});

test("malformed expressions, excessive nesting and non-math commands fail before insertion", () => {
  for (const input of ["","$$","x^","x_{i","x_i_j","_t","(x]","\\sqrt{}","\\frac{x}",
    "\\input{file}","\\write18{cmd}","\\begin{document}","\\constructor","\\__proto__",
    "a\\","x\n\\bad","x$\u0000","$x","y\u202e","x".repeat(513),"(".repeat(26)+"x"+")".repeat(26)])
    assert.throws(()=>makeEquation(input), Error, input);
  assert.throws(()=>makeEquation("\\includegraphics{fig}"), /Unsupported command \\includegraphics/);
  assert.throws(()=>makeEquation("\\frac{a}"), /\\frac\{a\}\{b\}/);
});
