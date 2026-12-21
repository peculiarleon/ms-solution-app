"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const gen = require("../tools/generate-lessons.js");

function loadLessons() {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve("../public/data/lessons.js"), "utf8"), box);
  return box.window.MS_LESSONS;
}

// This mirrors the frontend renderLessonHTML() field access (must stay compatible).
function renderLikeFrontend(ls) {
  const parts = [];
  parts.push(String(ls.intro || ""));
  parts.push((ls.points || []).map(x => String(x)).join("|"));
  parts.push(String((ls.ex && ls.ex.q) || ""));
  parts.push(((ls.ex && ls.ex.steps) || []).map(x=>String(x)).join("|"));
  parts.push(String((ls.ex && ls.ex.a) || ""));
  parts.push((ls.mistakes || []).map(x=>String(x)).join("|"));
  parts.push(((ls.practice || []).map(p => String((p&&p.q)||"") + "=" + String((p&&p.a)||""))).join("|"));
  parts.push(String(ls.kw || ""));
  return parts;
}

test("generator-produced lesson shape renders through same path as hand-written lessons", () => {
  const lessons = loadLessons();
  const hand = lessons["math:1.1"];
  assert.ok(hand);

  // hand-written shape renders
  const handRendered = renderLikeFrontend(hand);
  assert.ok(handRendered[0].length > 10); // intro
  assert.ok(handRendered[1].includes("Natural numbers"));
  assert.ok(handRendered[2].includes("HCF")); // ex.q
  assert.ok(handRendered[6].includes("="));

  // exact generator-produced shape
  const generated = gen.sanitizeLesson({
    intro: "Intro text.",
    points: ["P1.","P2.","P3.","P4.","P5."],
    ex: { q: "Q?", steps: ["S1","S2"], a: "A" },
    mistakes: ["M1","M2","M3"],
    practice: [{q:"Q1",a:"A1"},{q:"Q2",a:"A2"},{q:"Q3",a:"A3"}],
    kw: "one two three four five six seven eight"
  });
  assert.equal(gen.validateLesson(generated), "");
  const genRendered = renderLikeFrontend(generated);
  assert.equal(genRendered.length, handRendered.length);
  assert.ok(genRendered[0] === "Intro text.");
  assert.ok(genRendered[1].split("|").length === 5);
  assert.ok(genRendered[6].split("|").length === 3); // 3 practice items

  // generator-shaped lesson also carries draft flag (harmless to renderer) and same required fields
  assert.equal(generated.draft, true);
  for (const field of ["intro","points","ex","mistakes","practice","kw"]) {
    assert.ok(field in generated);
    assert.ok(field in hand);
  }
});

test("hand-written lessons remain renderable (all 17)", () => {
  const lessons = loadLessons();
  const keys = Object.keys(lessons);
  assert.ok(keys.length >= 17);
  for (const k of keys) {
    const L = lessons[k];
    const r = renderLikeFrontend(L);
    assert.ok(String(L.intro||"").trim().length > 0, k+" intro");
    assert.ok(Array.isArray(L.points) && L.points.length >= 3, k+" points");
    assert.ok(L.ex && L.ex.q && Array.isArray(L.ex.steps) && L.ex.a, k+" ex");
    assert.ok(Array.isArray(L.mistakes) && L.mistakes.length >= 2, k+" mistakes");
    assert.ok(Array.isArray(L.practice) && L.practice.length >= 1, k+" practice");
    // render path produces non-empty strings
    assert.ok(r[0].length > 0);
  }
});

test("storage validator accepts all 17 hand-written lessons", () => {
  const { validateLesson } = require("../lesson-shape.js");
  const lessons = loadLessons();
  const keys = Object.keys(lessons);
  assert.equal(keys.length, 17);
  for (const k of keys) assert.equal(validateLesson(lessons[k]), "", k + ": " + validateLesson(lessons[k]));
});

test("storage validator accepts realistic Gemini variations but rejects unsafe/incomplete lessons", () => {
  const { validateLesson } = require("../lesson-shape.js");
  const base = {
    intro: "Intro with $\\frac{1}{2}$ and a long explanation of why it matters.",
    points: ["P1.","P2.","P3.","P4.","P5."],
    ex: { q: "Solve $2x=4$", steps: ["Divide both sides by 2.", "$x=2$"], a: "$x=2$" },
    mistakes: ["M1","M2","M3"],
    practice: [{q:"Q1",a:"A1"},{q:"Q2",a:"A2"},{q:"Q3",a:"A3"}],
    kw: "one two three four five six seven eight"
  };
  const variants = [
    base,
    { ...base, points: ["P1.","P2.","P3.","P4."], mistakes: ["M1","M2","M3","M4"], practice: [...base.practice, {q:"Q4",a:"A4"}] },
    { ...base, points: ["P1.","P2.","P3."], practice: base.practice },
    { ...base, practice: [{q:"Only one practice question",a:"$x=2$"}] },
    { ...base, intro: "Longer introduction. ".repeat(20), points: base.points.map(p => p + " ".repeat(80)) },
    { ...base, ex: { q: "Which option is correct? A) 1 B) 2 C) 3 D) 4", steps: ["Check each option carefully."], a: "B) 2" } },
    { ...base, practice: [{q:"Which is correct? A) 1 B) 2 C) 3",a:"B) 2"},{q:"Index example",a:"Option 2"},{q:"Find $x$",a:"$x=2$"}] }
  ];
  for (const v of variants) assert.equal(validateLesson(v), "", validateLesson(v));
  assert.match(validateLesson({ ...base, intro: "" }), /intro/);
  assert.match(validateLesson({ ...base, intro: "$x^2" }), /LaTeX/);
  assert.match(validateLesson({ ...base, evil: true }), /unexpected field/);
  assert.match(validateLesson({ ...base, practice: [{q:"q",a:"a",extra:"x"}, ...base.practice.slice(1)] }), /unexpected practice field/);
});

