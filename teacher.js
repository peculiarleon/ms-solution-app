/* Teacher review endpoints for draft lessons. Teacher identity is determined by
   auth.isTeacher() (email match against TEACHER_EMAIL env/default) - never expose secrets. */
"use strict";
const db = require("./db.js");
const auth = require("./auth.js");
const { limitPair } = require("./rate-limit.js");
const { validateLesson, sanitizeLesson, setDraftFlag } = require("./lesson-shape.js");

function json(res, status, body, extra) {
  const h = Object.assign({ "Content-Type": "application/json", "Cache-Control": "no-store" }, extra || {});
  res.writeHead(status, h); res.end(JSON.stringify(body));
}
async function readBody(req, limit) {
  let b = ""; for await (const c of req) { b += c; if (b.length > limit) throw Object.assign(new Error("too large"), { status: 413 }); }
  return b;
}
async function readJson(req, limit) {
  const raw = await readBody(req, limit);
  if (!raw || !String(raw).trim()) return {};
  try { return JSON.parse(raw); } catch { const e = new Error("Bad request"); e.status = 400; throw e; }
}
function safeStr(v, max) { return String(v == null ? "" : v).trim().slice(0, max); }
function isInt(n) { return Number.isInteger(n) && Number.isFinite(n); }

function normLessonInput(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const ex = raw.ex && typeof raw.ex === "object" && !Array.isArray(raw.ex) ? raw.ex : {};
  return {
    intro: String(raw.intro == null ? "" : raw.intro),
    points: Array.isArray(raw.points) ? raw.points.map(x => String(x == null ? "" : x)) : [],
    ex: {
      q: String(ex.q == null ? "" : ex.q),
      steps: Array.isArray(ex.steps) ? ex.steps.map(x => String(x == null ? "" : x)) : [],
      a: String(ex.a == null ? "" : ex.a)
    },
    mistakes: Array.isArray(raw.mistakes) ? raw.mistakes.map(x => String(x == null ? "" : x)) : [],
    practice: Array.isArray(raw.practice) ? raw.practice.map(p => {
      const o = (p && typeof p === "object" && !Array.isArray(p)) ? p : {};
      return { q: String(o.q == null ? "" : o.q), a: String(o.a == null ? "" : o.a) };
    }) : [],
    kw: String(raw.kw == null ? "" : raw.kw)
  };
}

async function requireTeacher(req, res) {
  const me = await auth.who(req).catch(() => null);
  if (!me) { json(res, 401, { error: "Login required" }); return null; }
  if (!auth.isTeacher(me)) { json(res, 403, { error: "Teacher access required" }); return null; }
  return me;
}
async function guard(req, res, me, action) {
  const lim = await limitPair(req, me && me.id, "teacher:" + action, 60, 60000, 120, 60000);
  if (lim.limited) { json(res, 429, { error: "Too many requests, please wait a minute" }); return false; }
  return true;
}
function canReviewSubject(me, subjectId) {
  if (typeof auth.isAdmin === "function" && auth.isAdmin(me)) return true;
  if (typeof auth.teacherSubjects === "function") {
    const subjects = auth.teacherSubjects(me) || [];
    return subjects.includes("*") || subjects.includes(String(subjectId || ""));
  }
  return typeof auth.isTeacher === "function" ? auth.isTeacher(me) : !!(me && me.teacher);
}

function topicRowShape(t, sub) {
  return { id: t.id, subjectId: sub.id, subjectName: sub.name, form: t.f, code: t.c, title: t.t, hidden: !!t.hidden, suspect: !!t.suspect, verified: !!t.verified };
}
function loadTopicsData() {
  const fs = require("fs");
  const path = require("path");
  const vm = require("vm");
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "public/data/topics.js"), "utf8"), box);
  return box.window.MS_DATA;
}
function listTopics(subjectId, form) {
  const data = loadTopicsData();
  const out = [];
  for (const sub of (data.subjects || [])) {
    if (subjectId && sub.id !== subjectId) continue;
    for (const t of (sub.topics || [])) {
      if (form && Number(t.f) !== Number(form)) continue;
      out.push(topicRowShape(t, sub));
    }
  }
  return out;
}
function findTopic(topicId) {
  const data = loadTopicsData();
  for (const sub of (data.subjects || [])) {
    for (const t of (sub.topics || [])) {
      if (t.id === topicId) return topicRowShape(t, sub);
    }
  }
  return null;
}
const _internal = { listTopics, findTopic };

