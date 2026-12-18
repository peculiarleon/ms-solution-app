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
