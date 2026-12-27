/* Accounts, password reset by email, saved work and stateless login sessions.
   Users, password-reset tokens and saved lessons are stored in PostgreSQL.
   The session cookie is a signed HS256 JWT checked against the user row on
   every request, so every Vercel invocation can validate it independently. */
const crypto = require("crypto");
const { promisify } = require("util");
const bcrypt = require("bcryptjs");
const mail = require("./mail.js");
const db = require("./db.js");
const pdf = require("./pdf.js");
const { clientIp, isSecure, originOf } = require("./lib_http.js");
const { limitIp, limitPair, hit } = require("./rate-limit.js");
const roles = require("./roles-core.js");

const scrypt = promisify(crypto.scrypt);
const DAY = 864e5, SAVE_DAYS = 7, SESSION_DAYS = 30, FORM_SWITCH_LIMIT = 2;
const BCRYPT_ROUNDS = Math.max(10, Math.min(14, Number(process.env.BCRYPT_ROUNDS) || 12));
const DUMMY_HASH = bcrypt.hashSync("favour-solutions-invalid-password", 10);
const sha = value => crypto.createHash("sha256").update(String(value)).digest("hex");
const rid = n => crypto.randomBytes(n).toString("hex");
const normalizeEmail = value => String(value || "").trim().toLowerCase();
const okEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 120;

const SESSION_SECRET_KEY = "session_secret_v1";
let sessionSecretPromise = null;

async function jwtSecret() {
  const configured = String(process.env.JWT_SECRET || process.env.AUTH_SECRET || "").trim();
  if (configured) return Buffer.from(configured, "utf8");
  if (!sessionSecretPromise) {
    sessionSecretPromise = (async () => {
      const usable = row => row && row.value && (typeof row.value === "object" ? row.value.secret : row.value);
      const row = await db.one("SELECT value FROM app_meta WHERE key = $1", [SESSION_SECRET_KEY]);
      if (usable(row)) return Buffer.from(String(usable(row)), "utf8");
      const generated = crypto.randomBytes(48).toString("hex");
      const inserted = await db.one(
        "INSERT INTO app_meta (key,value) VALUES ($1,jsonb_build_object('secret',$2::text)) ON CONFLICT (key) DO NOTHING RETURNING value",
        [SESSION_SECRET_KEY, generated]
      );
      if (usable(inserted)) {
        console.warn("JWT_SECRET is not set; using the session secret stored in PostgreSQL.");
        return Buffer.from(String(usable(inserted)), "utf8");
      }
      const again = await db.one("SELECT value FROM app_meta WHERE key = $1", [SESSION_SECRET_KEY]);
      if (usable(again)) return Buffer.from(String(usable(again)), "utf8");
      throw new Error("Could not initialise the session secret in PostgreSQL.");
    })().catch(error => {
      sessionSecretPromise = null;
      throw error;
    });
  }
  return sessionSecretPromise;
}

const b64 = value => Buffer.from(value).toString("base64url");
const fromB64 = value => Buffer.from(value, "base64url").toString("utf8");

async function signJWT(payload) {
  const header = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64(JSON.stringify(payload));
  const signature = crypto.createHmac("sha256", await jwtSecret()).update(header + "." + body).digest("base64url");
  return header + "." + body + "." + signature;
}

async function readToken(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  let header, payload;
  try {
    header = JSON.parse(fromB64(parts[0]));
    payload = JSON.parse(fromB64(parts[1]));
  } catch {
    return null;
  }
  if (!header || header.alg !== "HS256" || header.typ !== "JWT") return null;
  const expected = crypto.createHmac("sha256", await jwtSecret()).update(parts[0] + "." + parts[1]).digest("base64url");
  const got = Buffer.from(parts[2], "utf8"), want = Buffer.from(expected, "utf8");
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  const now = Math.floor(Date.now() / 1000);
  if (!payload || payload.iss !== "favour-solutions" || !payload.sub) return null;
  if (!Number.isInteger(payload.exp) || payload.exp <= now) return null;
  if (payload.iat && payload.iat > now + 60) return null;
  return payload;
}

async function makeToken(user) {
  const now = Math.floor(Date.now() / 1000);
  return signJWT({
    iss: "favour-solutions",
    sub: String(user.id),
    sv: Number(user.session_version) || 0,
    iat: now,
    exp: now + SESSION_DAYS * 86400,
    jti: rid(8)
  });
}