async function lessonMapForTopics(topicIds) {
  if (!topicIds.length) return new Map();
  const rows = (await db.query(
    `SELECT DISTINCT ON (topic_id) id, topic_id, subject_id, form, content, status, version, generated_at, reviewed_by, reviewed_at, review_note
     FROM lessons WHERE topic_id = ANY($1::text[]) ORDER BY topic_id, version DESC`, [topicIds]
  )).rows || [];
  const m = new Map();
  for (const r of rows) m.set(r.topic_id, r);
  return m;
}

async function handleDashboard(req, res, me, url) {
  if (!(await guard(req, res, me, "dashboard"))) return;
  const subjectId = safeStr(url.searchParams.get("subject") || "", 40);
  const form = safeStr(url.searchParams.get("form") || "", 10);
  const statusFilter = safeStr(url.searchParams.get("status") || "", 20);
  const q = safeStr(url.searchParams.get("q") || "", 120).toLowerCase();
  if (subjectId && !canReviewSubject(me, subjectId)) { json(res, 403, { error: "This subject is not in your review list" }); return; }
  const topics = _internal.listTopics(subjectId, form).filter(t => canReviewSubject(me, t.subjectId));
  const map = await lessonMapForTopics(topics.map(t => t.id));
  const counts = { approved: 0, draft: 0, rejected: 0, missing: 0, hidden: 0, suspect: 0, total: 0 };
  let items = topics.map(t => {
    const row = map.get(t.id);
    const status = row ? row.status : "missing";
    if (t.hidden) counts.hidden++; else if (t.suspect && !t.verified) counts.suspect++;
    if (status === "approved") counts.approved++;
    else if (status === "draft") counts.draft++;
    else if (status === "rejected") counts.rejected++;
    else counts.missing++;
    counts.total++;
    return {
      id: t.id, subjectId: t.subjectId, subjectName: t.subjectName, form: t.form, code: t.code, title: t.title,
      hidden: t.hidden, suspect: t.suspect, verified: t.verified,
      excluded: !!(t.hidden || (t.suspect && !t.verified)),
      status,
      version: row ? row.version : null,
      reviewedAt: row ? row.reviewed_at : null,
      reviewedBy: row ? row.reviewed_by : null
    };
  });
  if (statusFilter) items = items.filter(it => it.status === statusFilter);
  if (q) items = items.filter(it => (it.title || "").toLowerCase().includes(q) || (it.code || "").toLowerCase().includes(q) || (it.id || "").toLowerCase().includes(q));
  return json(res, 200, { items, counts });
}

async function handleGetLesson(req, res, me, url) {
  if (!(await guard(req, res, me, "lesson"))) return;
  const topicId = safeStr(url.searchParams.get("id") || "", 120);
  if (!topicId) return json(res, 400, { error: "Missing topic id" });
  const topic = _internal.findTopic(topicId);
  if (!topic) return json(res, 404, { error: "Topic not found" });
  if (!canReviewSubject(me, topic.subjectId)) return json(res, 403, { error: "This subject is not in your review list" });
  const row = await db.one(
    `SELECT id, topic_id, subject_id, form, content, status, version, generated_at, reviewed_by, reviewed_at, review_note
     FROM lessons WHERE topic_id=$1 ORDER BY version DESC LIMIT 1`, [topicId]
  );
  const revisions = row ? (await db.query(
    `SELECT version, edited_at, edited_by, note FROM lesson_revisions WHERE lesson_id=$1 ORDER BY edited_at DESC LIMIT 20`, [row.id]
  )).rows : [];
  return json(res, 200, { topic, lesson: row || null, revisions });
}

function ensureVersionMatch(row, expectedVersion) {
  if (expectedVersion == null || expectedVersion === "") return { ok: true };
  const v = Number(expectedVersion);
  if (!isInt(v) || v < 1) return { ok: false, status: 400, error: "expectedVersion must be a positive integer" };
  if (!row) return { ok: false, status: 409, error: "Lesson version conflict. Refresh and try again." };
  if (Number(row.version) !== v) return { ok: false, status: 409, error: "Lesson version conflict. Refresh and try again." };
  return { ok: true };
}

