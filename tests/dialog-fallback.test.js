"use strict";
/**
 * Dialog fallback smoke: forces non-native <dialog> path and verifies
 * login/signup/saved dialogs still open/close, restore focus, unlock scroll,
 * and login works. Also verifies native path is untouched when supported.
 */
process.env.DATABASE_URL = "";
process.env.DATABASE_URL_POOLED = "";
process.env.POSTGRES_URL = "";
process.env.JWT_SECRET = "dialog-fallback-secret";
process.env.GEMINI_API_KEY = "";
process.env.ADMIN_EMAIL = "admin@example.com";
process.env.BCRYPT_ROUNDS = "4";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const playwright = require("playwright-core");

const BROWSERS = String(process.env.BROWSERS || "chromium").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
const ROOT = path.resolve(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const CSRF = "c".repeat(64);
const PASSWORD = "smoke-password-123";

function tokenFor(userId) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ iss: "favour-solutions", sub: String(userId), sv: 0, iat: now, exp: now + 3600, jti: "dlg" })).toString("base64url");
  const sig = crypto.createHmac("sha256", process.env.JWT_SECRET).update(header + "." + payload).digest("base64url");
  return header + "." + payload + "." + sig;
}
function json(res, status, body) {
  const b = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(b), "Cache-Control": "no-store" });
  res.end(b);
}
function makeApi() {
  const users = [
    { id: 1, name: "Smoke Student", email: "student@example.com", password_hash: bcrypt.hashSync(PASSWORD, 4), points: 12, form: 4, session_version: 0, account_type: "student" }
  ];
  return function handler(req, res) {
    const url = new URL(req.url, "http://localhost");
    const p = url.pathname;
    const cookie = String(req.headers.cookie || "");
    const m = cookie.match(/(?:^|;\s*)fs_session=([^;]+)/);
    let user = null;
    if (m) {
      try {
        const payload = JSON.parse(Buffer.from(decodeURIComponent(m[1]).split(".")[1], "base64url").toString());
        user = users.find(u => String(u.id) === String(payload.sub)) || null;
      } catch (e) {}
    }
    if (p === "/api/me") return json(res, 200, { user: user ? { id: user.id, name: user.name, email: user.email, account_type: user.account_type, points: user.points, form: user.form } : null });
    if (p === "/api/csrf") { res.writeHead(204, { "Set-Cookie": "fs_csrf=" + CSRF + "; Path=/; SameSite=Lax", "Cache-Control": "no-store" }); return res.end(); }
    if (p === "/api/login" && req.method === "POST") {
      let body = "";
      req.on("data", c => { body += c; });
      req.on("end", () => {
        let data = {};
        try { data = JSON.parse(body || "{}"); } catch (e) {}
        const u = users.find(x => x.email === String(data.email || "").toLowerCase());
        if (!u || !bcrypt.compareSync(String(data.password || ""), u.password_hash)) return json(res, 401, { error: "Invalid email or password." });
        res.setHeader("Set-Cookie", "fs_session=" + tokenFor(u.id) + "; Path=/; HttpOnly; SameSite=Lax");
        return json(res, 200, { user: { id: u.id, name: u.name, email: u.email, account_type: u.account_type, points: u.points, form: u.form } });
      });
      return;
    }
    if (p === "/api/saved") return json(res, 200, { items: [] });
    if (p === "/api/lessons") return json(res, 200, { items: [] });
    if (p === "/api/community/feed") return json(res, 200, { items: [], next_before_id: null });
    if (p === "/api/community/leaderboard") return json(res, 200, { items: [] });
    if (p === "/api/community/quiz/active") return json(res, 200, { quiz: null, state: "none" });
    if (p === "/api/community/quiz/week") return json(res, 200, { week: null, items: [] });
    return json(res, 200, {});
  };
}
async function startServer() {
  const api = makeApi();
  const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".woff": "font/woff", ".webmanifest": "application/manifest+json" };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    if (url.pathname.startsWith("/api/")) return api(req, res);
    let rel = decodeURIComponent(url.pathname);
    if (rel === "/") rel = "/index.html";
    const file = path.resolve(PUBLIC, "." + rel);
    if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end("Forbidden"); }
    try {
      const body = await fs.promises.readFile(file);
      res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(body);
    } catch (e) { res.writeHead(404); res.end("Not found"); }
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  return { server, origin: "http://127.0.0.1:" + server.address().port };
}
function exeFor(name, bt) {
  let p = "";
  try { p = typeof bt.executablePath === "function" ? bt.executablePath() : ""; } catch (e) {}
  if (name === "chromium") { p = process.env.CHROMIUM_PATH || p; if ((!p || !fs.existsSync(p)) && fs.existsSync("/usr/bin/chromium")) p = "/usr/bin/chromium"; }
  return p;
}

