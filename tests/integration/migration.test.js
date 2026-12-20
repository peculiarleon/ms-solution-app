"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { Pool } = require("pg");
const { hasDb, skipReason, assertSafeTestDb, TEST_DB_URL, freshRequire } = require("./helpers.js");

const OLD_SCHEMA_SQL = fs.readFileSync(path.join(__dirname, "fixtures/original-schema.sql"), "utf8");

test("migration: original schema -> current startup preserves data", { skip: skipReason }, async (t) => {
  const info = assertSafeTestDb(TEST_DB_URL);
  const schema = "it_mig_" + crypto.randomBytes(4).toString("hex");
  console.log("[integration] migration target: host=" + info.host + " db=" + info.dbName + " schema=" + schema);
  const adminPool = new Pool({ connectionString: TEST_DB_URL, max: 1, allowExitOnIdle: true });
  await adminPool.query(`CREATE SCHEMA ${schema}`);

  const oldPool = new Pool({ connectionString: TEST_DB_URL, max: 1, allowExitOnIdle: true, options: `-c search_path=${schema}` });
  t.after(async () => {
    try { await oldPool.end(); } catch {}
    try { await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); } catch (e) {
      console.error("[integration] schema cleanup failed:", e && e.message);
    }
    await adminPool.end();
    delete process.env.PG_SCHEMA;
    delete process.env.DATABASE_URL;
  });

  await oldPool.query(OLD_SCHEMA_SQL);
  await oldPool.query(`INSERT INTO users (id,email,name,password_hash,form,points,session_version,created_at)
    VALUES ('u_old','oldstudent@example.com','Old Student','scrypt$salt$hash',3,42,1,now())`);
  await oldPool.query(`INSERT INTO saved_work (id,user_id,lesson_key,title,meta,answer,saved_at,expires_at)
    VALUES ('sw1','u_old','math:3:1.1','Fractions','meta','answer',now(), now() + interval '7 days')`);
  await oldPool.query(`INSERT INTO kv_store (key,value,updated_at) VALUES ('community.json',$1::jsonb,now())`,
    [JSON.stringify({ items: [{ id:"p1", type:"question", title:"Help", body:"pls", form:3, authorId:"u_old", authorName:"Old Student", answers:[] }] })]);
  await oldPool.query(`INSERT INTO kv_store (key,value,updated_at) VALUES ('rewards.json',$1::jsonb,now())`,
    [JSON.stringify({ items: [{ id:"r1", studentId:"u_old", amount:50, currency:"ZMW" }] })]);
  await oldPool.query(`INSERT INTO app_meta (key,value,updated_at) VALUES ('legacy_import_v1','true'::jsonb,now())`);

  // Run the real startup migration function on this old-schema DB.
  process.env.DATABASE_URL = TEST_DB_URL;
  process.env.PG_SCHEMA = schema;
  delete process.env.DATABASE_URL_POOLED;
  delete process.env.POSTGRES_URL;
  process.env.JWT_SECRET = "integration-test-secret";
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_KEY;
  const db = freshRequire("../../db.js");
  await db.ready();
  await db.pool.end(); // release app pool before assertions via oldPool

  const u = await oldPool.query("SELECT id,email,name,form,points,session_version,account_type FROM users WHERE id='u_old'");
  assert.equal(u.rowCount, 1);
  assert.equal(u.rows[0].email, "oldstudent@example.com");
  assert.equal(Number(u.rows[0].form), 3);
  assert.equal(Number(u.rows[0].points), 42);
  assert.equal(u.rows[0].account_type, "student"); // default from migration

  const sw = await oldPool.query("SELECT lesson_key,title,answer FROM saved_work WHERE user_id='u_old'");
  assert.equal(sw.rowCount, 1);
  assert.equal(sw.rows[0].lesson_key, "math:3:1.1");

  const comm = await oldPool.query("SELECT value FROM kv_store WHERE key='community.json'");
  assert.equal(comm.rows[0].value.items[0].id, "p1");
  const rewards = await oldPool.query("SELECT value FROM kv_store WHERE key='rewards.json'");
  assert.equal(rewards.rows[0].value.items[0].studentId, "u_old");

  const cache = await oldPool.query("INSERT INTO ai_cache (key,answer,expires_at) VALUES ('k','{}'::jsonb, now()+interval '1 hour') RETURNING key");
  assert.equal(cache.rows[0].key, "k");
});
