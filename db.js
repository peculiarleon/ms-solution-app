/* PostgreSQL connection and schema for accounts, password resets, sessions and
   app data. A single pool is reused across warm Vercel invocations. */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Pool } = require("pg");

const URL = String(
  process.env.DATABASE_URL_POOLED ||
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  ""
).trim();
const configured = Boolean(URL);
const production =
  process.env.NODE_ENV === "production" ||
  Boolean(process.env.VERCEL) ||
  /^https:/i.test(process.env.PUBLIC_URL || "");
const localDb = (() => {
  try {
    const host = new URL(URL).hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
})();
const sslDisabled = /[?&]sslmode=disable(?:&|$)/i.test(URL);
const sslRequired = /[?&]sslmode=require(?:&|$)/i.test(URL);
const useSsl = !sslDisabled && (sslRequired || (production && !localDb));

const PG_SCHEMA = String(process.env.PG_SCHEMA || "").trim();
const globalKey = "__favour_solutions_pg_pool";
let pool = globalThis[globalKey];
if (!pool) {
  pool = new Pool({
    connectionString: URL || undefined,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    max: Number(process.env.PG_POOL_MAX || (process.env.VERCEL ? 3 : 10)),
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000,
    allowExitOnIdle: true,
    options: PG_SCHEMA ? `-c search_path=${PG_SCHEMA}` : undefined
  });
  pool.on("error", error => console.error("PostgreSQL pool error:", error.message));
  if (PG_SCHEMA) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(PG_SCHEMA)) throw new Error("Invalid PG_SCHEMA");
  }
  globalThis[globalKey] = pool;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  email text NOT NULL,
  name text NOT NULL,
  password_hash text NOT NULL,
  form integer NOT NULL DEFAULT 0,
  points integer NOT NULL DEFAULT 0,
  session_version integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_uniq ON users ((lower(email)));