const parseCookies = req => {
  const out = {};
  String((req.headers && req.headers.cookie) || "").split(/;\s*/).forEach(p => {
    const i = p.indexOf("=");
    if (i < 1) return;
    const k = p.slice(0, i).trim();
    const v = p.slice(i + 1);
    if (!k) return;
    try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
  });
  return out;
};
const cookie = req => parseCookies(req).fs_session || "";

function cookieAttrs(req, maxAge) {
  const parts = [
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=" + maxAge
  ];
  if (isSecure(req)) parts.push("Secure");
  return parts.join("; ");
}

function sessionCookie(req, token) {
  const maxAge = token ? SESSION_DAYS * 86400 : 0;
  const expires = token ? new Date(Date.now() + maxAge * 1000).toUTCString() : "Thu, 01 Jan 1970 00:00:00 GMT";
  return "fs_session=" + encodeURIComponent(token || "") + "; " + cookieAttrs(req, maxAge) + "; Expires=" + expires;
}

function csrfCookie(req, value) {
  const maxAge = SESSION_DAYS * 86400;
  // Not HttpOnly: JS must read and echo it in a header (double-submit CSRF defense)
  const parts = ["fs_csrf=" + encodeURIComponent(value || ""), "Path=/", "SameSite=Lax", "Max-Age=" + maxAge];
  if (isSecure(req)) parts.push("Secure");
  return parts.join("; ");
}

function ensureCsrf(req, res) {
  const cookies = parseCookies(req);
  let token = String(cookies.fs_csrf || "");
  if (!/^[a-f0-9]{32,128}$/i.test(token)) {
    token = crypto.randomBytes(32).toString("hex");
    // set cookie (may be overwritten later when also setting session)
    res.__csrfSet = csrfCookie(req, token);
  }
  return token;
}

function sameOrigin(req) {
  const h = req.headers || {};
  const origin = String(h.origin || "").trim();
  const referer = String(h.referer || "").trim();
  const expected = originOf(req);
  if (origin) {
    try { return new URL(origin).origin === expected; } catch { return false; }
  }
  if (referer) {
    try { return new URL(referer).origin === expected; } catch { return false; }
  }
  // Non-browser/server-to-server calls without origin: allow only when no cookies present.
  return !String(h.cookie || "");
}

function csrfOk(req) {
  const cookies = parseCookies(req);
  const cookieToken = String(cookies.fs_csrf || "");
  const header = String((req.headers && (req.headers["x-csrf-token"] || req.headers["x-xsrf-token"])) || "");
  if (!cookieToken || !header) return false;
  if (cookieToken.length !== header.length) return false;
  try { return crypto.timingSafeEqual(Buffer.from(cookieToken), Buffer.from(header)); } catch { return false; }
}

function securityOk(req, res) {
  // CSRF protection for state-changing requests (double-submit cookie + same-origin)
  if (!sameOrigin(req)) { json(res, 403, { error: "Invalid request origin" }); return false; }
  if (!csrfOk(req)) { json(res, 403, { error: "Security check failed. Please refresh and try again." }); return false; }
  return true;
}

function mergeCookies(...values) {
  const out = [];
  values.forEach(v => { if (!v) return; if (Array.isArray(v)) v.forEach(x=>x&&out.push(x)); else out.push(v); });
  return out.length ? { "Set-Cookie": out } : {};
}

const json = (res, status, object, headers) => {
  const h = Object.assign({ "Content-Type": "application/json", "Cache-Control": "no-store" }, headers || {});
  res.writeHead(status, h);
  res.end(JSON.stringify(object));
};

async function body(req) {
  const pre = req.body;
  if (pre && typeof pre === "object") return pre;
  if (typeof pre === "string" && pre.trim()) { try { return JSON.parse(pre); } catch { const e=new Error("Bad request"); e.status=400; throw e; } }
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 60000) { const e=new Error("Request too large"); e.status=413; throw e; }
  }
  if (!text.trim()) return {};
  try { return JSON.parse(text); } catch { const e=new Error("Bad request"); e.status=400; throw e; }
}

function rowToUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    points: Number(row.points) || 0,
    account_type: row.account_type || "student",
    form: Number(row.form) || 0,
    session_version: Number(row.session_version) || 0,
    form_switches_used: Math.max(0, Number(row.form_switch_count) || 0),
    created: row.created_at ? new Date(row.created_at).getTime() : 0
  };
}
function formSwitchFields(user) {
  const used = Math.max(0, Number(user && user.form_switches_used) || 0);
  return {
    form_switches_used: used,
    form_switch_limit: FORM_SWITCH_LIMIT,
    form_switches_left: Math.max(0, FORM_SWITCH_LIMIT - used)
  };
}
const pub = user => Object.assign({
  id: user.id,
  name: user.name,
  email: user.email,
  points: user.points || 0,
  form: user.form || 0,
  account_type: user.account_type || "student",
  teacher: roles.isTeacher(user),
  admin: roles.isAdmin(user)
}, formSwitchFields(user), roles.roleHint(user));

async function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

async function verifyPassword(password, stored) {
  const value = String(stored || "");
  if (!value) return { ok: false, needsRehash: false };
  if (value.startsWith("$2")) {
    return { ok: await bcrypt.compare(password, value), needsRehash: false };
  }
  if (value.startsWith("scrypt$")) {
    const parts = value.split("$");
    if (parts.length !== 3 || !parts[1] || !parts[2]) return { ok: false, needsRehash: false };
    const expected = Buffer.from(parts[2], "hex");
    if (!expected.length) return { ok: false, needsRehash: false };
    const actual = await scrypt(password, parts[1], expected.length);
    if (actual.length !== expected.length) return { ok: false, needsRehash: false };
    const ok = crypto.timingSafeEqual(actual, expected);
    return { ok, needsRehash: ok };
  }
  return { ok: false, needsRehash: false };
}

async function getUsers() {
  const result = await db.query("SELECT id,name,email,points,form,session_version,account_type,created_at FROM users ORDER BY name,email");
  return roles.decorateUsers(result.rows.map(rowToUser));
}

async function userById(id) {
  const row = await db.one(
    "SELECT id,name,email,points,form,session_version,account_type,created_at FROM users WHERE id = $1",
    [String(id)]
  );
  return row ? roles.decorateUser(rowToUser(row)) : null;
}

async function setForm(id, form) {
  await db.query("UPDATE users SET form = $2 WHERE id = $1", [String(id), Number(form)]);
}

async function formSwitchCount(id) {
  const row = await db.one("SELECT form_switch_count FROM users WHERE id = $1", [String(id)]);
  return row ? Math.max(0, Number(row.form_switch_count) || 0) : 0;
}

async function attachFormSwitchCount(user) {
  if (!user) return user;
  user.form_switches_used = await formSwitchCount(user.id);
  return user;
}

async function switchForm(id, form) {
  const target = Number(form);
  if (!Number.isInteger(target) || target < 1 || target > 4) {
    return { ok: false, status: 400, error: "Please choose Form 1, Form 2, Form 3 or Form 4.", form: 0, used: 0 };
  }
  const row = await db.one(
    `UPDATE users
     SET form = $2,
         form_switch_count = CASE WHEN form = 0 THEN form_switch_count ELSE form_switch_count + 1 END
     WHERE id = $1 AND form <> $2 AND (form = 0 OR form_switch_count < $3)
     RETURNING form, form_switch_count`,
    [String(id), target, FORM_SWITCH_LIMIT]
  );
  if (row) {
    return { ok: true, form: Number(row.form) || target, used: Math.max(0, Number(row.form_switch_count) || 0) };
  }
  const current = await db.one("SELECT form, form_switch_count FROM users WHERE id = $1", [String(id)]);
  if (!current) return { ok: false, status: 404, error: "Account not found.", form: 0, used: 0 };
  const currentForm = Number(current.form) || 0;
  const used = Math.max(0, Number(current.form_switch_count) || 0);
  if (currentForm === target) {
    return { ok: false, status: 400, error: "You are already in Form " + target + ".", form: currentForm, used };
  }
  if (currentForm && used >= FORM_SWITCH_LIMIT) {
    return {
      ok: false, status: 409,
      error: "You can only switch forms twice. Please ask your teacher to change your form again.",
      form: currentForm, used
    };
  }
  return { ok: false, status: 409, error: "Could not switch your form right now. Please try again.", form: currentForm, used };
}

