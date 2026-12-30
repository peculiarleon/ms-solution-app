"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { hasDb, skipReason, setup, freshRequire } = require("./helpers.js");

test("concurrency & constraints", { skip: skipReason }, async (t) => {
  const { db } = await setup(t, "it_cc");
  await db.ready();

  await t.test("rate limiter atomic upsert: 20 parallel calls count 1..20", async () => {
    const rl = freshRequire("../../rate-limit.js");
    const key = "itest:parallel:" + crypto.randomBytes(3).toString("hex");
    const results = await Promise.all(Array.from({ length: 20 }, () => rl.hit(key, 60000, 10)));
    const counts = results.map(r => r.count).sort((a, b) => a - b);
    assert.deepEqual(counts, Array.from({ length: 20 }, (_, i) => i + 1));
    assert.equal(results.filter(r => r.limited).length, 10); // 11..20 limited
    const row = await db.one("SELECT count FROM rate_limits WHERE key=$1 ORDER BY bucket DESC LIMIT 1", [key]);
    assert.equal(Number(row.count), 20);
  });

  await t.test("quiz_attempts unique (user,date,subject) and atomic submit awards once", async () => {
    await db.query(`INSERT INTO users (id,email,name,password_hash,account_type) VALUES ('u_q','q@example.com','Q','x','student') ON CONFLICT DO NOTHING`);
    const ins = `INSERT INTO quiz_attempts (id,user_id,user_name,form,quiz_date,week_key,day_index,subject_id,subject_name,status,questions,answers,score,total,percent,points,seed,created_at)
      VALUES ($1,'u_q','Q',1,'2026-05-04'::date,'2026-05-04',0,'math','Math','draft','[{"q":1,"answer":0},{"q":2,"answer":1}]'::jsonb,'[]'::jsonb,0,2,0,0,'s',now())`;
    await db.query(ins, ["qa1"]);
    await assert.rejects(() => db.query(ins, ["qa2"]), (e) => e && e.code === "23505");
    const submitSql = `UPDATE quiz_attempts SET answers=$3::jsonb, score=$4, total=$5, percent=$6, points=$7, status='submitted', submitted_at=now()
      WHERE id=$1 AND user_id=$2 AND status='draft' RETURNING id`;
    const [a, b] = await Promise.all([
      db.query(submitSql, ["qa1","u_q", JSON.stringify([0,1]), 2, 2, 100, 10]),
      db.query(submitSql, ["qa1","u_q", JSON.stringify([0,1]), 2, 2, 100, 10]),
    ]);
    assert.equal([a.rowCount, b.rowCount].filter(n => n === 1).length, 1);
    const row = await db.one("SELECT status,score,points FROM quiz_attempts WHERE id='qa1'");
    assert.equal(row.status, "submitted");
    assert.equal(Number(row.score), 2);
    assert.equal(Number(row.points), 10);
    await db.query(ins, ["qa3"]);
    const retake = await db.one("SELECT id,status FROM quiz_attempts WHERE user_id='u_q' AND quiz_date='2026-05-04'::date AND subject_id='math' AND status='draft'");
    assert.equal(retake.id, "qa3");
    await assert.rejects(() => db.query(ins, ["qa4"]), (e) => e && e.code === "23505");
  });

  await t.test("prize_audit unique (week, student) fails closed on duplicate", async () => {
    await db.query(`INSERT INTO users (id,email,name,password_hash,account_type) VALUES ('u_p','p@example.com','P','x','student') ON CONFLICT DO NOTHING`);
    const ins = `INSERT INTO prize_audit (id,kind,week_key,student_id,student_name,amount,currency,percent,marked_by,marked_by_name,note,created_at)
      VALUES ($1,'quiz',$2,'u_p','P',50,'ZMW',80,'admin','Admin','ok',now())`;
    await db.query(ins, ["p1", "2026-05-04"]);
    await assert.rejects(() => db.query(ins, ["p2", "2026-05-04"]), (e) => e && e.code === "23505");
    await db.query(ins, ["p3", "2026-05-11"]); // different week ok
    const c = await db.one("SELECT count(*)::int AS n FROM prize_audit WHERE student_id='u_p'");
    assert.equal(c.n, 2);
  });
});
