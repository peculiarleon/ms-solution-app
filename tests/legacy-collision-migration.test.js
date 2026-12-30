"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const curriculum = require("../curriculum.js");
const plan = require("../tools/plan-legacy-collision-migration.js");

test("collision migration mappings cover all 8 legacy collisions", () => {
  const mappings = plan.buildCollisionMappings(curriculum);
  assert.equal(mappings.length, 8);
  const byStored = new Map(mappings.map(m => [m.storedId, m]));
  assert.equal(byStored.get("bio:1:1.2.3").targetId, "bio:1:1.2.2");
  assert.equal(byStored.get("bio:1:1.2.2").targetId, "bio:1:1.2.3");
  assert.equal(byStored.get("bio:1:1.6.3").targetId, "bio:1:1.6.4");
  assert.equal(byStored.get("cs:3:3.7").targetId, "cs:3:3.8");
  assert.equal(byStored.get("cs:3:3.11").targetId, "cs:3:3.12");
});

test("past question legacy collisions retag to curriculum; curriculum rows stay", () => {
  const mappings = plan.buildCollisionMappings(curriculum);
  const actions = plan.planPastQuestions([
    { id: 1, paper_id: 5, question_number: 2, topic_id: "bio:1:1.2.3", topic_scheme: "legacy", preview: "old" },
    { id: 2, paper_id: 5, question_number: 3, topic_id: "bio:1:1.2.3", topic_scheme: "curriculum", preview: "new" },
    { id: 3, paper_id: 5, question_number: 4, topic_id: "math:1:1.1", topic_scheme: "legacy", preview: "unrelated" }
  ], mappings);
  assert.equal(actions.length, 2);
  assert.equal(actions[0].action, "retag-to-curriculum");
  assert.equal(actions[0].targetId, "bio:1:1.2.2");
  assert.equal(actions[1].action, "keep-curriculum");
  assert.equal(actions[1].targetId, null);
});

test("lesson collision rows are review-only and show target conflicts", () => {
  const mappings = plan.buildCollisionMappings(curriculum);
  const actions = plan.planLessons([
    { id: 1, topic_id: "bio:1:1.2.2", subject_id: "bio", form: 1, status: "approved", version: 1, generated_at: "2026-01-01", preview: "a" },
    { id: 2, topic_id: "bio:1:1.2.3", subject_id: "bio", form: 1, status: "draft", version: 1, generated_at: "2026-01-02", preview: "b" }
  ], mappings);
  assert.equal(actions.length, 2);
  for (const action of actions) {
    assert.equal(action.action, "review-required");
  }
  const first = actions.find(a => a.rowId === 1);
  assert.equal(first.targetId, "bio:1:1.2.3");
  assert.deepEqual(first.versionConflictRowIds, [2]);
});

test("default mode is read-only and apply requires explicit flag", () => {
  assert.deepEqual(plan.parseArgs(["node", "tool"]), {
    staticOnly: false, markdown: false, json: false, apply: false, decisions: null
  });
  const opts = plan.parseArgs(["node", "tool", "--apply", "--decisions=map.json"]);
  assert.equal(opts.apply, true);
  assert.equal(opts.decisions, "map.json");
});

test("explicit lesson decisions validate and plan swaps without false conflicts", () => {
  const mappings = plan.buildCollisionMappings(curriculum);
  const rows = [
    { id: 1, topic_id: "bio:1:1.2.2", version: 1, status: "approved" },
    { id: 2, topic_id: "bio:1:1.2.3", version: 1, status: "draft" }
  ];
  const decisions = [
    { id: 1, from: "bio:1:1.2.2", to: "bio:1:1.2.3" },
    { id: 2, from: "bio:1:1.2.3", to: "bio:1:1.2.2" }
  ];
  const result = plan.buildLessonMovePlan(rows, mappings, decisions);
  assert.equal(result.ok, true);
  assert.equal(result.moves.length, 2);
  assert.equal(result.conflicts.length, 0);
});

test("lesson decisions reject wrong mapping, missing rows and duplicate ids", () => {
  const mappings = plan.buildCollisionMappings(curriculum);
  const rows = [{ id: 1, topic_id: "bio:1:1.2.2", version: 1 }];
  const wrong = plan.buildLessonMovePlan(rows, mappings, [
    { id: 1, from: "bio:1:1.2.2", to: "bio:1:1.6.4" }
  ]);
  assert.equal(wrong.ok, false);
  assert.match(wrong.errors[0], /maps to bio:1:1\.2\.3/);
  const missing = plan.buildLessonMovePlan(rows, mappings, [
    { id: 9, from: "bio:1:1.2.2", to: "bio:1:1.2.3" }
  ]);
  assert.equal(missing.ok, false);
  const duplicate = plan.buildLessonMovePlan(rows, mappings, [
    { id: 1, from: "bio:1:1.2.2", to: "bio:1:1.2.3" },
    { id: 1, from: "bio:1:1.2.2", to: "bio:1:1.2.3" }
  ]);
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.errors[0], /duplicate lesson row id/);
});

test("lesson decisions refuse version conflicts and ignore already-applied rows", () => {
  const mappings = plan.buildCollisionMappings(curriculum);
  const rows = [
    { id: 1, topic_id: "cs:3:3.7", version: 1 },
    { id: 2, topic_id: "cs:3:3.8", version: 1 }
  ];
  const conflict = plan.buildLessonMovePlan(rows, mappings, [
    { id: 1, from: "cs:3:3.7", to: "cs:3:3.8" }
  ]);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.conflicts[0].topicId, "cs:3:3.8");
  const applied = plan.buildLessonMovePlan([{ id: 1, topic_id: "cs:3:3.8", version: 1 }], mappings, [
    { id: 1, from: "cs:3:3.7", to: "cs:3:3.8" }
  ]);
  assert.equal(applied.ok, true);
  assert.equal(applied.moves.length, 0);
  assert.equal(applied.alreadyApplied.length, 1);
});

test("executeApply uses safe two-phase lesson updates and updates revisions", async () => {
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      return { rowCount: 0, rows: [] };
    }
  };
  const result = await plan.executeApply(client, {
    pastQuestionMoves: [{ rowId: 7, targetId: "bio:1:1.2.2" }],
    lessonMoves: [{ rowId: 11, to: "bio:1:1.2.3" }]
  });
  assert.deepEqual(result, { pastQuestionsUpdated: 1, lessonsMoved: 1 });
  assert.match(calls[0].sql, /UPDATE past_questions SET topic_id=\$1, topic_scheme='curriculum'/);
  assert.match(calls[1].sql, /topic_id='__legacy_collision_migration__:' \|\| id/);
  assert.match(calls[2].sql, /^UPDATE lessons AS l SET topic_id = v\.target_id/);
  assert.match(calls[3].sql, /^UPDATE lesson_revisions AS r SET topic_id = v\.target_id/);
  assert.deepEqual(calls[2].params, [[11], ["bio:1:1.2.3"]]);
});
