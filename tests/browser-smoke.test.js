"use strict";
process.env.DATABASE_URL = "";
process.env.DATABASE_URL_POOLED = "";
process.env.POSTGRES_URL = "";
process.env.JWT_SECRET = "browser-smoke-secret";
process.env.GEMINI_API_KEY = "";
process.env.ADMIN_EMAIL = "admin@example.com";
process.env.TEACHER_EMAIL = "admin@example.com";
process.env.BCRYPT_ROUNDS = "4";
process.env.VERCEL_GIT_COMMIT_SHA = "browser-smoke-v1";

const { spawnSync } = require("node:child_process");
const requestedBrowsers = String(process.env.BROWSERS || "chromium").split(",").map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean);
const isWrapper = requestedBrowsers.length > 1 && !process.env.BROWSER_SMOKE_CHILD;
const isDirectRun = require.main === module;
if (isWrapper) {
  // Run each engine as a separate node --test process for clean isolation.
  const test = require("node:test");
  const assert = require("node:assert/strict");
  test("browser smoke: cross-engine wrapper", () => {
    let failed = false;
    requestedBrowsers.forEach(function (name) {
      console.log("\n=== browser-smoke: " + name + " ===");
      const r = spawnSync(process.execPath, [__filename], {
        stdio: "inherit",
        env: Object.assign({}, process.env, { BROWSERS: name, BROWSER_SMOKE_CHILD: "1" })
      });
      if (r.status !== 0) failed = true;
    });
    assert.equal(failed, false);
  });
  module.exports = { wrapper: true };
} else {
const BROWSER_NAME = requestedBrowsers[0] || "chromium";
const __wrapperMode = false;

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const bcrypt = require("bcryptjs");
const playwright = require("playwright-core");
const browserType = playwright[BROWSER_NAME];
if (!browserType) {
  console.error("Unknown browser '" + BROWSER_NAME + "'. Use chromium, firefox, or webkit.");
  process.exit(2);
}
function executablePath() {
  try {
    let p = typeof browserType.executablePath === "function" ? browserType.executablePath() : "";
    if (BROWSER_NAME === "chromium") {
      p = process.env.CHROMIUM_PATH || p;
      if ((!p || !fs.existsSync(p)) && fs.existsSync("/usr/bin/chromium")) p = "/usr/bin/chromium";
    }
    return p || "";
  } catch (e) {
    return "";
  }
}
function canLaunch() {
  const p = executablePath();
  return !!(p && fs.existsSync(p));
}
const ENGINE_AVAILABLE = canLaunch();
if (!__wrapperMode && !ENGINE_AVAILABLE) {
  const msg = "SKIP browser-smoke: " + BROWSER_NAME + " is not installed. Install with: npx playwright-core install " + BROWSER_NAME;
  console.log(msg);
  if (require.main === module) process.exit(0);
  test("browser smoke (" + BROWSER_NAME + "): skipped - engine not installed", { skip: msg }, () => {});
  module.exports = { skipped: true };
}

const STUDENT_ID = "1";
const TEACHER_ID = "2";
const ADMIN_ID = "3";
const APPLICANT_ID = "4";
const COMMUNITY_ID = "5";
const LESSON_ID = "math:1:1.1";
const FALLBACK_ID = "math:1:1.2";
const PASSWORD = "smoke-password-123";
const CSRF = "b".repeat(64);
const QUIZ_NOW = Date.parse("2026-12-21T10:00:00Z");
const BUILD_V1 = "browser-smoke-v1";
const BUILD_V2 = "browser-smoke-v2";

let handler;
let browser;
let server;
let origin;
let state;

function result(rows) {
  return { rows, rowCount: rows.length };
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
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

function makeUser(id, name, email, accountType, points, form) {
  return {
    id: String(id),
    name,
    email,
    password_hash: bcrypt.hashSync(PASSWORD, 4),
    points: points || 0,
    form: form || 0,
    session_version: 0,
    account_type: accountType || "student",
    created_at: new Date()
  };
}

function parseValue(value) {
  if (value && typeof value === "object" && !Buffer.isBuffer(value)) return value;
  if (typeof value === "string") {
    try { return JSON.parse(value); } catch (e) { return value; }
  }
  return value;
}

function userByEmail(email) {
  const key = normalizeEmail(email);
  for (const user of state.users.values()) if (normalizeEmail(user.email) === key) return user;
  return null;
}

function confirmationCode(email) {
  const key = normalizeEmail(email);
  const message = state.outbox.find(entry => normalizeEmail(entry.to) === key && /confirmation code/i.test(String(entry.text || "")));
  const match = message ? String(message.text || "").match(/\b\d{6}\b/) : null;
  return match ? match[0] : "";
}

function trackPosts(page) {
  const posts = [];
  page.on("request", request => {
    if (request.method() === "POST") posts.push({ url: request.url(), headers: request.headers() });
  });
  return posts;
}

function assertCsrf(posts, minimum) {
  assert.ok(posts.length >= minimum, "expected at least " + minimum + " POST requests, got " + posts.length);
  for (const post of posts) {
    const token = post.headers["x-csrf-token"] || post.headers["X-CSRF-Token"];
    assert.match(token || "", /^[a-f0-9]{64}$/, "missing X-CSRF-Token on " + post.url);
  }
}

function postPaths(posts) {
  return posts.map(post => {
    const parsed = new URL(post.url);
    return parsed.pathname + parsed.search;
  });
}

function loadServer() {
  for (const key of Object.keys(require.cache)) {
    if (/server\.js$|db\.js$|auth\.js$|rate-limit\.js$|gemini\.js$|mail\.js$|community\.js$|quiz\.js$|roles\.js$|roles-core\.js$|teacher\.js$/.test(key)) delete require.cache[key];
  }

  const users = new Map([
    [STUDENT_ID, makeUser(STUDENT_ID, "Smoke Student", "student@example.com", "student", 0, 1)],
    [TEACHER_ID, makeUser(TEACHER_ID, "Smoke Teacher", "teacher@example.com", "teacher", 0, 1)],
    [ADMIN_ID, makeUser(ADMIN_ID, "Smoke Admin", "admin@example.com", "teacher", 0, 1)],
    [APPLICANT_ID, makeUser(APPLICANT_ID, "Smoke Applicant", "applicant@example.com", "student", 0, 1)],
    [COMMUNITY_ID, makeUser(COMMUNITY_ID, "Community Student", "community@example.com", "student", 0, 1)]
  ]);
  const roles = new Map([
    [TEACHER_ID, { user_id: TEACHER_ID, status: "approved", full_name: "Smoke Teacher", school: "Smoke School", subjects: ["math"], forms: [1], message: "Approved", applied_at: new Date(), decided_by: ADMIN_ID, decided_at: new Date(), note: "" }],
    [ADMIN_ID, { user_id: ADMIN_ID, status: "approved", full_name: "Smoke Admin", school: "Smoke School", subjects: ["*"], forms: [1, 2, 3, 4], message: "Admin", applied_at: new Date(), decided_by: ADMIN_ID, decided_at: new Date(), note: "" }],
    [APPLICANT_ID, { user_id: APPLICANT_ID, status: "pending", full_name: "Smoke Applicant", school: "Smoke School", subjects: ["math"], forms: [1], message: "Please approve", applied_at: new Date(), decided_by: null, decided_at: null, note: "" }]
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
  state = {
    users,
    roles,
    lessonRow,
    codes: new Map(),
    kv: new Map(),
    attempts: [],
    auditQueries: [],
    outbox: []
  };

  function insertUser(params, text) {
    const row = String(text).includes("account_type")
      ? { id: String(params[0]), name: params[1], email: normalizeEmail(params[2]), password_hash: params[3], points: 0, form: 0, session_version: 1, account_type: "teacher", created_at: new Date() }
      : { id: String(params[0]), email: normalizeEmail(params[1]), name: params[2], password_hash: params[3], points: 0, form: Number(params[4]) || 0, session_version: 0, account_type: "student", created_at: new Date() };
    users.set(row.id, row);
    return row;
  }

  function upsertRole(params, text) {
    const row = String(text).includes("message")
      ? { user_id: String(params[0]), status: "pending", full_name: params[1], school: params[2], subjects: parseValue(params[3]), forms: parseValue(params[4]), message: params[5], applied_at: new Date(), decided_by: null, decided_at: null, note: "" }
      : { user_id: String(params[0]), status: "pending", subjects: parseValue(params[1]), school: params[2], full_name: params[3], forms: parseValue(params[4]), message: "", applied_at: new Date(), decided_by: null, decided_at: null, note: "" };
    roles.set(row.user_id, row);
    return row;
  }

  function updateRole(params, text) {
    const row = roles.get(String(params[0])) || { user_id: String(params[0]), status: "", subjects: [], forms: [], message: "", applied_at: null, decided_by: null, decided_at: null, note: "" };
    if (String(text).includes("subjects=$3::jsonb")) {
      row.status = String(params[1]);
      row.subjects = parseValue(params[2]);
      row.decided_by = params[3];
      row.note = params[4];
    } else {
      row.status = String(params[1]);
      row.decided_by = params[2];
      row.note = params[3];
    }
    row.decided_at = new Date();
    roles.set(row.user_id, row);
    return row;
  }

  function updateQuiz(params) {
    const attempt = state.attempts.find(item => String(item.id) === String(params[0]) && String(item.user_id) === String(params[1]));
    if (!attempt || attempt.status !== "draft") return null;
    attempt.answers = parseValue(params[2]);
    attempt.score = Number(params[3]);
    attempt.total = Number(params[4]);
    attempt.percent = Number(params[5]);
    attempt.points = Number(params[6]);
    attempt.status = "submitted";
    attempt.submitted_at = new Date();
    return attempt;
  }

  async function query(sql, params = []) {
    const text = String(sql);
    if (text.includes("INSERT INTO rate_limits")) return result([{ count: 1 }]);
    if (text.includes("DELETE FROM rate_limits")) return result([]);
    if (text.includes("INSERT INTO role_email_codes")) {
      const row = { email: normalizeEmail(params[0]), code_hash: params[1], attempts: 0, expires_at: params[2], used_at: null };
      state.codes.set(row.email, row);
      return result([row]);
    }
    if (text.includes("DELETE FROM role_email_codes")) {
      state.codes.delete(normalizeEmail(params[0]));
      return result([]);
    }
    if (text.includes("UPDATE role_email_codes SET attempts")) {
      const row = state.codes.get(normalizeEmail(params[0]));
      if (row) row.attempts = Number(row.attempts) + 1;
      return result(row ? [row] : []);
    }
    if (text.includes("UPDATE role_email_codes SET used_at")) {
      const row = state.codes.get(normalizeEmail(params[0]));
      if (row) row.used_at = new Date();
      return result(row ? [row] : []);
    }
    if (text.includes("INSERT INTO role_audit")) {
      state.auditQueries.push({ sql: text, params });
      return result([]);
    }
    if (text.includes("INSERT INTO users")) return result([insertUser(params, text)]);
    if (text.includes("UPDATE users SET form")) {
      const user = users.get(String(params[0]));
      if (user) user.form = Number(params[1]);
      return result(user ? [user] : []);
    }
    if (text.includes("UPDATE users SET points")) {
      const user = users.get(String(params[0]));
      if (user) user.points = Math.max(0, Number(user.points || 0) + Number(params[1]));
      return result(user ? [{ points: user.points }] : []);
    }
    if (text.includes("INSERT INTO teacher_roles")) return result([upsertRole(params, text)]);
    if (text.includes("UPDATE teacher_roles SET status")) return result([updateRole(params, text)]);
    if (text.includes("INSERT INTO quiz_attempts")) {
      const row = {
        id: String(params[0]),
        user_id: String(params[1]),
        user_name: params[2],
        form: Number(params[3]),
        quiz_date: params[4],
        week_key: params[5],
        day_index: Number(params[6]),
        subject_id: params[7],
        subject_name: params[8],
        status: "draft",
        questions: parseValue(params[9]),
        answers: [],
        score: 0,
        total: Number(params[10]),
        percent: 0,
        points: 0,
        seed: params[11],
        created_at: new Date(),
        submitted_at: null
      };
      if (!state.attempts.some(item => String(item.id) === row.id || (String(item.user_id) === row.user_id && String(item.quiz_date) === String(row.quiz_date) && String(item.subject_id) === String(row.subject_id)))) state.attempts.push(row);
      return result([row]);
    }
    if (text.includes("UPDATE quiz_attempts")) {
      const row = updateQuiz(params);
      return result(row ? [row] : []);
    }
    if (text.includes("INSERT INTO kv_store")) {
      state.kv.set(String(params[0]), parseValue(params[1]));
      return result([]);
    }
    if (text.includes("FROM users ORDER BY name,email")) return result([...users.values()]);
    if (text.includes("FROM teacher_roles ORDER BY")) return result([...roles.values()]);
    if (text.includes("FROM quiz_attempts WHERE quiz_date=$1::date")) {
      return result(state.attempts.filter(attempt => String(attempt.quiz_date).slice(0, 10) === String(params[0]).slice(0, 10) && String(attempt.subject_id) === String(params[1])));
    }
    if (text.includes("FROM quiz_attempts WHERE created_at")) return result(state.attempts.slice());
    if (text.includes("FROM lessons WHERE topic_id = ANY")) return result([lessonRow]);
    if (text.includes("FROM lesson_revisions")) return result([]);
    return result([]);
  }

  async function one(sql, params = []) {
    const text = String(sql);
    if (text.includes("INSERT INTO users")) return insertUser(params, text);
    if (text.includes("SELECT 1 FROM users WHERE lower(email)")) return userByEmail(params[0]) ? { one: 1 } : null;
    if (text.includes("FROM users WHERE id = $1")) return users.get(String(params[0])) || null;
    if (text.includes("FROM users WHERE lower(email)") || text.includes("FROM users WHERE email=$1")) return userByEmail(params[0]);
    if (text.includes("UPDATE users SET form")) {
      const user = users.get(String(params[0]));
      if (user) user.form = Number(params[1]);
      return user || null;
    }
    if (text.includes("UPDATE users SET points")) {
      const user = users.get(String(params[0]));
      if (!user) return null;
      user.points = Math.max(0, Number(user.points || 0) + Number(params[1]));
      return { points: user.points };
    }
    if (text.includes("UPDATE quiz_attempts")) return updateQuiz(params);
    if (text.includes("INSERT INTO teacher_roles")) return upsertRole(params, text);
    if (text.includes("UPDATE teacher_roles SET status")) return updateRole(params, text);
    if (text.includes("FROM teacher_roles WHERE user_id=$1")) {
      const row = roles.get(String(params[0]));
      if (!row) return null;
      if (text.includes("SELECT status FROM")) return { status: row.status };
      return row;
    }
    if (text.includes("INSERT INTO role_email_codes")) {
      const row = { email: normalizeEmail(params[0]), code_hash: params[1], attempts: 0, expires_at: params[2], used_at: null };
      state.codes.set(row.email, row);
      return row;
    }
    if (text.includes("FROM role_email_codes WHERE email=$1")) return state.codes.get(normalizeEmail(params[0])) || null;
    if (text.includes("UPDATE role_email_codes SET attempts")) {
      const row = state.codes.get(normalizeEmail(params[0]));
      if (row) row.attempts = Number(row.attempts) + 1;
      return row || null;
    }
    if (text.includes("UPDATE role_email_codes SET used_at")) {
      const row = state.codes.get(normalizeEmail(params[0]));
      if (row) row.used_at = new Date();
      return row || null;
    }
    if (text.includes("FROM lessons") && text.includes("status='approved'")) return String(params[0]) === LESSON_ID ? lessonRow : null;
    if (text.includes("FROM kv_store WHERE key = $1")) return state.kv.has(String(params[0])) ? { value: state.kv.get(String(params[0])) } : null;
    if (text.includes("FROM app_meta WHERE key = $1")) return { value: { secret: process.env.JWT_SECRET } };
    if (text.includes("FROM quiz_attempts WHERE user_id=$1 AND quiz_date")) {
      return state.attempts.find(attempt => String(attempt.user_id) === String(params[0]) && String(attempt.quiz_date).slice(0, 10) === String(params[1]).slice(0, 10) && String(attempt.subject_id) === String(params[2])) || null;
    }
    if (text.includes("FROM quiz_attempts WHERE id=$1 AND user_id=$2")) {
      return state.attempts.find(attempt => String(attempt.id) === String(params[0]) && String(attempt.user_id) === String(params[1])) || null;
    }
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
    generate: async () => JSON.stringify({
      questions: Array.from({ length: 10 }, (_, index) => ({
        topic: "Smoke topic",
        prompt: "Smoke question " + (index + 1) + "?",
        options: ["Choice A", "Choice B", "Choice C", "Choice D"],
        answer: index % 4,
        explanation: "Smoke explanation " + (index + 1) + "."
      }))
    }),
    generateText: async () => "",
    generateContent: async () => ({ text: "" }),
    MODEL: "m",
    LIGHT: "l",
    DEEP: "d",
    IMAGE: "i",
    IMAGE_FALLBACK: "i2",
    info: () => ({})
  };
  const mail = {
    status: () => ({ ok: true, reason: "browser smoke mock" }),
    send: async message => {
      state.outbox.push(message);
      return { ok: true };
    },
    hint: () => "browser smoke mock"
  };

  function cacheModule(relative, exports) {
    const filename = require.resolve(relative);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
  }

  cacheModule("../db.js", db);
  cacheModule("../rate-limit.js", { hit: allow, limitIp: allow, limitUser: allow, limitPair: allow, clientIp: () => "127.0.0.1" });
  cacheModule("../gemini.js", gemini);
  cacheModule("../mail.js", mail);

  return require("../server.js");
}

async function withPage(sessionUserId, fn, options = {}) {
  const context = await browser.newContext({ viewport: options.viewport || { width: 1280, height: 900 }, colorScheme: options.colorScheme || "light" });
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

if (!__wrapperMode && ENGINE_AVAILABLE) test.before(async () => {
  handler = loadServer();
  server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = "http://127.0.0.1:" + server.address().port;
  const launchOpts = { headless: true, executablePath: executablePath() };
  if (BROWSER_NAME === "chromium") launchOpts.args = ["--no-sandbox", "--disable-dev-shm-usage"];
  console.log("browser-smoke engine: " + BROWSER_NAME + " (" + launchOpts.executablePath + ")");
  browser = await browserType.launch(launchOpts);
});

if (!__wrapperMode && ENGINE_AVAILABLE) test.after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
});

if (!__wrapperMode && ENGINE_AVAILABLE) test("browser smoke: home page loads approved lesson and falls back when none is approved", async () => {
  await withPage(null, async page => {
    const lessonRequests = [];
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.pathname === "/api/lesson") lessonRequests.push({ id: url.searchParams.get("id"), url: request.url() });
    });

    await page.goto(origin, { waitUntil: "domcontentloaded" });
    assert.match(await page.title(), /Favour Solutions/);
    await page.waitForSelector("#qdlg[open]");
    await page.click("#qpNo");
    await page.click("#links .dd .ddb");
    await page.waitForSelector("#subjMenu button[data-sub='math']");
    await page.click("#subjMenu button[data-sub='math']");
    await page.waitForSelector("#rgrid .card[data-k='" + LESSON_ID + "']");
    await page.click("#rgrid .card[data-k='" + LESSON_ID + "']");
    await page.waitForFunction(() => String(document.getElementById("lbody").textContent || "").includes("Approved lesson from smoke test"));

    const lessonText = await page.locator("#lbody").innerText();
    assert.match(lessonText, /Approved lesson from smoke test/);
    assert.match(lessonText, /Approved lesson\./);
    assert.doesNotMatch(lessonText, /Draft lesson/);

    await page.click("#bk");
    await page.waitForSelector("#rgrid .card[data-k='" + FALLBACK_ID + "']");
    await page.click("#rgrid .card[data-k='" + FALLBACK_ID + "']");
    await page.waitForFunction(() => document.getElementById("lbody") && !document.getElementById("lessonLoadMsg"));
    await page.waitForFunction(() => Boolean(document.getElementById("lbody").textContent.trim()));

    const fallbackText = await page.locator("#lbody").innerText();
    assert.doesNotMatch(fallbackText, /Approved lesson from smoke test/);
    assert.doesNotMatch(fallbackText, /Approved lesson\./);
    assert.deepEqual(lessonRequests.map(entry => entry.id), [LESSON_ID, FALLBACK_ID]);
  });
});

