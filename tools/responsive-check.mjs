import playwright from "playwright-core";
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const widths = [320, 375, 768, 1280];
const requestedBrowsers = String(process.env.BROWSERS || "chromium").split(",").map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean);
const devices = [
  { name: "android-small", context: { viewport: { width: 360, height: 740 }, userAgent: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Mobile Safari/537.36", deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
  { name: "iphone", context: { viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Mobile/15E148 Safari/604.1", deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
  { name: "tablet", context: { viewport: { width: 820, height: 1180 }, userAgent: "Mozilla/5.0 (iPad; CPU OS 14_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Mobile/15E148 Safari/604.1", deviceScaleFactor: 2, isMobile: true, hasTouch: true } }
];
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2"
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  let rel = decodeURIComponent(url.pathname);
  if (rel === "/") rel = "/index.html";
  const file = path.resolve(root, "." + rel);
  if (!file.startsWith(root + path.sep)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  try {
    const body = await fs.readFile(file);
    res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end("Not found");
  }
});

await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
let failed = false;
for (const browserName of requestedBrowsers) {
  const browserType = playwright[browserName];
  if (!browserType) { console.error("Unknown browser '" + browserName + "'. Use chromium, firefox, or webkit."); failed = true; continue; }
  let executablePath = "";
  try { executablePath = typeof browserType.executablePath === "function" ? browserType.executablePath() : ""; } catch (e) { executablePath = ""; }
  if (browserName === "chromium" && process.env.CHROMIUM_PATH) executablePath = process.env.CHROMIUM_PATH;
  if (browserName === "chromium" && (!executablePath || !await fs.access(executablePath).then(()=>true).catch(()=>false))) {
    const fallback = "/usr/bin/chromium";
    if (await fs.access(fallback).then(()=>true).catch(()=>false)) executablePath = fallback;
  }
  if (!executablePath || !await fs.access(executablePath).then(()=>true).catch(()=>false)) {
    console.log("SKIP responsive: " + browserName + " is not installed. Install with: npx playwright-core install " + browserName);
    continue;
  }
  const launchOpts = { headless: true, executablePath };
  if (browserName === "chromium") launchOpts.args = ["--no-sandbox", "--disable-dev-shm-usage"];
  console.log("=== responsive: " + browserName + " ===");
  const browser = await browserType.launch(launchOpts);

try {
  for (const pagePath of ["/index.html", "/teacher.html", "/past-papers.html"]) {
  for (const width of widths) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.route("**/api/me", route => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: pagePath === "/teacher.html"
        ? JSON.stringify({ user: null })
        : JSON.stringify({ user: { id: 1, name: "Test", form: 1, points: 0, teacher: pagePath === "/past-papers.html", admin: pagePath === "/past-papers.html", account_type: pagePath === "/past-papers.html" ? "teacher" : "student" } })
    }));
    await page.route("**/api/community", route => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [],
        stats: { students: 1, notes: 0, points: 0 },
        points: 0,
        teacher: false,
        form: 1,
        prize: 50,
        scoring: { question: 5, answer: 2, note: 10, accepted: 3, quiz: 10 }
      })
    }));
    await page.route("**/api/community?view=quiz", route => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        today: { quizDay: false, final: false, date: "2026-12-16", form: 1 },
        forms: [1, 2, 3, 4],
        config: { questions: 10, pass: 80 },
        attempt: null,
        leaders: [],
        week: null
      })
    }));
    await page.route("**/api/teacher/topics**", route => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [], counts: {} })
    }));
    await page.route("**/api/teacher/lesson**", route => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ topic: null, lesson: null, revisions: [] })
    }));
    await page.route("**/api/past-paper**", route => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ paper: { id: 900001, subjectId: "math", form: 1, year: 2026, paperNumber: 1, title: "TEST PAPER - NOT REAL", sourceNote: "Responsive test fixture", fileKind: "none", fileUrl: "", hasFile: false, fileSize: 0, status: "published", createdBy: "test", createdAt: null, questionCount: 1 }, questions: [{ id: 900002, questionNumber: 1, topicId: "math:1:1.1", text: "Test question", marks: 1, status: "published" }] })
    }));
    await page.route("**/api/past-paper/file**", route => route.fulfill({
      status: 200,
      contentType: "application/pdf",
      body: Buffer.from("%PDF-1.4 test")
    }));
    await page.route("**/api/past-paper/marking-scheme**", route => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ markingScheme: "Test scheme" })
    }));
    await page.route("**/api/past-papers**", route => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ papers: [{ id: 900001, subjectId: "math", form: 1, year: 2026, paperNumber: 1, title: "TEST PAPER - NOT REAL", sourceNote: "Responsive test fixture", fileKind: "none", fileUrl: "", hasFile: false, fileSize: 0, status: "published", createdBy: "test", createdAt: null, questionCount: 1 }] })
    }));
    await page.route("**/api/past-papers/related**", route => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [] })
    }));
    await page.route("**/api/teacher/past-paper**", route => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: new URL(route.request().url()).pathname === "/api/teacher/past-papers"
        ? JSON.stringify({ papers: [{ id: 900001, subjectId: "math", form: 1, year: 2026, paperNumber: 1, title: "TEST PAPER - NOT REAL", sourceNote: "Responsive test fixture", fileKind: "none", fileUrl: "", hasFile: false, fileSize: 0, status: "published", createdBy: "test", createdAt: null, questionCount: 1 }] })
        : JSON.stringify({ paper: { id: 900001, subjectId: "math", form: 1, year: 2026, paperNumber: 1, title: "TEST PAPER - NOT REAL", sourceNote: "Responsive test fixture", fileKind: "none", fileUrl: "", hasFile: false, fileSize: 0, status: "published", createdBy: "test", createdAt: null, questionCount: 1 }, questions: [{ id: 900002, questionNumber: 1, topicId: "math:1:1.1", text: "Test question", marks: 1, status: "published" }] })
    }));
    await page.goto(`http://127.0.0.1:${port}${pagePath}`, { waitUntil: "domcontentloaded" });
    const ready = pagePath === "/past-papers.html" ? "#ppManage:not([hidden]) #mList .ppcard .btn" : (pagePath === "/teacher.html" ? "#tTabs" : ".ctabs [data-ctab]");
    await page.waitForSelector(ready, { timeout: 5000 });

    const result = await page.evaluate((pagePath) => {
      const width = document.documentElement.clientWidth;
      const selectors = pagePath === "/past-papers.html"
        ? ["#theme", "#ppSubject", "#ppForm", "#ppYear", "#ppSearch", "#ppFind", "#ppClear", ".ppcard .btn", "#mSubject", "#mForm", "#mYear", "#mPaperNo", "#mTitle", "#mSource", "#mFileKind", "#mFileUrl", "#mNew", "#mSave", "#mPublish", "#mUnpublish", "#mDelete", "#mPdf", "#mUpload", "#mAddQ"]
        : (pagePath === "/teacher.html"
          ? ["#tTabs button", "#tpLoginBtn", "#taCodeBtn", "#tpEmail", "#taEmail", "#tpPass", "#taPass"]
          : ["#theme", "#menu", "#authArea .ddb", "#authArea .btn.sm", ".btn", ".chip", ".sfilterbtn", ".ctabs button", ".sg .card", ".search input", ".search select"]);
      const controls = [];
      selectors.forEach(selector => {
        document.querySelectorAll(selector).forEach(el => {
          const style = getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden" || !el.getClientRects().length) return;
          const rect = el.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          const scrollable = !!el.closest(".ctabs,.chips");
          if (rect.height < 39.5 || (!scrollable && (rect.left < -1 || rect.right > width + 1))) {
            controls.push({
              selector,
              text: (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 28),
              height: Math.round(rect.height),
              left: Math.round(rect.left),
              right: Math.round(rect.right)
            });
          }
        });
      });
      return {
        width,
        doc: document.documentElement.scrollWidth,
        body: document.body.scrollWidth,
        controls
      };
    }, pagePath);

    if (result.doc > result.width + 1 || result.body > result.width + 1 || result.controls.length) {
      failed = true;
      console.error(`FAIL ${browserName} ${pagePath} ${width}px doc=${result.doc} body=${result.body} viewport=${result.width}`);
      result.controls.forEach(item => console.error(" ", JSON.stringify(item)));
    } else {
      console.log(`PASS ${browserName} ${pagePath} ${width}px doc=${result.doc} viewport=${result.width}`);
    }
    await page.close();
  }
  }

  const themePage = await browser.newPage({ colorScheme: "dark", viewport: { width: 375, height: 900 } });
  await themePage.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: "domcontentloaded" });
  const themeColor = await themePage.evaluate(() => document.querySelector('meta[name="theme-color"]').content);
  if (themeColor !== "#0e131a") {
    failed = true;
    console.error(`FAIL ${browserName} theme-color dark=${themeColor}`);
  } else {
    console.log(`PASS ${browserName} theme-color dark=#0e131a`);
  }
  await themePage.close();

  for (const device of devices) {
    const page = await browser.newPage(device.context);
    for (const pagePath of ["/index.html", "/past-papers.html"]) {
      await page.goto(`http://127.0.0.1:${port}${pagePath}`, { waitUntil: "domcontentloaded" });
      const ready = pagePath === "/past-papers.html" ? "#ppManage:not([hidden]) #mList .ppcard .btn, #ppFind" : ".ctabs [data-ctab], #menu";
      try { await page.waitForSelector(ready, { timeout: 5000 }); } catch (e) {}
      const result = await page.evaluate(() => {
        const width = document.documentElement.clientWidth;
        return { width, doc: document.documentElement.scrollWidth, body: document.body.scrollWidth };
      });
      if (result.doc > result.width + 2 || result.body > result.width + 2) {
        failed = true;
        console.error(`FAIL ${browserName} ${device.name} ${pagePath} doc=${result.doc} body=${result.body} viewport=${result.width}`);
      } else {
        console.log(`PASS ${browserName} ${device.name} ${pagePath} viewport=${result.width}`);
      }
    }
    await page.close();
  }
} finally {
  await browser.close();
}
}

await new Promise(resolve => server.close(resolve));

if (failed) process.exit(1);
