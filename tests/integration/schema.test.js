"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { hasDb, skipReason, setup } = require("./helpers.js");

test("schema: idempotent creation and required tables/constraints", { skip: skipReason }, async (t) => {
  const { db } = await setup(t, "it_schema");

  await t.test("runs startup schema twice with no errors", async () => {
    await db.ready(); // startup path (applySchema + legacy import)
    await db.ready(); // should be no-op
    await db.pool.query(db.SCHEMA); // explicit second apply
    await db.ensureQuizSeedColumn(db.pool);
  });

  await t.test("expected tables exist", async () => {
    const r = await db.one(
      `SELECT array_agg(table_name ORDER BY table_name) AS names
       FROM information_schema.tables
       WHERE table_schema = current_schema() AND table_type='BASE TABLE'`
    );
    const names = r.names || [];
    for (const tbl of [
      "users","password_resets","saved_work","kv_store","app_meta","rate_limits",
      "prize_audit","quiz_attempts","lessons","lesson_revisions","ai_cache",
      "past_papers","past_questions","teacher_roles","role_audit","role_email_codes"
    ]) {
      assert.ok(names.includes(tbl), "missing table: " + tbl);
    }
  });

  await t.test("key unique constraints/indexes exist", async () => {
    const r = await db.query(
      `SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()`
    );
    const idx = new Set(r.rows.map(x => x.indexname));
    for (const name of [
      "users_email_lower_uniq",
      "saved_work_user_key_uniq",
      "prize_audit_week_student_uniq",
      "quiz_attempts_user_date_subject_idx",
      "quiz_attempts_one_draft_idx",
      "lessons_topic_version_uniq",
      "past_questions_number_uniq"
    ]) {
      assert.ok(idx.has(name), "missing index/constraint: " + name);
    }
  });
});
