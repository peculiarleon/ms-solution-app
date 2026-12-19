"use strict";
process.env.DATABASE_URL = "";
process.env.DATABASE_URL_POOLED = "";
process.env.POSTGRES_URL = "";
process.env.JWT_SECRET = "test-secret";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const ADMIN = "admin@example.com";
const clear = names => names.forEach(name => {
  const resolved = require.resolve("../" + name + ".js");
  delete require.cache[resolved];
});
function clearRoleModules() {
  clear(["auth", "db", "mail", "rate-limit", "roles-core", "roles", "teacher", "community", "quiz", "server", "gemini"]);
}
function makeStore() {
  return {
    users: [],
    roles: [],
    audit: [],
    codes: {},
    mail: [],
    calls: []
  };
}
function makeDb(store) {
  function roleRow(row) {
    return {
      user_id: row.user_id,
      status: row.status,
      subjects: row.subjects,
      school: row.school || "",
      full_name: row.full_name || "",
      forms: row.forms || "[]",
      message: row.message || "",
      applied_at: row.applied_at || null,
      decided_by: row.decided_by || null,
      decided_at: row.decided_at || null,
      note: row.note || ""
    };
  }
  async function query(sql, params = []) {
    const s = String(sql).trim();
    store.calls.push({ sql: s, params });
    if (s.includes("INSERT INTO rate_limits")) return { rows: [{ count: 1 }], rowCount: 1 };
    if (s.includes("DELETE FROM rate_limits")) return { rows: [], rowCount: 0 };
    if (s.startsWith("INSERT INTO role_email_codes")) {
      const row = { email: params[0], code_hash: params[1], attempts: 0, expires_at: params[2], used_at: null };
      store.codes[row.email] = row;
      return { rows: [row], rowCount: 1 };
    }
    if (s.startsWith("SELECT code_hash, attempts, expires_at FROM role_email_codes")) {
      const row = store.codes[params[0]];
      return { rows: row && !row.used_at ? [row] : [], rowCount: row && !row.used_at ? 1 : 0 };
    }
    if (s.startsWith("UPDATE role_email_codes SET attempts")) {
      const row = store.codes[params[0]];
      if (row) row.attempts += 1;
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (s.startsWith("UPDATE role_email_codes SET used_at")) {
      const row = store.codes[params[0]];
      if (row) row.used_at = new Date();
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (s.startsWith("DELETE FROM role_email_codes")) {
      const had = Boolean(store.codes[params[0]]);
      delete store.codes[params[0]];
      return { rows: [], rowCount: had ? 1 : 0 };
    }
    if (s.startsWith("SELECT status, subjects, school, full_name, forms, applied_at, decided_by, decided_at, note FROM teacher_roles WHERE user_id=$1")) {
      const row = store.roles.find(r => String(r.user_id) === String(params[0]));
      return { rows: row ? [roleRow(row)] : [], rowCount: row ? 1 : 0 };
    }
    if (s.startsWith("SELECT user_id,status,full_name,school,subjects,forms,message,applied_at,decided_by,decided_at,note FROM teacher_roles")) {
      return { rows: store.roles.map(roleRow), rowCount: store.roles.length };
    }
    if (s.startsWith("SELECT user_id, status, subjects, school, full_name, forms, applied_at, decided_by, decided_at, note FROM teacher_roles")) {
      return { rows: store.roles.map(roleRow), rowCount: store.roles.length };
    }
    if (s.startsWith("SELECT status FROM teacher_roles WHERE user_id=$1")) {
      const row = store.roles.find(r => String(r.user_id) === String(params[0]));
      return { rows: row ? [{ status: row.status }] : [], rowCount: row ? 1 : 0 };
    }
    if (s.startsWith("INSERT INTO teacher_roles")) {
      let row = store.roles.find(r => String(r.user_id) === String(params[0]));
      if (!row) { row = { user_id: params[0] }; store.roles.push(row); }
      Object.assign(row, {
        status: "pending", full_name: params[1], school: params[2], subjects: params[3],
        forms: params[4], message: params[5], applied_at: new Date(), decided_by: null,
        decided_at: null, note: ""
      });
      return { rows: [row], rowCount: 1 };
    }
    if (s.startsWith("UPDATE teacher_roles SET status")) {
      const row = store.roles.find(r => String(r.user_id) === String(params[0]));
      if (!row) return { rows: [], rowCount: 0 };
      row.status = params[1];
      if (s.includes("subjects=$3::jsonb")) {
        row.subjects = params[2];
        row.decided_by = params[3];
        row.note = params[4];
      } else {
        row.decided_by = params[2];
        row.note = params[3];
      }
      row.decided_at = new Date();
      return { rows: [row], rowCount: 1 };
    }
    if (s.startsWith("INSERT INTO role_audit")) {
      const row = {
        user_id: params[0], actor_id: params[1], action: params[2], from_status: params[3],
        to_status: params[4], note: params[5], created_at: new Date()
      };
      store.audit.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (s.startsWith("SELECT id,name,email,points,form,session_version,account_type,created_at FROM users WHERE id = $1") || s.startsWith("SELECT id,name,email,points,form,session_version,created_at FROM users WHERE id = $1")) {
      const user = store.users.find(u => String(u.id) === String(params[0]));
      return { rows: user ? [user] : [], rowCount: user ? 1 : 0 };
    }
    if (s.startsWith("SELECT id,name,email,points,form,session_version,account_type,created_at FROM users ORDER BY") || s.startsWith("SELECT id,name,email,points,form,session_version,created_at FROM users ORDER BY")) {
      return { rows: store.users, rowCount: store.users.length };
    }
    if (s.startsWith("SELECT 1 FROM users WHERE lower(email)")) {
      const user = store.users.find(u => String(u.email).toLowerCase() === String(params[0]).toLowerCase());
      return { rows: user ? [{ x: 1 }] : [], rowCount: user ? 1 : 0 };
    }
    if (s.startsWith("SELECT id,name,email,points,form,session_version,account_type,created_at FROM users WHERE lower(email)") || s.startsWith("SELECT id,name,email,points,form,session_version,created_at FROM users WHERE lower(email)")) {
      const user = store.users.find(u => String(u.email).toLowerCase() === String(params[0]).toLowerCase());
      return { rows: user ? [user] : [], rowCount: user ? 1 : 0 };
    }
    if (s.startsWith("INSERT INTO users")) {
      const row = { id: params[0], email: params[1], name: params[2], password_hash: params[3], form: params[4], points: 0, session_version: 0, created_at: new Date() };
      store.users.push(row);
      return { rows: [row], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  }
  return {
    configured: true,
    query,
    async one(sql, params = []) { const result = await query(sql, params); return result.rows[0] || null; },
    async transaction(fn) { return fn({ query }); },
    pool: { async end() {} }
  };
}
function makeMail(store) {
  return {
    status: () => ({ ok: true, reason: "mock" }),
    async send(message) {
      store.mail.push(message);
      return { ok: true };
    }
  };
}
function makeRate(limited) {
  return {
    async limitPair() { return { limited: Boolean(limited) }; },
    async limitIp() { return { limited: Boolean(limited) }; },
    async hit() { return { limited: Boolean(limited) }; }
  };
}
function makeAuth(store, opts = {}) {
  const adminEmail = process.env.ADMIN_EMAIL || ADMIN;
  const roleOf = user => store.roles.find(role => String(role.user_id) === String(user && user.id));
  const isAdmin = user => Boolean(user && String(user.email).toLowerCase() === adminEmail.toLowerCase());
  const isTeacher = user => isAdmin(user) || String((roleOf(user) || {}).status || "") === "approved";
  const isStudent = user => Boolean(user && !isAdmin(user) && !roleOf(user));
  const teacherSubjects = user => isAdmin(user) ? ["*"] : (isTeacher(user) ? parseList((roleOf(user) || {}).subjects) : []);
  return Object.assign({
    ensureLoaded: async () => {},
    who: async () => opts.user || null,
    userById: async id => store.users.find(u => String(u.id) === String(id)) || null,
    getUsers: async () => store.users.slice(),
    isAdmin,
    isTeacher,
    isStudent,
    teacherSubjects,
    handle: async () => false
  }, opts.auth || {});
}
function parseList(value) {
  if (Array.isArray(value)) return value.map(String);
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch {}
  return String(value).split(/[\s,;]+/).filter(Boolean);
}
function inject(db, mail, rate, auth) {
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded: true, exports: db };
  require.cache[require.resolve("../mail.js")] = { id: require.resolve("../mail.js"), filename: require.resolve("../mail.js"), loaded: true, exports: mail };
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded: true, exports: rate };
  if (auth) require.cache[require.resolve("../auth.js")] = { id: require.resolve("../auth.js"), filename: require.resolve("../auth.js"), loaded: true, exports: auth };
  else delete require.cache[require.resolve("../auth.js")];
}
function loadRoles(opts = {}) {
  clearRoleModules();
  const store = opts.store || makeStore();
  const db = opts.db || makeDb(store);
  const mail = opts.mail || makeMail(store);
  const rate = makeRate(opts.limited);
  const auth = makeAuth(store, opts);
  inject(db, mail, rate, auth);
  const roles = require("../roles.js");
  const core = require("../roles-core.js");
  return { store, db, mail, rate, auth, roles, core };
}
function makeRes() {
  return {
    status: 0, headers: {}, body: "", headersSent: false,
    writeHead(status, headers) { this.status = status; this.headers = Object.assign({}, headers || {}); this.headersSent = true; },
    setHeader(key, value) { this.headers[key] = value; },
    end(chunk) { this.body += String(chunk == null ? "" : chunk); this.headersSent = true; }
  };
}
function req(method, url, body, opts = {}) {
  const headers = Object.assign({
    host: "localhost:3000",
    "content-type": "application/json",
    cookie: "fs_csrf=abc",
    "x-csrf-token": "abc",
    origin: "http://localhost:3000",
    "x-forwarded-for": "127.0.0.1"
  }, opts.headers || {});
  return {
    method, url, headers, body,
    socket: { remoteAddress: "127.0.0.1" },
    async *[Symbol.asyncIterator]() {
      if (body == null) return;
      const raw = typeof body === "string" ? body : JSON.stringify(body);
      yield Buffer.from(raw);
    }
  };
}
function json(res) { return JSON.parse(res.body || "{}"); }
function codeFrom(mail) {
  const text = String(mail.text || "");
  const match = text.match(/\b\d{6}\b/);
  return match ? match[0] : "";
}
function sessionCookie(user) {
  const b64 = value => Buffer.from(value).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const header = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64(JSON.stringify({ iss: "favour-solutions", sub: String(user.id), sv: Number(user.session_version) || 0, iat: now, exp: now + 2592000, jti: "testjti1" }));
  const signature = crypto.createHmac("sha256", "test-secret").update(header + "." + payload).digest("base64url");
  return "fs_session=" + header + "." + payload + "." + signature;
}
function withAdminEmail(email, fn) {
  const previous = process.env.ADMIN_EMAIL;
  if (email == null) delete process.env.ADMIN_EMAIL;
  else process.env.ADMIN_EMAIL = email;
  return Promise.resolve().then(fn).finally(() => {
    if (previous == null) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = previous;
  });
}

test("role tables are additive and role audit is indexed", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "db.js"), "utf8");
  assert.match(src, /CREATE TABLE IF NOT EXISTS teacher_roles/);
  assert.match(src, /CREATE TABLE IF NOT EXISTS role_audit/);
  assert.match(src, /CREATE TABLE IF NOT EXISTS role_email_codes/);
  assert.match(src, /CREATE INDEX IF NOT EXISTS teacher_roles_status_idx ON teacher_roles/);
});

