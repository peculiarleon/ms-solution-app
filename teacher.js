/* Teacher review endpoints for draft lessons. Teacher identity is determined by
   auth.isTeacher() (email match against TEACHER_EMAIL env/default) - never expose secrets. */
"use strict";
const db = require("./db.js");
const auth = require("./auth.js");
const rolesCore = require("./roles-core.js");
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
    const want = String(subjectId || "");
    return subjects.includes("*") || subjects.includes(want) || (subjects.includes("comm") && (want === "commerce" || want === "accounts"));
  }
  return typeof auth.isTeacher === "function" ? auth.isTeacher(me) : !!(me && me.teacher);
}

const curriculum = require("./curriculum.js");

function topicForms(t) {
  const forms = Array.isArray(t && t.forms) && t.forms.length ? t.forms : [t && t.f];
  return forms.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 4);
}
function topicRowShape(t, sub, parent, formFilter) {
  const forms = topicForms(t);
  const form = formFilter && forms.indexOf(Number(formFilter)) !== -1 ? Number(formFilter) : Number(t.f);
  const row = {
    id: t.id,
    subjectId: sub.id,
    subjectName: sub.name,
    form,
    forms,
    code: t.c,
    title: t.t,
    kind: parent ? "subtopic" : "topic",
    parentId: parent ? parent.id : "",
    parentTitle: parent ? parent.t : "",
    legacyId: t.legacyId || "",
    needsReview: !!t.needsReview,
    hidden: false,
    suspect: false,
    verified: true
  };
  return row;
}
function subjectMatches(sub, subjectId) {
  if (!subjectId) return true;
  if (sub.id === subjectId) return true;
  if (subjectId === "comm") return sub.id === "commerce" || sub.id === "accounts";
  return false;
}
function listTopics(subjectId, form) {
  const out = [];
  const hasForm = form != null && String(form).trim() !== "";
  const formFilter = hasForm ? Number(form) : null;
  for (const sub of (curriculum.DATA.subjects || [])) {
    if (!subjectMatches(sub, subjectId)) continue;
    for (const t of (sub.topics || [])) {
      const tForms = topicForms(t);
      if (hasForm && tForms.indexOf(formFilter) === -1) continue;
      out.push(topicRowShape(t, sub, null, hasForm ? formFilter : null));
      for (const st of (t.subtopics || [])) {
        const sForms = topicForms(st);
        if (hasForm && sForms.indexOf(formFilter) === -1) continue;
        out.push(topicRowShape(st, sub, t, hasForm ? formFilter : null));
      }
    }
  }
  return out;
}
function findTopic(topicId) {
  const hit = curriculum.resolve(topicId);
  if (!hit) return null;
  return topicRowShape(hit.item, hit.subject, hit.kind === "subtopic" ? hit.parent : null, null);
}
function lessonLookupIds(topic) {
  return curriculum.lessonLookupIds(topic && topic.id);
}
async function latestLessonRow(client, topic, columns, lock) {
  for (const id of lessonLookupIds(topic)) {
    const row = await client.one(
      `SELECT ${columns} FROM lessons WHERE topic_id=$1 ORDER BY version DESC LIMIT 1${lock ? " FOR UPDATE" : ""}`, [id]
    );
    if (row) return row;
  }
  return null;
}
const _internal = { listTopics, findTopic };

