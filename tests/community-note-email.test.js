const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

function loadCommunity({ me, users }) {
  const root = path.resolve(__dirname, "..");
  const communityPath = path.join(root, "community.js");
  const mailPath = path.join(root, "mail.js");
  const authPath = path.join(root, "auth.js");
  const pdfPath = path.join(root, "pdf.js");
  const dbPath = path.join(root, "db.js");
  const quizPath = path.join(root, "quiz.js");
  const sitePath = path.join(root, "public/data/site.js");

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
    query: async () => ({ rows: [] })
  } };
  require.cache[quizPath] = { id: quizPath, filename: quizPath, loaded: true, exports: {
    handle: async () => false
  } };
  if (!require.cache[sitePath]) { try { require(sitePath); } catch {} }

  const auth = {
    who: async () => me,
    isTeacher: (u) => !!(u && u.teacher),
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
  return { method: "POST", url: "/api/community", headers: { "content-type": "application/json" }, body };
}
function resCapture() {
  return {
    status: 0, headers: {}, body: "",
    writeHead(s, h) { this.status = s; this.headers = h || {}; },
    end(b) { this.body = b || ""; }
  };
}

test("student note with emailAll/emailRecipients posts note but sends zero emails", async () => {
  const student = { id: "s1", name: "Stu", form: 2, teacher: false, email: "stu@example.com" };
  const users = [student, { id: "s2", name: "Other", form: 2, teacher: false, email: "other@example.com" }];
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

test("teacher/admin can email note within caps", async () => {
  const teacher = { id: "t1", name: "Teacher", form: 0, teacher: true, email: "teacher@example.com" };
  const users = [teacher, { id: "s1", name: "A", form: 2, teacher: false, email: "a@example.com" }, { id: "s2", name: "B", form: 2, teacher: false, email: "b@example.com" }];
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
  const teacher = { id: "t2", name: "Teacher", form: 0, teacher: true, email: "teacher2@example.com" };
  const users = [teacher];
  for (let i = 0; i < 60; i++) users.push({ id: "s"+i, name: "S"+i, form: 1, teacher: false, email: `s${i}@example.com` });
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
