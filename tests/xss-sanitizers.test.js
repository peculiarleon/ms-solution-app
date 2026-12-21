"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { sanitizeSvg, sanitizeAiText, esc } = require("../sanitize.js");

test("sanitizeSvg blocks real XSS payloads and obfuscated variants", () => {
  const payloads = [
    `<svg onload=alert(1)><circle cx="1" cy="1" r="1"/></svg>`,
    `<svg><script>alert(1)</script><circle cx="1" cy="1" r="1"/></svg>`,
    `<svg><a href="javascript:alert(1)"><text x="1" y="1">x</text></a></svg>`,
    `<svg><image href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=="/></svg>`,
    `<svg><foreignObject><div xmlns="http://www.w3.org/1999/xhtml"><img src=x onerror=alert(1)></div></foreignObject></svg>`,
    `<svg><animate attributeName="onload" values="alert(1)"/></svg>`,
    `<svg><a xlink:href="https://evil.example"><text x="1" y="1">x</text></a></svg>`,
    `<svg><use href="https://evil.example#x"/></svg>`,
  ];
  for (const p of payloads) {
    const out = sanitizeSvg(p);
    assert.ok(!/script|onload|onerror|javascript:|foreignObject|xlink:href|https?:\/\/evil\.example|data:text\/html/i.test(out), out);
  }
});

test("sanitizeSvg keeps safe local fragment refs and basic shapes", () => {
  const ok = `<svg viewBox="0 0 10 10" xmlns="http://www.w3.org/2000/svg"><defs><marker id="m"></marker></defs><circle cx="5" cy="5" r="2" fill="red"/><use href="#m"/></svg>`;
  const out = sanitizeSvg(ok);
  assert.match(out, /<svg[\s\S]*<\/svg>/);
  assert.match(out, /<circle/);
  assert.match(out, /href="#m"|href='#m'/);
});

test("sanitizeAiText strips control chars and dangerous tags/handlers", () => {
  const payloads = [
    "hi\u0000<script>alert(1)</script>",
    "<img src=x onerror=alert(1)>",
    "<iframe src='javascript:alert(1)'></iframe>",
    "<object data='x'></object><embed src='x'>"
  ];
  for (const p of payloads) {
    const out = sanitizeAiText(p);
    assert.ok(!/script|onerror|iframe|object|embed|javascript:/i.test(out));
    assert.ok(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(out));
  }
});

test("esc neutralises HTML attribute/text injection payloads", () => {
  assert.equal(esc(`" onmouseover="alert(1)`), "&quot; onmouseover=&quot;alert(1)");
  assert.equal(esc(`<svg onload=alert(1)>`), "&lt;svg onload=alert(1)&gt;");
});
