"use strict";
const db = require("./db.js");
const auth = require("./auth.js");
const rolesCore = require("./roles-core.js");
const mail = require("./mail.js");
const { limitPair } = require("./rate-limit.js");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function json(res, status, body, extra) {
  const headers = Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, extra || {});
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}
async function readJson(req, limit) {
  const pre = req.body;
  if (pre && typeof pre === "object" && !Buffer.isBuffer(pre)) return pre;
  if (Buffer.isBuffer(pre)) return readJsonText(pre.toString("utf8"), limit);
  if (typeof pre === "string") return readJsonText(pre, limit);
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > limit) throw Object.assign(new Error("too large"), { status: 413 });
  }
  return readJsonText(text, limit);
}
function readJsonText(text, limit) {
  const value = String(text || "").slice(0, limit + 1);
  if (value.length > limit) throw Object.assign(new Error("too large"), { status: 413 });
  if (!value.trim()) return {};
  try { return JSON.parse(value); } catch { throw Object.assign(new Error("bad request"), { status: 400 }); }
}
function safeStr(value, max) {
  return String(value == null ? "" : value).trim().slice(0, max);
}
function parseCookies(req) {
  const out = {};
  String((req.headers && req.headers.cookie) || "").split(/;\s*/).forEach(part => {
    const i = part.indexOf("=");
    if (i < 1) return;
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1)); }
    catch { out[part.slice(0, i).trim()] = part.slice(i + 1); }
  });
  return out;
}
function sameOrigin(req) {
  const headers = req.headers || {};
  const origin = String(headers.origin || "").trim();
  const referer = String(headers.referer || "").trim();
  const host = String(headers["x-forwarded-host"] || headers.host || "").split(",")[0].trim();
  const proto = String(headers["x-forwarded-proto"] || ((req.socket && req.socket.encrypted) ? "https" : "http")).split(",")[0].trim();
  const expected = host ? proto + "://" + host : "";
  if (origin) { try { return new URL(origin).origin === expected; } catch { return false; } }
  if (referer) { try { return new URL(referer).origin === expected; } catch { return false; } }
  return !String(headers.cookie || "");
}
function csrfOk(req) {
  const cookies = parseCookies(req);
  const cookieToken = String(cookies.fs_csrf || "");
  const header = String((req.headers && (req.headers["x-csrf-token"] || req.headers["x-xsrf-token"])) || "");
  if (!cookieToken || !header || cookieToken.length !== header.length) return false;
  try { return require("crypto").timingSafeEqual(Buffer.from(cookieToken), Buffer.from(header)); }
  catch { return false; }
}
function guard(req, res) {
  if (!sameOrigin(req) || !csrfOk(req)) {
    json(res, 403, { error: "Security check failed. Please refresh and try again." });
    return false;
  }
  return true;
}
function loadSubjectsData() {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "public", "data", "topics.js"), "utf8"), box);
  return box.window.MS_DATA || {};
}
function normalizeSubjects(value) {
  const supported = new Set((loadSubjectsData().subjects || []).map(s => String(s.id)));
  try {
    for (const s of (require("./curriculum.js").DATA.subjects || [])) supported.add(String(s.id));
  } catch (e) {}
  const items = rolesCore.parseList(value).map(v => String(v).trim());
  return [...new Set(items.filter(v => supported.has(v)))].slice(0, 20);
}
function normalizeForms(value) {
  const items = rolesCore.parseList(value).map(Number);
  return [...new Set(items.filter(n => Number.isInteger(n) && n >= 1 && n <= 4))].sort();
}
function isAdminUser(user) {
  if (typeof auth.isAdmin === "function") return auth.isAdmin(user);
  return rolesCore.isAdmin(user);
}
function auditSql() {
  return "INSERT INTO role_audit (user_id,actor_id,action,from_status,to_status,note,created_at) VALUES ($1,$2,$3,$4,$5,$6,now())";
}
async function writeChange(updateSql, params, auditParams) {
  if (typeof db.transaction === "function") {
    return db.transaction(async tx => {
      const result = await tx.query(updateSql, params);
      await tx.query(auditSql(), auditParams);
      return result;
    });
  }
  const result = await db.query(updateSql, params);
  await db.query(auditSql(), auditParams);
  return result;
}
function publicRoleRow(row, user) {
  return {
    userId: String(row.user_id),
    name: String((user && user.name) || ""),
    form: Number((user && user.form) || 0),
    status: String(row.status || ""),
    fullName: String(row.full_name || ""),
    school: String(row.school || ""),
    subjects: rolesCore.parseList(row.subjects),
    forms: rolesCore.parseList(row.forms).map(Number),
    message: String(row.message || ""),
    appliedAt: row.applied_at || null,
    decidedBy: row.decided_by || "",
    decidedAt: row.decided_at || null,
    note: String(row.note || "")
  };
}

