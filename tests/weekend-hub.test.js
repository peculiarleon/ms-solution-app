"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");

const WEEK = "2026-03-09";

function makeAttempt(uid, name, form, subjectId, subjectName, questions, answers) {
  return {
    id: "a-" + uid + "-" + subjectId,
    uid, name, form,
    date: WEEK, weekKey: WEEK, dayIndex: 0,
    subjectId, subjectName, status: "submitted",
    questions, answers,
    score: answers.filter((a, i) => a === questions[i].answer).length,
    total: questions.length,
    percent: 50, points: 0, seed: "seed",
    createdAt: Date.parse(WEEK + "T08:00:00+02:00") + 1000,
    submittedAt: Date.parse(WEEK + "T08:05:00+02:00") + 1000
  };
}

function loadWeekend(options = {}) {
  const root = path.resolve(__dirname, "..");
  for (const k of Object.keys(require.cache)) {
    if (k.startsWith(root)) delete require.cache[k];
  }
  const communityPath = path.join(root, "community.js");
  const mailPath = path.join(root, "mail.js");
  const pdfPath = path.join(root, "pdf.js");
  const dbPath = path.join(root, "db.js");
  const quizPath = path.join(root, "quiz.js");
  const authPath = path.join(root, "auth.js");
  const rateLimitPath = path.join(root, "rate-limit.js");
  const libHttpPath = path.join(root, "lib_http.js");
  const sitePath = path.join(root, "public/data/site.js");

  const store = new Map();
  const awards = [];
  const users = [
    { id: "s1", name: "Alice", email: "alice@example.com", form: 2, points: 0, role: "student", role_status: "", teacher: false, admin: false },
    { id: "s2", name: "Bob", email: "bob@example.com", form: 2, points: 0, role: "student", role_status: "", teacher: false, admin: false },
    { id: "s3", name: "Cara", email: "cara@example.com", form: 3, points: 0, role: "student", role_status: "", teacher: false, admin: false },
    { id: "t1", name: "Teacher", email: "teacher@example.com", form: 0, points: 0, role: "teacher", role_status: "approved", teacher: true, admin: false }
  ];
  let current = users[0];

  require.cache[mailPath] = { id: mailPath, filename: mailPath, loaded: true, exports: {
    send: async () => ({ ok: true }), status: () => ({ ok: true })
  } };
  require.cache[pdfPath] = { id: pdfPath, filename: pdfPath, loaded: true, exports: {
    plain: s => String(s || ""), create: () => Buffer.from("%PDF-test"), filename: t => String(t || "note") + ".pdf"
  } };
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
    one: async () => null, query: async () => ({ rows: [] }), configured: false
  } };
  require.cache[rateLimitPath] = { id: rateLimitPath, filename: rateLimitPath, loaded: true, exports: {
    limitPair: async () => ({ limited: false }), limitIp: async () => ({ limited: false }),
    limitUser: async () => ({ limited: false }), hit: async () => ({ limited: false }),
    clientIp: () => "127.0.0.1"
  } };
  require.cache[libHttpPath] = { id: libHttpPath, filename: libHttpPath, loaded: true, exports: {
    clientIp: () => "127.0.0.1", originOf: () => "http://localhost"
  } };
  require.cache[sitePath] = { id: sitePath, filename: sitePath, loaded: true, exports: require(sitePath) };

  const attemptList = options.noAttempts ? [] : [
    makeAttempt("s1", "Alice", 2, "math", "Mathematics", [
      { topic: "Algebra", prompt: "What is 2 + 2?", options: ["4", "5", "6", "7"], answer: 0, explanation: "Two plus two is four." },
      { topic: "Algebra", prompt: "Solve x + 1 = 3.", options: ["1", "2", "3", "4"], answer: 1, explanation: "Subtract one from both sides." }
    ], [0, 0]),
    makeAttempt("s2", "Bob", 2, "chem", "Chemistry", [
      { topic: "Atoms", prompt: "What is the chemical symbol for water?", options: ["H2O", "CO2", "O2", "NaCl"], answer: 0, explanation: "Water is H2O." },
      { topic: "Atoms", prompt: "What is the atomic number of carbon?", options: ["4", "6", "8", "12"], answer: 1, explanation: "Carbon has six protons." }
    ], [0, 1])
  ];

  const quiz = {
    weekInfo: () => ({ key: WEEK }),
    getData: async () => ({ items: attemptList }),
    handle: async () => false
  };
  if (options.weekendQuestions) quiz.weekendQuestions = options.weekendQuestions;
  require.cache[quizPath] = { id: quizPath, filename: quizPath, loaded: true, exports: quiz };

  store.set("community.json", { items: [] });

  const auth = {
    ensureLoaded: async () => {},
    who: async () => current,
    isTeacher: u => !!(u && (u.role === "teacher" || u.role === "admin" || u.teacher === true || u.admin === true)) && u.role_status !== "pending" && u.role_status !== "rejected" && u.role_status !== "suspended",
    isAdmin: u => !!(u && (u.role === "admin" || u.admin === true)),
    isStudent: u => !!(u && !auth.isAdmin(u) && !["approved","pending","rejected","suspended"].includes(String(u && u.role_status || ""))),
    getUsers: async () => users,
    getUserById: async id => users.find(u => u.id === id) || null,
    award: async (id, n) => {
      awards.push({ id, n });
      const u = users.find(x => x.id === id);
      if (u) u.points = (u.points || 0) + n;
      return u ? u.points : n;
    },
    read: async (name, fallback) => {
      if (!store.has(name)) return JSON.parse(JSON.stringify(fallback));
      return JSON.parse(JSON.stringify(store.get(name)));
    },
    store: async (name, value) => { store.set(name, JSON.parse(JSON.stringify(value))); },
    setForm: async () => {}
  };
  require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: auth };

  const community = require(communityPath);
  return {
    community, store, awards, users, attempts: attemptList, awardsLog: awards,
    setMe: id => { current = users.find(u => u.id === id); },
    getMe: () => current
  };
}

