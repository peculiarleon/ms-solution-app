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

const scrypt = promisify(crypto.scrypt);
const DAY = 864e5, SAVE_DAYS = 7, SESSION_DAYS = 30;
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

const cookie = req => {
  const raw = ((req.headers.cookie || "").match(/(?:^|;\s*)fs_session=([^;]+)/) || [])[1];
  if (!raw) return "";
  try { return decodeURIComponent(raw); } catch { return raw; }
};

function isSecure(req) {
  const proto = String((req.headers && req.headers["x-forwarded-proto"]) || "").split(",")[0].trim().toLowerCase();
  return proto === "https" || Boolean(req.socket && req.socket.encrypted) ||
    Boolean(process.env.VERCEL) || /^https:/i.test(process.env.PUBLIC_URL || "");
}

function cookieHeader(req, token) {
  const maxAge = token ? SESSION_DAYS * 86400 : 0;
  const expires = token
    ? new Date(Date.now() + maxAge * 1000).toUTCString()
    : "Thu, 01 Jan 1970 00:00:00 GMT";
  const parts = [
    "fs_session=" + encodeURIComponent(token || ""),
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=" + maxAge,
    "Expires=" + expires
  ];
  if (isSecure(req)) parts.push("Secure");
  return { "Set-Cookie": parts.join("; ") };
}

const json = (res, status, object, headers) => {
  res.writeHead(status, Object.assign({ "Content-Type": "application/json", "Cache-Control": "no-store" }, headers || {}));
  res.end(JSON.stringify(object));
};

async function body(req) {
  const pre = req.body;
  if (pre && typeof pre === "object") return pre;
  if (typeof pre === "string" && pre.trim()) return JSON.parse(pre);
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 60000) throw new Error("Request too large");
  }
  return JSON.parse(text || "{}");
}

function rowToUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    points: Number(row.points) || 0,
    form: Number(row.form) || 0,
    session_version: Number(row.session_version) || 0,
    created: row.created_at ? new Date(row.created_at).getTime() : 0
  };
}
const pub = user => ({
  id: user.id,
  name: user.name,
  email: user.email,
  points: user.points || 0,
  form: user.form || 0,
  teacher: isTeacher(user)
});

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
  const result = await db.query("SELECT id,name,email,points,form,session_version,created_at FROM users ORDER BY name,email");
  return result.rows.map(rowToUser);
}

async function userById(id) {
  const row = await db.one(
    "SELECT id,name,email,points,form,session_version,created_at FROM users WHERE id = $1",
    [String(id)]
  );
  return row ? rowToUser(row) : null;
}

async function setForm(id, form) {
  await db.query("UPDATE users SET form = $2 WHERE id = $1", [String(id), Number(form)]);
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
function isTeacher(user) {
  return Boolean(user && user.email && normalizeEmail(user.email) === teacherEmail());
}

const hits = new Map();
function limit(key, max, ms) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter(at => now - at < ms);
  list.push(now);
  hits.set(key, list);
  return list.length > max;
}

function baseUrl(req) {
  const configured = String(process.env.PUBLIC_URL || "").trim().replace(/\/$/, "");
  if (configured) return configured;
  const proto = String((req.headers && req.headers["x-forwarded-proto"]) || "").split(",")[0].trim() ||
    (req.socket && req.socket.encrypted ? "https" : "http");
  const host = String((req.headers && (req.headers["x-forwarded-host"] || req.headers.host)) || "localhost").split(",")[0].trim();
  return proto + "://" + host;
}

function clientIp(req) {
  const forwarded = String((req.headers && req.headers["x-forwarded-for"]) || "").split(",")[0].trim();
  const real = String((req.headers && req.headers["x-real-ip"]) || "").trim();
  return forwarded || real || (req.socket && req.socket.remoteAddress) || "";
}

