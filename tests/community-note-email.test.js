const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const crypto = require("node:crypto");

function loadCommunity({ me, users }) {
  const root = path.resolve(__dirname, "..");
  const communityPath = path.join(root, "community.js");
  const mailPath = path.join(root, "mail.js");
  const authPath = path.join(root, "auth.js");
  const pdfPath = path.join(root, "pdf.js");
  const dbPath = path.join(root, "db.js");
  const quizPath = path.join(root, "quiz.js");
  const sitePath = path.join(root, "public/data/site.js");
  const rateLimitPath = path.join(root, "rate-limit.js");
  const libHttpPath = path.join(root, "lib_http.js");

  for (const k of Object.keys(require.cache)) {
    if (k.startsWith(root)) delete require.cache[k];
  }

  const sent = [];
  const store = new Map();
  const awards = [];

  require.cache[mailPath] = { id: mailPath, filename: mailPath, loaded: true, exports: {
    send: async (msg) => { sent.push(msg); return { ok: true }; },
    status: () => ({ ok: true })
  } };
  require.cache[pdfPath] = { id: pdfPath, filename: pdfPath, loaded: true, exports: {
    plain: (s) => String(s || ""),
    create: () => Buffer.from("%PDF-test"),
    filename: (t) => String(t || "note") + ".pdf"
  } };
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
    one: async () => null,
    query: async () => ({ rows: [] }),
    configured: false
  } };
  require.cache[quizPath] = { id: quizPath, filename: quizPath, loaded: true, exports: {
    handle: async () => false
  } };
  require.cache[rateLimitPath] = { id: rateLimitPath, filename: rateLimitPath, loaded: true, exports: {
    limitPair: async () => ({ limited: false }),
    limitIp: async () => ({ limited: false }),
    limitUser: async () => ({ limited: false }),
    hit: async () => ({ limited: false }),
    clientIp: () => "127.0.0.1"
  } };
  require.cache[libHttpPath] = { id: libHttpPath, filename: libHttpPath, loaded: true, exports: {
    clientIp: () => "127.0.0.1",
    originOf: () => "http://localhost"
  } };
  if (!require.cache[sitePath]) { try { require(sitePath); } catch {} }

  const auth = {
    who: async () => me,
    isTeacher: (u) => !!(u && (u.role === "teacher" || u.role === "admin" || u.teacher === true || u.admin === true) && u.role_status !== "pending" && u.role_status !== "rejected" && u.role_status !== "suspended"),
    isAdmin: (u) => !!(u && (u.role === "admin" || u.admin === true)),
    isStudent: (u) => !!(u && !auth.isAdmin(u) && !["approved","pending","rejected","suspended"].includes(String(u && u.role_status || ""))),
    ensureLoaded: async () => {},
    getUsers: async () => users,
    getUserById: async (id) => users.find(u => u.id === id) || null,
    award: async (id, n) => { awards.push({ id, n }); return 7; },
    read: async (name, fallback) => store.get(name) || JSON.parse(JSON.stringify(fallback)),
    store: async (name, value) => { store.set(name, JSON.parse(JSON.stringify(value))); },
    setForm: async () => {},
  };
  require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: auth };

  const community = require(communityPath);
  return { community, sent, store, awards };
}

function req(body) {
  const token = crypto.randomBytes(16).toString("hex");
  return {
    method: "POST",
    url: "/api/community",
    headers: {
      "content-type": "application/json",
      host: "localhost",
      origin: "http://localhost",
      cookie: "fs_csrf=" + token,
      "x-csrf-token": token,
    },
    body,
    socket: { encrypted: false },
  };
}
function resCapture() {
  return {
    status: 0, headers: {}, body: "",
    writeHead(s, h) { this.status = s; this.headers = h || {}; },
    end(b) { this.body = b || ""; }
  };
}

