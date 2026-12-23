"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

async function loadWorker() {
  const mod = await import(pathToFileURL(path.resolve(__dirname, "../cloudflare/proxy-worker.js")).href);
  return mod;
}

const ORIGIN = "https://ms-solution.vercel.app";
const PROXY = "https://ms-solution-proxy.workers.dev";

test("proxy worker buildUpstreamRequest rewrites headers and forwards to origin", async () => {
  const w = await loadWorker();
  const env = { ORIGIN_URL: ORIGIN, PROXY_SECRET: "shh" };
  const req = new Request(PROXY + "/api/login?x=1", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "origin": PROXY,
      "referer": PROXY + "/index.html?x=1",
      "x-forwarded-for": "1.2.3.4",
      "x-real-ip": "1.2.3.4",
      "x-client-ip": "spoofed",
      "x-proxy-secret": "spoofed",
      "x-forwarded-host": "evil.com",
      "x-forwarded-proto": "http",
      "cf-connecting-ip": "197.100.20.30",
      "cookie": "fs_session=abc; fs_csrf=def"
    },
    body: JSON.stringify({ email: "a@b.com" })
  });

  const upstreamReq = await w.buildUpstreamRequest(req, env);
  assert.equal(upstreamReq.url, ORIGIN + "/api/login?x=1");
  assert.equal(upstreamReq.method, "POST");
  assert.equal(upstreamReq.headers.get("host"), "ms-solution.vercel.app");
  assert.equal(upstreamReq.headers.get("x-forwarded-host"), "ms-solution.vercel.app");
  assert.equal(upstreamReq.headers.get("x-forwarded-proto"), "https");
  assert.equal(upstreamReq.headers.get("origin"), ORIGIN);
  assert.equal(upstreamReq.headers.get("referer"), ORIGIN + "/index.html?x=1");
  assert.equal(upstreamReq.headers.get("x-client-ip"), "197.100.20.30");
  assert.equal(upstreamReq.headers.get("x-proxy-secret"), "shh");
  assert.equal(upstreamReq.headers.get("x-forwarded-for"), null);
  assert.equal(upstreamReq.headers.get("x-real-ip"), null);
  // CF-Connecting-IP is only used to derive X-Client-IP; it may be forwarded as a CF header,
  // but the real client IP for app logic comes from X-Client-IP + secret.
  assert.equal(upstreamReq.headers.get("cookie"), "fs_session=abc; fs_csrf=def");
  const body = await upstreamReq.text();
  assert.match(body, /"email":"a@b.com"/);
});

test("proxy worker rewrites Location header to proxy host", async () => {
  const w = await loadWorker();
  const env = { ORIGIN_URL: ORIGIN, PROXY_SECRET: "shh" };
  const req = new Request(PROXY + "/login", { method: "GET" });
  const fakeFetch = async (upstreamReq) => {
    assert.equal(new URL(upstreamReq.url).origin, ORIGIN);
    return new Response(null, { status: 302, headers: { "Location": ORIGIN + "/teacher.html?ok=1" } });
  };
  const res = await w.proxyFetch(req, env, fakeFetch);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("Location"), PROXY + "/teacher.html?ok=1");
});

test("proxy worker strips Domain from Set-Cookie but keeps other attributes", async () => {
  const w = await loadWorker();
  const env = { ORIGIN_URL: ORIGIN, PROXY_SECRET: "shh" };
  const req = new Request(PROXY + "/api/login", { method: "POST" });
  const h = new Headers();
  h.append("Set-Cookie", "fs_session=abc; Path=/; HttpOnly; Secure; SameSite=Lax; Domain=ms-solution.vercel.app");
  h.append("Set-Cookie", "fs_csrf=def; Path=/; Secure; SameSite=Lax; Domain=ms-solution.vercel.app");
  h.set("Content-Type", "application/json");
  const fakeFetch = async () => new Response('{"ok":true}', { status: 200, headers: h });
  const res = await w.proxyFetch(req, env, fakeFetch);
  const cookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get("Set-Cookie")];
  assert.equal(cookies.length, 2);
  assert.match(cookies[0], /fs_session=abc/);
  assert.match(cookies[0], /HttpOnly/);
  assert.match(cookies[0], /Secure/);
  assert.doesNotMatch(cookies[0], /Domain=/i);
  assert.match(cookies[1], /fs_csrf=def/);
  assert.doesNotMatch(cookies[1], /Domain=/i);
});

test("proxy worker forces no-store for /api and preserves security headers", async () => {
  const w = await loadWorker();
  const env = { ORIGIN_URL: ORIGIN, PROXY_SECRET: "shh" };
  const req = new Request(PROXY + "/api/me", { method: "GET" });
  const fakeFetch = async (upstreamReq) => {
    assert.equal(new URL(upstreamReq.url).origin, ORIGIN);
    return new Response('{"user":null}', {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=999",
        "Content-Security-Policy-Report-Only": "default-src 'self'",
        "Strict-Transport-Security": "max-age=31536000"
      }
    });
  };
  const res = await w.proxyFetch(req, env, fakeFetch);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(res.headers.get("Content-Security-Policy-Report-Only"), "default-src 'self'");
  assert.equal(res.headers.get("Strict-Transport-Security"), "max-age=31536000");
});