async function handleInner(req, res, url) {
  const parsed = new URL(url, "http://x"), pathname = parsed.pathname, method = req.method;
  const ip = clientIp(req);
  if (!/^\/api\/(register|login|logout|me|forgot|reset|saved)$/.test(pathname)) return false;

  if (method === "POST" && !/application\/json/.test(req.headers["content-type"] || "")) {
    json(res, 415, { error: "Bad request" });
    return true;
  }
  let input = {};
  if (method === "POST") {
    try { input = await body(req); }
    catch { json(res, 400, { error: "Bad request" }); return true; }
  }

  if (pathname === "/api/me" && method === "GET") {
    const user = await who(req);
    json(res, 200, { user: user ? pub(user) : null });
    return true;
  }

  if (pathname === "/api/register" && method === "POST") {
    const name = String(input.name || "").trim().slice(0, 60);
    const email = normalizeEmail(input.email);
    const password = String(input.password || "");
    const form = Number(input.form), safeForm = form >= 1 && form <= 4 ? form : 0;
    if (!name) return json(res, 400, { error: "Please enter your name" }), true;
    if (!okEmail(email)) return json(res, 400, { error: "Please enter a valid email address" }), true;
    if (password.length < 8) return json(res, 400, { error: "Your password must have at least 8 characters" }), true;
    if (password.length > 200) return json(res, 400, { error: "Your password is too long" }), true;
    if (limit("reg" + ip, 10, 36e5)) return json(res, 429, { error: "Too many attempts. Please try again later" }), true;

    try {
      const existing = await db.one("SELECT 1 FROM users WHERE lower(email) = lower($1)", [email]);
      if (existing) return json(res, 409, { error: "An account with this email already exists. Please log in" }), true;
      const password_hash = await hashPassword(password);
      const row = await db.one(
        `INSERT INTO users (id,email,name,password_hash,form,points,session_version)
         VALUES ($1,$2,$3,$4,$5,0,0)
         RETURNING id,name,email,points,form,session_version,created_at`,
        [rid(12), email, name, password_hash, safeForm]
      );
      const user = rowToUser(row);
      json(res, 200, { user: pub(user) }, cookieHeader(req, await makeToken(user)));
      return true;
    } catch (error) {
      if (error && error.code === "23505") {
        json(res, 409, { error: "An account with this email already exists. Please log in" });
        return true;
      }
      console.error("Registration failed:", error && (error.stack || error));
      json(res, 500, { error: "Could not create your account right now. Please try again." });
      return true;
    }
  }

  if (pathname === "/api/login" && method === "POST") {
    if (limit("login" + ip, 10, 6e4)) return json(res, 429, { error: "Too many attempts. Please wait a minute and try again" }), true;
    const email = normalizeEmail(input.email);
    const password = String(input.password || "");
    if (!okEmail(email) || !password || password.length > 200) {
      return json(res, 401, { error: "Incorrect email or password" }), true;
    }
    try {
      const row = await db.one(
        "SELECT id,name,email,password_hash,points,form,session_version,created_at FROM users WHERE lower(email) = lower($1)",
        [email]
      );
      if (!row) {
        await bcrypt.compare(password, DUMMY_HASH);
        return json(res, 401, { error: "Incorrect email or password" }), true;
      }
      const verified = await verifyPassword(password, row.password_hash);
      if (!verified.ok) return json(res, 401, { error: "Incorrect email or password" }), true;
      if (verified.needsRehash) {
        const upgraded = await hashPassword(password);
        await db.query("UPDATE users SET password_hash = $2 WHERE id = $1", [row.id, upgraded]);
      }
      const user = rowToUser(row);
      json(res, 200, { user: pub(user) }, cookieHeader(req, await makeToken(user)));
      return true;
    } catch (error) {
      console.error("Login failed:", error && (error.stack || error));
      json(res, 500, { error: "Could not sign you in right now. Please try again." });
      return true;
    }
  }

  if (pathname === "/api/logout" && method === "POST") {
    json(res, 200, { ok: true }, cookieHeader(req, ""));
    return true;
  }

  if (pathname === "/api/forgot" && method === "POST") {
    if (limit("forgot" + ip, 5, 6e5)) return json(res, 429, { error: "Too many requests. Please try again in a few minutes" }), true;
    const email = normalizeEmail(input.email);
    let later = null;
    try {
      if (okEmail(email)) {
        const user = await db.one("SELECT id,name FROM users WHERE lower(email) = lower($1)", [email]);
        if (user) {
          await db.query("DELETE FROM password_resets WHERE user_id = $1 OR expires_at <= now()", [user.id]);
          const token = rid(32);
          await db.query(
            "INSERT INTO password_resets (token_hash,user_id,expires_at) VALUES ($1,$2,$3)",
            [sha(token), user.id, new Date(Date.now() + 36e5)]
          );
          const link = baseUrl(req) + "/?reset=" + token;
          const esc = value => String(value).replace(/[&<>"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[char]));
          const mailStatus = mail.status();
          if (!mailStatus.ok) {
            console.log("\n[PASSWORD RESET LINK] " + email + "\n" + link + "\n");
            if (process.env.NODE_ENV !== "production" && !process.env.VERCEL) {
              later = { devLink: link };
            } else {
              return json(res, 503, { error: "Password reset email is not set up on this server yet. Please contact the teacher or administrator." }), true;
            }
          } else {
            later = () => mail.send({
              to: email,
              subject: "Reset your Favour Solutions password",
              text: "Hello " + user.name + ",\nOpen this link to choose a new password (valid for 1 hour):\n" + link + "\nIf you did not ask for this, you can ignore this email.",
              html: '<div style="font-family:Arial,sans-serif;max-width:520px"><h2>Favour Solutions - ATGSS2026</h2><p>Hello ' + esc(user.name) + ',</p><p>We received a request to reset your password. Click the button below to choose a new one. The link works for 1 hour.</p><p><a href="' + link + '" style="background:#2b59d9;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">Reset my password</a></p><p>If the button does not work, copy this link into your browser:<br>' + link + '</p><p>If you did not ask for this, you can safely ignore this email.</p></div>'
            }).catch(error => console.error("Could not send reset email:", error.message));
          }
        }
      }
    } catch (error) {
      console.error("Password reset request failed:", error && (error.stack || error));
      json(res, 500, { error: "Could not send a reset email right now. Please try again." });
      return true;
    }
    const devLink = later && later.devLink;
    json(res, 200, { ok: true, ...(devLink ? { devLink } : {}) });
    if (typeof later === "function") later();
    return true;
  }

  if (pathname === "/api/reset" && method === "POST") {
    if (limit("reset" + ip, 10, 6e5)) return json(res, 429, { error: "Too many attempts. Please try again later" }), true;
    const token = String(input.token || ""), password = String(input.password || "");
    const email = normalizeEmail(input.email);
    if (password.length < 8) return json(res, 400, { error: "Your password must have at least 8 characters" }), true;
    if (password.length > 200) return json(res, 400, { error: "Your password is too long" }), true;

    // Direct reset by registered email (simple flow requested for students).
    if (!token && email) {
      if (!okEmail(email)) return json(res, 400, { error: "Please enter a valid email address" }), true;
      try {
        const user = await db.one("SELECT id FROM users WHERE lower(email) = lower($1)", [email]);
        if (!user) return json(res, 404, { error: "No account was found with that email address. Please check the email or create an account." }), true;
        const password_hash = await hashPassword(password);
        await db.transaction(async client => {
          await client.query(
            "UPDATE users SET password_hash = $2, session_version = session_version + 1 WHERE id = $1",
            [user.id, password_hash]
          );
          await client.query("DELETE FROM password_resets WHERE user_id = $1", [user.id]);
        });
        json(res, 200, { ok: true, direct: true });
        return true;
      } catch (error) {
        console.error("Password reset failed:", error && (error.stack || error));
        json(res, 500, { error: "Could not reset your password right now. Please try again." });
        return true;
      }
    }

    if (!/^[a-f0-9]{20,}$/i.test(token)) return json(res, 400, { error: "This reset link has expired or was already used. Please request a new one" }), true;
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
      if (!userId) return json(res, 400, { error: "This reset link has expired or was already used. Please request a new one" }), true;
      json(res, 200, { ok: true });
      return true;
    } catch (error) {
      console.error("Password reset failed:", error && (error.stack || error));
      json(res, 500, { error: "Could not reset your password right now. Please try again." });
      return true;
    }
  }

  if (pathname === "/api/saved") {
    const user = await who(req);
    if (!user) return json(res, 401, { error: "Please log in first" }), true;

    if (method === "GET" && parsed.searchParams.get("format") === "pdf") {
      const row = await db.one(
        "SELECT id,title,meta,answer,saved_at FROM saved_work WHERE id = $1 AND user_id = $2 AND expires_at > now()",
        [String(parsed.searchParams.get("id") || ""), user.id]
      );
      if (!row) return json(res, 404, { error: "Saved work not found" }), true;
      const buffer = pdf.create({
        title: row.title,
        subject: row.meta,
        author: user.name,
        body: row.answer,
        created: new Date(row.saved_at).getTime()
      });
      res.writeHead(200, {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="' + pdf.filename(row.title) + '"',
        "Content-Length": buffer.length,
        "Cache-Control": "no-store"
      });
      res.end(buffer);
      return true;
    }

    if (method === "GET") {
      await db.query("DELETE FROM saved_work WHERE expires_at <= now()");
      const rows = await db.query(
        "SELECT id,lesson_key,title,meta,answer,saved_at,expires_at FROM saved_work WHERE user_id = $1 AND expires_at > now() ORDER BY saved_at DESC",
        [user.id]
      );
      json(res, 200, {
        items: rows.rows.map(row => ({
          id: row.id, key: row.lesson_key, title: row.title, meta: row.meta, answer: row.answer,
          savedAt: new Date(row.saved_at).getTime(), expires: new Date(row.expires_at).getTime()
        })),
        days: SAVE_DAYS
      });
      return true;
    }

    if (method === "POST") {
      const key = String(input.key || "").slice(0, 200);
      const title = String(input.title || "").slice(0, 160);
      const meta = String(input.meta || "").slice(0, 160);
      const answer = input.answer ? String(input.answer).slice(0, 24000) : "";
      if (!key || !title) return json(res, 400, { error: "Nothing to save" }), true;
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
      });
      return true;
    }

    if (method === "DELETE") {
      await db.query("DELETE FROM saved_work WHERE id = $1 AND user_id = $2", [String(parsed.searchParams.get("id") || ""), user.id]);
      json(res, 200, { ok: true });
      return true;
    }
  }

  json(res, 405, { error: "Not allowed" });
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
  isTeacher,
  teacherEmail
};
