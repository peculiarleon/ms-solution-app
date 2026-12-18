"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const html = fs.readFileSync(require.resolve("../public/teacher.html"), "utf8");
const js = fs.readFileSync(require.resolve("../public/js/teacher.js"), "utf8");

test("teacher.html has no inline scripts and no innerHTML assignment", () => {
  assert.ok(!/<script(?![^>]*\bsrc=)/i.test(html), "no inline script in teacher.html");
  assert.ok(!/innerHTML/i.test(html), "no innerHTML in teacher.html");
});

test("teacher.js escapes all dynamic innerHTML values", () => {
  assert.match(js, /function esc\(/);
  assert.ok(!/\bdocument\.write\b/.test(js));
  assert.ok(!/\binsertAdjacentHTML\b/.test(js));
  assert.match(js, /function list\(a, t\)[^}]*esc\(i\)/);
  assert.match(js, /renderLessonHTML[\s\S]*esc\(topic\.subjectName\)[\s\S]*esc\(topic\.code\)[\s\S]*esc\(topic\.title\)/);
  assert.match(js, /tCounts[\s\S]*esc\(k\)[\s\S]*Number\(c\[k\]/);
  assert.match(js, /tList[\s\S]*esc\(it\.id\)[\s\S]*esc\(it\.title\)[\s\S]*esc\(it\.status\)/);
  assert.match(js, /renderHistory[\s\S]*esc\(r\.version\)[\s\S]*esc\(r\.editedAt\|\|''\)[\s\S]*esc\(r\.editedBy\|\|''\)/);
  assert.match(js, /tSubject[\s\S]*esc\(id\)[\s\S]*esc\(subs\[id\]\)/);
  // no template-literal injection into innerHTML
  assert.ok(!/innerHTML\s*=\s*`/.test(js));
});

test("teacher UI has preview beside editor and all review controls", () => {
  for (const id of ["tPreview", "fIntro", "fPoints", "fExQ", "fExSteps", "fExA", "fMistakes", "fPractice", "fKw", "fNote", "btnSaveDraft", "btnApprove", "btnReject", "btnRevert", "tApproveAll", "tHistory"]) {
    assert.ok(html.includes('id="' + id + '"'), "missing control: " + id);
  }
  assert.match(html, /class="tgrid"/);
  assert.match(html, /Student preview/);
  assert.match(html, /Edit lesson/);
  assert.match(html, /Revision history/);
});

test("teacher account menu links to the review screen", () => {
  const app = fs.readFileSync(require.resolve("../public/js/app.js"), "utf8");
  assert.match(app, /me\.teacher[\s\S]*teacherReview/);
  assert.match(app, /teacherReview[\s\S]*location\.href = "\/teacher\.html"/);
});
