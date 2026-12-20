"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { hasDb, skipReason, setup } = require("./helpers.js");

test("content: lessons, ai_cache, past papers", { skip: skipReason }, async (t) => {
  const { db } = await setup(t, "it_content");
  await db.ready();

  await t.test("lessons import idempotent; approve/reject/revert writes lesson_revisions", async () => {
    const imp = require("../../tools/import-lessons.js");
    const sample = {
      "math:1:1.1": { intro:"i", points:["1","2","3","4","5"], ex:{q:"q",steps:["s"],a:"a"}, mistakes:["m1","m2","m3"], practice:[{q:"q1",a:"a1"},{q:"q2",a:"a2"},{q:"q3",a:"a3"}], kw:"a b c d e f g h", draft:true },
      "math:1:1.2": { intro:"i2", points:["1","2","3","4","5"], ex:{q:"q",steps:["s"],a:"a"}, mistakes:["m1","m2","m3"], practice:[{q:"q1",a:"a1"},{q:"q2",a:"a2"},{q:"q3",a:"a3"}], kw:"a b c d e f g h i", draft:true }
    };
    const p1 = await imp.planImport(db, sample, { force: false });
    const s1 = await imp.applyPlan(db, sample, p1);
    assert.equal(s1.inserted, 2);
    const s2 = await imp.applyPlan(db, sample, await imp.planImport(db, sample, { force: false }));
    assert.equal(s2.inserted, 0);
    const count = await db.one("SELECT count(*)::int AS n FROM lessons WHERE topic_id LIKE 'math:1:%'");
    assert.equal(count.n, 2);

    const row = await db.one("SELECT * FROM lessons WHERE topic_id='math:1:1.1' ORDER BY version DESC LIMIT 1");
    const rev = async (note, status) => {
      await db.query(`INSERT INTO lesson_revisions (lesson_id,topic_id,version,content,edited_by,edited_at,note) VALUES ($1,$2,$3,$4::jsonb,'t1',now(),$5)`,
        [row.id, row.topic_id, row.version, JSON.stringify(row.content), note]);
      await db.query(`UPDATE lessons SET status=$2, reviewed_by='t1', reviewed_at=now(), review_note=$3 WHERE id=$1`, [row.id, status, note]);
    };
    await rev("approve", "approved");
    await rev("rejected: bad", "rejected");
    await rev("reverted to draft", "draft");
    const revs = await db.query("SELECT note FROM lesson_revisions WHERE lesson_id=$1 ORDER BY id", [row.id]);
    assert.deepEqual(revs.rows.map(r => r.note), ["approve", "rejected: bad", "reverted to draft"]);

    await db.query("UPDATE lessons SET status='approved' WHERE id=$1", [row.id]);
    const plan3 = await imp.planImport(db, { "math:1:1.1": { ...sample["math:1:1.1"], intro: "CHANGED" } }, { force: false });
    assert.equal(plan3[0].action, "skip-approved-or-edited");
    const after = await db.one("SELECT content->>'intro' AS intro FROM lessons WHERE id=$1", [row.id]);
    assert.equal(after.intro, "i");
  });

  await t.test("ai_cache expiry and cleanup", async () => {
    await db.query(`INSERT INTO ai_cache (key,answer,created_at,expires_at,hit_count)
      VALUES ('old','{"v":1}'::jsonb, now()-interval '2 days', now()-interval '1 hour',0)
      ON CONFLICT (key) DO UPDATE SET expires_at=EXCLUDED.expires_at`);
    await db.query(`INSERT INTO ai_cache (key,answer,created_at,expires_at,hit_count)
      VALUES ('fresh','{"v":2}'::jsonb, now(), now()+interval '1 hour',0)
      ON CONFLICT (key) DO UPDATE SET expires_at=EXCLUDED.expires_at`);
    assert.equal(await db.one("SELECT answer FROM ai_cache WHERE key='old' AND expires_at > now()"), null);
    assert.deepEqual((await db.one("SELECT answer FROM ai_cache WHERE key='fresh' AND expires_at > now()")).answer, {v:2});
    await db.query("DELETE FROM ai_cache WHERE expires_at < now()");
    assert.equal(await db.one("SELECT key FROM ai_cache WHERE key='old'"), null);
    assert.ok(await db.one("SELECT key FROM ai_cache WHERE key='fresh'"));
  });

  await t.test("past_papers + past_questions store PDF bytea and cascade delete", async () => {
    await db.query(`INSERT INTO users (id,email,name,password_hash,account_type) VALUES ('t_p','p2@example.com','T','x','teacher') ON CONFLICT DO NOTHING`);
    const pdfBuf = Buffer.from("%PDF-1.4 fake integration pdf bytes");
    const paper = await db.one(`INSERT INTO past_papers (subject_id,form,year,paper_number,title,source_note,file_kind,file_url,file_data,file_size,status,created_by)
      VALUES ('math',2,2024,1,'Math 2024 P1','','pdf','',$1::bytea,$2,'published','t_p') RETURNING id`, [pdfBuf, pdfBuf.length]);
    await db.query(`INSERT INTO past_questions (paper_id,question_number,topic_id,text,marks,marking_scheme,status)
      VALUES ($1,1,'math:2:1.1','Q1',5,'A1','published'), ($1,2,'math:2:1.2','Q2',5,'A2','draft')`, [paper.id]);
    const got = await db.one("SELECT file_data,file_size,file_kind FROM past_papers WHERE id=$1", [paper.id]);
    assert.equal(got.file_kind, "pdf");
    assert.equal(Buffer.compare(Buffer.from(got.file_data), pdfBuf), 0);
    await db.query("DELETE FROM past_papers WHERE id=$1", [paper.id]);
    const left = await db.one("SELECT count(*)::int AS n FROM past_questions WHERE paper_id=$1", [paper.id]);
    assert.equal(left.n, 0);
  });
});