async function handle(req, res, url, me) {
  const u = new URL(url, "http://x");
  const p = u.pathname;
  if (!/^\/api\/role\/(code|apply)$/.test(p)) return false;
  if (req.method !== "POST") { json(res, 405, { error: "Not allowed" }); return true; }
  if (!/application\/json/i.test(String((req.headers && req.headers["content-type"]) || ""))) {
    json(res, 415, { error: "Bad request" });
    return true;
  }
  if (!guard(req, res)) return true;
  let body;
  try { body = await readJson(req, 12000); }
  catch (error) { json(res, error && error.status === 413 ? 413 : 400, { error: error && error.status === 413 ? "Request too large" : "Bad request" }); return true; }

  if (p === "/api/role/code") {
    const email = String(body.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) {
      json(res, 200, { ok: true, message: "If that email can be used, a confirmation code has been sent." });
      return true;
    }
    const lim = await limitPair(req, email, "role-code", 3, 36e5, 20, 36e5);
    if (lim.limited) { json(res, 429, { error: "Too many confirmation requests. Please try again later." }); return true; }
    try {
      await rolesCore.issueCode(email);
    } catch (error) {
      console.error("Role confirmation email failed:", error && error.message);
      json(res, 503, { error: "Email is not set up on this server yet." });
      return true;
    }
    json(res, 200, { ok: true, message: "If that email can be used, a confirmation code has been sent." });
    return true;
  }

  if (!me) { json(res, 401, { error: "Please log in first" }); return true; }
  if (isAdminUser(me)) { json(res, 400, { error: "This account already has the admin role" }); return true; }
  const lim = await limitPair(req, me.id, "role-apply", 5, 36e5, 20, 36e5);
  if (lim.limited) { json(res, 429, { error: "Too many applications. Please try again later." }); return true; }
  const fullName = safeStr(body.fullName, 80);
  const school = safeStr(body.school, 120);
  const message = safeStr(body.message, 500);
  const subjects = normalizeSubjects(body.subjects);
  const forms = normalizeForms(body.forms);
  if (fullName.length < 2 || !school || !message || !subjects.length || !forms.length) {
    json(res, 400, { error: "Please complete your name, school, message, subjects and forms." });
    return true;
  }
  const confirmed = await rolesCore.checkCode(me.email, body.code);
  if (!confirmed.ok) {
    const status = confirmed.reason === "attempts" ? 429 : 400;
    json(res, status, { error: confirmed.reason === "attempts" ? "Too many code attempts. Please request a new code." : "Check the 6-digit confirmation code and try again." });
    return true;
  }
  const existing = await db.one("SELECT status FROM teacher_roles WHERE user_id=$1", [String(me.id)]);
  if (existing && ["approved", "suspended"].includes(String(existing.status))) {
    json(res, 409, { error: "This account already has an active role." });
    return true;
  }
  const fromStatus = String((existing && existing.status) || "");
  await writeChange(
    `INSERT INTO teacher_roles (user_id,status,full_name,school,subjects,forms,message,applied_at,decided_by,decided_at,note)
     VALUES ($1,'pending',$2,$3,$4::jsonb,$5::jsonb,$6,now(),NULL,NULL,'')
     ON CONFLICT (user_id) DO UPDATE SET status='pending', full_name=EXCLUDED.full_name, school=EXCLUDED.school,
       subjects=EXCLUDED.subjects, forms=EXCLUDED.forms, message=EXCLUDED.message, applied_at=now(),
       decided_by=NULL, decided_at=NULL, note=''`,
    [String(me.id), fullName, school, JSON.stringify(subjects), JSON.stringify(forms), message],
    [String(me.id), String(me.id), "apply", fromStatus, "pending", message]
  );
  json(res, 200, { ok: true, status: "pending", subjects, forms });
  return true;
}

