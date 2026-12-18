"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const importer = require("../tools/import-lessons.js");

function makeDb(rowsByTopic = {}) {
  const rows = [];
  for (const [topicId, arr] of Object.entries(rowsByTopic)) {
    for (const r of arr) rows.push({ topic_id: topicId, ...r });
  }
  return {
    rows,
    async query(sql, params=[]) {
      const s = String(sql);
      if (s.startsWith("SELECT id, version, status FROM lessons WHERE topic_id=$1 ORDER BY version DESC LIMIT 5")) {
        const tid = params[0];
        const out = rows.filter(r=>r.topic_id===tid).sort((a,b)=>b.version-a.version).slice(0,5)
          .map(r=>({id:r.id, version:r.version, status:r.status}));
        return { rows: out, rowCount: out.length };
      }
      if (s.startsWith("INSERT INTO lessons")) {
        const [topic_id, subject_id, form, contentJson, version] = params;
        const exists = rows.find(r=>r.topic_id===topic_id && Number(r.version)===Number(version));
        if (exists) return { rows: [], rowCount: 0 };
        rows.push({ id: rows.length+1, topic_id, subject_id, form, content: JSON.parse(contentJson), status: "draft", version: Number(version) });
        return { rows: [], rowCount: 1 };
      }
      if (s.startsWith("SELECT id, version, status FROM lessons WHERE topic_id=$1 AND version=$2")) {
        const [topic_id, version] = params;
        const r = rows.find(x=>x.topic_id===topic_id && Number(x.version)===Number(version));
        return { rows: r?[{id:r.id,version:r.version,status:r.status}]:[], rowCount: r?1:0 };
      }
      throw new Error("unexpected sql: " + s);
    },
    async one(sql, params=[]) { const r = await this.query(sql, params); return r.rows[0] || null; }
  };
}

const sample = {
  "math:1:1.1": { intro:"i", points:["1","2","3","4","5"], ex:{q:"q",steps:["s"],a:"a"}, mistakes:["m1","m2","m3"], practice:[{q:"q1",a:"a1"},{q:"q2",a:"a2"},{q:"q3",a:"a3"}], kw:"a b c d e f g h", draft:true }
};

test("import is idempotent and never overwrites existing row", async () => {
  const db = makeDb({ "math:1:1.1": [{id:1, version:1, status:"draft", content:sample["math:1:1.1"]}] });
  const plan = await importer.planImport(db, sample, { force:false });
  assert.equal(plan[0].action, "skip-existing");
  const summary = await importer.applyPlan(db, sample, plan);
  assert.equal(summary.inserted, 0);
  assert.equal(summary.skipped, 1);
  assert.equal(db.rows.length, 1);
});

test("import never touches approved or edited lessons (no force)", async () => {
  const db = makeDb({ "math:1:1.1": [{id:10, version:2, status:"approved", content:{}}] });
  const plan = await importer.planImport(db, sample, { force:false });
  assert.equal(plan[0].action, "skip-approved-or-edited");
  const summary = await importer.applyPlan(db, sample, plan);
  assert.equal(summary.inserted, 0);
  assert.equal(db.rows.length, 1);
});

test("import --force adds a NEW draft version only; does not overwrite approved", async () => {
  const db = makeDb({ "math:1:1.1": [{id:10, version:2, status:"approved", content:{old:true}}] });
  const plan = await importer.planImport(db, sample, { force:true });
  assert.equal(plan[0].action, "insert-new-version");
  assert.equal(plan[0].version, 3);
  const summary = await importer.applyPlan(db, sample, plan);
  assert.equal(summary.inserted, 1);
  assert.equal(db.rows.length, 2);
  const v2 = db.rows.find(r=>r.version===2);
  const v3 = db.rows.find(r=>r.version===3);
  assert.equal(v2.status, "approved");
  assert.deepEqual(v2.content, {old:true});
  assert.equal(v3.status, "draft");
  assert.equal(v3.topic_id, "math:1:1.1");
});

test("import inserts draft version 1 for new topic", async () => {
  const db = makeDb({});
  const plan = await importer.planImport(db, sample, { force:false });
  assert.equal(plan[0].action, "insert");
  assert.equal(plan[0].version, 1);
  const summary = await importer.applyPlan(db, sample, plan);
  assert.equal(summary.inserted, 1);
  assert.equal(db.rows[0].status, "draft");
  assert.equal(db.rows[0].version, 1);
});