test("LaTeX validation allows escaped and currency dollars, and names the bad field", () => {
  const { validateLesson } = require("../lesson-shape.js");
  const base = {
    intro: "Intro text.",
    points: ["P1.","P2.","P3.","P4.","P5."],
    ex: { q: "Q?", steps: ["S1","S2"], a: "A" },
    mistakes: ["M1","M2","M3"],
    practice: [{q:"Q1",a:"A1"},{q:"Q2",a:"A2"},{q:"Q3",a:"A3"}],
    kw: "one two three four five six seven eight"
  };
  assert.equal(validateLesson({ ...base, intro: "A price of $5 and a literal \\$ are fine." }), "");
  assert.equal(validateLesson({ ...base, intro: "K5 becomes $ 5 in the note." }), "");
  assert.match(validateLesson({ ...base, intro: "A price of $5 and $x^2" }), /intro: unbalanced LaTeX/);
  assert.match(validateLesson({ ...base, points: ["P1.","P2.","P3.","$x^2"] }), /points\[3\]: unbalanced LaTeX/);
  assert.match(validateLesson({ ...base, ex: { ...base.ex, steps: ["$x^2"] } }), /ex\.steps\[0\]: unbalanced LaTeX/);
  assert.match(validateLesson({ ...base, practice: [{q:"$x^2",a:"A1"}, ...base.practice.slice(1)] }), /practice\[0\]\.q: unbalanced LaTeX/);
});

test("LaTeX validation accepts number-leading math and currency punctuation but rejects broken escapes", () => {
  const { validateLesson } = require("../lesson-shape.js");
  const base = {
    intro: "Intro text.",
    points: ["P1.","P2.","P3.","P4.","P5."],
    ex: { q: "Q?", steps: ["S1","S2"], a: "A" },
    mistakes: ["M1","M2","M3"],
    practice: [{q:"Q1",a:"A1"},{q:"Q2",a:"A2"},{q:"Q3",a:"A3"}],
    kw: "one two three four five six seven eight"
  };
  const capturedStep = "Calculate $3(4) + 5 = 12 + 5 = 17$, so $f(4) = 17$.";
  const capturedPractice = "Expand and simplify the expression: $3(2x + 5) - 2(x - 4)$";
  // real generation false positives (tools/generation-failures.json badText)
  const realMath31Step1 = "Divide the coefficients: $25 \\div 5 = 5$.";
  const realBio121 = "Calculate: $10 \\times 40 = 400$.";
  const realMath31Step4 = "Calculate the final numerical value if required: $3 \\times 3 \\times 3 \\times 3 \\times 3 = 243$.";
  const realMath36 = "Two similar rectangular vegetable plots in Lusaka have a linear scale factor of $2$. If the smaller plot has an area of $15 \\text{ m}^{2}$, find the area of the larger plot.";
  const realMath37 = "Find the mean, mode, and range of the following test scores obtained by 10 pupils in a school in Ndola: $45, 60, 50, 45, 70, 80, 60, 45, 55, 90$.";
  const realMath38 = "A scale drawing reduces or enlarges actual lengths by a specific ratio, such as $1 \\text{ cm} : 50 \\text{ m}$, to fit them onto paper.";
  const realMath39 = "Substitute the given values $y = 36$ and $x = 3$ into the equation to find $k$: $36 = k(3)^{2}$.";
  const realMath310 = "Calculate $3 \\begin{pmatrix} 1 & 2 \\\\ 0 & -3 \\end{pmatrix} - \\begin{pmatrix} 2 & -1 \\\\ 4 & 5 \\end{pmatrix}$.";
  assert.equal(validateLesson({ ...base, ex: { ...base.ex, steps: [capturedStep, "S2"] } }), "");
  assert.equal(validateLesson({ ...base, practice: [{ q: capturedPractice, a: "A1" }, ...base.practice.slice(1)] }), "");
  assert.equal(validateLesson({ ...base, ex: { ...base.ex, steps: ["S1", realMath31Step1] } }), "");
  assert.equal(validateLesson({ ...base, ex: { ...base.ex, steps: ["S1", "S2", "S3", realBio121] } }), "");
  assert.equal(validateLesson({ ...base, ex: { ...base.ex, steps: ["S1", "S2", "S3", "S4", realMath31Step4] } }), "");
  assert.equal(validateLesson({ ...base, practice: [{ q: "Q1", a: "A1" }, { q: realMath36, a: "A2" }, { q: "Q3", a: "A3" }] }), "");
  assert.equal(validateLesson({ ...base, ex: { ...base.ex, q: realMath37 } }), "");
  assert.equal(validateLesson({ ...base, points: ["P1.", "P2.", realMath38, "P4.", "P5."] }), "");
  assert.equal(validateLesson({ ...base, ex: { ...base.ex, steps: ["S1", realMath39] } }), "");
  assert.equal(validateLesson({ ...base, practice: [{ q: "Q1", a: "A1" }, { q: realMath310, a: "A2" }, { q: "Q3", a: "A3" }] }), "");
  assert.equal(validateLesson({ ...base, intro: "A price of $5). Another costs $5, and $x=2$." }), "");
  assert.match(validateLesson({ ...base, intro: "Broken $\f$ escape." }), /intro: contains control character/);
});
