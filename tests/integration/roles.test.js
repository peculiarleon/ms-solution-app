"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { hasDb, skipReason, setup } = require("./helpers.js");

test("roles: teacher_roles, role_audit, email codes, account_type default", { skip: skipReason }, async (t) => {
  const { db } = await setup(t, "it_roles");
  await db.ready();

  await t.test("users.account_type defaults to student (existing-row migration case)", async () => {
    await db.query(`INSERT INTO users (id,email,name,password_hash,form,points,session_version,created_at)
      VALUES ('old_u','old@example.com','Old','hash',2,7,0,now())`);
    const row = await db.one("SELECT account_type,points,form FROM users WHERE id='old_u'");
    assert.equal(row.account_type, "student");
    assert.equal(Number(row.points), 7);
  });

  await t.test("teacher_roles and role_audit persist decisions", async () => {
    await db.query(`INSERT INTO users (id,email,name,password_hash,account_type) VALUES ('u_role','role@example.com','Role','x','student') ON CONFLICT DO NOTHING`);
    await db.query(`INSERT INTO teacher_roles (user_id,status,full_name,school,subjects,forms,message)
      VALUES ('u_role','pending','T','School','["math"]'::jsonb,'[1]'::jsonb,'hi')
      ON CONFLICT (user_id) DO UPDATE SET status='pending'`);
    const role = await db.one("SELECT status,full_name FROM teacher_roles WHERE user_id='u_role'");
    assert.equal(role.status, "pending");
    await db.query(`INSERT INTO role_audit (user_id,actor_id,action,from_status,to_status,note) VALUES ('u_role','admin1','approve','pending','approved','ok')`);
    const audit = await db.query("SELECT action,to_status FROM role_audit WHERE user_id='u_role'");
    assert.equal(audit.rows[0].to_status, "approved");
  });

  await t.test("role_email_codes stores attempts and used_at", async () => {
    await db.query(`INSERT INTO role_email_codes (email,code_hash,attempts,expires_at,created_at,used_at)
      VALUES ('role@example.com','hash1',0, now()+interval '15 minutes', now(), NULL)
      ON CONFLICT (email) DO UPDATE SET code_hash='hash1', attempts=0, expires_at=EXCLUDED.expires_at, used_at=NULL`);
    await db.query("UPDATE role_email_codes SET attempts = attempts + 1 WHERE email='role@example.com'");
    await db.query("UPDATE role_email_codes SET attempts = attempts + 1 WHERE email='role@example.com'");
    const code = await db.one("SELECT attempts, used_at FROM role_email_codes WHERE email='role@example.com'");
    assert.equal(Number(code.attempts), 2);
    assert.equal(code.used_at, null);
    await db.query("UPDATE role_email_codes SET used_at=now() WHERE email='role@example.com'");
    const used = await db.one("SELECT used_at FROM role_email_codes WHERE email='role@example.com'");
    assert.ok(used.used_at);
  });
});