function makeRes() {
  return {
    status: 0, headers: {}, body: "",
    writeHead(s, h) { this.status = s; this.headers = h || {}; },
    end(b) { this.body = b || ""; }
  };
}

function request(method, body, url) {
  const token = crypto.randomBytes(16).toString("hex");
  const headers = {};
  if (method === "POST") {
    headers["content-type"] = "application/json";
    headers.host = "localhost";
    headers.origin = "http://localhost";
    headers.cookie = "fs_csrf=" + token;
    headers["x-csrf-token"] = token;
  }
  return { method, url: url || "/api/community?view=weekend", headers, body, socket: { encrypted: false, remoteAddress: "1.1.1.1" } };
}

async function call(env, method, body, url) {
  const res = makeRes();
  const req = request(method, body, url);
  const handled = await env.community.handle(req, res, url || "/api/community?view=weekend");
  assert.equal(handled, true);
  let parsed = null;
  try { parsed = JSON.parse(res.body); } catch {}
  return { res, json: parsed };
}

test("weekend GET returns guilds, classmates, subjects, comeback progress and no answer keys", async () => {
  const env = loadWeekend();
  const { res, json } = await call(env, "GET");
  assert.equal(res.status, 200);
  assert.equal(json.weekKey, WEEK);
  assert.equal(json.studentOnly, false);
  assert.equal(json.guilds.length, 3);
  assert.equal(json.guilds[0].subject, "Biology");
  assert.ok(json.subjects.some(s => s.id === "math"));
  assert.deepEqual(json.classmates.map(c => c.id), ["s2"]);
  assert.equal(json.classmates[0].active, true);
  assert.equal(json.comeback.total, 1);
  assert.equal(json.comeback.reviewed, 0);
  assert.equal(json.comeback.eligible, false);
  assert.equal(json.quest.target, 3);
  assert.equal(json.activeDuel, null);
});

test("weekend room join/leave and ask post into the study room subject", async () => {
  const realNow = Date.now;
  Date.now = () => Date.parse(WEEK + "T08:00:00+02:00");
  try {
    const env = loadWeekend();
    let out = await call(env, "POST", { action: "room", roomId: "science", join: true });
    assert.equal(out.res.status, 200);
    assert.equal(out.json.joined, true);
    let pay = await call(env, "GET");
    assert.equal(pay.json.guilds.find(g => g.id === "science").joined, true);
    assert.equal(pay.json.guilds.find(g => g.id === "science").members, 1);

    out = await call(env, "POST", { action: "ask", roomId: "science", body: "Can someone explain photosynthesis?" });
    assert.equal(out.res.status, 200);
    assert.equal(out.json.item.type, "question");
    assert.equal(out.json.item.subject, "Biology");
    assert.equal(out.json.item.authorId, "s1");
    pay = await call(env, "GET");
    assert.equal(pay.json.guilds.find(g => g.id === "science").posts, 1);

    out = await call(env, "POST", { action: "room", roomId: "science", join: false });
    assert.equal(out.res.status, 200);
    assert.equal(out.json.joined, false);
    pay = await call(env, "GET");
    assert.equal(pay.json.guilds.find(g => g.id === "science").joined, false);
  } finally {
    Date.now = realNow;
  }
});