test("proxy worker uses no-cache for HTML but passes through static asset Cache-Control", async () => {
  const w = await loadWorker();
  const env = { ORIGIN_URL: ORIGIN, PROXY_SECRET: "shh" };

  const htmlReq = new Request(PROXY + "/teacher.html", { method: "GET" });
  const htmlRes = await w.proxyFetch(htmlReq, env, async () => new Response("<html></html>", { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=600" } }));
  assert.equal(htmlRes.headers.get("Cache-Control"), "no-cache");

  const rootReq = new Request(PROXY + "/", { method: "GET" });
  const rootRes = await w.proxyFetch(rootReq, env, async () => new Response("<html></html>", { status: 200, headers: { "Content-Type": "text/html", "Cache-Control": "public, max-age=600" } }));
  assert.equal(rootRes.headers.get("Cache-Control"), "no-cache");

  const jsReq = new Request(PROXY + "/js/app.js", { method: "GET" });
  const jsRes = await w.proxyFetch(jsReq, env, async () => new Response("console.log(1)", { status: 200, headers: { "Content-Type": "application/javascript", "Cache-Control": "public, max-age=31536000, immutable" } }));
  assert.equal(jsRes.headers.get("Cache-Control"), "public, max-age=31536000, immutable");

  const cssReq = new Request(PROXY + "/css/style.css", { method: "GET" });
  const cssRes = await w.proxyFetch(cssReq, env, async () => new Response("body{}", { status: 200, headers: { "Content-Type": "text/css", "Cache-Control": "public, max-age=86400" } }));
  assert.equal(cssRes.headers.get("Cache-Control"), "public, max-age=86400");

  const imgReq = new Request(PROXY + "/og-image.png", { method: "GET" });
  const imgRes = await w.proxyFetch(imgReq, env, async () => new Response("png", { status: 200, headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600" } }));
  assert.equal(imgRes.headers.get("Cache-Control"), "public, max-age=3600");
});

test("proxy worker returns 500 when ORIGIN_URL missing", async () => {
  const w = await loadWorker();
  const req = new Request(PROXY + "/", { method: "GET" });
  const res = await w.proxyFetch(req, {}, async () => { throw new Error("should not call"); });
  assert.equal(res.status, 500);
});

test("SSRF/open-proxy: hostile paths never fetch off-origin and never leak secret", async () => {
  const w = await loadWorker();
  const env = { ORIGIN_URL: ORIGIN, PROXY_SECRET: "topsecret" };
  const cases = [
    PROXY + "//evil.com/x",
    PROXY + "/\\evil.com",
    PROXY + "/%2f%2fevil.com",
    PROXY + "/@evil.com",
    PROXY + "///evil.com",
    PROXY + "/a/../..//evil.com",
    PROXY + "/foo/../../%2e%2e/evil",
    "http://evil.com/absolute-form",
    PROXY + "/redirect?next=//evil.com",
  ];

  for (const url of cases) {
    let called = null;
    const fakeFetch = async (upstreamReq) => {
      called = upstreamReq.url;
      return new Response("ok", { status: 200, headers: { "Content-Type": "text/plain" } });
    };
    const res = await w.proxyFetch(new Request(url, { method: "GET", headers: { "x-proxy-secret": "attacker", "x-client-ip": "1.2.3.4" } }), env, fakeFetch);
    if (called) {
      const u = new URL(called);
      assert.equal(u.origin, new URL(ORIGIN).origin, "must not fetch off-origin for " + url + " -> " + called);
      // Secret must only go to ORIGIN_URL; and we only fetch ORIGIN_URL.
      // (header checked in next test; this proves no other host)
    } else {
      assert.equal(res.status, 400, "bad URL should return 400 without fetch: " + url);
    }
  }
});

test("X-Proxy-Secret is only sent to ORIGIN_URL and client-supplied secret is dropped", async () => {
  const w = await loadWorker();
  const env = { ORIGIN_URL: ORIGIN, PROXY_SECRET: "topsecret" };
  let seen;
  const req = new Request(PROXY + "/api/login", {
    method: "POST",
    headers: { "Origin": PROXY, "X-Proxy-Secret": "attacker-value", "X-Client-IP": "9.9.9.9", "X-Forwarded-For": "9.9.9.9", "X-Real-IP": "9.9.9.9", "CF-Connecting-IP": "41.77.0.5" },
    body: "{}"
  });
  const res = await w.proxyFetch(req, env, async (upstreamReq) => {
    seen = upstreamReq;
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  });
  assert.equal(res.status, 200);
  assert.equal(new URL(seen.url).origin, ORIGIN);
  assert.equal(seen.headers.get("x-proxy-secret"), "topsecret");
  assert.equal(seen.headers.get("x-client-ip"), "41.77.0.5");
  assert.equal(seen.headers.get("x-forwarded-for"), null);
  assert.equal(seen.headers.get("x-real-ip"), null);
});

test("rewriteRequestHeaders drops all X-Forwarded-* client headers and rebuilds safe ones", async () => {
  const w = await loadWorker();
  const env = { ORIGIN_URL: ORIGIN, PROXY_SECRET: "shh" };
  const req = new Request(PROXY + "/api/me", {
    headers: {
      "X-Forwarded-For": "8.8.8.8",
      "X-Forwarded-Host": "evil.com",
      "X-Forwarded-Proto": "http",
      "X-Forwarded-Port": "1234",
      "X-Real-IP": "8.8.8.8",
      "X-Client-IP": "8.8.8.8",
      "X-Proxy-Secret": "evil",
      "CF-Connecting-IP": "196.1.2.3"
    }
  });
  const upstreamReq = await w.buildUpstreamRequest(req, env);
  assert.equal(upstreamReq.headers.get("x-forwarded-for"), null);
  assert.equal(upstreamReq.headers.get("x-forwarded-port"), null);
  assert.equal(upstreamReq.headers.get("x-forwarded-host"), "ms-solution.vercel.app");
  assert.equal(upstreamReq.headers.get("x-forwarded-proto"), "https");
  assert.equal(upstreamReq.headers.get("x-real-ip"), null);
  assert.equal(upstreamReq.headers.get("x-client-ip"), "196.1.2.3");
  assert.equal(upstreamReq.headers.get("x-proxy-secret"), "shh");
});