test("student note with emailAll/emailRecipients posts note but sends zero emails", async () => {
  const student = { id: "s1", name: "Stu", form: 2, role: "student", role_status: "", teacher: false, email: "stu@example.com" };
  const users = [student, { id: "s2", name: "Other", form: 2, role: "student", role_status: "", teacher: false, email: "other@example.com" }];
  const { community, sent, store } = loadCommunity({ me: student, users });
  const r = resCapture();
  await community.handle(req({ action: "create", type: "note", subject: "Biology", title: "Cells", body: "My note", emailAll: true, emailRecipients: "x@example.com" }), r, "/api/community");
  assert.equal(r.status, 200);
  const j = JSON.parse(r.body);
  assert.equal(j.emailed, 0);
  assert.equal(sent.length, 0);
  const saved = store.get("community.json");
  assert.equal(saved.items.length, 1);
  assert.equal(saved.items[0].title, "Cells");
  assert.equal(saved.items[0].emailed, 0);
});

test("pending teacher is treated as non-approved for note emailing/posting", async () => {
  const pending = { id: "t0", name: "Pending", form: 0, role: "teacher", role_status: "pending", teacher: false, email: "pending@example.com" };
  const users = [pending, { id: "s2", name: "Other", form: 2, role: "student", role_status: "", email: "other@example.com" }];
  const { community, sent, store } = loadCommunity({ me: pending, users });
  const r = resCapture();
  await community.handle(req({ action: "create", type: "note", subject: "Biology", title: "Cells", body: "My note", emailAll: true, emailRecipients: "other@example.com" }), r, "/api/community");
  // Pending/rejected/suspended teachers are non-students in this role model and cannot post in student community.
  assert.equal(r.status, 403);
  assert.equal(sent.length, 0);
  const saved = store.get("community.json");
  assert.equal((saved && saved.items) || undefined, undefined);
});

test("approved teacher/admin can email note within caps", async () => {
  const teacher = { id: "t1", name: "Teacher", form: 0, role: "teacher", role_status: "approved", teacher: true, email: "teacher@example.com" };
  const users = [teacher, { id: "s1", name: "A", form: 2, role: "student", role_status: "", email: "a@example.com" }, { id: "s2", name: "B", form: 2, role: "student", role_status: "", email: "b@example.com" }];
  const { community, sent } = loadCommunity({ me: teacher, users });
  const r = resCapture();
  await community.handle(req({ action: "create", type: "note", subject: "Math", title: "Algebra", body: "Note", emailRecipients: "a@example.com,b@example.com" }), r, "/api/community");
  assert.equal(r.status, 200);
  const j = JSON.parse(r.body);
  assert.equal(j.emailed, 2);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, ["a@example.com", "b@example.com"]);
});

test("teacher/admin email caps enforced: max 50 recipients and 5 emailed notes/day", async () => {
  const teacher = { id: "t2", name: "Teacher", form: 0, role: "admin", role_status: "", admin: true, teacher: true, email: "teacher2@example.com" };
  const users = [teacher];
  for (let i = 0; i < 60; i++) users.push({ id: "s"+i, name: "S"+i, form: 1, role: "student", role_status: "", email: `s${i}@example.com` });
  const { community, sent } = loadCommunity({ me: teacher, users });

  let r = resCapture();
  await community.handle(req({ action: "create", type: "note", subject: "Math", title: "Big", body: "Body", emailAll: true }), r, "/api/community");
  assert.equal(r.status, 200);
  let j = JSON.parse(r.body);
  assert.equal(j.emailed, 50);
  assert.equal(sent[0].to.length, 50);

  for (let n = 2; n <= 5; n++) {
    r = resCapture();
    await community.handle(req({ action: "create", type: "note", subject: "Math", title: "N"+n, body: "Body", emailRecipients: "s0@example.com" }), r, "/api/community");
    j = JSON.parse(r.body);
    assert.equal(r.status, 200);
    assert.equal(j.emailed, 1);
  }
  assert.equal(sent.length, 5);
  r = resCapture();
  await community.handle(req({ action: "create", type: "note", subject: "Math", title: "N6", body: "Body", emailRecipients: "s0@example.com" }), r, "/api/community");
  j = JSON.parse(r.body);
  assert.equal(r.status, 200);
  assert.equal(j.emailed, 0);
  assert.equal(sent.length, 5);
  assert.match(j.emailError || "", /limit reached/i);
});
