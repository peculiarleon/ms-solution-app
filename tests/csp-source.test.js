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

test("teacher route does not weaken Phase 1 security headers", () => {
  const vercel = JSON.parse(fs.readFileSync(require.resolve("../vercel.json"), "utf8"));
  const globalHeaders = ((vercel.headers || [])[0] || {}).headers || [];
  const teacherOverrides = (vercel.headers || []).filter(h => String(h.source || "").includes("teacher"));
  assert.equal(teacherOverrides.length, 0, "no teacher-specific header overrides");
  const keys = globalHeaders.map(h => h.key);
  for (const required of ["Content-Security-Policy-Report-Only", "X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Permissions-Policy", "Cross-Origin-Opener-Policy", "Cross-Origin-Resource-Policy"]) {
    assert.ok(keys.includes(required), "missing global security header: " + required);
  }
  const teacherRewrite = (vercel.rewrites || []).find(r => String(r.source || "").startsWith("/api/teacher/"));
  assert.ok(teacherRewrite, "teacher API rewrite present");
  assert.equal(teacherRewrite.destination, "/api/index");
});