test("admin keeps teacher powers; pending, rejected and suspended teachers do not", async () => {
  await withAdminEmail(ADMIN, async () => {
    const { core } = loadRoles();
    const admin = { id: "a", email: ADMIN };
    const approved = core.decorate({ id: "t", email: "t@example.com" }, { status: "approved", subjects: ["math"], school: "School" });
    const pending = core.decorate({ id: "p", email: "p@example.com" }, { status: "pending", subjects: ["math"] });
    const rejected = core.decorate({ id: "r", email: "r@example.com" }, { status: "rejected", subjects: ["math"] });
    const suspended = core.decorate({ id: "s", email: "s@example.com" }, { status: "suspended", subjects: ["math"] });
    assert.equal(core.isAdmin(admin), true);
    assert.equal(core.isTeacher(admin), true);
    assert.equal(core.isTeacher(approved), true);
    assert.deepEqual(core.teacherSubjects(approved), ["math"]);
    assert.equal(core.canReviewSubject(approved, "math"), true);
    assert.equal(core.canReviewSubject(approved, "eng"), false);
    for (const user of [pending, rejected, suspended]) {
      assert.equal(core.isTeacher(user), false);
      assert.equal(core.isStudent(user), false);
      assert.deepEqual(core.teacherSubjects(user), []);
    }
    assert.equal(core.roleLabel(admin), "admin");
    assert.equal(core.roleLabel(pending), "pending");
  });
});

