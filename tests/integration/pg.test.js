"use strict";
/**
 * Real-Postgres integration tests. Runs ONLY when TEST_DATABASE_URL is set.
 * Safety: refuses to run unless DB name contains "test"; never reads DATABASE_URL
 * or .env; prints only host + database name (no credentials). Each run uses its
 * own schema (CREATE SCHEMA it_<random>) and drops it afterwards.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { Pool } = require("pg");

const TEST_DB_URL = String(process.env.TEST_DATABASE_URL || "").trim();
const hasDb = !!TEST_DB_URL;

function safeDbInfo(urlStr) {
  const u = new URL(urlStr);
  const dbName = (u.pathname || "").replace(/^\//, "") || "(none)";
  return { host: u.hostname || "(unknown)", port: u.port || "(default)", dbName };
}

function assertSafeTestDb(urlStr) {
  const info = safeDbInfo(urlStr);
  if (!/test/i.test(info.dbName)) {
    throw new Error(
      "Refusing to run integration tests: database name must contain \"test\". " +
      "Connected target (name only): " + info.dbName
    );
  }
  return info;
}

function freshRequireDb() {
  // Clear cached app modules so they pick up the test env/schema.
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/db.js") || k.includes("/rate-limit.js") || k.includes("/quiz.js") ||
        k.includes("/auth.js") || k.includes("/roles-core.js") || k.includes("/roles.js") ||
        k.includes("/teacher.js") || k.includes("/past-papers.js") || k.includes("/community.js") ||
        k.includes("/server.js") || k.includes("/gemini.js") || k.includes("/mail.js")) {
      delete require.cache[k];
    }
  }
  return require("../../db.js");
}

async function withTx(db, fn) {
  return db.transaction(fn);
}

const skipReason = hasDb ? false : "TEST_DATABASE_URL not set";
if (hasDb) {
  const info = assertSafeTestDb(TEST_DB_URL);
  console.log("[integration] postgres target: host=" + info.host + " port=" + info.port + " db=" + info.dbName);
}

test("integration (postgres)", { skip: skipReason }, async (t) => {
  const info = assertSafeTestDb(TEST_DB_URL);
  const schema = "it_" + crypto.randomBytes(4).toString("hex");
  const adminPool = new Pool({ connectionString: TEST_DB_URL, max: 1, allowExitOnIdle: true });

  // Create isolated schema before loading app db module.
  await adminPool.query(`CREATE SCHEMA ${schema}`);
  try {
    // Point the app DB module at the test DB and schema (no .env, no DATABASE_URL read).
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.PG_SCHEMA = schema;
    delete process.env.DATABASE_URL_POOLED;
    delete process.env.POSTGRES_URL;
    process.env.JWT_SECRET = "integration-test-secret";
    // prevent legacy supabase/file imports from doing anything surprising
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_KEY;

    const db = freshRequireDb();

    await t.test("schema creation runs twice (idempotent)", async () => {
      await db.ready();
      await db.ready(); // no-op second time
      // explicit second apply to prove SQL is idempotent
      await db.pool.query(db.SCHEMA);
      await db.pool.query(db.SCHEMA);
      await db.ensureQuizSeedColumn(db.pool);
      // sanity: core tables exist in this schema
      const r = await db.one("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = current_schema()");
      assert.ok(r.n >= 10, "expected schema tables, got " + r.n);
    });

    await t.test("rate limiter atomic upsert is correct under 20 parallel calls", async () => {
      for (const k of Object.keys(require.cache)) if (k.includes("/rate-limit.js")) delete require.cache[k];
      const rl = require("../../rate-limit.js");
      const key = "itest:parallel:" + crypto.randomBytes(3).toString("hex");
      const windowMs = 60000;
      const max = 10;
      const calls = Array.from({ length: 20 }, () => rl.hit(key, windowMs, max));
      const results = await Promise.all(calls);
      const counts = results.map(r => r.count).sort((a,b)=>a-b);
      // every integer 1..20 exactly once
      assert.deepEqual(counts, Array.from({length:20}, (_,i)=>i+1));
      const limited = results.filter(r => r.limited).length;
      assert.equal(limited, 10); // counts 11..20
      // DB row reflects final count
      const row = await db.one("SELECT count FROM rate_limits WHERE key=$1 ORDER BY bucket DESC LIMIT 1", [key]);
      assert.equal(Number(row.count), 20);
    });

    await t.test("quiz_attempts enforces (user,date,subject) uniqueness and atomic submit awards once", async () => {
      // seed a user
      await db.query(`INSERT INTO users (id,email,name,password_hash,account_type) VALUES ($1,$2,$3,$4,'student') ON CONFLICT DO NOTHING`,
        ["u_quiz", "quiz@example.com", "Quiz User", "x"]);
      const day = "2026-05-04";
      const subject = "math";
      const ins = `INSERT INTO quiz_attempts (id,user_id,user_name,form,quiz_date,week_key,day_index,subject_id,subject_name,status,questions,answers,score,total,percent,points,seed,created_at)
        VALUES ($1,$2,$3,1,$4::date,$5,0,$6,$7,'draft','[{"q":1,"answer":0},{"q":2,"answer":1}]'::jsonb,'[]'::jsonb,0,2,0,0,'s',now())`;
      await db.query(ins, ["qa1","u_quiz","Quiz User",day,"2026-05-04",subject,"Mathematics"]);
      await assert.rejects(
        () => db.query(ins, ["qa2","u_quiz","Quiz User",day,"2026-05-04",subject,"Mathematics"]),
        (e) => e && e.code === "23505"
      );
      // two parallel submits: only one should flip draft->submitted
      const submitSql = `UPDATE quiz_attempts
         SET answers=$3::jsonb, score=$4, total=$5, percent=$6, points=$7, status='submitted', submitted_at=now()
         WHERE id=$1 AND user_id=$2 AND status='draft' RETURNING id`;
      const [a,b] = await Promise.all([
        db.query(submitSql, ["qa1","u_quiz", JSON.stringify([0,1]), 2, 2, 100, 10]),
        db.query(submitSql, ["qa1","u_quiz", JSON.stringify([0,1]), 2, 2, 100, 10])
      ]);
      const awarded = [a.rowCount, b.rowCount].filter(n=>n===1).length;
      assert.equal(awarded, 1, "exactly one submit should win");
      const row = await db.one("SELECT status, score, points FROM quiz_attempts WHERE id=$1", ["qa1"]);
      assert.equal(row.status, "submitted");
      assert.equal(Number(row.score), 2);
      assert.equal(Number(row.points), 10);
    });

    await t.test("prize_audit unique (week, student) and fail-closed on duplicate", async () => {
      await db.query(`INSERT INTO users (id,email,name,password_hash,account_type) VALUES ($1,$2,$3,$4,'student') ON CONFLICT DO NOTHING`,
        ["u_prize", "prize@example.com", "Prize User", "x"]);
      const ins = `INSERT INTO prize_audit (id,kind,week_key,student_id,student_name,amount,currency,percent,marked_by,marked_by_name,note,created_at)
        VALUES ($1,'quiz',$2,$3,$4,50,'ZMW',80,'admin','Admin','ok',now())`;
      await db.query(ins, ["p1","2026-05-04","u_prize","Prize User"]);
      await assert.rejects(() => db.query(ins, ["p2","2026-05-04","u_prize","Prize User"]), (e)=>e && e.code === "23505");
      // different week is fine
      await db.query(ins, ["p3","2026-05-11","u_prize","Prize User"]);
      const count = await db.one("SELECT count(*)::int AS n FROM prize_audit WHERE student_id=$1", ["u_prize"]);
      assert.equal(count.n, 2);
    });

    await t.test("lessons import is idempotent and approve/reject/revert create lesson_revisions", async () => {
      const imp = require("../../tools/import-lessons.js");
      const sample = {
        "math:1:1.1": { intro:"i", points:["1","2","3","4","5"], ex:{q:"q",steps:["s"],a:"a"}, mistakes:["m1","m2","m3"], practice:[{q:"q1",a:"a1"},{q:"q2",a:"a2"},{q:"q3",a:"a3"}], kw:"a b c d e f g h", draft:true },
        "math:1:1.2": { intro:"i2", points:["1","2","3","4","5"], ex:{q:"q",steps:["s"],a:"a"}, mistakes:["m1","m2","m3"], practice:[{q:"q1",a:"a1"},{q:"q2",a:"a2"},{q:"q3",a:"a3"}], kw:"a b c d e f g h i", draft:true }
      };
      const plan1 = await imp.planImport(db, sample, { force: false });
      const s1 = await imp.applyPlan(db, sample, plan1);
      assert.equal(s1.inserted, 2);
      assert.equal(s1.failed, 0);
      // run again - no duplicates
      const plan2 = await imp.planImport(db, sample, { force: false });
      const s2 = await imp.applyPlan(db, sample, plan2);
      assert.equal(s2.inserted, 0);
      const count = await db.one("SELECT count(*)::int AS n FROM lessons WHERE topic_id LIKE 'math:1:%'");
      assert.equal(count.n, 2);

      // simulate approve/reject/revert via direct SQL mirroring teacher.js behavior
      const row = await db.one("SELECT * FROM lessons WHERE topic_id=$1 ORDER BY version DESC LIMIT 1", ["math:1:1.1"]);
      assert.ok(row);
      await db.query(`INSERT INTO lesson_revisions (lesson_id, topic_id, version, content, edited_by, edited_at, note) VALUES ($1,$2,$3,$4::jsonb,$5,now(),$6)`,
        [row.id, row.topic_id, row.version, JSON.stringify(row.content), "t1", "approve"]);
      await db.query(`UPDATE lessons SET status='approved', reviewed_by=$2, reviewed_at=now(), review_note=$3 WHERE id=$1`, [row.id, "t1", "ok"]);
      const approved = await db.one("SELECT status FROM lessons WHERE id=$1", [row.id]);
      assert.equal(approved.status, "approved");

      await db.query(`INSERT INTO lesson_revisions (lesson_id, topic_id, version, content, edited_by, edited_at, note) VALUES ($1,$2,$3,$4::jsonb,$5,now(),$6)`,
        [row.id, row.topic_id, row.version, JSON.stringify(row.content), "t1", "rejected: bad"]);
      await db.query(`UPDATE lessons SET status='rejected', reviewed_by=$2, reviewed_at=now(), review_note=$3 WHERE id=$1`, [row.id, "t1", "bad"]);
      const rejected = await db.one("SELECT status FROM lessons WHERE id=$1", [row.id]);
      assert.equal(rejected.status, "rejected");

      await db.query(`INSERT INTO lesson_revisions (lesson_id, topic_id, version, content, edited_by, edited_at, note) VALUES ($1,$2,$3,$4::jsonb,$5,now(),$6)`,
        [row.id, row.topic_id, row.version, JSON.stringify(row.content), "t1", "reverted to draft"]);
      await db.query(`UPDATE lessons SET status='draft', reviewed_by=$2, reviewed_at=now(), review_note=$3 WHERE id=$1`, [row.id, "t1", "reverted to draft"]);
      const reverted = await db.one("SELECT status FROM lessons WHERE id=$1", [row.id]);
      assert.equal(reverted.status, "draft");

      const revs = await db.query("SELECT note FROM lesson_revisions WHERE lesson_id=$1 ORDER BY id", [row.id]);
      assert.deepEqual(revs.rows.map(r=>r.note), ["approve", "rejected: bad", "reverted to draft"]);

      // import must NOT overwrite approved/edited content
      await db.query("UPDATE lessons SET status='approved' WHERE id=$1", [row.id]);
      const plan3 = await imp.planImport(db, { "math:1:1.1": Object.assign({}, sample["math:1:1.1"], { intro: "CHANGED" }) }, { force:false });
      assert.equal(plan3[0].action, "skip-approved-or-edited");
      const rowAfter = await db.one("SELECT content->>'intro' AS intro FROM lessons WHERE id=$1", [row.id]);
      assert.equal(rowAfter.intro, "i");
    });

    await t.test("ai_cache expiry and cleanup behavior", async () => {
      // insert an expired row and a fresh row
      await db.query(`INSERT INTO ai_cache (key, answer, created_at, expires_at, hit_count)
        VALUES ($1,$2::jsonb, now() - interval '2 days', now() - interval '1 hour', 0)
        ON CONFLICT (key) DO UPDATE SET expires_at=EXCLUDED.expires_at, answer=EXCLUDED.answer`,
        ["old-expired", JSON.stringify({v:1})]);
      await db.query(`INSERT INTO ai_cache (key, answer, created_at, expires_at, hit_count)
        VALUES ($1,$2::jsonb, now(), now() + interval '1 hour', 0)
        ON CONFLICT (key) DO UPDATE SET expires_at=EXCLUDED.expires_at, answer=EXCLUDED.answer`,
        ["fresh", JSON.stringify({v:2})]);
      // read path (same SQL as server cacheGet) should not return expired
      const miss = await db.one("SELECT answer FROM ai_cache WHERE key=$1 AND expires_at > now()", ["old-expired"]);
      assert.equal(miss, null);
      const hit = await db.one("SELECT answer FROM ai_cache WHERE key=$1 AND expires_at > now()", ["fresh"]);
      assert.deepEqual(hit.answer, {v:2});
      // cleanup query (same as cachePut) removes expired
      await db.query("DELETE FROM ai_cache WHERE expires_at < now()");
      const old = await db.one("SELECT key FROM ai_cache WHERE key=$1", ["old-expired"]);
      assert.equal(old, null);
      const fresh = await db.one("SELECT key FROM ai_cache WHERE key=$1", ["fresh"]);
      assert.ok(fresh);
    });

    await t.test("teacher roles, role_audit, account_type column, email-code table/attempts", async () => {
      await db.query(`INSERT INTO users (id,email,name,password_hash,account_type) VALUES ($1,$2,$3,$4,'student') ON CONFLICT DO NOTHING`,
        ["u_role", "role@example.com", "Role User", "x"]);
      // account_type column exists and default is student
      const u = await db.one("SELECT account_type FROM users WHERE id=$1", ["u_role"]);
      assert.equal(u.account_type, "student");
      // create teacher_role row
      await db.query(`INSERT INTO teacher_roles (user_id,status,full_name,school,subjects,forms,message)
        VALUES ($1,'pending','T','S','["math"]'::jsonb,'[1]'::jsonb,'hi') ON CONFLICT (user_id) DO NOTHING`, ["u_role"]);
      const role = await db.one("SELECT status, full_name FROM teacher_roles WHERE user_id=$1", ["u_role"]);
      assert.equal(role.status, "pending");
      // role_audit insert
      await db.query(`INSERT INTO role_audit (user_id,actor_id,action,from_status,to_status,note) VALUES ($1,$2,$3,$4,$5,$6)`,
        ["u_role","admin1","approve","pending","approved","ok"]);
      const audit = await db.query("SELECT action, to_status FROM role_audit WHERE user_id=$1", ["u_role"]);
      assert.equal(audit.rows.length, 1);
      assert.equal(audit.rows[0].to_status, "approved");
      // email code table: insert, attempts increment, used_at
      await db.query(`INSERT INTO role_email_codes (email, code_hash, attempts, expires_at, created_at, used_at)
        VALUES ($1,$2,0, now() + interval '15 minutes', now(), NULL)
        ON CONFLICT (email) DO UPDATE SET code_hash=EXCLUDED.code_hash, attempts=0, expires_at=EXCLUDED.expires_at, used_at=NULL`,
        ["role@example.com", "hash1"]);
      await db.query("UPDATE role_email_codes SET attempts = attempts + 1 WHERE email=$1", ["role@example.com"]);
      await db.query("UPDATE role_email_codes SET attempts = attempts + 1 WHERE email=$1", ["role@example.com"]);
      const code = await db.one("SELECT attempts, used_at FROM role_email_codes WHERE email=$1", ["role@example.com"]);
      assert.equal(Number(code.attempts), 2);
      assert.equal(code.used_at, null);
      await db.query("UPDATE role_email_codes SET used_at=now() WHERE email=$1", ["role@example.com"]);
      const used = await db.one("SELECT used_at FROM role_email_codes WHERE email=$1", ["role@example.com"]);
      assert.ok(used.used_at);
    });

    await t.test("past_papers + past_questions including bytea PDF and cascade delete", async () => {
      await db.query(`INSERT INTO users (id,email,name,password_hash,account_type) VALUES ($1,$2,$3,$4,'teacher') ON CONFLICT DO NOTHING`,
        ["t_paper", "paper@example.com", "Paper Teacher", "x"]);
      const pdfBuf = Buffer.from("%PDF-1.4 fake integration pdf bytes");
      const paper = await db.one(
        `INSERT INTO past_papers (subject_id, form, year, paper_number, title, source_note, file_kind, file_url, file_data, file_size, status, created_by)
         VALUES ('math',2,2024,1,'Math 2024 P1','','pdf','',$1::bytea,$2,'published','t_paper') RETURNING id`,
        [pdfBuf, pdfBuf.length]
      );
      await db.query(`INSERT INTO past_questions (paper_id, question_number, topic_id, text, marks, marking_scheme, status)
        VALUES ($1,1,'math:2:1.1','Q1',5,'A1','published'), ($1,2,'math:2:1.2','Q2',5,'A2','draft')`, [paper.id]);
      const got = await db.one("SELECT file_data, file_size, file_kind FROM past_papers WHERE id=$1", [paper.id]);
      assert.equal(got.file_kind, "pdf");
      assert.equal(Number(got.file_size), pdfBuf.length);
      assert.equal(Buffer.compare(Buffer.from(got.file_data), pdfBuf), 0);
      const qs = await db.query("SELECT question_number, status FROM past_questions WHERE paper_id=$1 ORDER BY question_number", [paper.id]);
      assert.deepEqual(qs.rows.map(r=>Number(r.question_number)), [1,2]);
      // cascade delete
      await db.query("DELETE FROM past_papers WHERE id=$1", [paper.id]);
      const left = await db.one("SELECT count(*)::int AS n FROM past_questions WHERE paper_id=$1", [paper.id]);
      assert.equal(left.n, 0);
    });

    await t.test("existing users account_type default applies (migration-style column default)", async () => {
      // insert without account_type to simulate old row; column default should apply
      await db.query(`INSERT INTO users (id,email,name,password_hash,form,points,session_version,created_at)
        VALUES ('old_u','old@example.com','Old User','hash',2,7,0,now())`);
      const row = await db.one("SELECT account_type, points, form FROM users WHERE id='old_u'");
      assert.equal(row.account_type, "student");
      assert.equal(Number(row.points), 7);
      assert.equal(Number(row.form), 2);
    });

    await t.test("migration: original-schema DB -> current schema preserves existing users/saved/community", async () => {
      // Simulate an "old production" database in a separate schema using the main-branch schema,
      // insert real rows, then run current schema migration over it.
      const oldSchemaSql = `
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
`;

      const migSchema = "it_mig_" + crypto.randomBytes(3).toString("hex");
      await adminPool.query(`CREATE SCHEMA ${migSchema}`);
      try {
        const oldPool = new Pool({ connectionString: TEST_DB_URL, max: 1, allowExitOnIdle: true, options: `-c search_path=${migSchema}` });
        await oldPool.query(oldSchemaSql);
        // old data
        await oldPool.query(`INSERT INTO users (id,email,name,password_hash,form,points,session_version,created_at)
          VALUES ('u_old','oldstudent@example.com','Old Student','scrypt$salt$hash',3,42,1,now())`);
        await oldPool.query(`INSERT INTO saved_work (id,user_id,lesson_key,title,meta,answer,saved_at,expires_at)
          VALUES ('sw1','u_old','math:3:1.1','Fractions','meta','answer',now(), now() + interval '7 days')`);
        await oldPool.query(`INSERT INTO kv_store (key,value,updated_at) VALUES ('community.json',$1::jsonb,now())`,
          [JSON.stringify({ items: [{ id:"p1", type:"question", title:"Help", body:"pls", form:3, authorId:"u_old", authorName:"Old Student", answers:[] }] })]);
        await oldPool.query(`INSERT INTO kv_store (key,value,updated_at) VALUES ('rewards.json',$1::jsonb,now())`,
          [JSON.stringify({ items: [{ id:"r1", studentId:"u_old", amount:50, currency:"ZMW" }] })]);
        await oldPool.query(`INSERT INTO app_meta (key,value,updated_at) VALUES ('legacy_import_v1','true'::jsonb,now())`);

        // Apply CURRENT schema (the migration under test)
        await oldPool.query(db.SCHEMA);
        await oldPool.query("ALTER TABLE quiz_attempts ADD COLUMN IF NOT EXISTS seed text NOT NULL DEFAULT ''");

        // Verify existing data survived
        const u = await oldPool.query("SELECT id,email,name,form,points,session_version,account_type FROM users WHERE id='u_old'");
        assert.equal(u.rowCount, 1);
        assert.equal(u.rows[0].email, "oldstudent@example.com");
        assert.equal(Number(u.rows[0].form), 3);
        assert.equal(Number(u.rows[0].points), 42);
        assert.equal(u.rows[0].account_type, "student"); // defaulted by migration

        const sw = await oldPool.query("SELECT lesson_key,title,answer FROM saved_work WHERE user_id='u_old'");
        assert.equal(sw.rowCount, 1);
        assert.equal(sw.rows[0].lesson_key, "math:3:1.1");

        const comm = await oldPool.query("SELECT value FROM kv_store WHERE key='community.json'");
        assert.equal(comm.rows[0].value.items[0].id, "p1");
        assert.equal(comm.rows[0].value.items[0].authorId, "u_old");

        const rewards = await oldPool.query("SELECT value FROM kv_store WHERE key='rewards.json'");
        assert.equal(rewards.rows[0].value.items[0].studentId, "u_old");

        // New tables exist and are usable
        await oldPool.query("INSERT INTO ai_cache (key,answer,expires_at) VALUES ('k','{}'::jsonb, now()+interval '1 hour')");
        const cache = await oldPool.query("SELECT key FROM ai_cache WHERE key='k'");
        assert.equal(cache.rowCount, 1);

        await oldPool.end();
      } finally {
        await adminPool.query(`DROP SCHEMA IF EXISTS ${migSchema} CASCADE`);
      }
    });

  } finally {
    // cleanup schema + pool
    try { await db.pool.end(); } catch {}
    try { await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); } catch (e) {
      console.error("[integration] schema cleanup failed:", e && e.message);
    }
    await adminPool.end();
    // restore env to avoid leaking into other tests in same process
    delete process.env.PG_SCHEMA;
    delete process.env.DATABASE_URL;
  }
});