async function handleSave(req, res, me) {
  if (!(await guard(req, res, me, "save"))) return;
  const body = await readJson(req, 120000);
  const topicId = safeStr(body.topicId, 120);
  const topic = _internal.findTopic(topicId);
  if (!topic) return json(res, 404, { error: "Topic not found" });
  if (!canReviewSubject(me, topic.subjectId)) return json(res, 403, { error: "This subject is not in your review list" });
  const raw = normLessonInput(body.content);
  if (!raw) return json(res, 400, { error: "Invalid lesson content" });
  const clean = sanitizeLesson(raw);
  const err = validateLesson(clean);
  if (err) return json(res, 400, { error: "Invalid lesson", detail: err });
  const note = safeStr(body.note, 500) || null;
  const out = await db.transaction(async (tx) => {
    const row = await tx.one(`SELECT * FROM lessons WHERE topic_id=$1 ORDER BY version DESC LIMIT 1 FOR UPDATE`, [topicId]);
    const ver = ensureVersionMatch(row, body.expectedVersion);
    if (!ver.ok) return ver;
    if (!row) {
      const ins = await tx.one(
        `INSERT INTO lessons (topic_id, subject_id, form, content, status, version, generated_at, reviewed_by, reviewed_at, review_note)
         VALUES ($1,$2,$3,$4::jsonb,'draft',1,now(),$5,now(),$6)
         RETURNING id, topic_id, subject_id, form, content, status, version, generated_at, reviewed_by, reviewed_at, review_note`,
        [topicId, topic.subjectId, topic.form, JSON.stringify(clean), me.id, note]
      );
      await tx.query(`INSERT INTO lesson_revisions (lesson_id, topic_id, version, content, edited_by, edited_at, note) VALUES ($1,$2,$3,$4::jsonb,$5,now(),$6)`,
        [ins.id, topicId, ins.version, JSON.stringify(clean), me.id, note || "save draft"]);
      return { ok: true, row: ins };
    }
    await tx.query(`INSERT INTO lesson_revisions (lesson_id, topic_id, version, content, edited_by, edited_at, note) VALUES ($1,$2,$3,$4::jsonb,$5,now(),$6)`,
      [row.id, topicId, row.version, JSON.stringify(clean), me.id, note || "save draft"]);
    const upd = await tx.one(
      `UPDATE lessons SET content=$2::jsonb, status='draft', reviewed_by=$3, reviewed_at=now(), review_note=$4 WHERE id=$1
       RETURNING id, topic_id, subject_id, form, content, status, version, generated_at, reviewed_by, reviewed_at, review_note`,
      [row.id, JSON.stringify(clean), me.id, note]
    );
    return { ok: true, row: upd };
  });
  if (!out.ok) return json(res, out.status, { error: out.error });
  return json(res, 200, { ok: true, lesson: out.row });
}

async function handleApprove(req, res, me) {
  if (!(await guard(req, res, me, "approve"))) return;
  const body = await readJson(req, 120000);
  const topicId = safeStr(body.topicId, 120);
  const topic = _internal.findTopic(topicId);
  if (!topic) return json(res, 404, { error: "Topic not found" });
  if (!canReviewSubject(me, topic.subjectId)) return json(res, 403, { error: "This subject is not in your review list" });
  let content = body.content == null ? null : normLessonInput(body.content);
  const note = safeStr(body.note, 500) || null;
  const out = await db.transaction(async (tx) => {
    const row = await tx.one(`SELECT * FROM lessons WHERE topic_id=$1 ORDER BY version DESC LIMIT 1 FOR UPDATE`, [topicId]);
    const ver = ensureVersionMatch(row, body.expectedVersion);
    if (!ver.ok) return ver;
    if (!row && !content) return { ok: false, status: 400, error: "No lesson content to approve" };
    const clean = sanitizeLesson(content || row.content, false);
    const err = validateLesson(clean);
    if (err) return { ok: false, status: 400, error: "Invalid lesson", detail: err };
    if (!row) {
      const ins = await tx.one(
        `INSERT INTO lessons (topic_id, subject_id, form, content, status, version, generated_at, reviewed_by, reviewed_at, review_note)
         VALUES ($1,$2,$3,$4::jsonb,'approved',1,now(),$5,now(),$6)
         RETURNING id, topic_id, subject_id, form, content, status, version, generated_at, reviewed_by, reviewed_at, review_note`,
        [topicId, topic.subjectId, topic.form, JSON.stringify(clean), me.id, note || "approved"]
      );
      await tx.query(`INSERT INTO lesson_revisions (lesson_id, topic_id, version, content, edited_by, edited_at, note) VALUES ($1,$2,$3,$4::jsonb,$5,now(),$6)`,
        [ins.id, topicId, ins.version, JSON.stringify(clean), me.id, note || "approved"]);
      return { ok: true, row: ins };
    }
    await tx.query(`INSERT INTO lesson_revisions (lesson_id, topic_id, version, content, edited_by, edited_at, note) VALUES ($1,$2,$3,$4::jsonb,$5,now(),$6)`,
      [row.id, topicId, row.version, JSON.stringify(clean), me.id, note || "approved"]);
    const upd = await tx.one(
      `UPDATE lessons SET content=$2::jsonb, status='approved', reviewed_by=$3, reviewed_at=now(), review_note=$4 WHERE id=$1
       RETURNING id, topic_id, subject_id, form, content, status, version, generated_at, reviewed_by, reviewed_at, review_note`,
      [row.id, JSON.stringify(clean), me.id, note]
    );
    return { ok: true, row: upd };
  });
  if (!out.ok) return json(res, out.status, { error: out.error, detail: out.detail });
  return json(res, 200, { ok: true, lesson: out.row });
}