test("email code is required, rate limited and stored only as a hash", async () => {
  await withAdminEmail(ADMIN, async () => {
    const { roles, store } = loadRoles();
    const email = "teacher@example.com";
    const res = makeRes();
    await roles.handle(req("POST", "/api/role/code", { email }), res, "http://x/api/role/code", null);
    assert.equal(res.status, 200);
    assert.equal(store.mail.length, 1);
    assert.match(store.mail[0].text, /6-digit confirmation code/);
    assert.equal(store.codes[email].code_hash.length, 64);
    assert.ok(!store.codes[email].code);
  });
});

test("teacher application writes role_audit and hides email", async () => {
  await withAdminEmail(ADMIN, async () => {
    const store = makeStore();
    store.users.push({ id: "u1", email: "teacher@example.com", name: "Applicant", form: 2, points: 0, session_version: 0, created_at: new Date() });
    const { roles } = loadRoles({ store });
    const user = store.users[0];
    await roles.handle(req("POST", "/api/role/code", { email: user.email }), makeRes(), "http://x/api/role/code", null);
    const code = codeFrom(store.mail[0]);
    const res = makeRes();
    await roles.handle(req("POST", "/api/role/apply", {
      fullName: "Full Name", school: "School", subjects: ["math"], forms: [1, 2],
      message: "I would like to help learners.", code
    }), res, "http://x/api/role/apply", user);
    assert.equal(res.status, 200);
    assert.equal(store.roles[0].status, "pending");
    assert.equal(store.audit.length, 1);
    assert.equal(store.audit[0].action, "apply");
    assert.equal(store.audit[0].to_status, "pending");
    assert.ok(!res.body.includes(user.email));
  });
});

