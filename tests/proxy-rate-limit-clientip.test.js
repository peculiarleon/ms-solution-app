"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

function loadRateLimit(env) {
  const prev = {};
  for (const k of ["PROXY_SECRET"]) { prev[k] = process.env[k]; if (env && Object.prototype.hasOwnProperty.call(env, k)) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; } else { delete process.env[k]; } }
  for (const m of ["../rate-limit.js", "../lib_http.js", "../db.js"]) { try { delete require.cache[require.resolve(m)]; } catch {} }
  // db not configured => in-memory fallback
  const rl = require("../rate-limit.js");
  return { rl, restore() { for (const k of Object.keys(prev)) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; } for (const m of ["../rate-limit.js", "../lib_http.js", "../db.js"]) { try { delete require.cache[require.resolve(m)]; } catch {} } } };
}

test("rate limiting keys per real client IP when proxy secret is trusted", async () => {
  const { rl, restore } = loadRateLimit({ PROXY_SECRET: "s3cret" });
  try {
    const mkReq = (clientIp) => ({ headers: { "x-proxy-secret": "s3cret", "x-client-ip": clientIp, "x-forwarded-for": "10.0.0.1" }, socket: { remoteAddress: "127.0.0.1" } });
    // Exhaust limit for client A
    for (let i = 0; i < 3; i++) {
      const r = await rl.limitIp(mkReq("197.10.0.1"), "test-proxy-a", 2, 60000);
      if (i < 2) assert.equal(r.limited, false);
    }
    const limitedA = await rl.limitIp(mkReq("197.10.0.1"), "test-proxy-a", 2, 60000);
    assert.equal(limitedA.limited, true);
    // Different real client B should not be limited by A's bucket
    const b = await rl.limitIp(mkReq("197.10.0.2"), "test-proxy-a", 2, 60000);
    assert.equal(b.limited, false);
  } finally { restore(); }
});

test("rate limiting ignores spoofed x-client-ip without secret (falls back to forwarded/socket)", async () => {
  const { rl, restore } = loadRateLimit({ PROXY_SECRET: "s3cret" });
  try {
    const mkReq = (spoofed, xff) => ({ headers: { "x-client-ip": spoofed, "x-forwarded-for": xff }, socket: { remoteAddress: "127.0.0.1" } });
    // Same real xff, different spoofed x-client-ip => same bucket
    await rl.limitIp(mkReq("1.1.1.1", "41.50.0.9"), "test-proxy-spoof", 1, 60000);
    const r = await rl.limitIp(mkReq("2.2.2.2", "41.50.0.9"), "test-proxy-spoof", 1, 60000);
    assert.equal(r.limited, true);
  } finally { restore(); }
});