async function handleReject(req, res, me) {
  if (!(await guard(req, res, me, "reject"))) return;
  const body = await readJson(req, 20000);
  const topicId = safeStr(body.topicId, 120);
  const note = safeStr(body.note, 500);
  if (!note) return json(res, 400, { error: "A review note is required to reject a lesson" });
  const topic = _internal.findTopic(topicId);
  if (topic && !canReviewSubject(me, topic.subjectId)) return json(res, 403, { error: "This subject is not in your review list" });
  const out = await db.transaction(async (tx) => {
    const row = await tx.one(`SELECT * FROM lessons WHERE topic_id=$1 ORDER BY version DESC LIMIT 1 FOR UPDATE`, [topicId]);
    const ver = ensureVersionMatch(row, body.expectedVersion);
    if (!ver.ok) return ver;
    if (!row) return { ok: false, status: 404, error: "Lesson not found" };
    const clean = setDraftFlag(row.content || {}, false);
    await tx.query(`INSERT INTO lesson_revisions (lesson_id, topic_id, version, content, edited_by, edited_at, note) VALUES ($1,$2,$3,$4::jsonb,$5,now(),$6)`,
      [row.id, topicId, row.version, JSON.stringify(clean), me.id, "rejected: " + note]);
    const upd = await tx.one(
      `UPDATE lessons SET content=$2::jsonb, status='rejected', reviewed_by=$3, reviewed_at=now(), review_note=$4 WHERE id=$1
       RETURNING id, topic_id, subject_id, form, content, status, version, generated_at, reviewed_by, reviewed_at, review_note`,
      [row.id, JSON.stringify(clean), me.id, note]
    );
    return { ok: true, row: upd };
  });
  if (!out.ok) return json(res, out.status, { error: out.error });
  return json(res, 200, { ok: true, lesson: out.row });
}

async function handleRevert(req, res, me) {
  if (!(await guard(req, res, me, "revert"))) return;
  const body = await readJson(req, 20000);
  const topicId = safeStr(body.topicId, 120);
  const note = safeStr(body.note, 500) || "reverted to draft";
  const topic = _internal.findTopic(topicId);
  if (topic && !canReviewSubject(me, topic.subjectId)) return json(res, 403, { error: "This subject is not in your review list" });
  const out = await db.transaction(async (tx) => {
    const row = await tx.one(`SELECT * FROM lessons WHERE topic_id=$1 ORDER BY version DESC LIMIT 1 FOR UPDATE`, [topicId]);
    const ver = ensureVersionMatch(row, body.expectedVersion);
    if (!ver.ok) return ver;
    if (!row) return { ok: false, status: 404, error: "Lesson not found" };
    const clean = setDraftFlag(row.content || {}, true);
    await tx.query(`INSERT INTO lesson_revisions (lesson_id, topic_id, version, content, edited_by, edited_at, note) VALUES ($1,$2,$3,$4::jsonb,$5,now(),$6)`,
      [row.id, topicId, row.version, JSON.stringify(clean), me.id, note]);
    const upd = await tx.one(
      `UPDATE lessons SET content=$2::jsonb, status='draft', reviewed_by=$3, reviewed_at=now(), review_note=$4 WHERE id=$1
       RETURNING id, topic_id, subject_id, form, content, status, version, generated_at, reviewed_by, reviewed_at, review_note`,
      [row.id, JSON.stringify(clean), me.id, note]
    );
    return { ok: true, row: upd };
  });
  if (!out.ok) return json(res, out.status, { error: out.error });
  return json(res, 200, { ok: true, lesson: out.row });
}