if (!__wrapperMode && ENGINE_AVAILABLE) test("browser smoke: sign-up, log-out and log-in use real forms with CSRF and working sessions", async () => {
  const email = "browser-register@example.com";
  await withPage(null, async page => {
    const posts = trackPosts(page);
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#qdlg[open]");
    await page.click("#qpNo");
    await page.waitForSelector("#suBtn");
    await page.click("#suBtn");
    await page.waitForSelector("#adlg[open]");
    await page.fill("#aName", "Browser Register");
    await page.selectOption("#aForm", "2");
    await page.fill("#aEmail", email);
    await page.fill("#aPass", PASSWORD);
    await page.click("#aGo");
    await page.waitForFunction(() => Boolean(document.querySelector("#authArea .avatar")));
    await page.waitForSelector("#qdlg[open]");
    await page.click("#qpNo");

    assert.match(await page.locator("#authArea").innerText(), /Browser Register|Browser/);
    assert.match(await page.locator("#authArea").innerText(), /Rising/);
    assert.ok(userByEmail(email));

    await page.click("#authArea .ddb");
    await page.click("#logout");
    await page.waitForSelector("#liBtn");

    await page.click("#liBtn");
    await page.waitForSelector("#adlg[open]");
    await page.fill("#aEmail", email);
    await page.fill("#aPass", PASSWORD);
    await page.click("#aGo");
    await page.waitForFunction(() => Boolean(document.querySelector("#authArea .avatar")));

    assert.match(await page.locator("#authArea").innerText(), /Browser/);
    assert.ok(postPaths(posts).includes("/api/register"));
    assert.ok(postPaths(posts).includes("/api/logout"));
    assert.ok(postPaths(posts).includes("/api/login"));
    assertCsrf(posts, 3);
  });
});

