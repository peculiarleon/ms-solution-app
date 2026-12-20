"use strict";
process.env.DATABASE_URL = "";
process.env.DATABASE_URL_POOLED = "";
process.env.POSTGRES_URL = "";
process.env.JWT_SECRET = "browser-smoke-secret";
process.env.GEMINI_API_KEY = "";
process.env.ADMIN_EMAIL = "admin@example.com";
process.env.TEACHER_EMAIL = "admin@example.com";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");
const { chromium } = require("playwright-core");

const STUDENT_ID = "1";
const TEACHER_ID = "2";
const ADMIN_ID = "3";
const APPLICANT_ID = "4";
const LESSON_ID = "math:1:1.1";
const CSRF = "b".repeat(64);

let handler;
let browser;
let server;
let origin;
let state;

function result(rows) {
  return { rows, rowCount: rows.length };
}

function sessionToken(userId) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    iss: "favour-solutions",
    sub: String(userId),
    sv: 0,
    iat: now,
    exp: now + 3600,
    jti: "browser-smoke"
  })).toString("base64url");
  const signature = crypto.createHmac("sha256", process.env.JWT_SECRET).update(header + "." + payload).digest("base64url");
  return header + "." + payload + "." + signature;
}

function loadServer() {
  for (const key of Object.keys(require.cache)) {
    if (/server\.js$|db\.js$|auth\.js$|rate-limit\.js$|gemini\.js$|mail\.js$|community\.js$/.test(key)) delete require.cache[key];
  }

  const users = new Map([
    [STUDENT_ID, { id: STUDENT_ID, name: "Smoke Student", email: "student@example.com", points: 0, form: 1, session_version: 0, account_type: "student", created_at: null }],
    [TEACHER_ID, { id: TEACHER_ID, name: "Smoke Teacher", email: "teacher@example.com", points: 0, form: 1, session_version: 0, account_type: "teacher", created_at: null }],
    [ADMIN_ID, { id: ADMIN_ID, name: "Smoke Admin", email: "admin@example.com", points: 0, form: 1, session_version: 0, account_type: "teacher", created_at: null }],
    [APPLICANT_ID, { id: APPLICANT_ID, name: "Smoke Applicant", email: "applicant@example.com", points: 0, form: 1, session_version: 0, account_type: "student", created_at: null }]
  ]);
  const roles = new Map([
    [TEACHER_ID, { user_id: TEACHER_ID, status: "approved", full_name: "Smoke Teacher", school: "Smoke School", subjects: ["math"], forms: [1], message: "Approved", applied_at: null, decided_by: ADMIN_ID, decided_at: null, note: "" }],
    [ADMIN_ID, { user_id: ADMIN_ID, status: "approved", full_name: "Smoke Admin", school: "Smoke School", subjects: ["*"], forms: [1, 2, 3, 4], message: "Admin", applied_at: null, decided_by: ADMIN_ID, decided_at: null, note: "" }],
    [APPLICANT_ID, { user_id: APPLICANT_ID, status: "pending", full_name: "Smoke Applicant", school: "Smoke School", subjects: ["math"], forms: [1], message: "Please approve", applied_at: null, decided_by: null, decided_at: null, note: "" }]
  ]);
  const lessonRow = {
    topic_id: LESSON_ID,
    subject_id: "math",
    form: 1,
    content: {
      intro: "Approved lesson from smoke test",
      points: ["First point", "Second point", "Third point"],
      ex: { q: "Worked question", steps: ["Step one"], a: "Worked answer" },
      mistakes: ["First mistake", "Second mistake"],
      practice: [{ q: "Practice one", a: "Practice answer" }],
      kw: "smoke lesson"
    },
    status: "approved",
    version: 2,
    generated_at: "2026-01-01",
    reviewed_at: "2026-01-02"
  };
  const localState = { auditQueries: [] };

  async function query(sql, params = []) {
    const text = String(sql);
    if (text.includes("UPDATE teacher_roles SET")) {
      const row = roles.get(String(params[0]));
      if (row) row.status = String(params[1]);
      return result(row ? [row] : []);
    }
    if (text.includes("INSERT INTO role_audit")) {
      localState.auditQueries.push({ sql: text, params });
      return result([]);
    }
    if (text.includes("FROM teacher_roles ORDER BY")) return result([...roles.values()]);
    if (text.includes("FROM lessons WHERE topic_id = ANY")) return result([]);
    if (text.includes("FROM lesson_revisions")) return result([]);
    if (text.includes("FROM users ORDER BY name,email")) return result([...users.values()]);
    if (text.includes("INSERT INTO kv_store")) return result([]);
    return result([]);
  }

  async function one(sql, params = []) {
    const text = String(sql);
    if (text.includes("FROM users WHERE id = $1")) return users.get(String(params[0])) || null;
    if (text.includes("FROM teacher_roles WHERE user_id=$1")) return roles.get(String(params[0])) || null;
    if (text.includes("FROM lessons") && text.includes("status='approved'")) {
      return String(params[0]) === LESSON_ID ? lessonRow : null;
    }
    if (text.includes("FROM kv_store WHERE key = $1")) return { value: { items: [] } };
    if (text.includes("FROM app_meta WHERE key = $1")) return { value: { secret: process.env.JWT_SECRET } };
    return null;
  }

  const db = {
    configured: true,
    ready: async () => {},
    query,
    one,
    transaction: async fn => fn({ query, one }),
    pool: { async end() {} }
  };
  const allow = async () => ({ limited: false, remaining: 100, resetAt: Date.now() + 60000 });
  const gemini = {
    generate: async () => "",
    generateText: async () => "",
    generateContent: async () => ({ text: "" }),
    MODEL: "m",
    LIGHT: "l",
    DEEP: "d",
    IMAGE: "i",
    IMAGE_FALLBACK: "i2",
    info: () => ({})
  };
  const mail = { status: () => ({ ok: false, reason: "browser smoke mock" }), send: async () => false };

  function cacheModule(relative, exports) {
    const filename = require.resolve(relative);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
  }

  cacheModule("../db.js", db);
  cacheModule("../rate-limit.js", { hit: allow, limitIp: allow, limitUser: allow, limitPair: allow, clientIp: () => "127.0.0.1" });
  cacheModule("../gemini.js", gemini);
  cacheModule("../mail.js", mail);

  const realServer = require("../server.js");
  state = localState;
  return realServer;
}