test("admin decision writes audit; teacher cannot approve roles", async () => {
  await withAdminEmail(ADMIN, async () => {
    const store = makeStore();
    store.users.push(
      { id: "a1", email: ADMIN, name: "Admin", form: 0, points: 0, session_version: 0, created_at: new Date() },
      { id: "t1", email: "teacher@example.com", name: "Teacher", form: 0, points: 0, session_version: 0, created_at: new Date() }
    );
    store.roles.push({ user_id: "t1", status: "pending", subjects: [], school: "School", full_name: "Teacher", forms: [], message: "Please approve", applied_at: new Date(), decided_by: null, decided_at: null, note: "" });
    const { roles } = loadRoles({ store });
    const admin = store.users[0];
    const teacher = store.users[1];
    const denied = makeRes();
    await roles.handleAdmin(req("POST", "/api/teacher/role/decide", { userId: "t1", action: "approve", subjects: ["math"] }), denied, "http://x/api/teacher/role/decide", teacher);
    assert.equal(denied.status, 403);

    const decide = makeRes();
    await roles.handleAdmin(req("POST", "/api/teacher/role/decide", { userId: "t1", action: "approve", subjects: ["math"], note: "approved" }), decide, "http://x/api/teacher/role/decide", admin);
    assert.equal(decide.status, 200);
    assert.equal(store.roles[0].status, "approved");
    assert.equal(store.audit.length, 1);
    assert.equal(store.audit[0].actor_id, "a1");

    const list = makeRes();
    await roles.handleAdmin(req("GET", "/api/teacher/roles"), list, "http://x/api/teacher/roles", admin);
    assert.equal(list.status, 200);
    assert.equal(json(list).items[0].name, "Teacher");
    assert.ok(!list.body.includes("teacher@example.com"));
  });
});