if (!__wrapperMode && ENGINE_AVAILABLE) test("browser smoke: daily quiz starts, submits once, and resubmit reports already:true", async () => {
  const realNow = Date.now;
  Date.now = () => QUIZ_NOW;
  try {
    state.attempts.length = 0;
    await withPage(STUDENT_ID, async page => {
      const posts = trackPosts(page);
      await page.goto(origin + "/#community", { waitUntil: "domcontentloaded" });
      await page.waitForSelector("#commBody [data-ctab='quiz']");
      await page.waitForSelector("#quizStart", { timeout: 10000 });
      if (await page.locator("#quizForm").count()) await page.selectOption("#quizForm", "1");
      await page.click("#quizStart");
      await page.waitForSelector("#quizAttemptForm");

      const quizId = await page.locator("#quizAttemptForm").getAttribute("data-quiz");
      const answers = [];
      for (let index = 0; index < 10; index++) {
        const answer = index % 4;
        answers.push(answer);
        await page.locator('input[name="qz' + index + '"][value="' + answer + '"]').check();
        if (index < 9) await page.click("#qzNext");
      }
      await page.click("#qzSubmit");
      await page.waitForFunction(() => document.querySelector(".qzresult") && String(document.querySelector(".qzresult").textContent || "").includes("10 / 10"));

      assert.match(await page.locator(".qzresult").innerText(), /100%/);
      assert.match(await page.locator("#authArea").innerText(), /10 pts/);
      assert.equal(state.attempts.length, 1);
      assert.equal(state.attempts[0].status, "submitted");
      assert.equal(state.attempts[0].score, 10);

      const resubmit = await page.evaluate(async input => {
        const match = document.cookie.match(/(?:^|;\s*)fs_csrf=([^;]+)/);
        const csrf = match ? decodeURIComponent(match[1]) : "";
        const response = await fetch("/api/community?view=quiz", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
          body: JSON.stringify({ action: "submitQuiz", quizId: input.quizId, answers: input.answers })
        });
        return { status: response.status, body: await response.json() };
      }, { quizId, answers });

      assert.equal(resubmit.status, 200);
      assert.equal(resubmit.body.already, true);
      assert.equal(resubmit.body.result.score, 10);
      assert.equal(resubmit.body.points, 10);
      assert.equal(state.users.get(STUDENT_ID).points, 10);

      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector(".qzresult");
      assert.match(await page.locator(".qzresult").innerText(), /10 \/ 10/);
      assert.match(await page.locator("#authArea").innerText(), /10 pts/);
      assert.ok(postPaths(posts).includes("/api/community?view=quiz"));
      assertCsrf(posts, 3);
    });
  } finally {
    Date.now = realNow;
  }
});

