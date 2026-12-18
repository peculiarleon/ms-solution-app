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
  if (list.length > 1) return list[0];
  return null;
}

test("phys 1.5.2 retitled to Linear Motion, verified, keeps code/id and resolves existing lesson by old key and new id", () => {
  const data = loadTopics();
  const lessons = loadLessons();
  const idx = indexTopics(data);
  const t = idx.byId.get("phys:1:1.5.2");
  assert.ok(t);
  assert.equal(t.sub.id, "phys");
  assert.equal(t.t.f, 1);
  assert.equal(t.t.c, "1.5.2");
  assert.equal(t.t.t, "Linear Motion");
  assert.equal(t.t.verified, true);
  assert.equal(t.t.hidden, undefined);
  const byOld = resolveLegacy("phys:1.5.2", idx);
  assert.ok(byOld);
  assert.equal(byOld.t.id, "phys:1:1.5.2");
  assert.equal(byOld.t.t, "Linear Motion");
  assert.ok(lessons["phys:1.5.2"], "existing lesson missing");
  assert.match(lessons["phys:1.5.2"].intro, /Linear motion|straight line/i);
});

test("phys 1.5.3 is hidden (excluded from student list/search/generator source) but still exists with original code/id", () => {
  const data = loadTopics();
  const idx = indexTopics(data);
  const t = idx.byId.get("phys:1:1.5.3");
  assert.ok(t);
  assert.equal(t.t.t, "Isotopic Nature of Elements");
  assert.equal(t.t.c, "1.5.3");
  assert.equal(t.t.f, 1);
  assert.equal(t.t.hidden, true);
  assert.equal(t.t.hiddenNote, "Chemistry topic under Physics; awaiting correct title from syllabus");
  // student-visible list excludes hidden
  const visiblePhysF1 = [];
  for (const sub of data.subjects) for (const top of sub.topics) {
    if (sub.id === "phys" && top.f === 1 && !top.hidden) visiblePhysF1.push(top.t);
  }
  assert.ok(!visiblePhysF1.includes("Isotopic Nature of Elements"));
  // generator source should also skip hidden (by contract: filter !hidden)
  const generatorSource = [];
  for (const sub of data.subjects) for (const top of sub.topics) {
    if (!top.hidden && !top.suspect) generatorSource.push(top.id);
  }
  assert.ok(!generatorSource.includes("phys:1:1.5.3"));
});

test("Chemistry 1.5.2 and 1.5.3 are unchanged", () => {
  const data = loadTopics();
  const idx = indexTopics(data);
  const c2 = idx.byId.get("chem:1:1.5.2");
  const c3 = idx.byId.get("chem:1:1.5.3");
  assert.equal(c2.t.t, "Electronic Configuration");
  assert.equal(c2.t.hidden, undefined);
  assert.equal(c2.t.verified, undefined);
  assert.equal(c3.t.t, "Isotopic Nature of Elements");
  assert.equal(c3.t.hidden, undefined);
});

test("Physics Form 1 student-visible list contains no fixed/hidden Chemistry topic here", () => {
  const data = loadTopics();
  const visible = [];
  for (const sub of data.subjects) for (const top of sub.topics) {
    if (sub.id === "phys" && top.f === 1 && !top.hidden) visible.push(top.t);
  }
  assert.ok(visible.includes("Linear Motion"));
  assert.ok(!visible.includes("Electronic Configuration")); // was wrong title, now fixed
  assert.ok(!visible.includes("Isotopic Nature of Elements")); // hidden
  // the 4 suspect topics remain visible but flagged (not hidden/changed)
  assert.ok(visible.includes("Safety and Waste Management"));
  assert.ok(visible.includes("Kinetic Theory of Matter"));
  assert.ok(visible.includes("Equilibrium")); // appears (suspect)
});

test("suspect Physics Form 1 topics remain flagged and not changed", () => {
  const data = loadTopics();
  const idx = indexTopics(data);
  const suspects = ["1.1.3","1.2.2","1.2.4","1.5.6"];
  for (const c of suspects) {
    const t = idx.byLegacy.get("phys:"+c).find(x=>x.t.f===1).t;
    assert.equal(t.suspect, "needs checking against syllabus");
    assert.notEqual(t.verified, true);
    assert.notEqual(t.hidden, true);
  }
  // 1.2.4 and 1.5.6 both titled Equilibrium - unchanged
  const eq = idx.byLegacy.get("phys:1.2.4").find(x=>x.t.f===1).t;
  const eq2 = idx.byLegacy.get("phys:1.5.6").find(x=>x.t.f===1).t;
  assert.equal(eq.t, "Equilibrium");
  assert.equal(eq2.t, "Equilibrium");
});
