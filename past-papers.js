"use strict";
const db = require("./db.js");
const { limitPair } = require("./rate-limit.js");
const { sanitizeAiText } = require("./sanitize.js");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const NOINDEX = { "X-Robots-Tag": "noindex" };
const MAX_PDF = 3 * 1024 * 1024;
// Own body limit: raw upload is MAX_PDF bytes; allow headroom for a 3 MB PDF
// sent as base64 inside JSON (~4.2 MB payload) plus metadata.
const MAX_BODY = Math.ceil(MAX_PDF * 4 / 3) + 256 * 1024;
const TOPIC_RE = /^[a-z0-9]+:\d+:[0-9]+(?:\.[0-9]+)*(?::[a-z0-9-]+)?$/i;
const LEGACY_RE = /^[a-z0-9]+:[0-9]+(?:\.[0-9]+)*$/i;
let topicDataOverride = null;

function json(res, status, body, extra) {
  const h = Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, NOINDEX, extra || {});
  res.writeHead(status, h);
  res.end(JSON.stringify(body));
}
function safeStr(v, max) { return sanitizeAiText(String(v == null ? "" : v)).trim().slice(0, max); }
function intField(v, min, max) {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}
function safeUrl(value) {
  const s = String(value == null ? "" : value).trim();
  if (!s || s.length > 2000 || /[\u0000-\u001f]/.test(s)) return null;
  try {
    const u = new URL(s);
    if (!/^(https?:)$/i.test(u.protocol) || !u.hostname || u.username || u.password) return null;
    return u.toString();
  } catch { return null; }
}
function loadTopicsData() {
  if (topicDataOverride) return topicDataOverride();
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "public/data/topics.js"), "utf8"), box);
  return box.window.MS_DATA || {};
}
function topicMatches(value) {
  const raw = safeStr(value, 180);
  if (!raw) return [];
  const out = [];
  for (const sub of (loadTopicsData().subjects || [])) {
    for (const t of (sub.topics || [])) {
      const unique = String(t.id || "");
      const legacy = sub.id + ":" + t.c;
      if (unique === raw || legacy === raw) {
        if (out.indexOf(unique) === -1 && unique) out.push(unique);
      }
    }
  }
  return out;
}
function canonicalTopicId(value) {
  const raw = safeStr(value, 180);
  if (!raw) return null;
  if (TOPIC_RE.test(raw)) {
    return topicMatches(raw).indexOf(raw) !== -1 || raw.split(":").length >= 3 ? raw : raw;
  }
  if (!LEGACY_RE.test(raw)) return null;
  const ids = topicMatches(raw);
  return ids.length === 1 ? ids[0] : null;
}
function resolveTopicIds(value) {
  const raw = safeStr(value, 180);
  if (!raw) return [];
  const exact = topicMatches(raw);
  if (exact.length) return exact;
  if (TOPIC_RE.test(raw)) return [raw];
  return [];
}
function paperShape(r) {
  const hasFile = r.has_file === true || r.has_file === 1 || Buffer.isBuffer(r.file_data) || !!r.file_data;
  const fileKind = ["none", "link", "pdf"].indexOf(r.file_kind) !== -1 ? r.file_kind : "none";
  return {
    id: r.id,
    subjectId: r.subject_id,
    form: Number(r.form),
    year: Number(r.year),
    paperNumber: Number(r.paper_number),
    title: safeStr(r.title, 240),
    sourceNote: safeStr(r.source_note, 600),
    fileKind,
    fileUrl: fileKind === "link" && safeUrl(r.file_url) ? safeUrl(r.file_url) : "",
    hasFile: !!hasFile && fileKind === "pdf",
    fileSize: Number(r.file_size) || 0,
    status: r.status === "published" ? "published" : "draft",
    createdBy: r.created_by || "",
    createdAt: r.created_at || null,
    questionCount: Number(r.question_count) || 0
  };
}
function questionShape(r, teacher) {
  const q = {
    id: r.id,
    questionNumber: Number(r.question_number),
    topicId: r.topic_id ? safeStr(r.topic_id, 180) : "",
    text: safeStr(r.text, 6000),
    marks: Number(r.marks) || 0,
    status: r.status === "published" ? "published" : "draft"
  };
  if (teacher) q.markingScheme = safeStr(r.marking_scheme, 6000);
  return q;
}
async function readRaw(req, limit) {
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > limit) { const e = new Error("Request too large"); e.status = 413; throw e; }
    return req.body;
  }
  if (typeof req.body === "string") {
    const b = Buffer.from(req.body);
    if (b.length > limit) { const e = new Error("Request too large"); e.status = 413; throw e; }
    return b;
  }
  const parts = [];
  let size = 0;
  for await (const chunk of req) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += b.length;
    if (size > limit) { const e = new Error("Request too large"); e.status = 413; throw e; }
    parts.push(b);
  }
  return Buffer.concat(parts, size);
}
async function readJson(req, limit) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  let raw;
  try { raw = await readRaw(req, limit); } catch (e) { throw e; }
  if (!raw.length) return {};
  try { return JSON.parse(raw.toString("utf8")); } catch { const e = new Error("Bad request"); e.status = 400; throw e; }
}
function fail(res, e, fallback) {
  const status = e && e.status >= 400 && e.status < 500 ? e.status : 500;
  return json(res, status, { error: status === 500 ? fallback : e.message });
}
async function guard(req, res, me, action, userMax, ipMax) {
  const lim = await limitPair(req, me && me.id, "past-paper:" + action, userMax || 120, 60000, ipMax || 600, 60000);
  if (lim.limited) { json(res, 429, { error: "Too many requests, please wait a minute" }); return false; }
  return true;
}
function normalizePaper(body) {
  const subject = safeStr(body.subjectId, 40).toLowerCase();
  const form = intField(body.form, 1, 4);
  const year = intField(body.year, 1900, 2100);
  const paperNumber = intField(body.paperNumber, 0, 50);
  const title = safeStr(body.title, 200);
  const sourceNote = safeStr(body.sourceNote, 500);
  const fileKind = ["none", "link", "pdf"].indexOf(body.fileKind) !== -1 ? body.fileKind : "none";
  const fileUrl = fileKind === "link" ? safeUrl(body.fileUrl) : "";
  if (!/^[a-z0-9]+$/.test(subject) || form == null || year == null || paperNumber == null || !title) return null;
  if (fileKind === "link" && !fileUrl) return null;
  return { subject, form, year, paperNumber, title, sourceNote, fileKind, fileUrl };
}
function normalizeQuestions(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 300) return null;
  const out = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const number = intField(raw.questionNumber, 1, 300);
    const text = safeStr(raw.text, 6000);
    const marks = raw.marks == null || raw.marks === "" ? 0 : intField(raw.marks, 0, 100);
    const markingScheme = safeStr(raw.markingScheme, 6000);
    const topicRaw = safeStr(raw.topicId, 180);
    const topicId = topicRaw ? canonicalTopicId(topicRaw) : null;
    if (number == null || !text || marks == null || (topicRaw && !topicId)) return null;
    out.push({ number, text, marks, markingScheme, topicId: topicId || null, status: raw.status === "published" ? "published" : "draft" });
  }
  return out;
}

