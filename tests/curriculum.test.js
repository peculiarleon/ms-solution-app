"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const full = require("../public/data/curriculum.json");
const cur = require("../curriculum.js");

function compact() {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve("../public/data/curriculum.js"), "utf8"), box);
  return box.window.MS_CURRICULUM;
}

test("generated curriculum has 14 subjects, 477 topics, 929 subtopics and unique canonical ids", () => {
  const c = compact();
  assert.equal(c.subjects.length, 14);
  assert.equal(full.subjects.length, 14);
  let topics = 0, subs = 0, comps = 0;
  const ids = new Set();
  for (const s of full.subjects) {
    for (const t of s.topics) {
      topics++;
      assert.ok(!ids.has(t.id), "duplicate id " + t.id);
      ids.add(t.id);
      for (const st of t.subtopics) {
        subs++;
        comps += st.competences.length;
        assert.ok(!ids.has(st.id), "duplicate id " + st.id);
        ids.add(st.id);
      }
    }
  }
  assert.equal(topics, 477);
  assert.equal(subs, 929);
  assert.equal(comps, 1109);
  assert.equal(c.subjects.map(s => s.id).sort().join(","), "accounts,bio,chem,civic,commerce,cs,eng,ict,lit,math,math2,pe,phys,re");
});

test("Commerce and Principles of Accounts are separate and legacy commerce ids resolve", () => {
  assert.equal(cur.contextFor("commerce:1:1.1").subject, "Commerce");
  assert.equal(cur.contextFor("accounts:1:1.1").subject, "Principles of Accounts");
  assert.equal(cur.contextFor("commerce:1:1.1").id, "commerce:1:1.1");
  assert.equal(cur.contextFor("accounts:1:1.1").id, "accounts:1:1.1");
});

test("Literature Form 3-4 content is available for both forms and keeps source code", () => {
  const lit = cur.contextFor("lit:3:3-4.1.1");
  assert.ok(lit);
  assert.deepEqual(lit.formLabel, "Forms 3–4");
  assert.equal(lit.code, "3-4.1.1");
  assert.equal(lit.title, "Selected prescribed text");
});

test("live/source ids, legacy topic ids and old subject:code keys resolve correctly", () => {
  assert.equal(cur.contextFor("math:1:1.1").id, "math:1:1.1");
  assert.equal(cur.contextFor("mathematics-i:1.1").id, "math:1:1.1");
  assert.equal(cur.contextFor("math:1.1").id, "math:1:1.1");
  assert.equal(cur.contextFor("chemistry:1.1.1").id, "chem:1:1.1.1");
  assert.equal(cur.contextFor("bio:1:1.2.2").title, "Basic Cell Structure");
  assert.equal(cur.contextFor("bio:1:1.2.3").title, "Types of Cells");
  assert.equal(cur.contextFor("bio:1:1.2.2").id, "bio:1:1.2.2");
});

test("subtopic context includes authoritative competences, activities and expected standards", () => {
  const ctx = cur.contextFor("math:1:1.1.1");
  assert.ok(ctx);
  assert.equal(ctx.kind, "subtopic");
  assert.equal(ctx.title, "Classification of Numbers");
  assert.match(ctx.prompt, /Classification of Numbers/);
  assert.match(ctx.prompt, /Competences for this subtopic:/);
  assert.match(ctx.prompt, /Learning activity:/);
  assert.match(ctx.prompt, /Expected standard:/);
  assert.match(ctx.prompt, /use this curriculum context/i);
});

test("topic context lists subtopics and flags source gaps without inventing content", () => {
  const topic = cur.contextFor("math:1:1.1");
  assert.ok(topic);
  assert.equal(topic.kind, "topic");
  assert.match(topic.prompt, /Classification of Numbers/);
  assert.match(topic.prompt, /Subtopics in this topic:/);
  const gap = cur.contextFor("phys:4:4.4");
  assert.ok(gap);
  assert.match(gap.prompt, /flagged for review/);
  assert.match(gap.prompt, /do not invent missing content/i);
});

test("unknown or malformed ids fail safely", () => {
  assert.equal(cur.contextFor(""), null);
  assert.equal(cur.contextFor("does-not-exist"), null);
  assert.equal(cur.contextFor("math:1:1.1" + "x".repeat(300)), null);
});