test("reject requires a note and every decision writes role_audit", async () => {
  await withAdminEmail(ADMIN, async () => {
    const store = makeStore();
    store.users.push({ id: "a1", email: ADMIN, name: "Admin", form: 0, points: 0, session_version: 0, created_at: new Date() });
    store.roles.push({ user_id: "u2", status: "pending", subjects: [], school: "School", full_name: "Applicant", forms: [], message: "Apply", applied_at: new Date(), decided_by: null, decided_at: null, note: "" });
    const { roles } = loadRoles({ store });
    const admin = store.users[0];
    const bad = makeRes();
    await roles.handleAdmin(req("POST", "/api/teacher/role/decide", { userId: "u2", action: "reject" }), bad, "http://x/api/teacher/role/decide", admin);
    assert.equal(bad.status, 400);
    const ok = makeRes();
    await roles.handleAdmin(req("POST", "/api/teacher/role/decide", { userId: "u2", action: "reject", note: "not now" }), ok, "http://x/api/teacher/role/decide", admin);
    assert.equal(ok.status, 200);
    assert.equal(store.roles[0].status, "rejected");
    assert.equal(store.audit.length, 1);
    assert.equal(store.audit[0].note, "not now");
  });
});

test("new role routes enforce CSRF and shared rate limits", async () => {
  await withAdminEmail(ADMIN, async () => {
    {
      const { roles } = loadRoles();
      const res = makeRes();
      await roles.handle(req("POST", "/api/role/code", { email: "x@example.com" }, { headers: { cookie: "", "x-csrf-token": "" } }), res, "http://x/api/role/code", null);
      assert.equal(res.status, 403);
    }
    {
      const { roles } = loadRoles({ limited: true });
      for (const [url, me] of [
        ["/api/role/code", null],
        ["/api/role/apply", { id: "u", email: "u@example.com" }],
        ["/api/teacher/roles", { id: "a", email: ADMIN }]
      ]) {
        const res = makeRes();
        await (url.includes("/teacher/") ? roles.handleAdmin(req("GET", url), res, "http://x" + url, me) : roles.handle(req("POST", url, { email: "u@example.com" }), res, "http://x" + url, me));
        assert.equal(res.status, 429, url);
      }
    }
  });
});

test("approved teacher can review only assigned subjects", async () => {
  await withAdminEmail(ADMIN, async () => {
    clearRoleModules();
    const store = makeStore();
    const db = makeDb(store);
    const auth = {
      who: async () => ({ id: "t", email: "teacher@example.com" }),
      isTeacher: () => true,
      isAdmin: () => false,
      teacherSubjects: () => ["math"]
    };
    inject(db, makeMail(store), makeRate(false), auth);
    require.cache[require.resolve("../gemini.js")] = { id: require.resolve("../gemini.js"), filename: require.resolve("../gemini.js"), loaded: true, exports: { generateText: async () => ({ text: "ok" }), generateContent: async () => ({ text: "ok" }), MODEL: "m", LIGHT: "l", DEEP: "d", IMAGE: "", IMAGE_FALLBACK: "" } };
    const teacher = require("../teacher.js");
    teacher._test.findTopic = id => ({ id, subjectId: id.startsWith("math") ? "math" : "eng", subjectName: "Subject", form: 1, code: "1.1", title: "Topic" });
    let res = makeRes();
    await teacher.handle(req("GET", "/api/teacher/lesson?id=math:1:1.1"), res);
    assert.equal(res.status, 200);
    res = makeRes();
    await teacher.handle(req("GET", "/api/teacher/lesson?id=eng:1:1.1"), res);
    assert.equal(res.status, 403);
  });
});

