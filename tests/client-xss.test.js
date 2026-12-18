"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function loadClientHelpers() {
  const src = fs.readFileSync(require.resolve("../public/js/app.js"), "utf8");
  const pick = (start, end) => {
    const a = src.indexOf(start);
    const b = src.indexOf(end, a);
    if (a < 0 || b < 0) throw new Error("missing block: " + start);
    return src.slice(a, b).trimEnd();
  };
  const esc = pick("  function esc(x) {", "\n  function initials(");
  const md = pick("  function md(t) {", "\n  function renderDiagram(");
  const sanitizeSvg = pick("  function sanitizeSvg(svg) {", "\n  function renderDiagram(");
  const renderDiagram = pick("  function renderDiagram(d) {", "\n  function ask(");
  const code = `
    function renderMath(s){ return s; }
    ${esc}
    ${md}
    ${sanitizeSvg}
    ${renderDiagram}
    module.exports = { esc, md, sanitizeSvg, renderDiagram };
  `;
  const sandbox = { module: { exports: {} }, exports: {}, console, String, RegExp, Array, Math, JSON };
  vm.runInNewContext(code, sandbox, { filename: "client-helpers.vm.js" });
  return sandbox.module.exports;
}

const H = loadClientHelpers();

test("client esc escapes HTML-significant chars and quotes", () => {
  assert.equal(H.esc(`<img src=x onerror=alert(1)>`), "&lt;img src=x onerror=alert(1)&gt;");
  assert.equal(H.esc(`"x"&`), "&quot;x&quot;&amp;");
});

test("client md escapes raw HTML/script tags and renders text", () => {
  const out = H.md("Hello <script>alert(1)</script> **bold**");
  assert.ok(!out.includes("<script>"));
  assert.ok(out.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.match(out, /<strong>bold<\/strong>/);
});

test("client md neutralizes javascript: links and raw HTML handlers (no executable markup)", () => {
  const out = H.md("[x](javascript:alert(1)) ![x](javascript:alert(1)) <img src=x onerror=alert(1)>");
  assert.ok(!/<a\s+[^>]*href\s*=\s*"?javascript:/i.test(out));
  assert.ok(!/<img\s+[^>]*src\s*=\s*"?javascript:/i.test(out));
  assert.ok(out.includes("&lt;img src=x onerror=alert(1)&gt;")); // raw html escaped as text
});

test("client sanitizeSvg blocks nested/obfuscated XSS payloads", () => {
  const payloads = [
    `<svg onload="alert(1)"><g><circle cx="1" cy="1" r="1"/></g></svg>`,
    `<svg><scr<script>ipt>alert(1)</script></svg>`,
    `<svg><a href="javascript:alert(1)"><text x="1" y="1">x</text></a></svg>`,
    `<svg><image href="JaVaScRiPt:alert(1)"/></svg>`,
    `<svg><foreignObject><body onload=alert(1)></body></foreignObject></svg>`,
    `<svg><style>body{}</style><circle cx="1" cy="1" r="1"/></svg>`,
  ];
  for (const p of payloads) {
    const out = H.sanitizeSvg(p);
    assert.ok(!/script|onload|javascript:|foreignObject|onerror|<style/i.test(out), out);
  }
});

test("client renderDiagram renders safe SVG only", () => {
  const out = H.renderDiagram({ kind: "svg", svg: `<svg viewBox="0 0 1 1"><script>alert(1)</script><circle cx="1" cy="1" r="1"/></svg>` });
  assert.match(out, /<figure class="aidiagram">/);
  assert.ok(!/script/i.test(out));
  assert.match(out, /<circle/);
});

test("client renderDiagram escapes image metadata and allowlists mime", () => {
  const out = H.renderDiagram({ kind: "image", mimeType: 'image/png" onerror="alert(1)', data: "QUJD", alt: 'x" onload="alert(1)' });
  assert.ok(!/\sonerror\s*=\s*"alert\(1\)"/i.test(out));
  assert.ok(!/\sonload\s*=\s*"alert\(1\)"/i.test(out));
  assert.match(out, /alt="x&quot; onload=&quot;alert\(1\)"/);
  assert.match(out, /src="data:image\/png;base64,QUJD"/);
  assert.ok(!/image\/png\" onerror/i.test(out));
});