async function award(id, amount) {
  const delta = Math.trunc(Number(amount) || 0);
  if (!delta) {
    const user = await userById(id);
    return user ? user.points : null;
  }
  const row = await db.one(
    "UPDATE users SET points = GREATEST(0, points + $2) WHERE id = $1 RETURNING points",
    [String(id), delta]
  );
  return row ? Number(row.points) : null;
}

async function ensureLoaded() {
  await db.ready();
}

async function who(req) {
  const payload = await readToken(cookie(req));
  if (!payload) return null;
  const user = await userById(payload.sub);
  if (!user || Number(user.session_version) !== Number(payload.sv)) return null;
  return user;
}

async function store(name, value) {
  const key = String(name).replace(/\.json$/, "");
  await db.query(
    "INSERT INTO kv_store (key,value,updated_at) VALUES ($1,$2::jsonb,now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()",
    [key, value]
  );
}

async function read(name, fallback) {
  const key = String(name).replace(/\.json$/, "");
  const row = await db.one("SELECT value FROM kv_store WHERE key = $1", [key]);
  return row && row.value != null ? row.value : fallback;
}

const teacherEmail = () => normalizeEmail(process.env.TEACHER_EMAIL || "peculiarleonard@gmail.com");
const adminEmail = () => roles.adminEmail();
function isTeacher(user) {
  if (roles.isAdmin(user)) return true;
  if (user && user.account_type === "teacher" && user.role_status === "approved") return true;
  return false;
}
function isAdmin(user) {
  return roles.isAdmin(user);
}
function isStudent(user) {
  return roles.isStudent(user);
}
function teacherSubjects(user) {
  return roles.teacherSubjects(user);
}

const AUTH_GENERIC_RESET = "If an account matches that email address, password reset instructions are available. Check your email for the next step.";
function baseUrl(req) {
  const configured = String(process.env.PUBLIC_URL || "").trim().replace(/\/$/, "");
  if (configured) return configured;
  const proto = String((req.headers && req.headers["x-forwarded-proto"]) || "").split(",")[0].trim() ||
    (req.socket && req.socket.encrypted ? "https" : "http");
  const host = String((req.headers && (req.headers["x-forwarded-host"] || req.headers.host)) || "localhost").split(",")[0].trim();
  return proto + "://" + host;
}