async function handleApproveAll(req, res, me) {
  if (!(await guard(req, res, me, "approve-all"))) return;
  const body = await readJson(req, 20000);
  const subjectId = safeStr(body.subject, 40);
  const form = Number(body.form);
  if (!subjectId || !isInt(form) || form < 1 || form > 4) return json(res, 400, { error: "subject and form are required" });
  if (!canReviewSubject(me, subjectId)) return json(res, 403, { error: "This subject is not in your review list" });
  const note = safeStr(body.note, 500) || "bulk approve";
  const topics = _internal.listTopics(subjectId, form).filter(t => !(t.hidden || (t.suspect && !t.verified)));
  if (!topics.length) return json(res, 404, { error: "No topics found for that subject/form" });
  const topicIds = topics.map(t => t.id);

  const result = await db.transaction(async (tx) => {
    const rows = (await tx.query(
      `SELECT DISTINCT ON (topic_id) * FROM lessons WHERE topic_id = ANY($1::text[]) ORDER BY topic_id, version DESC FOR UPDATE`, [topicIds]
    )).rows || [];
    const byId = new Map(rows.map(r => [r.topic_id, r]));
    const approved = [];
    const skippedInvalid = [];
    const skippedNotDraft = [];
    const missing = [];
    for (const t of topics) {
      const row = byId.get(t.id);
      if (!row) { missing.push(t.id); continue; }
      if (row.status !== "draft") { skippedNotDraft.push(t.id); continue; }
      const clean = sanitizeLesson(normLessonInput(row.content) || row.content, false);
      const err = validateLesson(clean);
      if (err) { skippedInvalid.push({ id: t.id, error: err }); continue; }
      await tx.query(`INSERT INTO lesson_revisions (lesson_id, topic_id, version, content, edited_by, edited_at, note) VALUES ($1,$2,$3,$4::jsonb,$5,now(),$6)`,
        [row.id, t.id, row.version, JSON.stringify(clean), me.id, note]);
      await tx.query(
        `UPDATE lessons SET content=$2::jsonb, status='approved', reviewed_by=$3, reviewed_at=now(), review_note=$4 WHERE id=$1`,
        [row.id, JSON.stringify(clean), me.id, note]
      );
      approved.push(t.id);
    }
    return { approved, skippedInvalid, skippedNotDraft, missing };
  });

  return json(res, 200, Object.assign({ ok: true, subject: subjectId, form }, result));
}

async function handle(req, res) {
  const url = new URL(req.url, "http://localhost");
  const p = url.pathname;
  const me = await requireTeacher(req, res);
  if (!me) return;
  if (!db.configured) return json(res, 503, { error: "Database is not configured" });

  if (p.startsWith("/api/teacher/role")) return require("./roles.js").handleAdmin(req, res, req.url, me);
  if (p.startsWith("/api/teacher/past-paper")) return require("./past-papers.js").handleTeacher(req, res, me, url);
  if (req.method === "GET" && p === "/api/teacher/topics") return handleDashboard(req, res, me, url);
  if (req.method === "GET" && p === "/api/teacher/lesson") return handleGetLesson(req, res, me, url);
  if (req.method === "POST" && p === "/api/teacher/lesson/save") return handleSave(req, res, me);
  if (req.method === "POST" && p === "/api/teacher/lesson/approve") return handleApprove(req, res, me);
  if (req.method === "POST" && p === "/api/teacher/lesson/reject") return handleReject(req, res, me);
  if (req.method === "POST" && p === "/api/teacher/lesson/revert") return handleRevert(req, res, me);
  if (req.method === "POST" && p === "/api/teacher/lessons/approve-all") return handleApproveAll(req, res, me);
  if (req.method === "POST" && p === "/api/teacher/signup/code") return handleTeacherSignupCode(req, res, me, url);
  if (req.method === "POST" && p === "/api/teacher/signup/verify") return handleTeacherSignupVerify(req, res, me, url);

  return json(res, 404, { error: "Not found" });
}

