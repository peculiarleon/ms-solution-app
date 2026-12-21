"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), "utf8"); }

const jsFiles = [
  "public/js/app.js",
  "public/js/past-papers.js",
  "public/js/teacher.js",
  "public/js/version-check.js"
];

const BANNED = [
  // Optional chaining/nullish coalescing are outside the conservative support floor for older Safari/Chromium.
  { name: "optional chaining (?.)", re: /\?\.(?!\d)/, skipInRegexCharClass: true },
  { name: "nullish coalescing (??)", re: /\?\?(?!=)/ },
  { name: "logical assignment (??= ||= &&=)", re: /(\?\?=|\|\|=|&&=)/ },
  { name: "optional catch binding", re: /\bcatch\s*\{/ },
  { name: "String.prototype.replaceAll", re: /\.replaceAll\s*\(/ },
  { name: "Array.prototype.at()", re: /\.at\s*\(/ },
  { name: "Object.hasOwn", re: /\bObject\.hasOwn\s*\(/ },
  { name: "structuredClone", re: /\bstructuredClone\s*\(/ },
  { name: "AbortSignal.timeout", re: /\bAbortSignal\.timeout\s*\(/ },
  { name: "Promise.any", re: /\bPromise\.any\s*\(/ },
  { name: "Object.fromEntries", re: /\bObject\.fromEntries\s*\(/ },
  { name: "Array.prototype.findLast/findLastIndex/toSorted/toReversed/toSpliced/with", re: /\.(findLast|findLastIndex|toSorted|toReversed|toSpliced|with)\s*\(/ }
];

function findBannedJsProblems(src, rel) {
  const problems = [];
  const lines = src.split(/\r?\n/);
  BANNED.forEach((rule) => {
    lines.forEach((line, i) => {
      const trimmed = line.trim();
      if (!rule.re.test(line)) return;
      // Ignore '?' '.' inside a regex character class like [?.] (not JS optional chaining).
      if (rule.skipInRegexCharClass && /\[[^\]]*\?\.[^\]]*\]/.test(line)) return;
      problems.push(rel + ":" + (i + 1) + " contains " + rule.name + ": " + trimmed);
    });
  });
  return problems;
}

function findCssFallbackProblems(css) {
  const lines = css.split(/\r?\n/);
  const problems = [];
  lines.forEach((line, i) => {
    if (line.indexOf("color-mix(") === -1) return;
    const propMatch = line.match(/([a-z-]+)\s*:[^;]*color-mix\(/);
    if (!propMatch) return;
    const prop = propMatch[1];
    const propRe = new RegExp("\\b" + prop.replace(/[-]/g, "[-]") + "\\s*:", "g");
    const count = (line.match(propRe) || []).length;
    if (count < 2) problems.push("public/css/style.css:" + (i + 1) + " color-mix without same-line fallback for " + prop + ": " + line.trim().slice(0, 160));
  });
  lines.forEach((line, i) => {
    if (/\binset\s*:/.test(line)) problems.push("public/css/style.css:" + (i + 1) + " uses inset without fallback: " + line.trim());
  });
  lines.forEach((line, i) => {
    if (line.indexOf("100dvh") === -1) return;
    if (line.indexOf("100vh") === -1) problems.push("public/css/style.css:" + (i + 1) + " uses 100dvh without 100vh fallback: " + line.trim());
  });
  return problems;
}

test("compat guard: front-end JS avoids banned modern syntax/APIs", () => {
  const problems = [];
  jsFiles.forEach((rel) => { problems.push.apply(problems, findBannedJsProblems(read(rel), rel)); });
  assert.deepEqual(problems, []);
});

test("compat guard: color-mix/inset/100dvh declarations have fallbacks", () => {
  assert.deepEqual(findCssFallbackProblems(read("public/css/style.css")), []);
});

test("compat guard: key interactive controls keep 16px+ font or 44px touch target", () => {
  const css = read("public/css/style.css");
  assert.match(css, /\.fld input,\.fld select,\.fld textarea\{[^}]*font-size:1rem/);
  assert.match(css, /\.aform textarea\{[^}]*font-size:1rem/);
  assert.match(css, /\.dlg input,\.dlg select\{[^}]*font-size:1rem/);
  assert.match(css, /\.btn\{[^}]*min-height:44px/);
});

test("compat guard catches each banned JS API in isolation", () => {
  const cases = [
    "x = AbortSignal.timeout(1000);",
    "s = s.replaceAll('a', 'b');",
    "x = list.at(-1);",
    "x = structuredClone(v);",
    "x = Object.hasOwn(o, 'k');",
    "x ??= y;",
    "try {} catch { x = 1; }"
  ];
  cases.forEach((src) => {
    const p = findBannedJsProblems(src, "fixture.js");
    assert.notDeepEqual(p, [], "compat guard failed to catch: " + src);
  });
});

test("compat guard catches CSS declarations without fallbacks", () => {
  assert.notDeepEqual(findCssFallbackProblems("a{background:color-mix(in srgb,red,blue);}"), []);
  assert.notDeepEqual(findCssFallbackProblems("a{inset:0;}"), []);
  assert.notDeepEqual(findCssFallbackProblems("a{height:100dvh;}"), []);
  assert.deepEqual(findCssFallbackProblems("a{height:100vh;height:100dvh;background:#fff;background:color-mix(in srgb,red,blue);top:0;right:0;bottom:0;left:0;}"), []);
});