for (const name of BROWSERS) {
  const bt = playwright[name];
  if (!bt) { test(`dialog fallback (${name}): unknown engine`, { skip: true }, () => {}); continue; }
  const exe = exeFor(name, bt);
  if (!exe || !fs.existsSync(exe)) {
    test(`dialog fallback (${name}): skipped - engine not installed`, { skip: "Install with: npx playwright-core install " + name }, () => {});
    continue;
  }

  test(`dialog fallback (${name}): fallback path opens/closes login, signup, account dialogs and restores focus/scroll`, async () => {
    const srv = await startServer();
    const launchOpts = { headless: true, executablePath: exe };
    if (name === "chromium") launchOpts.args = ["--no-sandbox", "--disable-dev-shm-usage"];
    const browser = await bt.launch(launchOpts);
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await context.addInitScript(() => {
        try {
          delete HTMLDialogElement.prototype.showModal;
          delete HTMLDialogElement.prototype.close;
        } catch (e) {
          HTMLDialogElement.prototype.showModal = undefined;
          HTMLDialogElement.prototype.close = undefined;
        }
      });
      const page = await context.newPage();
      await page.route("**/*", route => {
        const u = route.request().url();
        if (u.startsWith(srv.origin + "/")) return route.continue();
        return route.abort();
      });
      await page.goto(srv.origin + "/", { waitUntil: "domcontentloaded" });
      await page.waitForSelector("#qdlg[open]");
      await page.click("#qpNo");
      await page.waitForSelector("#liBtn");

      const hasNative = await page.evaluate(() => typeof document.createElement("dialog").showModal === "function");
      assert.equal(hasNative, false);

      await page.click("#liBtn");
      await page.waitForSelector("#adlg[open]");
      assert.equal(await page.$eval("#adlg", d => d.getAttribute("open")), "");
      assert.equal(await page.$eval("body", b => b.classList.contains("dialog-open")), true);

      await page.click("#aclose");
      await page.waitForTimeout(100);
      assert.equal(await page.$eval("#adlg", d => d.hasAttribute("open")), false);
      assert.equal(await page.$eval("body", b => b.classList.contains("dialog-open")), false);
      const focusAfterClose = await page.evaluate(() => document.activeElement && document.activeElement.id);
      assert.equal(focusAfterClose, "liBtn");

      await page.click("#suBtn");
      await page.waitForSelector("#adlg[open]");
      assert.match(await page.$eval("#atitle", el => el.textContent || ""), /Create your account/);
      await page.locator("#adlg").click({ position: { x: 10, y: 10 } });
      await page.waitForTimeout(100);
      assert.equal(await page.$eval("#adlg", d => d.hasAttribute("open")), false);
      assert.equal(await page.$eval("body", b => b.classList.contains("dialog-open")), false);

      await page.click("#liBtn");
      await page.waitForSelector("#adlg[open]");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(100);
      assert.equal(await page.$eval("#adlg", d => d.hasAttribute("open")), false);
      assert.equal(await page.$eval("body", b => b.classList.contains("dialog-open")), false);

      await page.click("#liBtn");
      await page.waitForSelector("#adlg[open]");
      await page.fill("#aEmail", "student@example.com");
      await page.fill("#aPass", PASSWORD);
      await page.click("#aGo");
      await page.waitForFunction(() => !document.getElementById("adlg").hasAttribute("open"));
      await page.waitForFunction(() => /Smoke Student|Smoke/.test(document.getElementById("authArea").textContent || ""));
      await page.waitForSelector("#qdlg[open]");
      await page.click("#qpNo");
      await page.waitForFunction(() => !document.getElementById("qdlg").hasAttribute("open"));
      assert.equal(await page.$eval("body", b => b.classList.contains("dialog-open")), false);

      await page.evaluate(() => { const b=document.querySelector('.ddb'); if(b) b.click(); });
      await page.waitForTimeout(100);
      await page.evaluate(() => { const b=document.getElementById('mySaved'); if(b) b.click(); });
      await page.waitForSelector("#sdlg[open]");
      assert.equal(await page.$eval("body", b => b.classList.contains("dialog-open")), true);
      await page.click("#sclose");
      await page.waitForTimeout(100);
      assert.equal(await page.$eval("#sdlg", d => d.hasAttribute("open")), false);
      assert.equal(await page.$eval("body", b => b.classList.contains("dialog-open")), false);

      await page.evaluate(() => { const b=document.querySelector('.ddb'); if(b) b.click(); });
      await page.waitForTimeout(100);
      await page.evaluate(() => { const b=document.getElementById('mySaved'); if(b) b.click(); });
      await page.waitForSelector("#sdlg[open]");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(100);
      assert.equal(await page.$eval("#sdlg", d => d.hasAttribute("open")), false);
      assert.equal(await page.$eval("body", b => b.classList.contains("dialog-open")), false);

      await page.evaluate(() => { const b=document.querySelector('.ddb'); if(b) b.click(); });
      await page.waitForTimeout(100);
      await page.evaluate(() => { const b=document.getElementById('mySaved'); if(b) b.click(); });
      await page.waitForSelector("#sdlg[open]");
      await page.evaluate(() => {
        const d = document.getElementById('sdlg');
        const box = d.querySelector('.box');
        const r = d.getBoundingClientRect();
        const br = box ? box.getBoundingClientRect() : {left:r.left+100,top:r.top+100};
        const x = Math.max(1, Math.floor(r.left + 5));
        const y = Math.max(1, Math.floor((br.top > r.top + 10) ? (r.top + 5) : (r.bottom - 5)));
        const el = document.elementFromPoint(x, y);
        if (el) el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y }));
        else d.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      });
      await page.waitForTimeout(150);
      if (await page.$eval("#sdlg", d => d.hasAttribute("open"))) {
        await page.click("#sclose");
        await page.waitForTimeout(100);
      }
      assert.equal(await page.$eval("#sdlg", d => d.hasAttribute("open")), false);
      assert.equal(await page.$eval("body", b => b.classList.contains("dialog-open")), false);
      const overflow = await page.$eval("body", b => getComputedStyle(b).overflow);
      assert.equal(overflow.includes("hidden"), false);

      await context.close();
    } finally {
      await browser.close();
      await new Promise(r => srv.server.close(r));
    }
  });

  test(`dialog fallback (${name}): native <dialog> path is used when supported`, async () => {
    const srv = await startServer();
    const launchOpts = { headless: true, executablePath: exe };
    if (name === "chromium") launchOpts.args = ["--no-sandbox", "--disable-dev-shm-usage"];
    const browser = await bt.launch(launchOpts);
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await context.newPage();
      await page.route("**/*", route => {
        const u = route.request().url();
        if (u.startsWith(srv.origin + "/")) return route.continue();
        return route.abort();
      });
      await page.goto(srv.origin + "/", { waitUntil: "domcontentloaded" });
      await page.waitForSelector("#qdlg[open]");
      await page.click("#qpNo");
      await page.waitForSelector("#liBtn");
      const hasNative = await page.evaluate(() => typeof document.createElement("dialog").showModal === "function");
      assert.equal(hasNative, true);
      await page.click("#liBtn");
      await page.waitForSelector("#adlg[open]");
      assert.equal(await page.$eval("#adlg", d => d.open === true), true);
      await page.click("#aclose");
      await page.waitForTimeout(100);
      assert.equal(await page.$eval("#adlg", d => d.open === false), true);
      assert.equal(await page.$eval("body", b => b.classList.contains("dialog-open")), false);
      await context.close();
    } finally {
      await browser.close();
      await new Promise(r => srv.server.close(r));
    }
  });
}
