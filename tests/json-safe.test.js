"use strict";
process.env.DATABASE_URL = "";
process.env.JWT_SECRET = "test-secret";
const test = require("node:test");
const assert = require("node:assert/strict");
const { repairJsonBackslashes, parseJsonSafe } = require("../json-safe.js");

const COMMANDS = ["\\frac", "\\beta", "\\theta", "\\times", "\\neq", "\\rightarrow", "\\nu", "\\sqrt", "\\pi", "\\alpha", "\\div", "\\sin"];
const COMMAND_TEXT = COMMANDS.join(" ");

function singleBackslashJson(value) {
  return JSON.stringify(value).replace(/\\\\/g, "\\");
}

test("repairJsonBackslashes doubles only unsafe backslashes", () => {
  const single = singleBackslashJson({ v: "\\frac" });
  const doubled = JSON.stringify({ v: "\\frac" });
  assert.equal(repairJsonBackslashes(single), doubled);
  assert.equal(repairJsonBackslashes(doubled), doubled);
  const escapedQuote = '{"v":"a\\"b"}';
  assert.equal(repairJsonBackslashes(escapedQuote), escapedQuote);
  const unicode = '{"v":"\\u00e9"}';
  assert.equal(repairJsonBackslashes(unicode), unicode);
});

test("parseJsonSafe preserves exact LaTeX commands and does not double already-escaped backslashes", () => {
  const single = parseJsonSafe(singleBackslashJson({ v: COMMAND_TEXT }));
  assert.equal(single.ok, true);
  assert.equal(single.repaired, true);
  assert.equal(single.value.v, COMMAND_TEXT);
  assert.ok(!/[\u0000-\u001f]/.test(single.value.v));

  const doubled = parseJsonSafe(JSON.stringify({ v: COMMAND_TEXT }));
  assert.equal(doubled.ok, true);
  assert.equal(doubled.repaired, false);
  assert.equal(doubled.value.v, COMMAND_TEXT);
});

test("parseJsonSafe rejects genuinely invalid JSON", () => {
  const result = parseJsonSafe("{not json");
  assert.equal(result.ok, false);
  assert.match(result.error, /JSON|token/);
});

test("quiz parseQuestions uses the shared helper without changing question shape", () => {
  const quiz = require("../quiz.js");
  const questions = Array.from({ length: 10 }, (_, i) => ({
    topic: "T" + i,
    prompt: i === 0 ? "Work out $\\frac{1}{2}$" : "Question " + (i + 1),
    options: ["A", "B", "C", "D"],
    answer: i % 4,
    explanation: "Explanation " + (i + 1)
  }));
  const parsed = quiz.parseQuestions(singleBackslashJson({ questions }));
  assert.equal(parsed.length, 10);
  assert.equal(parsed[0].prompt, "Work out $\\frac{1}{2}$");
  assert.deepEqual(Object.keys(parsed[0]).sort(), ["answer", "explanation", "options", "prompt", "topic"]);
});
