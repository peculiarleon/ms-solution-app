"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
for (const key of Object.keys(require.cache)) {
  if (/server\.js$|db\.js$|auth\.js$|rate-limit\.js$|gemini\.js$|teacher\.js$|community\.js$|past-papers\.js$/.test(key)) delete require.cache[key];
}
const handler = require("../server.js");
const { SECURITY_HEADERS } = require("../security-headers.js");
const { makeRes, req } = require("./helpers.js");

function run(path, headers = {}) {
  return new Promise(resolve => {
    const res = makeRes();
    const end = res.end.bind(res);
    res.end = chunk => { end(chunk); resolve(res); };
    const result = handler(req({ url: path, headers, secure: false }), res);
    if (result && typeof result.catch === "function") result.catch(() => resolve(res));
  });
}

const staticPaths = [
  "/",
  "/index.html",
  "/teacher.html",
  "/past-papers.html",
  "/js/app.js",
  "/css/style.css",
  "/data/lessons.js",
  "/vendor/katex/katex.min.css",
  "/vendor/katex/fonts/KaTeX_Main-Regular.woff2",
  "/pics/pupil-1.jpg",
  "/og-image.png"
];

const vercelSources = [
  "/",
  "/index.html",
  "/teacher.html",
  "/past-papers.html",
  "/js/(.*)",
  "/css/(.*)",
  "/data/(.*)",
  "/vendor/(.*)",
  "/pics/(.*)",
  "/og-image.png",
  "/favicon.ico",
  "/robots.txt"
];

test("server sends no-cache and an ETag for every static file type", async () => {
  for (const path of staticPaths) {
    const res = await run(path);
    assert.equal(res.statusCode, 200, path);
    assert.equal(res.headers["Cache-Control"], "no-cache", path);
    assert.match(res.headers["ETag"] || "", /^"[a-f0-9]{64}"$/, path);
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
      assert.equal(res.headers[key], value, path + " security header " + key);
    }
  }
  const pastPapers = await run("/past-papers.html");
  assert.equal(pastPapers.headers["X-Robots-Tag"], "noindex");
});

test("server answers conditional static requests with 304", async () => {
  const first = await run("/index.html");
  const second = await run("/index.html", { "if-none-match": first.headers["ETag"] });
  assert.equal(second.statusCode, 304);
  assert.equal(second.body, "");
  assert.equal(second.headers["Cache-Control"], "no-cache");
  assert.equal(second.headers["ETag"], first.headers["ETag"]);
});

test("vercel.json cache headers match server.js and keep Phase 1 security headers", () => {
  const cfg = JSON.parse(fs.readFileSync(require.resolve("../vercel.json"), "utf8"));
  const expected = handler._test.STATIC_CACHE;
  for (const source of vercelSources) {
    const group = (cfg.headers || []).find(entry => entry.source === source);
    assert.ok(group, "missing vercel header group: " + source);
    const cache = group.headers.find(header => header.key === "Cache-Control");
    assert.ok(cache, "missing Cache-Control for " + source);
    assert.equal(cache.value, expected, source);
  }
  const globalHeaders = ((cfg.headers || [])[0] || {}).headers || [];
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    const header = globalHeaders.find(entry => entry.key === key);
    assert.ok(header, "missing global security header: " + key);
    assert.equal(header.value, value, "weakened global security header: " + key);
  }
  const allValues = (cfg.headers || []).flatMap(group => (group.headers || []).map(header => String(header.value || "")));
  assert.ok(!allValues.some(value => value.includes("immutable") || value.includes("max-age=31536000")), "no long-lived static caching");
});

test("version banner uses declarative markup and safe DOM updates", () => {
  const root = path.join(__dirname, "..");
  const script = fs.readFileSync(path.join(root, "public/js/version-check.js"), "utf8");
  for (const unsafe of ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "new Function("]) {
    assert.ok(!script.includes(unsafe), "unsafe DOM update in version-check.js: " + unsafe);
  }
  for (const file of ["public/index.html", "public/teacher.html", "public/past-papers.html"]) {
    const html = fs.readFileSync(path.join(root, file), "utf8");
    assert.match(html, /<meta name="build" content="">/, file);
    assert.match(html, /src="\/js\/version-check\.js"/, file);
    assert.match(html, /A new version is available\. Tap to refresh/, file);
    assert.match(html, /id="versionRefresh"/, file);
  }
});

test("no service worker is registered or shipped", () => {
  const root = path.join(__dirname, "..");
  for (const name of ["sw.js", "service-worker.js", "public/sw.js", "public/service-worker.js", "public/manifest.json"]) {
    assert.ok(!fs.existsSync(path.join(root, name)), "unexpected file: " + name);
  }
  const files = ["public/index.html", "public/teacher.html", "public/past-papers.html", "public/js/app.js", "public/js/teacher.js", "public/js/past-papers.js", "public/js/version-check.js"];
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    assert.ok(!/serviceWorker|service-worker|workbox/i.test(source), "service worker reference in " + file);
  }
});
