"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("vercel.json CSP report-only matches security-headers.js", () => {
  const { CSP_REPORT_ONLY } = require("../security-headers.js");
  const vercel = JSON.parse(fs.readFileSync(require.resolve("../vercel.json"), "utf8"));
  const headers = (((vercel.headers || [])[0] || {}).headers) || [];
  const csp = headers.find(h => h.key === "Content-Security-Policy-Report-Only");
  assert.ok(csp, "CSP header missing in vercel.json");
  assert.equal(csp.value, CSP_REPORT_ONLY);
});