async function listTeacher(req, res, me, url) {
  if (!(await guard(req, res, me, "teacher-list", 120, 600))) return;
  const status = safeStr(url.searchParams.get("status") || "", 20);
  const subject = safeStr(url.searchParams.get("subject") || "", 40).toLowerCase();
  const form = intField(url.searchParams.get("form") || "", 1, 4);
  const year = intField(url.searchParams.get("year") || "", 1900, 2100);
  const q = safeStr(url.searchParams.get("q") || "", 120).toLowerCase();
  const where = [];
  const params = [];
  if (["draft", "published"].indexOf(status) !== -1) { params.push(status); where.push("p.status=$" + params.length); }
  if (subject) { params.push(subject); where.push("p.subject_id=$" + params.length); }
  if (form != null) { params.push(form); where.push("p.form=$" + params.length); }
  if (year != null) { params.push(year); where.push("p.year=$" + params.length); }
  if (q) { params.push("%" + q + "%"); where.push("(lower(p.title) LIKE $" + params.length + " OR lower(p.source_note) LIKE $" + params.length + ")"); }
  const sql = "SELECT p.id, p.subject_id, p.form, p.year, p.paper_number, p.title, p.source_note, p.file_kind, p.file_url, p.file_size, p.status, p.created_by, p.created_at, (p.file_data IS NOT NULL) AS has_file, (SELECT count(*) FROM past_questions q WHERE q.paper_id=p.id) AS question_count FROM past_papers p" + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY p.year DESC, p.subject_id, p.form, p.paper_number, p.id DESC LIMIT 300";
  const rows = (await db.query(sql, params)).rows || [];
  return json(res, 200, { papers: rows.map(paperShape) });
}
async function detailTeacher(req, res, me, url) {
  if (!(await guard(req, res, me, "teacher-detail", 120, 600))) return;
  const id = intField(url.searchParams.get("id") || "", 1, Number.MAX_SAFE_INTEGER);
  if (id == null) return json(res, 400, { error: "Missing paper id" });
  const row = await db.one("SELECT id, subject_id, form, year, paper_number, title, source_note, file_kind, file_url, file_size, status, created_by, created_at, (file_data IS NOT NULL) AS has_file FROM past_papers WHERE id=$1", [id]);
  if (!row) return json(res, 404, { error: "Past paper not found" });
  const rows = (await db.query("SELECT id, question_number, topic_id, text, marks, marking_scheme, status FROM past_questions WHERE paper_id=$1 ORDER BY question_number, id", [id])).rows || [];
  return json(res, 200, { paper: paperShape(row), questions: rows.map(r => questionShape(r, true)) });
}
async function saveTeacher(req, res, me) {
  if (!(await guard(req, res, me, "teacher-save", 40, 160))) return;
  let body;
  try { body = await readJson(req, 200000); } catch (e) { return fail(res, e, "Bad request"); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json(res, 400, { error: "Bad request" });
  const paper = normalizePaper(body);
  if (!paper) return json(res, 400, { error: "Subject, form, year, number and title are required. Link papers need a valid http/https address." });
  const questions = normalizeQuestions(body.questions);
  if (!questions) return json(res, 400, { error: "Invalid question list" });
  const id = intField(body.id, 1, Number.MAX_SAFE_INTEGER);
  const values = [paper.subject, paper.form, paper.year, paper.paperNumber, paper.title, paper.sourceNote, paper.fileKind, paper.fileUrl, me.id];
  const result = await db.transaction(async (tx) => {
    let paperId = id;
    if (paperId) {
      const updated = await tx.query("UPDATE past_papers SET subject_id=$2, form=$3, year=$4, paper_number=$5, title=$6, source_note=$7, file_kind=$8, file_url=$9, file_data=CASE WHEN $8='pdf' THEN file_data ELSE NULL END, file_size=CASE WHEN $8='pdf' THEN file_size ELSE 0 END WHERE id=$1 RETURNING id", [paperId].concat(values));
      if (!updated.rows.length) return { missing: true };
    } else {
      const inserted = await tx.query("INSERT INTO past_papers (subject_id, form, year, paper_number, title, source_note, file_kind, file_url, status, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'draft',$9) RETURNING id", values);
      paperId = inserted.rows[0] && inserted.rows[0].id;
    }
    await tx.query("DELETE FROM past_questions WHERE paper_id=$1", [paperId]);
    for (const q of questions) {
      await tx.query("INSERT INTO past_questions (paper_id, question_number, topic_id, text, marks, marking_scheme, status) VALUES ($1,$2,$3,$4,$5,$6,$7)", [paperId, q.number, q.topicId, q.text, q.marks, q.markingScheme, q.status]);
    }
    return { id: paperId };
  });
  if (result.missing) return json(res, 404, { error: "Past paper not found" });
  return json(res, 200, { ok: true, id: result.id });
}
async function statusTeacher(req, res, me) {
  if (!(await guard(req, res, me, "teacher-status", 60, 240))) return;
  let body;
  try { body = await readJson(req, 20000); } catch (e) { return fail(res, e, "Bad request"); }
  const id = intField(body && body.id, 1, Number.MAX_SAFE_INTEGER);
  const status = body && body.status === "published" ? "published" : (body && body.status === "draft" ? "draft" : null);
  if (id == null || !status) return json(res, 400, { error: "Valid id and status are required" });
  if (status === "published") {
    const row = await db.one("SELECT file_kind, file_url, (file_data IS NOT NULL) AS has_file FROM past_papers WHERE id=$1", [id]);
    if (!row) return json(res, 404, { error: "Past paper not found" });
    if (row.file_kind === "link" && !safeUrl(row.file_url)) return json(res, 400, { error: "This paper needs a valid link before publishing" });
    if (row.file_kind === "pdf" && !(row.has_file === true || row.has_file === 1)) return json(res, 400, { error: "Upload a PDF before publishing" });
  }
  const r = await db.query("UPDATE past_papers SET status=$2::text WHERE id=$1 RETURNING id, status", [id, status]);
  if (!r.rows.length) return json(res, 404, { error: "Past paper not found" });
  return json(res, 200, { ok: true, id, status });
}
async function deleteTeacher(req, res, me) {
  if (!(await guard(req, res, me, "teacher-delete", 60, 240))) return;
  let body;
  try { body = await readJson(req, 20000); } catch (e) { return fail(res, e, "Bad request"); }
  const id = intField(body && body.id, 1, Number.MAX_SAFE_INTEGER);
  if (id == null) return json(res, 400, { error: "Valid id is required" });
  const r = await db.query("DELETE FROM past_papers WHERE id=$1 RETURNING id", [id]);
  if (!r.rows.length) return json(res, 404, { error: "Past paper not found" });
  return json(res, 200, { ok: true, id });
}
async function fileTeacher(req, res, me, url) {
  if (!(await guard(req, res, me, "teacher-file", 20, 80))) return;
  const id = intField(url.searchParams.get("id") || "", 1, Number.MAX_SAFE_INTEGER);
  if (id == null) return json(res, 400, { error: "Missing paper id" });
  const type = String((req.headers && req.headers["content-type"]) || "").toLowerCase();
  let raw;
  try {
    if (type.includes("application/json")) {
      const body = await readJson(req, MAX_BODY);
      const data = String(body && (body.data || body.file || body.base64) || "");
      const b64 = data.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
      if (!b64) return json(res, 400, { error: "No PDF data received" });
      raw = Buffer.from(b64, "base64");
    } else {
      if (type && !/^(application\/pdf|application\/octet-stream)(;|$)/i.test(type.trim())) return json(res, 415, { error: "Only PDF files are accepted" });
      raw = await readRaw(req, MAX_BODY);
    }
  } catch (e) { return fail(res, e, "Bad request"); }
  if (!raw.length) return json(res, 400, { error: "Empty file" });
  if (raw.length > MAX_PDF) return json(res, 413, { error: "File too large (maximum 3 MB)" });
  if (raw.subarray(0, 5).toString("latin1") !== "%PDF-") return json(res, 400, { error: "File is not a PDF" });
  const r = await db.query("UPDATE past_papers SET file_kind='pdf', file_data=$2, file_size=$3, file_url='' WHERE id=$1 RETURNING id, file_size", [id, Buffer.from(raw), raw.length]);
  if (!r.rows.length) return json(res, 404, { error: "Past paper not found" });
  return json(res, 200, { ok: true, id, fileSize: raw.length });
}

async function handleTeacher(req, res, me, url) {
  const p = url.pathname;
  if (req.method === "GET" && p === "/api/teacher/past-papers") return listTeacher(req, res, me, url);
  if (req.method === "GET" && p === "/api/teacher/past-paper") return detailTeacher(req, res, me, url);
  if (req.method === "POST" && p === "/api/teacher/past-paper/save") return saveTeacher(req, res, me);
  if (req.method === "POST" && p === "/api/teacher/past-paper/status") return statusTeacher(req, res, me);
  if (req.method === "POST" && p === "/api/teacher/past-paper/delete") return deleteTeacher(req, res, me);
  if (req.method === "POST" && p === "/api/teacher/past-paper/file") return fileTeacher(req, res, me, url);
  return json(res, 404, { error: "Not found" });
}

async function listStudent(req, res, me, url) {
  if (!(await guard(req, res, me, "list", 120, 600))) return;
  const subject = safeStr(url.searchParams.get("subject") || "", 40).toLowerCase();
  const form = intField(url.searchParams.get("form") || "", 1, 4);
  const year = intField(url.searchParams.get("year") || "", 1900, 2100);
  const topicIds = resolveTopicIds(url.searchParams.get("topic") || "");
  const q = safeStr(url.searchParams.get("q") || "", 120).toLowerCase();
  const where = ["p.status='published'"];
  const params = [];
  if (subject) { params.push(subject); where.push("p.subject_id=$" + params.length); }
  if (form != null) { params.push(form); where.push("p.form=$" + params.length); }
  if (year != null) { params.push(year); where.push("p.year=$" + params.length); }
  if (topicIds.length) { params.push(topicIds); where.push("EXISTS (SELECT 1 FROM past_questions tq WHERE tq.paper_id=p.id AND tq.status='published' AND tq.topic_id=ANY($" + params.length + "::text[]))"); }
  if (q) { params.push("%" + q + "%"); where.push("(lower(p.title) LIKE $" + params.length + " OR lower(p.source_note) LIKE $" + params.length + ")"); }
  const sql = "SELECT p.id, p.subject_id, p.form, p.year, p.paper_number, p.title, p.source_note, p.file_kind, p.file_url, p.file_size, p.status, p.created_by, p.created_at, (p.file_data IS NOT NULL) AS has_file, (SELECT count(*) FROM past_questions pq WHERE pq.paper_id=p.id AND pq.status='published') AS question_count FROM past_papers p WHERE " + where.join(" AND ") + " ORDER BY p.year DESC, p.subject_id, p.form, p.paper_number, p.id DESC LIMIT 100";
  const rows = (await db.query(sql, params)).rows || [];
  return json(res, 200, { papers: rows.map(paperShape) });
}
async function detailStudent(req, res, me, url) {
  if (!(await guard(req, res, me, "detail", 120, 600))) return;
  const id = intField(url.searchParams.get("id") || "", 1, Number.MAX_SAFE_INTEGER);
  if (id == null) return json(res, 400, { error: "Missing paper id" });
  const row = await db.one("SELECT id, subject_id, form, year, paper_number, title, source_note, file_kind, file_url, file_size, status, created_by, created_at, (file_data IS NOT NULL) AS has_file FROM past_papers WHERE id=$1 AND status='published'", [id]);
  if (!row) return json(res, 404, { error: "Past paper not found" });
  const rows = (await db.query("SELECT id, question_number, topic_id, text, marks, status FROM past_questions WHERE paper_id=$1 AND status='published' ORDER BY question_number, id", [id])).rows || [];
  return json(res, 200, { paper: paperShape(row), questions: rows.map(r => questionShape(r, false)) });
}
async function fileStudent(req, res, me, url) {
  if (!(await guard(req, res, me, "file", 120, 600))) return;
  const id = intField(url.searchParams.get("id") || "", 1, Number.MAX_SAFE_INTEGER);
  if (id == null) return json(res, 400, { error: "Missing paper id" });
  const row = await db.one("SELECT file_kind, file_data, file_size FROM past_papers WHERE id=$1 AND status='published'", [id]);
  const data = row && row.file_data;
  if (!row || row.file_kind !== "pdf" || !data) return json(res, 404, { error: "PDF not found" });
  const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
  res.writeHead(200, Object.assign({
    "Content-Type": "application/pdf",
    "Content-Disposition": "attachment; filename=\"past-paper-" + id + ".pdf\"",
    "Content-Length": buffer.length,
    "Cache-Control": "no-store"
  }, NOINDEX, { "X-Content-Type-Options": "nosniff" }));
  res.end(buffer);
}
async function schemeStudent(req, res, me, url) {
  if (!(await guard(req, res, me, "scheme", 120, 600))) return;
  const id = intField(url.searchParams.get("id") || "", 1, Number.MAX_SAFE_INTEGER);
  if (id == null) return json(res, 400, { error: "Missing question id" });
  const row = await db.one("SELECT q.marking_scheme FROM past_questions q JOIN past_papers p ON p.id=q.paper_id WHERE q.id=$1 AND q.status='published' AND p.status='published'", [id]);
  if (!row) return json(res, 404, { error: "Marking scheme not found" });
  return json(res, 200, { markingScheme: safeStr(row.marking_scheme, 6000) });
}
async function relatedStudent(req, res, me, url) {
  if (!(await guard(req, res, me, "related", 120, 600))) return;
  const topicIds = resolveTopicIds(url.searchParams.get("topic") || "");
  if (!topicIds.length) return json(res, 200, { items: [] });
  const rows = (await db.query("SELECT q.id, q.question_number, q.topic_id, q.text, q.marks, p.id AS paper_id, p.title, p.subject_id, p.form, p.year, p.paper_number FROM past_questions q JOIN past_papers p ON p.id=q.paper_id WHERE q.status='published' AND p.status='published' AND q.topic_id=ANY($1::text[]) ORDER BY p.year DESC, p.subject_id, p.form, q.question_number, q.id LIMIT 50", [topicIds])).rows || [];
  const items = rows.map(r => ({
    questionId: r.id,
    questionNumber: Number(r.question_number),
    topicId: r.topic_id ? safeStr(r.topic_id, 180) : "",
    text: safeStr(r.text, 6000),
    marks: Number(r.marks) || 0,
    paperId: r.paper_id,
    paperTitle: safeStr(r.title, 240),
    subjectId: r.subject_id,
    form: Number(r.form),
    year: Number(r.year),
    paperNumber: Number(r.paper_number)
  }));
  return json(res, 200, { items });
}
async function handleStudent(req, res, me, url) {
  const p = url.pathname;
  if (req.method !== "GET") return json(res, 403, { error: "Only teachers can change past papers" });
  if (p === "/api/past-papers") return listStudent(req, res, me, url);
  if (p === "/api/past-paper") return detailStudent(req, res, me, url);
  if (p === "/api/past-paper/file") return fileStudent(req, res, me, url);
  if (p === "/api/past-paper/marking-scheme") return schemeStudent(req, res, me, url);
  if (p === "/api/past-papers/related") return relatedStudent(req, res, me, url);
  return json(res, 404, { error: "Not found" });
}

module.exports = { handleTeacher, handleStudent, NOINDEX, MAX_PDF };
module.exports._test = {
  canonicalTopicId,
  resolveTopicIds,
  safeUrl,
  normalizePaper,
  normalizeQuestions,
  setTopicsData(fn) { topicDataOverride = typeof fn === "function" ? fn : null; }
};