async function lessonMapForTopics(topics) {
  if (!topics.length) return new Map();
  const lookup = new Map();
  const ids = [];
  for (const topic of topics) {
    const list = lessonLookupIds(topic);
    lookup.set(topic.id, list);
    for (const id of list) if (ids.indexOf(id) === -1) ids.push(id);
  }
  const rows = (await db.query(
    `SELECT DISTINCT ON (topic_id) id, topic_id, subject_id, form, content, status, version, generated_at, reviewed_by, reviewed_at, review_note
     FROM lessons WHERE topic_id = ANY($1::text[]) ORDER BY topic_id, version DESC`, [ids]
  )).rows || [];
  const byStored = new Map(rows.map(r => [r.topic_id, r]));
  const m = new Map();
  for (const topic of topics) {
    for (const id of lookup.get(topic.id) || []) {
      const row = byStored.get(id);
      if (row) { m.set(topic.id, row); break; }
    }
  }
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
  const map = await lessonMapForTopics(topics);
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
      id: t.id, subjectId: t.subjectId, subjectName: t.subjectName, form: t.form, forms: t.forms, code: t.code, title: t.title,
      kind: t.kind || "topic", parentId: t.parentId || "", parentTitle: t.parentTitle || "", needsReview: !!t.needsReview,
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
  const row = await latestLessonRow(
    db, topic,
    "id, topic_id, subject_id, form, content, status, version, generated_at, reviewed_by, reviewed_at, review_note", false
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
  const targetId = topic.id;
  const out = await db.transaction(async (tx) => {
    const row = await latestLessonRow(tx, topic, "*", true);
    const ver = ensureVersionMatch(row, body.expectedVersion);
    if (!ver.ok) return ver;
    if (!row) {
      const ins = await tx.one(
        `INSERT INTO lessons (topic_id, subject_id, form, content, status, version, generated_at, reviewed_by, reviewed_at, review_note)
         VALUES ($1,$2,$3,$4::jsonb,'draft',1,now(),$5,now(),$6)
         RETURNING id, topic_id, subject_id, form, content, status, version, generated_at, reviewed_by, reviewed_at, review_note`,
        [targetId, topic.subjectId, topic.form, JSON.stringify(clean), me.id, note]
      );
      await tx.query(`INSERT INTO lesson_revisions (lesson_id, topic_id, version, content, edited_by, edited_at, note) VALUES ($1,$2,$3,$4::jsonb,$5,now(),$6)`,
        [ins.id, targetId, ins.version, JSON.stringify(clean), me.id, note || "save draft"]);
      return { ok: true, row: ins };
    }
    await tx.query(`INSERT INTO lesson_revisions (lesson_id, topic_id, version, content, edited_by, edited_at, note) VALUES ($1,$2,$3,$4::jsonb,$5,now(),$6)`,
      [row.id, targetId, row.version, JSON.stringify(clean), me.id, note || "save draft"]);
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
  const targetId = topic.id;
  const out = await db.transaction(async (tx) => {
    const row = await latestLessonRow(tx, topic, "*", true);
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
        [targetId, topic.subjectId, topic.form, JSON.stringify(clean), me.id, note || "approved"]
      );
      await tx.query(`INSERT INTO lesson_revisions (lesson_id, topic_id, version, content, edited_by, edited_at, note) VALUES ($1,$2,$3,$4::jsonb,$5,now(),$6)`,
        [ins.id, targetId, ins.version, JSON.stringify(clean), me.id, note || "approved"]);
      return { ok: true, row: ins };
    }
    await tx.query(`INSERT INTO lesson_revisions (lesson_id, topic_id, version, content, edited_by, edited_at, note) VALUES ($1,$2,$3,$4::jsonb,$5,now(),$6)`,
      [row.id, targetId, row.version, JSON.stringify(clean), me.id, note || "approved"]);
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
  const writeTopicId = topic ? topic.id : topicId;
  const out = await db.transaction(async (tx) => {
    const row = await latestLessonRow(tx, topic || { id: topicId }, "*", true);
    const ver = ensureVersionMatch(row, body.expectedVersion);
    if (!ver.ok) return ver;
    if (!row) return { ok: false, status: 404, error: "Lesson not found" };
    const clean = setDraftFlag(row.content || {}, false);
    await tx.query(`INSERT INTO lesson_revisions (lesson_id, topic_id, version, content, edited_by, edited_at, note) VALUES ($1,$2,$3,$4::jsonb,$5,now(),$6)`,
      [row.id, writeTopicId, row.version, JSON.stringify(clean), me.id, "rejected: " + note]);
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
  const writeTopicId = topic ? topic.id : topicId;
  const out = await db.transaction(async (tx) => {
    const row = await latestLessonRow(tx, topic || { id: topicId }, "*", true);
    const ver = ensureVersionMatch(row, body.expectedVersion);
    if (!ver.ok) return ver;
    if (!row) return { ok: false, status: 404, error: "Lesson not found" };
    const clean = setDraftFlag(row.content || {}, true);
    await tx.query(`INSERT INTO lesson_revisions (lesson_id, topic_id, version, content, edited_by, edited_at, note) VALUES ($1,$2,$3,$4::jsonb,$5,now(),$6)`,
      [row.id, writeTopicId, row.version, JSON.stringify(clean), me.id, note]);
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
  const lookup = new Map();
  const topicIds = [];
  for (const topic of topics) {
    const ids = lessonLookupIds(topic);
    lookup.set(topic.id, ids);
    for (const id of ids) if (topicIds.indexOf(id) === -1) topicIds.push(id);
  }

  const result = await db.transaction(async (tx) => {
    const rows = (await tx.query(
      `SELECT DISTINCT ON (topic_id) * FROM lessons WHERE topic_id = ANY($1::text[]) ORDER BY topic_id, version DESC FOR UPDATE`, [topicIds]
    )).rows || [];
    const byStored = new Map(rows.map(r => [r.topic_id, r]));
    const byId = new Map();
    for (const topic of topics) {
      for (const id of lookup.get(topic.id) || []) {
        if (byStored.has(id)) { byId.set(topic.id, byStored.get(id)); break; }
      }
    }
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

  // Public teacher signup endpoints (no teacher auth required). CSRF checked in server.js.
  if (req.method === "POST" && p === "/api/teacher/signup/code") return handleTeacherSignupCode(req, res);
  if (req.method === "POST" && p === "/api/teacher/signup/verify") return handleTeacherSignupVerify(req, res);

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

  return json(res, 404, { error: "Not found" });
}


async function handleTeacherSignupCode(req, res) {
  let body;
  try { body = await readJson(req, 8000); } catch (e) { return json(res, e.status || 400, { error: e.message || "Bad request" }); }
  const email = String(body.email || "").trim().toLowerCase();
  const generic = { ok: true, message: "If that email can be used, a confirmation code has been sent." };
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json(res, 200, generic);
  // Strict per-email and per-IP limits.
  const rl = await limitPair(req, email, "teacher-signup-code", 3, 60 * 60000, 10, 60 * 60000);
  if (rl.limited) return json(res, 429, { error: "Too many requests. Please wait before trying again." });
  // Never reveal whether an email exists or is already a student/teacher account.
  try { await rolesCore.issueCode(email); } catch (e) { console.error("Teacher signup code failed:", e && e.message); }
  return json(res, 200, generic);
}

async function handleTeacherSignupVerify(req, res) {
  let body;
  try { body = await readJson(req, 20000); } catch (e) { return json(res, e.status || 400, { error: e.message || "Bad request" }); }
  const email = String(body.email || "").trim().toLowerCase();
  const code = String(body.code || "").trim();
  const name = safeStr(body.name, 120);
  const password = String(body.password || "");
  const school = safeStr(body.school, 200);
  const subjects = Array.isArray(body.subjects) ? body.subjects.map(s => safeStr(s, 40)).filter(Boolean).slice(0, 20) : [];
  const forms = Array.isArray(body.forms) ? body.forms.map(Number).filter(n => [1,2,3,4].includes(n)) : [];
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json(res, 400, { error: "Enter a valid email address" });
  if (!code || !name || !password) return json(res, 400, { error: "Name, email, code and password are required" });
  if (password.length < 8) return json(res, 400, { error: "Password must be at least 8 characters" });
  const rl = await limitPair(req, email, "teacher-signup-verify", 5, 15 * 60000, 20, 15 * 60000);
  if (rl.limited) return json(res, 429, { error: "Too many requests. Please wait before trying again." });
  const check = await rolesCore.checkCode(email, code);
  if (!check.ok) return json(res, 400, { error: "Invalid or expired code" });
  // Only after code verification: reveal student-account conflict.
  const u = await db.one("SELECT id, account_type FROM users WHERE email=$1", [email]);
  if (u && String(u.account_type) !== "teacher") return json(res, 409, { error: "This email is already used by a student account. Use a different email for a teacher account." });
  if (u && String(u.account_type) === "teacher") return json(res, 409, { error: "This email is already registered as a teacher account. Please log in." });
  const bcrypt = require("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 10);
  const id = require("crypto").randomBytes(8).toString("hex");
  await db.query(
    "INSERT INTO users (id,name,email,password_hash,points,form,account_type,created_at,session_version) VALUES ($1,$2,$3,$4,0,0,'teacher',now(),1)",
    [id, name, email, passwordHash]
  );
  await db.query(
    "INSERT INTO teacher_roles (user_id, status, subjects, school, full_name, forms, note, applied_at) VALUES ($1,'pending',$2::jsonb,$3,$4,$5::jsonb,'',now()) ON CONFLICT (user_id) DO UPDATE SET status='pending', subjects=EXCLUDED.subjects, school=EXCLUDED.school, full_name=EXCLUDED.full_name, forms=EXCLUDED.forms, applied_at=now(), decided_by=NULL, decided_at=NULL, note=''",
    [id, JSON.stringify(subjects), school, name, JSON.stringify(forms)]
  );
  await db.query("INSERT INTO role_audit (user_id, actor_id, action, from_status, to_status, note, created_at) VALUES ($1,$1,'teacher_apply','','pending',$2,now())", [id, "self-applied"]);
  return json(res, 200, { ok: true, status: "pending", message: "Application submitted. Wait for admin approval." });
}

module.exports = { handle, _test: { get listTopics(){return _internal.listTopics;}, set listTopics(fn){_internal.listTopics=fn;}, get findTopic(){return _internal.findTopic;}, set findTopic(fn){_internal.findTopic=fn;}, normLessonInput } };
