"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { sanitizeSvg, sanitizeAiText, esc } = require("../sanitize.js");
const { clientIp } = require("../lib_http.js");

test("clientIp prefers x-forwarded-for first entry, then x-real-ip, then remoteAddress", () => {
  assert.equal(clientIp({headers:{"x-forwarded-for":"1.2.3.4, 5.6.7.8"},socket:{remoteAddress:"9.9.9.9"}}), "1.2.3.4");
  assert.equal(clientIp({headers:{"x-real-ip":"2.2.2.2"},socket:{remoteAddress:"9.9.9.9"}}), "2.2.2.2");
  assert.equal(clientIp({headers:{},socket:{remoteAddress:"9.9.9.9"}}), "9.9.9.9");
});

test("sanitizeSvg strips script, foreignObject, event handlers, external hrefs and javascript/data URLs", () => {
  const bad = `<svg viewBox="0 0 10 10" onclick="alert(1)"><script>alert(1)</script><foreignObject><div>hi</div></foreignObject><a href="https://evil.example">x</a><image href="javascript:alert(1)"/><circle cx="5" cy="5" r="2" fill="red" onload="x"/></svg>`;
  const out = sanitizeSvg(bad);
  assert.ok(out.startsWith("<svg"));
  assert.ok(!/script|foreignObject|onclick|onload|javascript:|https:\/\//i.test(out));
  assert.ok(/<circle/.test(out));
  assert.ok(/viewBox/.test(out));
});

test("sanitizeAiText strips script/control chars and event handlers", () => {
  const out = sanitizeAiText("hello\u0000<script>alert(1)</script><img onerror=alert(1)>world");
  assert.ok(!/<script|onerror|alert\(1\)/i.test(out));
  assert.ok(out.includes("hello"));
});

test("esc escapes quotes and apostrophes for HTML contexts", () => {
  assert.equal(esc(`"<x>'&`), "&quot;&lt;x&gt;&#39;&amp;");
});
