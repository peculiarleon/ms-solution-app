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

test("compat guard: front-end JS avoids banned modern syntax/APIs", () => {
  const banned = [
    // Optional chaining/nullish coalescing are outside the conservative support floor for older Safari/Chromium.
    { name: "optional chaining (?.)", re: /\?\.(?!\d)/, skipInRegexCharClass: true },
    { name: "nullish coalescing (??)", re: /\?\?(?!=)/ },
    { name: "logical assignment (??= ||= &&=)", re: /(\?\?=|\|\|=|&&=)/ },
    { name: "optional catch binding", re: /\bcatch\s*\{/ },
    { name: "String.prototype.replaceAll", re: /\.replaceAll\s*\(/ },
    { name: "Array.prototype.at()", re: /\bat\s*\(/, skipPropertyAt: true },
    { name: "Object.hasOwn", re: /\bObject\.hasOwn\s*\(/ },
    { name: "structuredClone", re: /\bstructuredClone\s*\(/ },
    { name: "AbortSignal.timeout", re: /\bAbortSignal\.timeout\s*\(/ },
    { name: "Promise.any", re: /\bPromise\.any\s*\(/ },
    { name: "Object.fromEntries", re: /\bObject\.fromEntries\s*\(/ },
    { name: "Array.prototype.findLast/findLastIndex/toSorted/toReversed/toSpliced/with", re: /\.(findLast|findLastIndex|toSorted|toReversed|toSpliced|with)\s*\(/ }
  ];
  const problems = [];
  jsFiles.forEach((rel) => {
    const src = read(rel);
    const lines = src.split(/\r?\n/);
    banned.forEach((rule) => {
      lines.forEach((line, i) => {
        const trimmed = line.trim();
        if (!rule.re.test(line)) return;
        // Ignore '?' '.' inside a regex character class like [?.] (not JS optional chaining).
        if (rule.skipInRegexCharClass && /\[[^\]]*\?\.[^\]]*\]/.test(line)) return;
        // Ignore .at( only when not a property access (handled by regex) - keep as property access check.
        if (rule.skipPropertyAt && !/\.at\s*\(/.test(line)) return;
        problems.push(rel + ":" + (i + 1) + " contains " + rule.name + ": " + trimmed);
      });
    });
  });
  assert.deepEqual(problems, []);
});

test("compat guard: color-mix/inset/100dvh declarations have fallbacks", () => {
  const css = read("public/css/style.css");
  const lines = css.split(/\r?\n/);
  const problems = [];
  const needsColorMixFallback = /background\s*:|border-color\s*:|box-shadow\s*:|outline\s*:|background-color\s*:/;

  lines.forEach((line, i) => {
    const t = line.trim();
    if (!t || t.startsWith("/*")) return;
    // color-mix: line should also contain a fallback earlier in same block is hard to detect by line;
    // enforce "same line has no color-mix-only" by requiring a preceding plain declaration in same selector block.
    // Simpler: require that a color-mix usage appears as the second declaration form "prop: fallback; prop: ...color-mix..."
    // We check by looking for "color-mix(" and ensuring the same line contains TWO occurrences of the property name OR
    // appears after a fallback on same line prefix. Instead: detect a single-declaration segment containing color-mix
    // without a preceding same-property fallback segment in the same line/block chunk.
  });

  // Line-based check: any line containing color-mix must contain it twice? No. Our style uses "prop: fallback; prop: color-mix(...)" on same line.
  lines.forEach((line, i) => {
    if (line.indexOf("color-mix(") === -1) return;
    // acceptable if line has the property twice (fallback + color-mix) OR is inside a comment
    const propMatch = line.match(/([a-z-]+)\s*:[^;]*color-mix\(/);
    if (!propMatch) return;
    const prop = propMatch[1];
    const propRe = new RegExp("\\b" + prop.replace(/[-]/g, "[-]") + "\\s*:", "g");
    const count = (line.match(propRe) || []).length;
    if (count < 2) problems.push("public/css/style.css:" + (i + 1) + " color-mix without same-line fallback for " + prop + ": " + line.trim().slice(0, 160));
  });

  // inset: must not appear (we require top/right/bottom/left fallback form). Fail if any 'inset:' remains.
  lines.forEach((line, i) => {
    if (/\binset\s*:/.test(line)) problems.push("public/css/style.css:" + (i + 1) + " uses inset without fallback: " + line.trim());
  });

  // 100dvh: every line containing 100dvh must also contain 100vh fallback in same line (we use two declarations).
  lines.forEach((line, i) => {
    if (line.indexOf("100dvh") === -1) return;
    if (line.indexOf("100vh") === -1) problems.push("public/css/style.css:" + (i + 1) + " uses 100dvh without 100vh fallback: " + line.trim());
  });

  assert.deepEqual(problems, []);
});

test("compat guard: key interactive controls keep 16px+ font or 44px touch target", () => {
  const css = read("public/css/style.css");
  assert.match(css, /\.fld input,\.fld select,\.fld textarea\{[^}]*font-size:1rem/);
  assert.match(css, /\.aform textarea\{[^}]*font-size:1rem/);
  assert.match(css, /\.dlg input,\.dlg select\{[^}]*font-size:1rem/);
  assert.match(css, /\.btn\{[^}]*min-height:44px/);
});
