"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function loadRenderHelpers() {
  const src = fs.readFileSync(require.resolve("../public/js/app.js"), "utf8");
  const pick = (start, end) => {
    const a = src.indexOf(start);
    const b = src.indexOf(end, a);
    if (a < 0 || b < 0) throw new Error("missing block: " + start);
    return src.slice(a, b).trimEnd();
  };
  const esc = pick("  function esc(x) {", "\n  function initials(");
  const list = pick("  function list(a, t) {", "\n  function lessonBadge(");
  const badge = pick("  function lessonBadge(ls) {", "\n  function lessonSourceLabel(");
  const label = pick("  function lessonSourceLabel(src, ls) {", "\n  function renderLessonHTML(");
  const render = pick("  function renderLessonHTML(x, ls, source) {", "\n  function wireLesson(");
  const math = pick("  function math(el, ignoredClasses) {", "\n  function wantsDiagram(");
  const code = `
    var SAVEBAR = "";
    ${esc}
    ${list}
    ${badge}
    ${label}
    ${render}
    ${math}
    module.exports = { lessonBadge, lessonSourceLabel, renderLessonHTML, math };
  `;
  const sandbox = { module: { exports: {} }, exports: {}, window: {}, console, String, Array, Object, Math, JSON };
  vm.runInNewContext(code, sandbox, { filename: "lesson-render.vm.js" });
  return Object.assign(sandbox.module.exports, { sandbox });
}

function loadLessons() {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve("../public/data/lessons.js"), "utf8"), box);
  return box.window.MS_LESSONS;
}

const R = loadRenderHelpers();
const topic = { s: { name: "Mathematics" }, t: { f: 1, c: "1.1", t: "Sets" } };
function lesson(over = {}) {
  return Object.assign({
    intro: "Intro text.",
    points: ["P1.","P2.","P3."],
    ex: { q: "Q?", steps: ["S1"], a: "A" },
    mistakes: ["M1","M2"],
    practice: [{ q: "Q1", a: "A1" }],
    kw: "one two three"
  }, over);
}

test("real render path shows an approved lesson as full with no draft notice", () => {
  const l = lesson({ draft: false });
  const html = R.renderLessonHTML(topic, l, "db");
  assert.equal(R.lessonBadge(l), "Full lesson");
  assert.match(html, /Approved lesson\./);
  assert.ok(!html.includes("Draft lesson"));
});

test("real render path shows a draft lesson badge and review notice", () => {
  const l = lesson({ draft: true });
  const html = R.renderLessonHTML(topic, l, "local");
  assert.equal(R.lessonBadge(l), "Draft lesson");
  assert.match(html, /Draft lesson, awaiting teacher review\./);
});

test("real render path shows a hand-written lesson as full with no draft notice", () => {
  const hand = loadLessons()["math:1.1"];
  assert.ok(hand);
  const html = R.renderLessonHTML(topic, hand, "local");
  assert.equal(R.lessonBadge(hand), "Full lesson");
  assert.ok(!html.includes("Draft lesson"));
});

test("search result badge uses the shared lessonBadge helper", () => {
  const src = fs.readFileSync(require.resolve("../public/js/app.js"), "utf8");
  assert.match(src, /lessonBadge\(ls\) \+ "<\/span>"/);
});

test("LaTeX commands reach the real render path unchanged and are handed to KaTeX with dollar delimiters", () => {
  const commands = "\\frac \\beta \\theta \\times \\neq \\rightarrow \\nu \\sqrt \\pi \\alpha \\div \\sin";
  const l = lesson({ intro: "Use $" + commands + "$." });
  const html = R.renderLessonHTML(topic, l, "local");
  for (const command of commands.split(" ")) assert.ok(html.includes(command), command);
  assert.ok(html.includes("$\\frac"));

  const calls = [];
  const fakeRender = (el, opts) => calls.push({ el, opts });
  R.sandbox.window.renderMathInElement = fakeRender;
  R.sandbox.renderMathInElement = fakeRender;
  const el = { textContent: "Use $\\frac$." };
  R.math(el);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].el, el);
  const delimiter = calls[0].opts.delimiters.find(d => d.left === "$");
  assert.equal(delimiter.left, "$");
  assert.equal(delimiter.right, "$");
  assert.equal(delimiter.display, false);
});