module.exports = { handle, _test: { get listTopics(){return _internal.listTopics;}, set listTopics(fn){_internal.listTopics=fn;}, get findTopic(){return _internal.findTopic;}, set findTopic(fn){_internal.findTopic=fn;}, normLessonInput } };

async function handleTeacherSignupCode(req, res, me, url) {
  const { body } = await (async () => { const chunks = []; for await (const chunk of req) chunks.push(chunk); return { body: Buffer.concat(chunks).toString("utf8") } })();
  const raw = body;
  const email = String(raw.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) {
    return json(res, 400, { error: "Please enter a valid email address" });
  }
  const db = require("./db");
  const user = await db.one("SELECT id, account_type FROM users WHERE lower(email) = lower($1)", [email]);
  if (user && user.account_type === "student") {
    return json(res, 409, { error: "This email is already registered as a student account. Use the student login." });
  }
  const { limitPair } = require("./rate-limit");
  const lim = await limitPair(req, email, "teacher-code", 5, 3600000, 10, 3600000, { failClosed: true });
  if (lim.limited) return json(res, 429, { error: "Too many code requests. Please try again later." });
  try {
    await require("./roles-core").issueCode(email);
  } catch (e) {
    return json(res, 503, { error: "Email is not set up on this server yet." });
  }
  json(res, 200, { ok: true, message: "If that email can be used, a confirmation code has been sent." });
}

async function handleTeacherSignupVerify(req, res, me, url) {
  const { body } = await (async () => { const chunks = []; for await (const chunk of req) chunks.push(chunk); return { body: Buffer.concat(chunks).toString("utf8") } })();
  const raw = body;
  const email = String(raw.email || "").trim().toLowerCase();
  const code = String(raw.code || "").trim();
  if (!/^\d{6}$/.test(code)) return json(res, 400, { error: "Please enter a valid 6-digit code" });
  const confirmed = await require("./roles-core").checkCode(email, code);
  if (!confirmed.ok) {
    const status = confirmed.reason === "attempts" ? 429 : 400;
    return json(res, status, { error: confirmed.reason === "attempts" ? "Too many code attempts. Please request a new code." : "Check the 6-digit confirmation code and try again." });
  }
  const db = require("./db");
  const user = await db.one("SELECT id, account_type FROM users WHERE lower(email) = lower($1)", [email]);
  if (user && user.account_type === "teacher") {
    return json(res, 409, { error: "This email is already registered as a teacher account." });
  }
  if (user && user.account_type === "student") {
    return json(res, 409, { error: "This email is already registered as a student account." });
  }
  const fullName = String(raw.fullName || "").trim();
  const school = String(raw.school || "").trim();
  const subjects = require("./roles-core").parseList(raw.subjects || "");
  const forms = require("./roles-core").parseList(raw.forms || "");
  const message = String(raw.message || "").trim();
  if (fullName.length < 2 || !school || !subjects.length || !forms.length) {
    return json(res, 400, { error: "Please complete all required fields: full name, school, subjects and forms." });
  }
  const bcrypt = require("bcryptjs");
  const BCRYPT_ROUNDS = Math.max(10, Math.min(14, Number(process.env.BCRYPT_ROUNDS) || 12));
  const password = String(raw.password || "");
  if (password.length < 8 || password.length > 200) {
    return json(res, 400, { error: "Password must be between 8 and 200 characters" });
  }
  const password_hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const formed = forms.length > 0 ? forms[0] : 1;
  const id = require("crypto").randomBytes(12).toString("hex");
  try {
    await db.query("INSERT INTO users (id, email, name, password_hash, form, account_type) VALUES ($1, $2, $3, $4, $5, 'teacher') RETURNING id, email, name, form, account_type", [id, email, fullName, password_hash, formed]);
    await db.query("INSERT INTO teacher_roles (user_id, status, full_name, school, subjects, forms, message, applied_at) VALUES ($1, 'pending', $2, $3, $4::jsonb, $5::jsonb, $6, now())", [id, fullName, school, JSON.stringify(subjects), JSON.stringify(forms), message]);
  } catch (e) {
    if (e && e.code === "23505") return json(res, 409, { error: "An account with this email already exists." });
    console.error("Teacher sign-up failed:", e && e.message);
    return json(res, 500, { error: "Could not create your account right now. Please try again." });
  }
  json(res, 200, { ok: true, message: "Your teacher application has been submitted and is awaiting approval." });
}
