"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

function loadLib(env) {
  const libPath = require.resolve("../lib_http.js");
  const prev = {};
  for (const k of ["PROXY_SECRET", "NODE_ENV"]) { prev[k] = process.env[k]; if (env && Object.prototype.hasOwnProperty.call(env, k)) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; } else { delete process.env[k]; } }
  delete require.cache[libPath];
  const lib = require("../lib_http.js");
  return { lib, restore() { for (const k of Object.keys(prev)) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; } delete require.cache[libPath]; } };
}

test("clientIp falls back to x-forwarded-for when PROXY_SECRET is unset (backward compatible)", () => {
  const { lib, restore } = loadLib({ PROXY_SECRET: undefined });
  try {
    const ip = lib.clientIp({ headers: { "x-forwarded-for": "41.1.2.3, 10.0.0.1", "x-client-ip": "9.9.9.9" }, socket: { remoteAddress: "127.0.0.1" } });
    assert.equal(ip, "41.1.2.3");
  } finally { restore(); }
});

test("clientIp trusts x-client-ip only with correct PROXY_SECRET", () => {
  const { lib, restore } = loadLib({ PROXY_SECRET: "s3cret" });
  try {
    const ip = lib.clientIp({ headers: { "x-proxy-secret": "s3cret", "x-client-ip": "197.200.1.5", "x-forwarded-for": "10.0.0.1" }, socket: { remoteAddress: "127.0.0.1" } });
    assert.equal(ip, "197.200.1.5");
  } finally { restore(); }
});

test("clientIp ignores spoofed x-client-ip when secret is wrong", () => {
  const { lib, restore } = loadLib({ PROXY_SECRET: "s3cret" });
  try {
    const ip = lib.clientIp({ headers: { "x-proxy-secret": "wrong", "x-client-ip": "197.200.1.5", "x-forwarded-for": "41.1.2.3" }, socket: { remoteAddress: "127.0.0.1" } });
    assert.equal(ip, "41.1.2.3");
  } finally { restore(); }
});

test("clientIp ignores spoofed x-client-ip when secret is missing", () => {
  const { lib, restore } = loadLib({ PROXY_SECRET: "s3cret" });
  try {
    const ip = lib.clientIp({ headers: { "x-client-ip": "197.200.1.5", "x-forwarded-for": "41.1.2.3" }, socket: { remoteAddress: "127.0.0.1" } });
    assert.equal(ip, "41.1.2.3");
  } finally { restore(); }
});

test("clientIp with correct secret falls back to normal logic when x-client-ip is missing", () => {
  const { lib, restore } = loadLib({ PROXY_SECRET: "s3cret" });
  try {
    const ip = lib.clientIp({ headers: { "x-proxy-secret": "s3cret", "x-forwarded-for": "41.1.2.3" }, socket: { remoteAddress: "127.0.0.1" } });
    assert.equal(ip, "41.1.2.3");
  } finally { restore(); }
});