if (!__wrapperMode && ENGINE_AVAILABLE) test("browser smoke: student submits community question and note; admin sees note email controls", async () => {
  await withPage(COMMUNITY_ID, async page => {
    const posts = trackPosts(page);
    await page.goto(origin + "/#community", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#commBody [data-ctab='questions']");
    await page.click("#commBody [data-ctab='questions']");
    await page.locator("#commBody details.ccompose summary").filter({ hasText: "Ask a question" }).click();
    await page.waitForSelector("#qForm");
    await page.selectOption("#qSub", "Mathematics");
    await page.fill("#qTitle", "Browser smoke question");
    await page.fill("#qBody", "What should I revise first for joins?");
    await page.locator("#qForm button[type='submit']").click();
    await page.waitForFunction(() => String(document.getElementById("commBody").textContent || "").includes("Browser smoke question"));

    await page.click("#commBody [data-ctab='notes']");
    await page.locator("#commBody details.ccompose summary").filter({ hasText: "Share a research note" }).click();
    await page.waitForSelector("#nForm");
    assert.equal(await page.locator("#nRecip").count(), 0);
    assert.equal(await page.locator("#nAll").count(), 0);
    await page.selectOption("#nSub", "Mathematics");
    await page.fill("#nTitle", "Browser smoke note");
    await page.fill("#nBody", "A short note shared from the real form.");
    await page.locator("#nForm button[type='submit']").click();
    await page.waitForFunction(() => String(document.getElementById("commBody").textContent || "").includes("Browser smoke note"));
    await page.waitForSelector("#commBody .cnotehead [data-nback]");
    assert.match(await page.locator("#commBody .cnotetitle h3").innerText(), /Mathematics/);
    await page.click("#commBody [data-nback]");
    await page.waitForSelector("#commBody [data-nsubject='Mathematics']");
    assert.match(await page.locator("#commBody [data-nsubject='Mathematics']").innerText(), /1 note/);
    assert.equal(await page.locator("#commBody .cpost").count(), 0);
    await page.click("#commBody [data-nsubject='Mathematics']");
    await page.waitForFunction(() => String(document.getElementById("commBody").textContent || "").includes("Browser smoke note"));

    assert.match(await page.locator("#authArea").innerText(), /4 pts/);
    assert.equal(state.users.get(COMMUNITY_ID).points, 4);
    const community = state.kv.get("community");
    assert.equal(community.items.length, 2);
    assert.deepEqual(community.items.map(item => item.type).sort(), ["note", "question"]);
    assertCsrf(posts, 2);
  });

  await withPage(ADMIN_ID, async page => {
    await page.goto(origin + "/#community", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#commBody [data-ctab='notes']");
    await page.click("#commBody [data-ctab='notes']");
    await page.locator("#commBody details.ccompose summary").filter({ hasText: "Share a research note" }).click();
    await page.waitForSelector("#nForm");
    assert.equal(await page.locator("#nRecip").count(), 1);
    assert.equal(await page.locator("#nAll").count(), 1);
  });
});

if (!__wrapperMode && ENGINE_AVAILABLE) test("browser smoke: teacher tabs switch and approved teachers do not see the admin panel", async () => {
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

if (!__wrapperMode && ENGINE_AVAILABLE) test("browser smoke: teacher applies by mail code, logs in pending, admin approves chosen subject, review tab opens", async () => {
  const email = "newteacher@example.com";
  await withPage(null, async page => {
    const posts = trackPosts(page);
    await page.goto(origin + "/teacher.html", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#tabApply");
    await page.click("#tabApply");
    await page.waitForSelector("#tpApplyBox:not([hidden])");
    await page.fill("#taName", "New Smoke Teacher");
    await page.fill("#taEmail", email);
    await page.fill("#taSchool", "Smoke School");
    await page.fill("#taSubjects", "chem");
    await page.fill("#taPass", PASSWORD);
    await page.click("#taCodeBtn");
    await page.waitForFunction(() => String(document.getElementById("tAuthOk").textContent || "").includes("confirmation code"));

    const code = confirmationCode(email);
    assert.match(code, /^\d{6}$/);
    await page.fill("#taCode", code);
    await page.click("#taApplyBtn");
    await page.waitForSelector("#tpStatusBox:not([hidden])");
    assert.match(await page.locator("#tpStatusMsg").innerText(), /awaiting approval/);

    const teacher = userByEmail(email);
    assert.ok(teacher);
    assert.equal(state.roles.get(teacher.id).status, "pending");

    await page.click("#tpLogoutBtn");
    await page.waitForSelector("#tpLoginBox:not([hidden])");
    await page.fill("#tpEmail", email);
    await page.fill("#tpPass", PASSWORD);
    await page.click("#tpLoginBtn");
    await page.waitForSelector("#tpStatusBox:not([hidden])");
    assert.match(await page.locator("#tpStatusMsg").innerText(), /awaiting approval/);
    assert.equal(await page.locator("#tTabs button[data-tab='review']").isHidden(), true);

    await withPage(ADMIN_ID, async adminPage => {
      const adminPosts = trackPosts(adminPage);
      await adminPage.goto(origin + "/teacher.html", { waitUntil: "domcontentloaded" });
      await adminPage.waitForSelector("#adminPanel:not([hidden])");
      await adminPage.waitForSelector("#roleList .roleapp[data-user='" + teacher.id + "']");
      const card = adminPage.locator("#roleList .roleapp[data-user='" + teacher.id + "']");
      await card.locator(".roleSubjects").fill("chem");
      await card.locator("button[data-role-action='approve']").click();
      await adminPage.waitForFunction(userId => {
        const status = document.querySelector("#roleList .roleapp[data-user='" + userId + "'] .tstatus");
        return status && String(status.textContent).trim() === "approved";
      }, teacher.id);
      assert.equal(String(await adminPage.locator("#roleErr").innerText()).trim(), "");
      assertCsrf(adminPosts, 1);
    });

    assert.equal(state.roles.get(teacher.id).status, "approved");
    assert.deepEqual(state.roles.get(teacher.id).subjects, ["chem"]);
    assert.ok(state.auditQueries.some(entry => entry.sql.includes("INSERT INTO role_audit") && String(entry.params[0]) === teacher.id && String(entry.params[2]) === "approve"));

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("#tTabs button[data-tab='review']:not([hidden])");
    assert.equal(await page.locator("#adminPanel").isHidden(), true);
    assert.equal(await page.locator("#tabLogin").isHidden(), true);

    assert.ok(postPaths(posts).includes("/api/teacher/signup/code"));
    assert.ok(postPaths(posts).includes("/api/teacher/signup/verify"));
    assert.ok(postPaths(posts).includes("/api/login"));
    assert.ok(postPaths(posts).includes("/api/logout"));
    assertCsrf(posts, 4);
  });
});

if (!__wrapperMode && ENGINE_AVAILABLE) test("browser smoke: admin session shows and operates the teacher application panel", async () => {
  await withPage(ADMIN_ID, async page => {
    const posts = trackPosts(page);
    await page.goto(origin + "/teacher.html", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#adminPanel:not([hidden])");
    await page.waitForSelector("#roleList .roleapp[data-user='" + APPLICANT_ID + "']");

    const card = page.locator("#roleList .roleapp[data-user='" + APPLICANT_ID + "']");
    assert.match(await card.innerText(), /Smoke Applicant/);
    await card.locator(".roleSubjects").fill("phys");
    await card.locator("button[data-role-action='approve']").click();
    await page.waitForFunction(userId => {
      const status = document.querySelector("#roleList .roleapp[data-user='" + userId + "'] .tstatus");
      return status && String(status.textContent).trim() === "approved";
    }, APPLICANT_ID);

    assert.equal(String(await page.locator("#roleErr").innerText()).trim(), "");
    assert.deepEqual(state.roles.get(APPLICANT_ID).subjects, ["phys"]);
    assert.ok(state.auditQueries.some(entry => entry.sql.includes("INSERT INTO role_audit") && String(entry.params[0]) === APPLICANT_ID && String(entry.params[2]) === "approve"));
    assertCsrf(posts, 1);
  });
});

if (!__wrapperMode && ENGINE_AVAILABLE) test("browser smoke: build banner tracks versions and stays safe during quiz or unsaved text", async () => {
  const realNow = Date.now;
  const realBuild = process.env.VERCEL_GIT_COMMIT_SHA;
  Date.now = () => QUIZ_NOW;
  process.env.VERCEL_GIT_COMMIT_SHA = BUILD_V1;
  state.attempts.length = 0;
  try {
    await withPage(STUDENT_ID, async page => {
      let navigations = 0;
      page.on("framenavigated", frame => { if (frame === page.mainFrame()) navigations++; });
      const initial = page.waitForResponse(response => response.url().includes("/api/version"));
      await page.goto(origin + "/#community", { waitUntil: "domcontentloaded" });
      await initial;
      await page.waitForFunction(expected => {
        const meta = document.querySelector('meta[name="build"]');
        return meta && meta.getAttribute("content") === expected;
      }, BUILD_V1);
      assert.equal(await page.locator("#versionBanner").isHidden(), true);

      await page.waitForSelector("#commBody [data-ctab='quiz']");
      await page.waitForSelector("#quizStart", { timeout: 10000 });
      if (await page.locator("#quizForm").count()) await page.selectOption("#quizForm", "1");
      await page.click("#quizStart");
      await page.waitForSelector("#quizAttemptForm");
      const before = navigations;

      process.env.VERCEL_GIT_COMMIT_SHA = BUILD_V2;
      const changed = page.waitForResponse(response => response.url().includes("/api/version"));
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await changed;
      await page.waitForSelector("#versionBanner:not([hidden])");
      assert.match(await page.locator("#versionBanner").innerText(), /A new version is available\. Tap to refresh/);
      assert.equal(await page.locator("#versionRefresh").isDisabled(), true);
      await page.locator("#versionRefresh").evaluate(element => element.click());
      assert.equal(navigations, before);
      assert.ok(await page.locator("#quizAttemptForm").count());

      const box = await page.locator("#versionBanner").boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 320);
      const colors = await page.locator("#versionBanner").evaluate(element => ({
        bg: getComputedStyle(element).backgroundColor,
        color: getComputedStyle(element).color
      }));
      assert.notEqual(colors.bg, "rgba(0, 0, 0, 0)");
      assert.notEqual(colors.bg, "rgb(255, 255, 255)");
      assert.notEqual(colors.color, colors.bg);
    }, { viewport: { width: 320, height: 640 }, colorScheme: "dark" });

    process.env.VERCEL_GIT_COMMIT_SHA = BUILD_V2;
    await withPage(null, async page => {
      const initial = page.waitForResponse(response => response.url().includes("/api/version"));
      await page.goto(origin + "/teacher.html", { waitUntil: "domcontentloaded" });
      await initial;
      await page.waitForFunction(expected => {
        const meta = document.querySelector('meta[name="build"]');
        return meta && meta.getAttribute("content") === expected;
      }, BUILD_V2);
      assert.equal(await page.locator("#versionBanner").isHidden(), true);

      await page.click("#tabApply");
      await page.fill("#taEmail", "draft@example.com");
      process.env.VERCEL_GIT_COMMIT_SHA = "browser-smoke-v3";
      const changed = page.waitForResponse(response => response.url().includes("/api/version"));
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await changed;
      await page.waitForSelector("#versionBanner:not([hidden])");
      assert.equal(await page.locator("#versionRefresh").isDisabled(), true);
    }, { viewport: { width: 320, height: 640 }, colorScheme: "dark" });
  } finally {
    Date.now = realNow;
    if (realBuild === undefined) delete process.env.VERCEL_GIT_COMMIT_SHA;
    else process.env.VERCEL_GIT_COMMIT_SHA = realBuild;
  }
});
}
