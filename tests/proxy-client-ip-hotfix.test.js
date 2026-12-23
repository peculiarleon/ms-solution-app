"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

function loadLib(env) {
  const prev = {};
  for (const k of ["PROXY_SECRET", "DATABASE_URL_POOLED", "DATABASE_URL", "POSTGRES_URL"]) {
    prev[k] = process.env[k];
    if (env && Object.prototype.hasOwnProperty.call(env, k)) {
      if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k];
    } else if (k !== "PROXY_SECRET") {
      // keep DB envs as-is? no, clear DB envs to force in-memory rate-limit fallback
      delete process.env[k];
    } else {
      delete process.env[k];
    }
  }
  for (const p of ["../lib_http.js", "../auth.js", "../rate-limit.js", "../db.js"]) {
    try { delete require.cache[require.resolve(p)]; } catch {}
  }
  const lib = require("../lib_http.js");
  const auth = require("../auth.js");
  const rl = require("../rate-limit.js");
  return {
    lib, auth, rl,
    restore() {
      for (const k of Object.keys(prev)) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; }
      for (const p of ["../lib_http.js", "../auth.js", "../rate-limit.js", "../db.js"]) {
        try { delete require.cache[require.resolve(p)]; } catch {}
      }
    }
  };
}

test("clientIp uses x-client-ip when PROXY_SECRET is set and x-proxy-secret matches", () => {
  const { lib, restore } = loadLib({ PROXY_SECRET: "s3cret" });
  try {
    const ip = lib.clientIp({ headers: { "x-proxy-secret": "s3cret", "x-client-ip": "197.10.0.5", "x-forwarded-for": "1.2.3.4" }, socket: { remoteAddress: "127.0.0.1" } });
    assert.equal(ip, "197.10.0.5");
  } finally { restore(); }
});

test("clientIp ignores spoofed x-client-ip when secret is wrong", () => {
  const { lib, restore } = loadLib({ PROXY_SECRET: "s3cret" });
  try {
    const ip = lib.clientIp({ headers: { "x-proxy-secret": "wrong", "x-client-ip": "197.10.0.5", "x-forwarded-for": "1.2.3.4" }, socket: { remoteAddress: "127.0.0.1" } });
    assert.equal(ip, "1.2.3.4");
  } finally { restore(); }
});

test("clientIp ignores spoofed x-client-ip when secret is missing", () => {
  const { lib, restore } = loadLib({ PROXY_SECRET: "s3cret" });
  try {
    const ip = lib.clientIp({ headers: { "x-client-ip": "197.10.0.5", "x-forwarded-for": "1.2.3.4" }, socket: { remoteAddress: "127.0.0.1" } });
    assert.equal(ip, "1.2.3.4");
  } finally { restore(); }
});

test("clientIp behaviour unchanged when PROXY_SECRET is unset", () => {
  const { lib, restore } = loadLib({ PROXY_SECRET: undefined });
  try {
    const ip = lib.clientIp({ headers: { "x-client-ip": "197.10.0.5", "x-forwarded-for": "1.2.3.4" }, socket: { remoteAddress: "127.0.0.1" } });
    assert.equal(ip, "1.2.3.4");
  } finally { restore(); }
});

test("two different x-client-ip values get separate login buckets (trusted proxy)", async () => {
  const { rl, restore } = loadLib({ PROXY_SECRET: "s3cret" });
  try {
    const reqA = { headers: { "x-proxy-secret": "s3cret", "x-client-ip": "197.10.0.1", "x-forwarded-for": "10.0.0.1" }, socket: { remoteAddress: "127.0.0.1" } };
    const reqB = { headers: { "x-proxy-secret": "s3cret", "x-client-ip": "197.10.0.2", "x-forwarded-for": "10.0.0.1" }, socket: { remoteAddress: "127.0.0.1" } };
    const r1 = await rl.limitIp(reqA, "login:ip", 1, 60000);
    const r2 = await rl.limitIp(reqA, "login:ip", 1, 60000);
    assert.equal(r1.limited, false);
    assert.equal(r2.limited, true);
    const r3 = await rl.limitIp(reqB, "login:ip", 1, 60000);
    assert.equal(r3.limited, false);
  } finally { restore(); }
});

test("same x-client-ip value shares one login bucket (trusted proxy)", async () => {
  const { rl, restore } = loadLib({ PROXY_SECRET: "s3cret" });
  try {
    const req1 = { headers: { "x-proxy-secret": "s3cret", "x-client-ip": "197.10.0.9", "x-forwarded-for": "10.0.0.1" }, socket: { remoteAddress: "127.0.0.1" } };
    const req2 = { headers: { "x-proxy-secret": "s3cret", "x-client-ip": "197.10.0.9", "x-forwarded-for": "10.0.0.2" }, socket: { remoteAddress: "127.0.0.2" } };
    const r1 = await rl.limitIp(req1, "login:ip-shared", 1, 60000);
    const r2 = await rl.limitIp(req2, "login:ip-shared", 1, 60000);
    assert.equal(r1.limited, false);
    assert.equal(r2.limited, true);
  } finally { restore(); }
});
