"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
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

test("collision migration planner is read-only", () => {
  const src = fs.readFileSync(path.join(__dirname, "../tools/plan-legacy-collision-migration.js"), "utf8");
  assert.doesNotMatch(src, /\b(UPDATE|INSERT\s+INTO|DELETE\s+FROM)\b/i);
});
