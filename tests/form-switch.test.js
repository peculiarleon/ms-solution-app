"use strict";
process.env.DATABASE_URL = "";
process.env.DATABASE_URL_POOLED = "";
process.env.POSTGRES_URL = "";
process.env.JWT_SECRET = "form-switch-secret";
process.env.BCRYPT_ROUNDS = "4";
process.env.ADMIN_EMAIL = "admin@example.com";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function loadAuth() {
  for (const name of ["auth", "db", "mail", "roles-core", "roles", "rate-limit"]) {
    const file = require.resolve("../" + name + ".js");
    delete require.cache[file];
  }
  const users = [];
  const db = {
    configured: true,
    async query(sql, params = []) {
      const s = String(sql).trim();
      if (s.startsWith("SELECT id,name,email,points,form,session_version,account_type,created_at FROM users WHERE id = $1")) {
        const row = users.find(u => u.id === String(params[0]));
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith("SELECT form_switch_count FROM users WHERE id = $1")) {
        const row = users.find(u => u.id === String(params[0]));
        return { rows: row ? [{ form_switch_count: row.form_switch_count }] : [], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith("SELECT form, form_switch_count FROM users WHERE id = $1")) {
        const row = users.find(u => u.id === String(params[0]));
        return { rows: row ? [{ form: row.form, form_switch_count: row.form_switch_count }] : [], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith("SELECT 1 FROM users WHERE lower(email)")) {
        const row = users.find(u => u.email.toLowerCase() === String(params[0]).toLowerCase());
        return { rows: row ? [{ x: 1 }] : [], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith("INSERT INTO users")) {
        const row = {
          id: params[0], email: params[1], name: params[2], password_hash: params[3],
          form: Number(params[4]) || 0, points: 0, session_version: 0,
          account_type: "student", form_switch_count: 0, created_at: new Date()
        };
        users.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.includes("form_switch_count = CASE")) {
        const row = users.find(u => u.id === String(params[0]));
        const target = Number(params[1]);
        if (!row || row.form === target || (row.form !== 0 && row.form_switch_count >= params[2])) {
          return { rows: [], rowCount: 0 };
        }
        if (row.form !== 0) row.form_switch_count = (row.form_switch_count || 0) + 1;
        row.form = target;
        return { rows: [{ form: row.form, form_switch_count: row.form_switch_count }], rowCount: 1 };
      }
      if (s.includes("FROM teacher_roles WHERE user_id=$1")) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    },
    async one(sql, params = []) {
      const result = await this.query(sql, params);
      return result.rows[0] || null;
    },
    async transaction(fn) { return fn({ query: this.query.bind(this), one: this.one.bind(this) }); }
  };
  const rateLimitPath = require.resolve("../rate-limit.js");
  require.cache[rateLimitPath] = {
    id: rateLimitPath, filename: rateLimitPath, loaded: true,
    exports: {
      limitIp: async () => ({ limited: false }),
      limitPair: async () => ({ limited: false }),
      hit: async () => ({ limited: false })
    }
  };
  const mailPath = require.resolve("../mail.js");
  require.cache[mailPath] = {
    id: mailPath, filename: mailPath, loaded: true,
    exports: { status: () => ({ ok: false }), send: async () => false }
  };
  const dbPath = require.resolve("../db.js");
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };
  const auth = require("../auth.js");
  return { auth, db, users };
}

function makeRes() {
  return {
    statusCode: 0, headers: {}, body: "", headersSent: false,
    writeHead(code, headers) {
      this.statusCode = code;
      this.headers = Object.assign({}, this.headers, headers || {});
      this.headersSent = true;
    },
    setHeader(k, v) { this.headers[k] = v; },
    end(chunk) { this.body += String(chunk || ""); this.headersSent = true; }
  };
}
function req(method, url, body, headers = {}) {
  const raw = body == null ? "" : JSON.stringify(body);
  return {
    method, url,
    headers: Object.assign({ host: "localhost:3000", "content-type": "application/json", "x-forwarded-for": "127.0.0.1" }, headers),
    socket: { remoteAddress: "127.0.0.1", encrypted: false },
    async *[Symbol.asyncIterator]() { if (raw) yield Buffer.from(raw); }
  };
}
function parse(res) { return JSON.parse(res.body || "{}"); }
function cookiesFrom(res) {
  const set = [].concat(res.headers["Set-Cookie"] || []);
  return set.map(v => String(v).split(";")[0]).join("; ");
}
async function csrfBootstrap(auth) {
  const res = makeRes();
  await auth.handle(req("GET", "/api/me"), res, "http://x/api/me");
  const j = parse(res);
  return { csrf: j.csrf, cookie: cookiesFrom(res) };
}
async function register(auth, form) {
  const boot = await csrfBootstrap(auth);
  const res = makeRes();
  await auth.handle(req("POST", "/api/register", {
    name: "Form Tester", email: "form-tester@example.com", password: "password123", form
  }, {
    cookie: boot.cookie, "x-csrf-token": boot.csrf, origin: "http://localhost:3000"
  }), res, "http://x/api/register");
  assert.equal(res.statusCode, 200, res.body);
  const j = parse(res);
  return { res, json: j, cookie: cookiesFrom(res), csrf: j.csrf };
}
async function postForm(auth, session, form) {
  const res = makeRes();
  await auth.handle(req("POST", "/api/form", { form }, {
    cookie: session.cookie, "x-csrf-token": session.csrf, origin: "http://localhost:3000"
  }), res, "http://x/api/form");
  return { res, json: parse(res) };
}

test("student can switch form twice, then a third switch is rejected", async () => {
  const { auth, users } = loadAuth();
  const session = await register(auth, 1);
  assert.equal(session.json.user.form, 1);
  assert.equal(session.json.user.form_switches_used, 0);
  assert.equal(session.json.user.form_switches_left, 2);

  const first = await postForm(auth, session, 2);
  assert.equal(first.res.statusCode, 200);
  assert.equal(first.json.user.form, 2);
  assert.equal(first.json.from, 1);
  assert.equal(first.json.user.form_switches_used, 1);
  assert.equal(first.json.user.form_switches_left, 1);

  const second = await postForm(auth, session, 3);
  assert.equal(second.res.statusCode, 200);
  assert.equal(second.json.user.form, 3);
  assert.equal(second.json.user.form_switches_used, 2);
  assert.equal(second.json.user.form_switches_left, 0);

  const third = await postForm(auth, session, 4);
  assert.equal(third.res.statusCode, 409);
  assert.match(third.json.error, /only switch forms twice/i);
  assert.equal(third.json.form, 3);
  assert.equal(users[0].form, 3);
  assert.equal(users[0].form_switch_count, 2);
});

test("first form selection does not count as a switch and /api/me reports switch state", async () => {
  const { auth, users } = loadAuth();
  const session = await register(auth, 0);
  assert.equal(session.json.user.form, 0);
  assert.equal(session.json.user.form_switches_left, 2);

  const chosen = await postForm(auth, session, 1);
  assert.equal(chosen.res.statusCode, 200);
  assert.equal(chosen.json.user.form, 1);
  assert.equal(chosen.json.user.form_switches_used, 0);
  assert.equal(chosen.json.user.form_switches_left, 2);

  const meRes = makeRes();
  await auth.handle(req("GET", "/api/me", null, { cookie: session.cookie }), meRes, "http://x/api/me");
  assert.equal(meRes.statusCode, 200);
  const me = parse(meRes);
  assert.equal(me.user.form, 1);
  assert.equal(me.user.form_switches_used, 0);
  assert.equal(me.user.form_switches_left, 2);

  assert.equal((await postForm(auth, session, 2)).res.statusCode, 200);
  assert.equal((await postForm(auth, session, 3)).res.statusCode, 200);
  assert.equal((await postForm(auth, session, 4)).res.statusCode, 409);
  assert.equal(users[0].form, 3);
  assert.equal(users[0].form_switch_count, 2);
});

test("form endpoint validates target, rejects same form, and requires login", async () => {
  const { auth, users } = loadAuth();
  const session = await register(auth, 2);

  const invalid = await postForm(auth, session, 9);
  assert.equal(invalid.res.statusCode, 400);
  assert.match(invalid.json.error, /Form 1, Form 2, Form 3 or Form 4/);

  const same = await postForm(auth, session, 2);
  assert.equal(same.res.statusCode, 400);
  assert.match(same.json.error, /already in Form 2/i);
  assert.equal(users[0].form_switch_count, 0);

  const boot = await csrfBootstrap(auth);
  const anonymous = makeRes();
  await auth.handle(req("POST", "/api/form", { form: 3 }, {
    cookie: boot.cookie, "x-csrf-token": boot.csrf, origin: "http://localhost:3000"
  }), anonymous, "http://x/api/form");
  assert.equal(anonymous.statusCode, 401);
});