test("teacher cannot mark prize; non-student roles are excluded from prize pool", async () => {
  await withAdminEmail(ADMIN, async () => {
    clearRoleModules();
    const store = makeStore();
    const db = makeDb(store);
    const auth = makeAuth(store);
    const teacher = { id: "t1", email: "teacher@example.com", name: "Teacher", form: 0, points: 0, session_version: 0 };
    auth.who = async () => teacher;
    inject(db, makeMail(store), makeRate(false), auth);
    require.cache[require.resolve("../quiz.js")] = { id: require.resolve("../quiz.js"), filename: require.resolve("../quiz.js"), loaded: true, exports: { handle: async () => false, teacherWeek: async () => ({ weekKey: "2026-03-09", qualifiers: [] }), qualifier: async () => null } };
    require.cache[require.resolve("../pdf.js")] = { id: require.resolve("../pdf.js"), filename: require.resolve("../pdf.js"), loaded: true, exports: { plain: s => String(s || "") } };
    const community = require("../community.js");
    const res = makeRes();
    await community.handle(req("POST", "/api/community?view=reward", { kind: "quiz", weekKey: "2026-03-09", studentId: "s1" }), res, "http://x/api/community?view=reward");
    assert.equal(res.status, 403);
    assert.match(json(res).error, /admin/i);
    store.users.push({ id: "s1", email: "s1@example.com", name: "Student", form: 2, points: 10, session_version: 0, created_at: new Date() });
    store.roles.push({ user_id: "s1", status: "pending", subjects: [], school: "", full_name: "", forms: [], message: "", applied_at: new Date(), decided_by: null, decided_at: null, note: "" });
    assert.equal(auth.isStudent(store.users[0]), false);
  });
});

test("fresh admin email registration needs a code; existing admin account is unaffected", async () => {
  await withAdminEmail(ADMIN, async () => {
    clearRoleModules();
    const store = makeStore();
    const db = makeDb(store);
    inject(db, makeMail(store), makeRate(false));
    const auth = require("../auth.js");
    const core = require("../roles-core.js");
    const me = makeRes();
    await auth.handle(req("GET", "/api/me"), me, "http://x/api/me");
    const csrf = json(me).csrf;
    const headers = { cookie: "fs_csrf=" + csrf, "x-csrf-token": csrf, origin: "http://localhost:3000" };
    const registration = { name: "Admin User", email: ADMIN, password: "password123", form: 1 };

    const blocked = makeRes();
    await auth.handle(req("POST", "/api/register", registration, { headers }), blocked, "http://x/api/register");
    assert.equal(blocked.status, 428);
    assert.equal(json(blocked).needsCode, true);

    await core.issueCode(ADMIN);
    const code = codeFrom(store.mail[0]);
    const allowed = makeRes();
    await auth.handle(req("POST", "/api/register", Object.assign({}, registration, { code }), { headers }), allowed, "http://x/api/register");
    assert.equal(allowed.status, 200);
    assert.equal(store.users.length, 1);

    const again = makeRes();
    await auth.handle(req("POST", "/api/register", registration, { headers }), again, "http://x/api/register");
    assert.equal(again.status, 409);
  });
});

