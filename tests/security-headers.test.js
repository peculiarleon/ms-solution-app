"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("../server.js");
const { makeRes, req } = require("./helpers.js");

function run(path, headers={}) {
  const res = makeRes();
  const result = handler(req({url:path, headers, secure:false}), res);
  return Promise.resolve(result).then(()=>res);
}

test("server applies security headers on static and API responses", async () => {
  const a = await run("/");
  assert.equal(a.headers["X-Content-Type-Options"], "nosniff");
  assert.equal(a.headers["X-Frame-Options"], "DENY");
  assert.equal(a.headers["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.ok(a.headers["Permissions-Policy"]);
  assert.ok(a.headers["Content-Security-Policy-Report-Only"]);
  assert.equal(a.headers["Strict-Transport-Security"], undefined);

  const b = await run("/api/me", {"x-forwarded-proto":"https"});
  assert.equal(b.headers["Strict-Transport-Security"], "max-age=31536000; includeSubDomains");
  assert.ok(b.headers["Content-Security-Policy-Report-Only"]);
});