async function handleInner(req, res, url) {
  const parsed = new URL(url, "http://x"), pathname = parsed.pathname, method = req.method;
  const ip = clientIp(req) || "unknown";
  if (!/^\/api\/(register|login|logout|me|form|forgot|reset|saved)$/.test(pathname)) return false;

  // basic method guards
  if (pathname === "/api/me" && method !== "GET") { json(res, 405, { error: "Not allowed" }); return true; }
  if (pathname === "/api/saved" && !["GET","POST","DELETE"].includes(method)) { json(res, 405, { error: "Not allowed" }); return true; }
  if (["/api/register","/api/login","/api/logout","/api/form","/api/forgot","/api/reset"].includes(pathname) && method !== "POST") {
    json(res, 405, { error: "Not allowed" }); return true;
  }

  const csrfToken = ensureCsrf(req, res);
  const csrfSet = res.__csrfSet;

  if (method === "POST" && !/application\/json/i.test(req.headers["content-type"] || "")) {
    // allow empty logout body from same-origin clients; others must be json
    if (!(pathname === "/api/logout" && !String(req.headers["content-type"]||"").trim())) {
      json(res, 415, { error: "Bad request" }, mergeCookies(csrfSet));
      return true;
    }
  }

  let input = {};
  if (method === "POST") {
    try { input = await body(req); }
    catch (e) { json(res, e && e.status === 413 ? 413 : 400, { error: e && e.status === 413 ? "Request too large" : "Bad request" }, mergeCookies(csrfSet)); return true; }
    if (!securityOk(req, res)) return true;
  }

  if (pathname === "/api/me" && method === "GET") {
    const user = await who(req);
    if (user) await attachFormSwitchCount(user);
    json(res, 200, { user: user ? pub(user) : null, csrf: csrfToken }, mergeCookies(csrfSet));
    return true;
  }

  if (pathname === "/api/form" && method === "POST") {
    const user = await who(req);
    if (!user) return json(res, 401, { error: "Please log in first" }, mergeCookies(csrfSet)), true;
    if (!roles.isStudent(user)) return json(res, 403, { error: "Only student accounts can switch forms." }, mergeCookies(csrfSet)), true;
    const lim = await limitPair(req, user.id, "form-switch", 10, 60000, 60, 60000);
    if (lim.limited) return json(res, 429, { error: "Too many form changes. Please wait a moment." }, mergeCookies(csrfSet)), true;
    const previousForm = Number(user.form) || 0;
    const result = await switchForm(user.id, input.form);
    if (!result.ok) {
      return json(res, result.status, Object.assign({
        error: result.error,
        form: result.form
      }, formSwitchFields({ form_switches_used: result.used })), mergeCookies(csrfSet)), true;
    }
    user.form = result.form;
    user.form_switches_used = result.used;
    json(res, 200, {
      ok: true,
      user: pub(user),
      form: user.form,
      from: previousForm,
      changed: previousForm !== user.form
    }, mergeCookies(csrfSet));
    return true;
  }

  if (pathname === "/api/register" && method === "POST") {
    const name = String(input.name || "").trim().slice(0, 60);
    const email = normalizeEmail(input.email);
    const password = String(input.password || "");
    const form = Number(input.form);
    const safeForm = Number.isInteger(form) && form >= 1 && form <= 4 ? form : 0;
    if (!name || name.length < 2) return json(res, 400, { error: "Please enter your name" }, mergeCookies(csrfSet)), true;
    if (!okEmail(email)) return json(res, 400, { error: "Please enter a valid email address" }, mergeCookies(csrfSet)), true;
    if (password.length < 8) return json(res, 400, { error: "Your password must have at least 8 characters" }, mergeCookies(csrfSet)), true;
    if (password.length > 200) return json(res, 400, { error: "Your password is too long" }, mergeCookies(csrfSet)), true;
    const rl = await limitPair(req, null, "register", 5, 36e5, 30, 36e5, { failClosed: true });
    if (rl.limited) return json(res, 429, { error: "Too many attempts. Please try again later" }, mergeCookies(csrfSet)), true;

    try {
      const existing = await db.one("SELECT 1 FROM users WHERE lower(email) = lower($1)", [email]);
      if (existing) return json(res, 409, { error: "An account with this email already exists. Please log in" }, mergeCookies(csrfSet)), true;
      if (email === adminEmail()) {
        const confirmed = await roles.checkCode(email, input.code);
        if (!confirmed.ok) {
          const tooMany = confirmed.reason === "attempts";
          return json(res, tooMany ? 429 : 428, {
            error: tooMany ? "Too many confirmation attempts. Please request a new code." : "This email needs a confirmation code before an account can be created.",
            needsCode: true
          }, mergeCookies(csrfSet)), true;
        }
      }
      const password_hash = await hashPassword(password);
      const row = await db.one(
        `INSERT INTO users (id,email,name,password_hash,form,points,session_version)
         VALUES ($1,$2,$3,$4,$5,0,0)
         RETURNING id,name,email,points,form,session_version,created_at`,
        [rid(12), email, name, password_hash, safeForm]
      );
      const user = await userById(row.id) || rowToUser(row);
      const csrf = crypto.randomBytes(32).toString("hex");
      json(res, 200, { user: pub(user), csrf }, mergeCookies(csrfSet, csrfCookie(req, csrf), sessionCookie(req, await makeToken(user))));
      return true;
    } catch (error) {
      if (error && error.code === "23505") {
        json(res, 409, { error: "An account with this email already exists. Please log in" }, mergeCookies(csrfSet));
        return true;
      }
      console.error("Registration failed:", error && (error.stack || error));
      json(res, 500, { error: "Could not create your account right now. Please try again." }, mergeCookies(csrfSet));
      return true;
    }
  }

  if (pathname === "/api/login" && method === "POST") {
    const email = normalizeEmail(input.email);
    // per-user strict limit keyed by normalized email (no account enumeration in response); high per-IP backstop
    const emailKey = okEmail(email) ? email : "invalid";
    const ul = await hit("login:user:" + emailKey, 15 * 60000, 10, { failClosed: true });
    const il = await limitIp(req, "login:ip", 120, 15 * 60000, { failClosed: true });
    if (ul.limited || il.limited) return json(res, 429, { error: "Too many attempts. Please wait a minute and try again" }, mergeCookies(csrfSet)), true;
    const password = String(input.password || "");
    if (!okEmail(email) || !password || password.length > 200) {
      await bcrypt.compare(password || "x", DUMMY_HASH);
      return json(res, 401, { error: "Incorrect email or password" }, mergeCookies(csrfSet)), true;
    }
    try {
      const row = await db.one(
        "SELECT id,name,email,password_hash,points,form,session_version,account_type,created_at FROM users WHERE lower(email) = lower($1)",
        [email]
      );
      if (!row) {
        await bcrypt.compare(password, DUMMY_HASH);
        return json(res, 401, { error: "Incorrect email or password" }, mergeCookies(csrfSet)), true;
      }
      const verified = await verifyPassword(password, row.password_hash);
      if (!verified.ok) return json(res, 401, { error: "Incorrect email or password" }, mergeCookies(csrfSet)), true;
      if (verified.needsRehash) {
        const upgraded = await hashPassword(password);
        await db.query("UPDATE users SET password_hash = $2 WHERE id = $1", [row.id, upgraded]);
      }
      const user = await userById(row.id) || rowToUser(row);
      await attachFormSwitchCount(user);
      const csrf = crypto.randomBytes(32).toString("hex");
      json(res, 200, { user: pub(user), csrf }, mergeCookies(csrfSet, csrfCookie(req, csrf), sessionCookie(req, await makeToken(user))));
      return true;
    } catch (error) {
      console.error("Login failed:", error && (error.stack || error));
      json(res, 500, { error: "Could not sign you in right now. Please try again." }, mergeCookies(csrfSet));
      return true;
    }
  }

  if (pathname === "/api/logout" && method === "POST") {
    const csrf = crypto.randomBytes(32).toString("hex");
    json(res, 200, { ok: true }, mergeCookies(csrfSet, csrfCookie(req, csrf), sessionCookie(req, "")));
    return true;
  }

  if (pathname === "/api/forgot" && method === "POST") {
    const email = normalizeEmail(input.email);
    const ul = await hit("forgot:user:" + (okEmail(email) ? email : "invalid"), 10 * 60000, 5, { failClosed: true });
    const il = await limitIp(req, "forgot:ip", 60, 10 * 60000, { failClosed: true });
    if (ul.limited || il.limited) return json(res, 429, { error: "Too many requests. Please try again in a few minutes" }, mergeCookies(csrfSet)), true;
    const started = Date.now();
    try {
      if (okEmail(email)) {
        const user = await db.one("SELECT id,name,email FROM users WHERE lower(email) = lower($1)", [email]);
        if (user) {
          await db.query("DELETE FROM password_resets WHERE user_id = $1 OR expires_at <= now()", [user.id]);
          const token = rid(32);
          await db.query(
            "INSERT INTO password_resets (token_hash,user_id,expires_at) VALUES ($1,$2,$3)",
            [sha(token), user.id, new Date(Date.now() + 36e5)]
          );
          const link = baseUrl(req) + "/?reset=" + token;
          const esc = value => String(value).replace(/[&<>\"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[char]));
          const mailStatus = mail.status();
          if (mailStatus.ok) {
            // send in background; do not reveal outcome
            mail.send({
              to: user.email,
              subject: "Reset your Favour Solutions password",
              text: "Hello " + user.name + ",\nOpen this link to choose a new password (valid for 1 hour):\n" + link + "\nIf you did not ask for this, you can ignore this email.",
              html: '<div style="font-family:Arial,sans-serif;max-width:520px"><h2>Favour Solutions - ATGSS2026</h2><p>Hello ' + esc(user.name) + ',</p><p>We received a request to reset your password. Click the button below to choose a new one. The link works for 1 hour.</p><p><a href="' + link + '" style="background:#2b59d9;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">Reset my password</a></p><p>If the button does not work, copy this link into your browser:<br>' + link + '</p><p>If you did not ask for this, you can safely ignore this email.</p></div>'
            }).catch(error => console.error("Could not send reset email:", error.message));
          } else {
            // no mail configured: do not reveal account existence. log locally only in non-production.
            if (!process.env.VERCEL && process.env.NODE_ENV !== "production") {
              console.log("\n[PASSWORD RESET LINK] " + email + "\n" + link + "\n");
            }
          }
        } else {
          // equalize work to reduce timing side-channel
          await bcrypt.compare(String(input.password || "dummy"), DUMMY_HASH);
        }
      } else {
        await bcrypt.compare("dummy", DUMMY_HASH);
      }
    } catch (error) {
      console.error("Password reset request failed:", error && (error.stack || error));
      // still return generic response to avoid enumeration; log only
    }
    const elapsed = Date.now() - started;
    if (elapsed < 400) await new Promise(r => setTimeout(r, 400 - elapsed));
    json(res, 200, { ok: true, message: AUTH_GENERIC_RESET }, mergeCookies(csrfSet));
    return true;
  }

  if (pathname === "/api/reset" && method === "POST") {
    const ul = await hit("reset:ip:" + ip, 10 * 60000, 10, { failClosed: true }); // per-IP backstop; token/email based below
    const il = await limitIp(req, "reset:ipback", 60, 10 * 60000, { failClosed: true });
    if (ul.limited || il.limited) return json(res, 429, { error: "Too many attempts. Please try again later" }, mergeCookies(csrfSet)), true;
    const token = String(input.token || "");
    const password = String(input.password || "");
    const email = normalizeEmail(input.email);
    if (password.length < 8) return json(res, 400, { error: "Your password must have at least 8 characters" }, mergeCookies(csrfSet)), true;
    if (password.length > 200) return json(res, 400, { error: "Your password is too long" }, mergeCookies(csrfSet)), true;

    // Direct reset by registered email (legacy/simple flow) - make non-enumerating.
    if (!token && email) {
      const started = Date.now();
      if (!okEmail(email)) {
        await bcrypt.compare("dummy", DUMMY_HASH);
      } else {
        const rl = await hit("reset:user:" + email, 30 * 60000, 5, { failClosed: true });
        if (rl.limited) return json(res, 429, { error: "Too many attempts. Please try again later" }, mergeCookies(csrfSet)), true;
        try {
          const user = await db.one("SELECT id FROM users WHERE lower(email) = lower($1)", [email]);
          if (user) {
            const password_hash = await hashPassword(password);
            await db.transaction(async client => {
              await client.query(
                "UPDATE users SET password_hash = $2, session_version = session_version + 1 WHERE id = $1",
                [user.id, password_hash]
              );
              await client.query("DELETE FROM password_resets WHERE user_id = $1", [user.id]);
            });
          } else {
            await bcrypt.compare("dummy", DUMMY_HASH);
          }
        } catch (error) {
          console.error("Password reset failed:", error && (error.stack || error));
        }
      }
      const elapsed = Date.now() - started;
      if (elapsed < 400) await new Promise(r => setTimeout(r, 400 - elapsed));
      // generic response (does not reveal existence). Client will show login.
      json(res, 200, { ok: true, message: "If the account exists, the password has been reset. Please log in." }, mergeCookies(csrfSet));
      return true;
    }

    if (!/^[a-f0-9]{20,}$/i.test(token)) return json(res, 400, { error: "This reset link is invalid or has expired. Please request a new one." }, mergeCookies(csrfSet)), true;
    try {
      const password_hash = await hashPassword(password);
      const userId = await db.transaction(async client => {
        const found = await client.query(
          "SELECT user_id FROM password_resets WHERE token_hash = $1 AND expires_at > now() FOR UPDATE",
          [sha(token)]
        );
        if (!found.rows[0]) return null;
        const id = found.rows[0].user_id;
        await client.query(
          "UPDATE users SET password_hash = $2, session_version = session_version + 1 WHERE id = $1",
          [id, password_hash]
        );
        await client.query("DELETE FROM password_resets WHERE user_id = $1", [id]);
        return id;
      });
      if (!userId) return json(res, 400, { error: "This reset link is invalid or has expired. Please request a new one." }, mergeCookies(csrfSet)), true;
      json(res, 200, { ok: true }, mergeCookies(csrfSet));
      return true;
    } catch (error) {
      console.error("Password reset failed:", error && (error.stack || error));
      json(res, 500, { error: "Could not reset your password right now. Please try again." }, mergeCookies(csrfSet));
      return true;
    }
  }

  if (pathname === "/api/saved") {
    const user = await who(req);
    if (!user) return json(res, 401, { error: "Please log in first" }, mergeCookies(csrfSet)), true;
    // per-user strict limits on saved-work actions
    const lim = await limitPair(req, user.id, "saved", 60, 60000, 200, 60000);
    if (lim.limited) return json(res, 429, { error: "Too many requests. Please wait a moment." }, mergeCookies(csrfSet)), true;

    if (method === "GET" && parsed.searchParams.get("format") === "pdf") {
      const row = await db.one(
        "SELECT id,title,meta,answer,saved_at FROM saved_work WHERE id = $1 AND user_id = $2 AND expires_at > now()",
        [String(parsed.searchParams.get("id") || "").slice(0, 80), user.id]
      );
      if (!row) return json(res, 404, { error: "Saved work not found" }, mergeCookies(csrfSet)), true;
      const buffer = pdf.create({
        title: String(row.title || "").slice(0, 200),
        subject: String(row.meta || "").slice(0, 200),
        author: user.name,
        body: String(row.answer || ""),
        created: new Date(row.saved_at).getTime()
      });
      const safeName = pdf.filename(String(row.title || "saved-work"));
      res.writeHead(200, {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="' + safeName.replace(/[^A-Za-z0-9._-]/g, "_") + '"',
        "Content-Length": buffer.length,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
      });
      res.end(buffer);
      return true;
    }

    if (method === "GET") {
      await db.query("DELETE FROM saved_work WHERE expires_at <= now()");
      const rows = await db.query(
        "SELECT id,lesson_key,title,meta,answer,saved_at,expires_at FROM saved_work WHERE user_id = $1 AND expires_at > now() ORDER BY saved_at DESC LIMIT 30",
        [user.id]
      );
      json(res, 200, {
        items: rows.rows.map(row => ({
          id: row.id, key: row.lesson_key, title: row.title, meta: row.meta, answer: row.answer,
          savedAt: new Date(row.saved_at).getTime(), expires: new Date(row.expires_at).getTime()
        })),
        days: SAVE_DAYS
      }, mergeCookies(csrfSet));
      return true;
    }

    if (method === "POST") {
      const key = String(input.key || "").slice(0, 200);
      const title = String(input.title || "").slice(0, 160);
      const meta = String(input.meta || "").slice(0, 160);
      const answer = input.answer ? String(input.answer).slice(0, 24000) : "";
      if (!key || !title) return json(res, 400, { error: "Nothing to save" }, mergeCookies(csrfSet)), true;
      const now = new Date(), expires = new Date(now.getTime() + SAVE_DAYS * DAY);
      const row = await db.one(
        `INSERT INTO saved_work (id,user_id,lesson_key,title,meta,answer,saved_at,expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (user_id,lesson_key) DO UPDATE SET title = EXCLUDED.title, meta = EXCLUDED.meta,
           answer = EXCLUDED.answer, saved_at = EXCLUDED.saved_at, expires_at = EXCLUDED.expires_at
         RETURNING id,lesson_key,title,meta,answer,saved_at,expires_at`,
        [rid(6), user.id, key, title, meta, answer, now, expires]
      );
      await db.query(
        "DELETE FROM saved_work WHERE user_id = $1 AND id NOT IN (SELECT id FROM saved_work WHERE user_id = $1 ORDER BY saved_at DESC LIMIT 30)",
        [user.id]
      );
      json(res, 200, {
        item: {
          id: row.id, key: row.lesson_key, title: row.title, meta: row.meta, answer: row.answer,
          savedAt: new Date(row.saved_at).getTime(), expires: new Date(row.expires_at).getTime()
        }
      }, mergeCookies(csrfSet));
      return true;
    }

    if (method === "DELETE") {
      await db.query("DELETE FROM saved_work WHERE id = $1 AND user_id = $2", [String(parsed.searchParams.get("id") || "").slice(0, 80), user.id]);
      json(res, 200, { ok: true }, mergeCookies(csrfSet));
      return true;
    }
  }

  json(res, 405, { error: "Not allowed" }, mergeCookies(csrfSet));
  return true;
}

async function handle(req, res, url) {
  try {
    return await handleInner(req, res, url);
  } catch (error) {
    console.error("Auth API error:", error && (error.stack || error));
    if (!res.headersSent) json(res, 500, { error: "Server error. Please try again." });
    return true;
  }
}

module.exports = {
  handle,
  ensureLoaded,
  who,
  store,
  read,
  award,
  getUsers,
  userById,
  setForm,
  switchForm,
  isTeacher,
  isAdmin,
  isStudent,
  teacherSubjects,
  teacherEmail,
  adminEmail,
  clientIp
};