CREATE TABLE IF NOT EXISTS password_resets (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS password_resets_user_idx ON password_resets (user_id);
CREATE INDEX IF NOT EXISTS password_resets_expiry_idx ON password_resets (expires_at);

CREATE TABLE IF NOT EXISTS saved_work (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_key text NOT NULL,
  title text NOT NULL,
  meta text NOT NULL DEFAULT '',
  answer text NOT NULL DEFAULT '',
  saved_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS saved_work_user_key_uniq ON saved_work (user_id, lesson_key);
CREATE INDEX IF NOT EXISTS saved_work_user_saved_idx ON saved_work (user_id, saved_at DESC);

CREATE TABLE IF NOT EXISTS kv_store (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app_meta (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key text NOT NULL,
  bucket timestamptz NOT NULL,
  count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (key, bucket)
);
CREATE INDEX IF NOT EXISTS rate_limits_updated_idx ON rate_limits (updated_at);

CREATE TABLE IF NOT EXISTS prize_audit (
  id text PRIMARY KEY,
  kind text NOT NULL DEFAULT 'quiz',
  week_key text NOT NULL,
  student_id text NOT NULL,
  student_name text NOT NULL DEFAULT '',
  amount numeric NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT '',
  percent integer NOT NULL DEFAULT 0,
  marked_by text NOT NULL DEFAULT '',
  marked_by_name text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
-- One prize per student per week (any kind). kind kept for audit detail.
CREATE UNIQUE INDEX IF NOT EXISTS prize_audit_week_student_uniq ON prize_audit (week_key, student_id);
CREATE INDEX IF NOT EXISTS prize_audit_week_idx ON prize_audit (week_key, created_at DESC);

CREATE TABLE IF NOT EXISTS quiz_attempts (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  user_name text NOT NULL DEFAULT '',
  form integer NOT NULL DEFAULT 0,
  quiz_date date NOT NULL,
  week_key text NOT NULL,
  day_index integer NOT NULL DEFAULT 0,
  subject_id text NOT NULL,
  subject_name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft',
  questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  answers jsonb NOT NULL DEFAULT '[]'::jsonb,
  score integer NOT NULL DEFAULT 0,
  total integer NOT NULL DEFAULT 0,
  percent integer NOT NULL DEFAULT 0,
  points integer NOT NULL DEFAULT 0,
  seed text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz
);
DROP INDEX IF EXISTS quiz_attempts_user_date_subject_uniq;
CREATE INDEX IF NOT EXISTS quiz_attempts_user_date_subject_idx ON quiz_attempts (user_id, quiz_date, subject_id);
CREATE UNIQUE INDEX IF NOT EXISTS quiz_attempts_one_draft_idx ON quiz_attempts (user_id, quiz_date, subject_id) WHERE status='draft';
CREATE INDEX IF NOT EXISTS quiz_attempts_week_idx ON quiz_attempts (week_key, user_id);
CREATE INDEX IF NOT EXISTS quiz_attempts_user_date_idx ON quiz_attempts (user_id, quiz_date DESC);

CREATE TABLE IF NOT EXISTS lessons (
  id bigserial PRIMARY KEY,
  topic_id text NOT NULL,
  subject_id text NOT NULL,
  form integer NOT NULL DEFAULT 0,
  content jsonb NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  version integer NOT NULL DEFAULT 1,
  generated_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by text,
  reviewed_at timestamptz,
  review_note text
);
CREATE UNIQUE INDEX IF NOT EXISTS lessons_topic_version_uniq ON lessons (topic_id, version);
CREATE INDEX IF NOT EXISTS lessons_topic_status_idx ON lessons (topic_id, status, version DESC);
CREATE INDEX IF NOT EXISTS lessons_status_idx ON lessons (status, generated_at DESC);

CREATE TABLE IF NOT EXISTS lesson_revisions (
  id bigserial PRIMARY KEY,
  lesson_id bigint NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  topic_id text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  content jsonb NOT NULL,
  edited_by text,
  edited_at timestamptz NOT NULL DEFAULT now(),
  note text
);
CREATE INDEX IF NOT EXISTS lesson_revisions_lesson_idx ON lesson_revisions (lesson_id, edited_at DESC);
CREATE INDEX IF NOT EXISTS lesson_revisions_topic_idx ON lesson_revisions (topic_id, edited_at DESC);

CREATE TABLE IF NOT EXISTS ai_cache (
  key text PRIMARY KEY,
  answer jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  hit_count integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ai_cache_expires_idx ON ai_cache (expires_at);

CREATE TABLE IF NOT EXISTS past_papers (
  id bigserial PRIMARY KEY,
  subject_id text NOT NULL,
  form integer NOT NULL,
  year integer NOT NULL,
  paper_number integer NOT NULL DEFAULT 0,
  title text NOT NULL DEFAULT '',
  source_note text NOT NULL DEFAULT '',
  file_kind text NOT NULL DEFAULT 'none',
  file_url text NOT NULL DEFAULT '',
  file_data bytea,
  file_size integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft',
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS past_papers_status_idx ON past_papers (status, year DESC, subject_id, form);
CREATE INDEX IF NOT EXISTS past_papers_filter_idx ON past_papers (subject_id, form, year, paper_number);
CREATE INDEX IF NOT EXISTS past_papers_created_idx ON past_papers (created_by, created_at DESC);

ALTER TABLE users ADD COLUMN IF NOT EXISTS account_type text DEFAULT 'student';
ALTER TABLE users ADD COLUMN IF NOT EXISTS form_switch_count integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS past_questions (
  id bigserial PRIMARY KEY,
  paper_id bigint NOT NULL REFERENCES past_papers(id) ON DELETE CASCADE,
  question_number integer NOT NULL,
  topic_id text,
  topic_scheme text NOT NULL DEFAULT 'legacy',
  text text NOT NULL DEFAULT '',
  marks integer NOT NULL DEFAULT 0,
  marking_scheme text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft'
);
ALTER TABLE past_questions ADD COLUMN IF NOT EXISTS topic_scheme text NOT NULL DEFAULT 'legacy';
CREATE UNIQUE INDEX IF NOT EXISTS past_questions_number_uniq ON past_questions (paper_id, question_number);
CREATE INDEX IF NOT EXISTS past_questions_topic_idx ON past_questions (topic_id, status);
CREATE INDEX IF NOT EXISTS past_questions_status_idx ON past_questions (status, paper_id);

CREATE TABLE IF NOT EXISTS teacher_roles (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending',
  full_name text NOT NULL DEFAULT '',
  school text NOT NULL DEFAULT '',
  subjects jsonb NOT NULL DEFAULT '[]'::jsonb,
  forms jsonb NOT NULL DEFAULT '[]'::jsonb,
  message text NOT NULL DEFAULT '',
  applied_at timestamptz NOT NULL DEFAULT now(),
  decided_by text,
  decided_at timestamptz,
  note text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS teacher_roles_status_idx ON teacher_roles (status, applied_at DESC);

CREATE TABLE IF NOT EXISTS role_audit (
  id bigserial PRIMARY KEY,
  user_id text NOT NULL,
  actor_id text NOT NULL DEFAULT '',
  action text NOT NULL,
  from_status text NOT NULL DEFAULT '',
  to_status text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS role_audit_user_idx ON role_audit (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS role_audit_actor_idx ON role_audit (actor_id, created_at DESC);

CREATE TABLE IF NOT EXISTS role_email_codes (
  email text PRIMARY KEY,
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz
);

CREATE TABLE IF NOT EXISTS notifications (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL DEFAULT '',
  title text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  link text NOT NULL DEFAULT '',
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  expires_at timestamptz
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_user_unread_idx ON notifications (user_id, read_at, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_expires_idx ON notifications (expires_at);
`;

let readyPromise = null;
function ready() {
  if (!configured) return Promise.reject(new Error("DATABASE_URL_POOLED, DATABASE_URL or POSTGRES_URL is not set"));
  if (!readyPromise) {
    readyPromise = initialize().catch(error => {
      readyPromise = null;
      throw error;
    });
  }
  return readyPromise;
}

async function initialize() {
  await applySchema(pool);
  await importLegacyData();
}

async function ensureQuizSeedColumn(executor) {
  // additive only; safe if table already existed without seed
  const exec = executor || pool;
  await exec.query("ALTER TABLE quiz_attempts ADD COLUMN IF NOT EXISTS seed text NOT NULL DEFAULT ''");
}

async function applySchema(executor) {
  const exec = executor || pool;
  await exec.query(SCHEMA);
  await ensureQuizSeedColumn(exec);
}

async function query(text, params) {
  await ready();
  return pool.query(text, params);
}

async function one(text, params) {
  const result = await query(text, params);
  return result.rows[0] || null;
}

async function transaction(fn) {
  await ready();
  const client = await pool.connect();
  // Provide the same convenience helper shape as the module-level API.
  if (!client.one) client.one = async (text, params) => { const r = await client.query(text, params); return r.rows[0] || null; };
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

function legacyUsersFromLocal() {
  try {
    const file = path.join(__dirname, "storage", "users.json");
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    console.error("Could not read legacy users.json:", error.message);
    return null;
  }
}

async function supabaseValue(name) {
  const base = String(process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
  const key = String(process.env.SUPABASE_SERVICE_KEY || "").trim();
  if (!base || !key) return { configured: false, value: null };
  try {
    const response = await fetch(base + "/rest/v1/kv_store?select=value&key=eq." + encodeURIComponent(name), {
      headers: { apikey: key, Authorization: "Bearer " + key },
      signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const rows = await response.json();
    return { configured: true, value: rows && rows[0] ? rows[0].value : null };
  } catch (error) {
    console.error("Could not read legacy Supabase " + name + ":", error.message);
    return { configured: true, value: null, error };
  }
}

function legacySavedFromLocal() {
  const file = path.join(__dirname, "storage", "saved.json");
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function legacyHash(user) {
  if (user.password_hash) return String(user.password_hash);
  if (user.hash && String(user.hash).startsWith("scrypt$")) return String(user.hash);
  if (user.salt && user.hash) return "scrypt$" + user.salt + "$" + user.hash;
  return "";
}

async function importLegacyData() {
  const done = await pool.query("SELECT 1 FROM app_meta WHERE key = 'legacy_import_v1'");
  if (done.rowCount) {
    const existing = await pool.query("SELECT 1 FROM users LIMIT 1");
    if (existing.rowCount) return;
  }

  let legacy = legacyUsersFromLocal();
  let importComplete = true, migrationError = false;
  if (!legacy || !Object.keys(legacy).length) {
    const remote = await supabaseValue("users");
    if (!remote.configured) importComplete = false;
    if (remote.error) { importComplete = false; migrationError = true; }
    legacy = remote.value;
  }
  const entries = legacy && !Array.isArray(legacy)
    ? Object.values(legacy)
    : Array.isArray(legacy) ? legacy : [];

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let imported = 0;
    for (const user of entries) {
      if (!user || !user.email) continue;
      const email = String(user.email).trim().toLowerCase();
      const password_hash = legacyHash(user);
      if (!email || !password_hash) continue;
      const result = await client.query(
        `INSERT INTO users (id, email, name, password_hash, form, points, session_version, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
        [
          String(user.id || crypto.randomBytes(8).toString("hex")),
          email,
          String(user.name || email.split("@")[0]).slice(0, 60),
          password_hash,
          Number(user.form) >= 1 && Number(user.form) <= 4 ? Number(user.form) : 0,
          Number(user.points) || 0,
          Number(user.sv) || 0,
          new Date(Number(user.created) || Date.now())
        ]
      );
      if (result.rowCount) imported++;
    }

    // Preserve saved lessons from storage/saved.json or the old Supabase store.
    let saved = null;
    try {
      saved = legacySavedFromLocal();
    } catch (error) {
      console.error("Could not read legacy saved.json:", error.message);
    }
    if (!saved) {
      const remoteSaved = await supabaseValue("saved");
      if (remoteSaved.error) { importComplete = false; migrationError = true; }
      else if (remoteSaved.value) saved = remoteSaved.value;
    }
    if (saved && typeof saved === "object") {
      for (const [uid, items] of Object.entries(saved)) {
        for (const item of Array.isArray(items) ? items : []) {
          if (!item || !item.id || !item.key) continue;
          await client.query(
            `INSERT INTO saved_work (id,user_id,lesson_key,title,meta,answer,saved_at,expires_at)
             SELECT $1,$2,$3,$4,$5,$6,$7,$8
             WHERE EXISTS (SELECT 1 FROM users WHERE id = $2) ON CONFLICT DO NOTHING`,
            [String(item.id), String(uid), String(item.key), String(item.title || ""),
             String(item.meta || ""), String(item.answer || ""),
             new Date(Number(item.savedAt) || Date.now()), new Date(Number(item.expires) || Date.now() + 7 * 864e5)]
          );
        }
      }
    }

    if (importComplete) {
      await client.query(
        "INSERT INTO app_meta (key,value) VALUES ('legacy_import_v1','true'::jsonb) ON CONFLICT DO NOTHING"
      );
    } else if (migrationError) {
      console.error("Legacy Supabase import failed; it will be retried on a future cold start.");
    }
    await client.query("COMMIT");
    if (imported) console.log("Imported " + imported + " legacy account(s) into PostgreSQL");
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { pool, configured, query, one, transaction, ready, SCHEMA, ensureQuizSeedColumn, _private: { initialize, importLegacyData } };