async function withPage(sessionUserId, fn) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  if (sessionUserId) {
    await context.addCookies([
      { name: "fs_session", value: sessionToken(sessionUserId), url: origin, httpOnly: true, sameSite: "Lax" },
      { name: "fs_csrf", value: CSRF, url: origin, sameSite: "Lax" }
    ]);
  }
  try {
    const page = await context.newPage();
    await fn(page);
  } finally {
    await context.close();
  }
}

test.before(async () => {
  handler = loadServer();
  server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = "http://127.0.0.1:" + server.address().port;
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
});

test("browser smoke: home page loads and renders an approved lesson from the real API", async () => {
  await withPage(null, async page => {
    const lessonRequests = [];
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.pathname === "/api/lesson") lessonRequests.push(request.url());
    });

    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#sg .card[data-sub='math']");
    assert.match(await page.title(), /Favour Solutions/);

    await page.click("#sg .card[data-sub='math']");
    await page.waitForSelector("#rgrid .card[data-k='math:1:1.1']");
    await page.click("#rgrid .card[data-k='math:1:1.1']");
    await page.waitForFunction(() => String(document.getElementById("lbody").textContent || "").includes("Approved lesson from smoke test"));

    const lessonText = await page.locator("#lbody").innerText();
    assert.match(lessonText, /Approved lesson from smoke test/);
    assert.match(lessonText, /Approved lesson\./);
    assert.doesNotMatch(lessonText, /Draft lesson/);
    assert.equal(lessonRequests.length, 1);
    assert.match(lessonRequests[0], /[?&]id=math(?::|%3A)1(?::|%3A)1\.1/);
  });
});

test("browser smoke: teacher tabs switch and approved teachers do not see the admin panel", async () => {
  await withPage(null, async page => {
    await page.goto(origin + "/teacher.html", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#tabLogin:not([hidden])");
    await page.click("#tabApply");
    await page.waitForSelector("#tpApplyBox:not([hidden])");
    assert.equal(await page.locator("#tpLoginBox").isHidden(), true);
    assert.equal(await page.locator("#tabApply.active").count(), 1);
    await page.click("#tabLogin");
    await page.waitForSelector("#tpLoginBox:not([hidden])");
    assert.equal(await page.locator("#tpApplyBox").isHidden(), true);
    assert.equal(await page.locator("#tabLogin.active").count(), 1);
  });

  await withPage(TEACHER_ID, async page => {
    await page.goto(origin + "/teacher.html", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#tTabs button[data-tab='review']:not([hidden])");
    await page.waitForSelector("#adminPanel", { state: "hidden" });
    await page.click("#tTabs button[data-tab='review']");
    await page.waitForSelector("#tReviewContent:not([hidden])");
    assert.equal(await page.locator("#adminPanel").isHidden(), true);
  });
});

test("browser smoke: admin session shows and operates the teacher application panel", async () => {
  await withPage(ADMIN_ID, async page => {
    await page.goto(origin + "/teacher.html", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#adminPanel:not([hidden])");
    await page.waitForSelector("#roleList .roleapp[data-user='4']");

    const card = page.locator("#roleList .roleapp[data-user='4']");
    assert.match(await card.innerText(), /Smoke Applicant/);
    await card.locator("button[data-role-action='approve']").click();
    await page.waitForFunction(() => {
      const status = document.querySelector("#roleList .roleapp[data-user='4'] .tstatus");
      return status && String(status.textContent).trim() === "approved";
    });

    assert.equal(String(await page.locator("#roleErr").innerText()).trim(), "");
    assert.ok(state.auditQueries.some(entry => entry.sql.includes("INSERT INTO role_audit") && JSON.stringify(entry.params).includes("approve")));
  });
});
