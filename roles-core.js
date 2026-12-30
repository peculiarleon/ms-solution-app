"use strict";
const crypto = require("crypto");
const db = require("./db.js");
const mail = require("./mail.js");

const CODE_MS = 15 * 60000;
const MAX_ATTEMPTS = 5;
const normalizeEmail = value => String(value || "").trim().toLowerCase();
const sha = value => crypto.createHash("sha256").update(String(value)).digest("hex");

function adminEmail() {
  return normalizeEmail(process.env.ADMIN_EMAIL || process.env.TEACHER_EMAIL || "peculiarleonard@gmail.com");
}
function isAdmin(user) {
  return Boolean(user && user.email && normalizeEmail(user.email) === adminEmail());
}
function parseList(value) {
  if (Array.isArray(value)) return value.map(v => String(v).trim()).filter(Boolean);
  if (value == null || value === "") return [];
  if (typeof value === "object") return Object.keys(value).filter(k => value[k]);
  const text = String(value).trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed.map(v => String(v).trim()).filter(Boolean);
  } catch {}
  return text.split(/[\s,;]+/).map(v => v.trim()).filter(Boolean);
}
function decorate(user, row) {
  if (!user) return null;
  const out = Object.assign({}, user);
  if (row) {
    out.role_status = String(row.status || "");
    out.role_subjects = parseList(row.subjects);
    out.role_school = String(row.school || "");
    out.role_full_name = String(row.full_name || "");
    out.role_forms = parseList(row.forms).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 4);
    out.role_note = String(row.note || "");
  }
  return out;
}
async function loadRole(userId) {
  if (!userId) return null;
  return db.one(
    "SELECT status, subjects, school, full_name, forms, applied_at, decided_by, decided_at, note FROM teacher_roles WHERE user_id=$1",
    [String(userId)]
  );
}
async function decorateUser(user) {
  return decorate(user, await loadRole(user && user.id));
}
async function decorateUsers(users) {
  let rows = [];
  try {
    const result = await db.query(
      "SELECT user_id, status, subjects, school, full_name, forms, applied_at, decided_by, decided_at, note FROM teacher_roles"
    );
    rows = (result && result.rows) || [];
  } catch {}
  const map = new Map(rows.map(row => [String(row.user_id), row]));
  return (users || []).map(user => decorate(user, map.get(String(user && user.id))));
}
function isTeacher(user) {
  if (isAdmin(user)) return true;
  return Boolean(user && user.role_status === "approved");
}
function teacherSubjects(user) {
  if (isAdmin(user)) return ["*"];
  if (!isTeacher(user)) return [];
  return parseList(user && user.role_subjects);
}
function isStudent(user) {
  return Boolean(user && !isAdmin(user) && !user.role_status);
}
function roleLabel(user) {
  if (isAdmin(user)) return "admin";
  if (isTeacher(user)) return "teacher";
  const status = String((user && user.role_status) || "");
  return ["pending", "rejected", "suspended"].includes(status) ? status : "student";
}
function roleHint(user) {
  return {
    role: roleLabel(user),
    status: String((user && user.role_status) || "student"),
    subjects: isTeacher(user) ? teacherSubjects(user) : [],
    school: isTeacher(user) ? String((user && user.role_school) || "") : "",
    note: ["rejected", "suspended"].includes(String((user && user.role_status) || "")) ? String((user && user.role_note) || "") : ""
  };
}
function canReviewSubject(user, subjectId) {
  if (isAdmin(user)) return true;
  if (!isTeacher(user)) return false;
  const subjects = teacherSubjects(user);
  const want = String(subjectId || "");
  return subjects.includes("*") || subjects.includes(want) || (subjects.includes("comm") && (want === "commerce" || want === "accounts"));
}
async function issueCode(emailRaw) {
  const email = normalizeEmail(emailRaw);
  if (!email || !mail.status().ok) return false;
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  const codeHash = sha(code);
  await db.query(
    `INSERT INTO role_email_codes (email, code_hash, attempts, expires_at, created_at, used_at)
     VALUES ($1,$2,0,$3,now(),NULL)
     ON CONFLICT (email) DO UPDATE SET code_hash=EXCLUDED.code_hash, attempts=0, expires_at=EXCLUDED.expires_at, created_at=now(), used_at=NULL`,
    [email, codeHash, new Date(Date.now() + CODE_MS)]
  );
  const sent = await mail.send({
    to: email,
    subject: "Confirm your email for Favour Solutions",
    text: "Your 6-digit confirmation code is " + code + ". It expires in 15 minutes. If you did not request this, you can ignore this email.",
    html: "<p>Your 6-digit confirmation code is <b>" + code + "</b>. It expires in 15 minutes. If you did not request this, you can ignore this email.</p>"
  });
  if (!sent) {
    await db.query("DELETE FROM role_email_codes WHERE email=$1 AND used_at IS NULL", [email]).catch(() => {});
    return false;
  }
  return true;
}
async function checkCode(emailRaw, codeRaw) {
  const email = normalizeEmail(emailRaw);
  const code = String(codeRaw || "").trim();
  if (!email || !/^\d{6}$/.test(code)) return { ok: false, reason: "invalid" };
  const row = await db.one(
    "SELECT code_hash, attempts, expires_at FROM role_email_codes WHERE email=$1 AND used_at IS NULL",
    [email]
  );
  if (!row) return { ok: false, reason: "missing" };
  if (new Date(row.expires_at).getTime() <= Date.now()) return { ok: false, reason: "expired" };
  if (Number(row.attempts) >= MAX_ATTEMPTS) return { ok: false, reason: "attempts" };
  const expected = String(row.code_hash || "");
  const actual = sha(code);
  if (expected.length !== actual.length) {
    await db.query("UPDATE role_email_codes SET attempts=attempts+1 WHERE email=$1", [email]);
    return { ok: false, reason: "bad" };
  }
  let matched = false;
  try { matched = crypto.timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(actual, "hex")); } catch {}
  if (!matched) {
    await db.query("UPDATE role_email_codes SET attempts=attempts+1 WHERE email=$1", [email]);
    return { ok: false, reason: "bad" };
  }
  await db.query("UPDATE role_email_codes SET used_at=now() WHERE email=$1", [email]);
  return { ok: true };
}

module.exports = {
  adminEmail,
  decorate,
  decorateUser,
  decorateUsers,
  isAdmin,
  isTeacher,
  isStudent,
  teacherSubjects,
  canReviewSubject,
  roleLabel,
  roleHint,
  issueCode,
  checkCode,
  parseList
};