async function handleAdmin(req, res, url, me) {
  const u = new URL(url, "http://x");
  const p = u.pathname;
  if (!p.startsWith("/api/teacher/role")) return false;
  if (!me) { json(res, 401, { error: "Please log in first" }); return true; }
  if (!isAdminUser(me)) { json(res, 403, { error: "Only the admin can change roles" }); return true; }
  const lim = await limitPair(req, me.id, "role-admin", 60, 60000, 120, 60000);
  if (lim.limited) { json(res, 429, { error: "Too many requests, please wait a minute" }); return true; }

  if (req.method === "GET" && p === "/api/teacher/roles") {
    const result = await db.query(
      "SELECT user_id,status,full_name,school,subjects,forms,message,applied_at,decided_by,decided_at,note FROM teacher_roles ORDER BY (status='pending') DESC, applied_at DESC"
    );
    const rows = (result && result.rows) || [];
    const items = [];
    for (const row of rows) {
      const user = typeof auth.userById === "function" ? await auth.userById(row.user_id).catch(() => null) : null;
      items.push(publicRoleRow(row, user));
    }
    json(res, 200, { items, pending: items.filter(item => item.status === "pending").length });
    return true;
  }

  if (req.method !== "POST") { json(res, 405, { error: "Not allowed" }); return true; }
  if (!/application\/json/i.test(String((req.headers && req.headers["content-type"]) || ""))) {
    json(res, 415, { error: "Bad request" });
    return true;
  }
  if (!guard(req, res)) return true;
  if (p !== "/api/teacher/role/decide") { json(res, 404, { error: "Not found" }); return true; }
  let body;
  try { body = await readJson(req, 12000); }
  catch (error) { json(res, error && error.status === 413 ? 413 : 400, { error: error && error.status === 413 ? "Request too large" : "Bad request" }); return true; }
  const userId = safeStr(body.userId, 120);
  const action = safeStr(body.action, 20);
  const note = safeStr(body.note, 500);
  if (!userId || !["approve", "reject", "suspend", "reinstate"].includes(action)) {
    json(res, 400, { error: "Invalid role decision." });
    return true;
  }
  const row = await db.one("SELECT status FROM teacher_roles WHERE user_id=$1", [userId]);
  if (!row) { json(res, 404, { error: "Application not found." }); return true; }
  const fromStatus = String(row.status || "");
  let toStatus = action;
  let subjects = null;
  if (action === "approve") {
    subjects = normalizeSubjects(body.subjects);
    if (!subjects.length) { json(res, 400, { error: "Choose at least one valid subject." }); return true; }
  }
  if (action === "reject" && !note) { json(res, 400, { error: "A note is required to reject an application." }); return true; }
  if (action === "approve") toStatus = "approved";
  if (action === "reject") toStatus = "rejected";
  if (action === "suspend") toStatus = "suspended";
  if (action === "reinstate") toStatus = "approved";

  const updateSql = subjects
    ? "UPDATE teacher_roles SET status=$2::text, subjects=$3::jsonb, decided_by=$4, decided_at=now(), note=$5 WHERE user_id=$1"
    : "UPDATE teacher_roles SET status=$2::text, decided_by=$3, decided_at=now(), note=$4 WHERE user_id=$1";
  const updateParams = subjects
    ? [userId, toStatus, JSON.stringify(subjects), String(me.id), note]
    : [userId, toStatus, String(me.id), note];
  await writeChange(
    updateSql,
    updateParams,
    [userId, String(me.id), action, fromStatus, toStatus, note]
  );
  // Optional decision email (skip silently if mail not configured).
  try {
    const target = typeof auth.userById === "function" ? await auth.userById(userId).catch(() => null) : null;
    const to = target && target.email ? String(target.email) : "";
    if (to && mail.status().ok) {
      const subject = "Favour Solutions teacher account update";
      const statusLine = toStatus === "approved" ? "Your teacher account has been approved."
        : toStatus === "rejected" ? "Your teacher application was not approved."
        : toStatus === "suspended" ? "Your teacher account has been suspended."
        : "Your teacher account status has been updated.";
      const bodyText = statusLine + (note ? "\n\nNote: " + note : "") + (toStatus === "approved" ? "\n\nYou can now log in at the teacher portal." : "");
      await mail.send({ to, subject, text: bodyText, html: "<p>" + bodyText.replace(/\n/g,"<br>") + "</p>" });
    }
  } catch (e) { console.error("Role decision email failed:", e && e.message); }
  json(res, 200, { ok: true, userId, status: toStatus, subjects: subjects || rolesCore.parseList(row.subjects) });
  return true;
}

module.exports = { handle, handleAdmin, _test: { normalizeSubjects, normalizeForms, publicRoleRow } };