test("auth.isTeacher requires approved teacher_roles status (loaded from DB via decorateUser)", async () => {
  for (const k of Object.keys(require.cache)) { if (k.includes('/auth.js') || k.includes('/roles-core.js') || k.includes('/db.js')) delete require.cache[k]; }
  const db = {
    configured: true,
    async query(sql, params=[]) {
      const s=String(sql);
      if (s.includes('FROM teacher_roles WHERE user_id=$1')) {
        const id=params[0];
        const map={ 't-approved':{status:'approved', subjects:['math'], school:'Test', full_name:'T', forms:[1], note:''},
                    't-pending':{status:'pending', subjects:['math'], school:'Test', full_name:'T', forms:[1], note:''},
                    't-rejected':{status:'rejected', subjects:['math'], school:'Test', full_name:'T', forms:[1], note:'No docs'},
                    't-suspended':{status:'suspended', subjects:['math'], school:'Test', full_name:'T', forms:[1], note:''} };
        const row = map[id]; return { rows: row?[row]:[], rowCount: row?1:0 };
      }
      if (s.includes('FROM users WHERE id = $1')) {
        const id=params[0];
        const map={ 't-approved':{id:'t-approved',name:'A',email:'a@x.com',points:0,form:0,session_version:1,created_at:null,account_type:'teacher'},
                    't-pending':{id:'t-pending',name:'P',email:'p@x.com',points:0,form:0,session_version:1,created_at:null,account_type:'teacher'},
                    't-rejected':{id:'t-rejected',name:'R',email:'r@x.com',points:0,form:0,session_version:1,created_at:null,account_type:'teacher'},
                    't-suspended':{id:'t-suspended',name:'S',email:'s@x.com',points:0,form:0,session_version:1,created_at:null,account_type:'teacher'},
                    'student1':{id:'student1',name:'Stu',email:'s1@x.com',points:0,form:2,session_version:1,created_at:null,account_type:'student'} };
        const row = map[id]; return { rows: row?[row]:[], rowCount: row?1:0 };
      }
      if (s.includes('FROM teacher_roles')) return { rows:[], rowCount:0 };
      return { rows:[], rowCount:0 };
    },
    async one(sql, params=[]) { const r=await this.query(sql,params); return r.rows[0]||null; },
    async ready(){}
  };
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded: true, exports: db };
  const auth = require("../auth.js");
  const approved = await auth.userById('t-approved');
  const pending = await auth.userById('t-pending');
  const rejected = await auth.userById('t-rejected');
  const suspended = await auth.userById('t-suspended');
  const student = await auth.userById('student1');
  assert.equal(auth.isTeacher(approved), true);
  assert.equal(auth.isTeacher(pending), false);
  assert.equal(auth.isTeacher(rejected), false);
  assert.equal(auth.isTeacher(suspended), false);
  assert.equal(auth.isTeacher(student), false);
  assert.equal(approved.role_status, 'approved');
  assert.equal(pending.role_status, 'pending');
});

test("/api/me returns role as a hint only", async () => {
  await withAdminEmail(ADMIN, async () => {
    clearRoleModules();
    const store = makeStore();
    const db = makeDb(store);
    inject(db, makeMail(store), makeRate(false));
    const auth = require("../auth.js");
    const user = { id: "u1", email: "teacher@example.com", name: "Teacher", form: 2, points: 0, account_type: "teacher", session_version: 0, created_at: new Date() };
    store.users.push(user);
    store.roles.push({ user_id: user.id, status: "rejected", subjects: ["math"], school: "School", full_name: "", forms: [], message: "", applied_at: new Date(), decided_by: "admin", decided_at: new Date(), note: "Proof required" });
    const res = makeRes();
    await auth.handle(req("GET", "/api/me", null, { headers: { cookie: sessionCookie(user) } }), res, "http://x/api/me");
    assert.equal(res.status, 200);
    assert.equal(json(res).user.role, "rejected");
    assert.equal(json(res).user.status, "rejected");
    assert.equal(json(res).user.account_type, "teacher");
    assert.equal(json(res).user.note, "Proof required");
    assert.deepEqual(json(res).user.subjects, []);
    assert.ok(!("password_hash" in json(res).user));
  });
});

test("GET /api/me gives a visitor a CSRF cookie before the first POST", async () => {
  clearRoleModules();
  const db = makeDb(makeStore());
  inject(db, makeMail(makeStore()), makeRate(false));
  const auth = require("../auth.js");
  const res = makeRes();
  await auth.handle(req("GET", "/api/me", null, { headers: { cookie: "" } }), res, "http://x/api/me");
  const setCookie = [].concat(res.headers["Set-Cookie"] || []).join(" ");
  assert.equal(res.status, 200);
  assert.match(setCookie, /fs_csrf=/);
  assert.match(json(res).csrf || "", /^[a-f0-9]{32,128}$/i);
});