test("weekend quick match creates a duel, hides answers, then both students finish and receive scoring", async () => {
  const env = loadWeekend();
  let out = await call(env, "POST", { action: "quick" });
  assert.equal(out.res.status, 200);
  assert.equal(out.json.ok, true);
  assert.equal(out.json.opponent.id, "s2");
  assert.ok(out.json.duelId);

  let pay = await call(env, "GET");
  const duel = pay.json.activeDuel;
  assert.ok(duel);
  assert.ok(duel.questions.length >= 2);
  for (const q of duel.questions) {
    assert.equal(Object.prototype.hasOwnProperty.call(q, "answer"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(q, "explanation"), false);
  }
  const answers = duel.questions.map(() => 0);
  out = await call(env, "POST", { action: "duelSubmit", duelId: duel.id, answers });
  assert.equal(out.res.status, 200);
  assert.equal(out.json.duel.waiting, true);
  assert.equal(out.json.quest.completed, 1);
  assert.ok(env.awards.some(a => a.id === "s1" && a.n === 5));
  assert.equal((await call(env, "GET")).json.leaderboard.me.points, 5);

  env.setMe("s2");
  pay = await call(env, "GET");
  const duel2 = pay.json.activeDuel;
  assert.equal(duel2.id, duel.id);
  assert.equal(duel2.questions.length, duel.questions.length);
  out = await call(env, "POST", { action: "duelSubmit", duelId: duel.id, answers: duel2.questions.map(() => 1) });
  assert.equal(out.res.status, 200);
  assert.ok(out.json.duel.result);
  assert.equal(out.json.duel.result.total, duel.questions.length);
  assert.equal(out.json.duel.waiting, false);

  env.setMe("s1");
  pay = await call(env, "GET");
  assert.equal(pay.json.activeDuel.result.outcome === "win" || pay.json.activeDuel.result.outcome === "draw" || pay.json.activeDuel.result.outcome === "loss", true);
  assert.equal(pay.json.leaderboard.items.length, 2);
  assert.equal(pay.json.leaderboard.items[0].role, "Top Peer Helper");
  assert.ok(env.awards.some(a => a.id === "s2" && a.n === 5));
});

test("weekend comeback quest requires reviewing every missed question before awarding 50 points once", async () => {
  const env = loadWeekend();
  let pay = await call(env, "GET");
  const item = pay.json.comeback.items[0];
  assert.equal(pay.json.comeback.eligible, false);

  let out = await call(env, "POST", { action: "claim" });
  assert.equal(out.res.status, 400);

  out = await call(env, "POST", { action: "review", questionId: item.id });
  assert.equal(out.res.status, 200);
  assert.equal(out.json.comeback.reviewed, 1);
  assert.equal(out.json.comeback.total, 1);
  assert.equal(out.json.comeback.items.length, 0);
  assert.equal(out.json.comeback.eligible, true);
  assert.equal(out.json.comeback.wheelPct, 100);
  assert.ok(JSON.stringify(env.store.get("weekend.json")).includes(item.id));
  const afterReview = (await call(env, "GET")).json.comeback;
  assert.equal(afterReview.items.length, 0);
  assert.equal(afterReview.reviewed, 1);
  assert.equal(afterReview.total, 1);

  out = await call(env, "POST", { action: "claim" });
  assert.equal(out.res.status, 200);
  assert.equal(out.json.bonusPoints, 50);
  assert.ok(env.awards.some(a => a.id === "s1" && a.n === 50));
  assert.equal((await call(env, "GET")).json.comeback.claimed, true);

  out = await call(env, "POST", { action: "claim" });
  assert.equal(out.res.status, 409);
});

test("weekend quick match uses AI questions when the student has no quiz attempts", async () => {
  let called = 0;
  const env = loadWeekend({
    noAttempts: true,
    weekendQuestions: async (subjectId, form, count) => {
      called++;
      assert.ok(subjectId);
      assert.equal(form, 2);
      assert.equal(count, 5);
      return {
        subject: { id: subjectId, name: "Mathematics" },
        questions: [
          { topic: "Algebra", prompt: "If 3x = 12, what is x?", options: ["2", "3", "4", "6"], answer: 2, explanation: "Divide both sides by 3." },
          { topic: "Algebra", prompt: "What is 5 squared?", options: ["10", "20", "25", "30"], answer: 2, explanation: "5 × 5 = 25." }
        ]
      };
    }
  });
  const out = await call(env, "POST", { action: "quick" });
  assert.equal(out.res.status, 200);
  assert.equal(out.json.ok, true);
  assert.equal(called, 1);
  assert.ok(out.json.duelId);
  const pay = await call(env, "GET");
  assert.equal(pay.json.activeDuel.questions.length, 2);
  assert.equal(pay.json.activeDuel.questions[0].prompt, "If 3x = 12, what is x?");
  for (const q of pay.json.activeDuel.questions) {
    assert.equal(Object.prototype.hasOwnProperty.call(q, "answer"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(q, "explanation"), false);
  }
});

test("weekend challenge rejects invalid classmate and requires a valid subject", async () => {
  const env = loadWeekend();
  let out = await call(env, "POST", { action: "challenge", opponentId: "s3", subjectId: "math" });
  assert.equal(out.res.status, 404);
  out = await call(env, "POST", { action: "challenge", opponentId: "s2", subjectId: "history" });
  assert.equal(out.res.status, 400);
  out = await call(env, "POST", { action: "challenge", opponentId: "s2", subjectId: "math" });
  assert.equal(out.res.status, 200);
  assert.equal(out.json.ok, true);
});

test("weekend challenge waits for the opponent to accept before the duel opens", async () => {
  const env = loadWeekend();
  let out = await call(env, "POST", { action: "challenge", opponentId: "s2", subjectId: "math" });
  assert.equal(out.res.status, 200);
  assert.equal(out.json.pending, true);
  const duelId = out.json.duelId;

  let pay = await call(env, "GET");
  assert.equal(pay.json.activeDuel.pending, true);
  assert.equal(pay.json.activeDuel.waiting, true);
  assert.equal(pay.json.activeDuel.questions.length, 0);
  out = await call(env, "POST", { action: "duelSubmit", duelId, answers: [0, 0] });
  assert.equal(out.res.status, 409);

  let poll = await call(env, "GET", null, "/api/community?view=weekend&action=incoming");
  assert.equal(poll.json.incoming.length, 0);

  env.setMe("s2");
  poll = await call(env, "GET", null, "/api/community?view=weekend&action=incoming");
  assert.equal(poll.json.incoming.length, 1);
  assert.equal(poll.json.incoming[0].challenger.id, "s1");
  pay = await call(env, "GET");
  assert.equal(pay.json.activeDuel, null);

  out = await call(env, "POST", { action: "duelAccept", duelId });
  assert.equal(out.res.status, 200);
  assert.equal(out.json.accepted, true);
  pay = await call(env, "GET");
  assert.equal(pay.json.activeDuel.id, duelId);
  assert.equal(pay.json.activeDuel.pending, false);
  assert.ok(pay.json.activeDuel.questions.length >= 2);
  for (const q of pay.json.activeDuel.questions) {
    assert.equal(Object.prototype.hasOwnProperty.call(q, "answer"), false);
  }

  env.setMe("s1");
  poll = await call(env, "GET", null, "/api/community?view=weekend&action=incoming");
  assert.equal(poll.json.accepted.length, 1);
  assert.equal(poll.json.accepted[0].opponent.id, "s2");
  pay = await call(env, "GET");
  assert.equal(pay.json.activeDuel.id, duelId);
  assert.ok(pay.json.activeDuel.questions.length >= 2);
});

test("weekend hub mobile UI exposes clickable section tabs that open one panel at a time", () => {
  const app = fs.readFileSync(path.resolve(__dirname, "../public/js/app.js"), "utf8");
  const css = fs.readFileSync(path.resolve(__dirname, "../public/css/style.css"), "utf8");
  assert.ok(app.includes('class="wktabs"'));
  assert.ok(app.includes("Peer Guilds & Study Rooms"));
  assert.ok(app.includes("data-wktab="));
  assert.ok(app.includes("data-wkpanel="));
  assert.ok(app.includes("weekendPanel = id;"));
  assert.ok(css.includes(".wktabs{display:none}"));
  assert.ok(css.includes(".wkpanel{display:none}"));
  assert.ok(css.includes(".wkpanel.on{display:block}"));
});
