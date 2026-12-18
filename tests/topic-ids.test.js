"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function loadTopics() {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve("../public/data/topics.js"), "utf8"), box);
  return box.window.MS_DATA;
}
function loadLessons() {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve("../public/data/lessons.js"), "utf8"), box);
  return box.window.MS_LESSONS;
}
function slug(s){ return String(s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60); }

function indexTopics(data) {
  const byId = new Map();
  const byLegacy = new Map();
  for (const sub of data.subjects) for (const t of sub.topics) {
    const legacy = sub.id + ":" + t.c;
    if (!byLegacy.has(legacy)) byLegacy.set(legacy, []);
    byLegacy.get(legacy).push({ sub, t, legacy });
    byId.set(t.id, { sub, t, legacy });
  }
  return { byId, byLegacy };
}
function resolveLegacy(key, idx) {
  if (idx.byId.has(key)) return idx.byId.get(key);
  const list = idx.byLegacy.get(key) || [];
  if (list.length === 1) return list[0];
  if (list.length > 1) return list[0]; // ambiguous legacy key: first in file order (stable alias)
  const parts = String(key).split(":");
  if (parts.length === 2) {
    for (const [id, v] of idx.byId.entries()) if (v.sub.id === parts[0] && String(v.t.c) === parts[1]) return v;
  }
  return null;
}

test("every topic has a unique stable id (612 topics)", () => {
  const data = loadTopics();
  const ids = new Set();
  let total = 0;
  for (const sub of data.subjects) for (const t of sub.topics) {
    total++;
    assert.ok(t.id && typeof t.id === "string");
    assert.ok(!ids.has(t.id), "duplicate id " + t.id);
    ids.add(t.id);
    // id starts with subject:form:code
    assert.ok(t.id.startsWith(sub.id + ":" + t.f + ":" + t.c), t.id);
  }
  assert.equal(total, 612);
  assert.equal(ids.size, 612);
});

test("collision topics get deterministic slug ids and remain resolvable", () => {
  const data = loadTopics();
  const idx = indexTopics(data);
  const cases = [
    ["comm:1.1","Commerce","comm:1:1.1:commerce"],
    ["comm:1.1","Principles of Accounts","comm:1:1.1:principles-of-accounts"],
    ["cs:3.6","Web Development","cs:3:3.6:web-development"],
    ["cs:3.6","Database","cs:3:3.6:database"],
  ];
  for (const [legacy, title, id] of cases) {
    const list = idx.byLegacy.get(legacy);
    const found = list.find(x => x.t.t === title);
    assert.ok(found, legacy+" "+title);
    assert.equal(found.t.id, id);
    assert.equal(resolveLegacy(id, idx).t.t, title);
  }
  // ambiguous legacy key resolves to first in file order
  assert.equal(resolveLegacy("comm:1.1", idx).t.t, "Commerce");
  assert.equal(resolveLegacy("cs:3.6", idx).t.t, "Web Development");
});

test("every existing lesson in lessons.js still resolves to the right topic by old key and by new id", () => {
  const data = loadTopics();
  const lessons = loadLessons();
  const idx = indexTopics(data);
  const keys = Object.keys(lessons);
  assert.equal(keys.length, 17);
  for (const k of keys) {
    const byOld = resolveLegacy(k, idx);
    assert.ok(byOld, "old key did not resolve: " + k);
    const byId = resolveLegacy(byOld.t.id, idx);
    assert.equal(byId.t.id, byOld.t.id);
    // old key should resolve to same topic as id
    assert.equal(byOld.t.c, k.split(":").slice(1).join(":"));
    assert.equal(byOld.sub.id, k.split(":")[0]);
  }
});