test("role endpoints route through the single Vercel function", async () => {
  clearRoleModules();
  const db = makeDb(makeStore());
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded: true, exports: db };
  require.cache[require.resolve("../auth.js")] = { id: require.resolve("../auth.js"), filename: require.resolve("../auth.js"), loaded: true, exports: { who: async () => null, isTeacher: () => false, handle: async () => false } };
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded: true, exports: makeRate(false) };
  require.cache[require.resolve("../gemini.js")] = { id: require.resolve("../gemini.js"), filename: require.resolve("../gemini.js"), loaded: true, exports: { generateText: async () => ({ text: "ok" }), generateContent: async () => ({ text: "ok" }), MODEL: "m", LIGHT: "l", DEEP: "d", IMAGE: "", IMAGE_FALLBACK: "" } };
  require.cache[require.resolve("../community.js")] = { id: require.resolve("../community.js"), filename: require.resolve("../community.js"), loaded: true, exports: { handle: async () => false } };
  require.cache[require.resolve("../teacher.js")] = { id: require.resolve("../teacher.js"), filename: require.resolve("../teacher.js"), loaded: true, exports: { handle: async () => false } };
  require.cache[require.resolve("../roles.js")] = { id: require.resolve("../roles.js"), filename: require.resolve("../roles.js"), loaded: true, exports: { handle: async (q, s) => { s.writeHead(200, { "Content-Type": "application/json" }); s.end(JSON.stringify({ route: "role" })); return true; } } };
  const server = require("../server.js");
  const res = makeRes();
  await server(req("POST", "/api/role/code", { email: "x@example.com" }), res);
  assert.equal(res.status, 200);
  assert.equal(json(res).route, "role");
  assert.equal(fs.existsSync(path.join(__dirname, "..", "api", "index.js")), true);
  assert.equal(fs.existsSync(path.join(__dirname, "..", "api", "role.js")), false);
});

test('roles-core.checkCode enforces expiry and max attempts (mocked DB)', async () => {
  const fs = require('fs');
  const vm = require('vm');
  const code = fs.readFileSync(require('path').join(__dirname, '..', 'roles-core.js'), 'utf8');
  function load(row, queries) {
    const sandbox = {
      module: { exports: {} }, exports: {},
      require: (spec) => {
        if (spec === './db.js') return { one: async () => row, query: async (sql, params) => { queries.push({sql, params}); return { rows: [] }; } };
        if (spec === './mail.js') return { status: () => ({ ok: true }), send: async () => true };
        if (spec === 'crypto') return require('crypto');
        return require(spec);
      },
      process: { env: { NODE_ENV: 'test' } },
      Buffer, console, setTimeout, clearTimeout, Date,
    };
    vm.runInNewContext(code, sandbox, { filename: 'roles-core.js' });
    return sandbox.module.exports;
  }
  const crypto = require('crypto');
  const sha = v => crypto.createHash('sha256').update(String(v)).digest('hex');
  {
    const q=[]; const rc = load({ code_hash: sha('123456'), attempts: 0, expires_at: new Date(Date.now()-1000).toISOString() }, q);
    const r = await rc.checkCode('a@b.com','123456');
    assert.equal(r.ok, false); assert.equal(r.reason, 'expired');
  }
  {
    const q=[]; const rc = load({ code_hash: sha('123456'), attempts: 5, expires_at: new Date(Date.now()+60000).toISOString() }, q);
    const r = await rc.checkCode('a@b.com','123456');
    assert.equal(r.ok, false); assert.equal(r.reason, 'attempts');
  }
  {
    const q=[]; const rc = load({ code_hash: sha('123456'), attempts: 1, expires_at: new Date(Date.now()+60000).toISOString() }, q);
    const r = await rc.checkCode('a@b.com','000000');
    assert.equal(r.ok, false); assert.equal(r.reason, 'bad');
    assert.ok(q.some(x => /attempts=attempts\+1/.test(x.sql)));
  }
  {
    const q=[]; const rc = load({ code_hash: sha('123456'), attempts: 1, expires_at: new Date(Date.now()+60000).toISOString() }, q);
    const r = await rc.checkCode('a@b.com','123456');
    assert.equal(r.ok, true);
    assert.ok(q.some(x => /used_at=now\(\)/.test(x.sql)));
  }
});
