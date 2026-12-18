"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const gen = require("../tools/generate-lessons.js");

function tmpRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ms-gen-"));
  fs.mkdirSync(path.join(dir, "public/data"), { recursive: true });
  fs.mkdirSync(path.join(dir, "tools"), { recursive: true });
  return dir;
}

function writeTopics(root, topicsBySubject) {
  const subjects = Object.entries(topicsBySubject).map(([id, spec]) => ({ id, name: spec.name, topics: spec.topics }));
  fs.writeFileSync(path.join(root, "public/data/topics.js"), "window.MS_DATA=" + JSON.stringify({ subjects }) + ";");
}
function writeLessons(root, lessons) {
  fs.writeFileSync(path.join(root, "public/data/lessons.js"), "window.MS_LESSONS=" + JSON.stringify(lessons || {}) + ";");
}

function goodLesson(over={}) {
  return {
    intro: "Intro text.",
    points: ["P1.","P2.","P3.","P4.","P5."],
    ex: { q: "Q?", steps: ["S1","S2"], a: "A" },
    mistakes: ["M1","M2","M3"],
    practice: [{q:"Q1",a:"A1"},{q:"Q2",a:"A2"},{q:"Q3",a:"A3"}],
    kw: "one two three four five six seven eight",
    ...over
  };
}

test("validateLesson accepts good JSON and rejects bad shape", () => {
  assert.equal(gen.validateLesson(goodLesson()), "");
  assert.ok(gen.validateLesson({ ...goodLesson(), intro: "" }).includes("intro"));
  assert.ok(gen.validateLesson({ ...goodLesson(), points: ["only one"] }).includes("points"));
  assert.ok(gen.validateLesson({ ...goodLesson(), ex: { q: "q", steps: [], a: "a" } }).includes("steps"));
  assert.ok(gen.validateLesson({ ...goodLesson(), mistakes: ["1","2"] }).includes("mistakes"));
  assert.ok(gen.validateLesson({ ...goodLesson(), practice: [{q:"q",a:"a"}] }).includes("practice"));
  assert.ok(gen.validateLesson({ ...goodLesson(), kw: 123 }).includes("kw"));
});

test("sanitizeLesson strips dangerous tags and marks draft", () => {
  const dirty = goodLesson({ intro: "Hi <script>alert(1)</script> there", kw: "A B C D E F G H" });
  const clean = gen.sanitizeLesson(dirty);
  assert.equal(clean.draft, true);
  assert.ok(!clean.intro.includes("<script>"));
  assert.ok(clean.intro.includes("Hi"));
  assert.equal(clean.kw, "a b c d e f g h");
});

test("tolerant normalization strips surplus fields and saves a mocked retry", async () => {
  const root = tmpRoot();
  writeTopics(root, { math: { name:"Mathematics", topics:[{id:"math:1:1.1", f:1, c:"1.1", t:"Sets"}] } });
  writeLessons(root, {});
  const surplus = goodLesson({
    points: ["P1.","P2.","P3.","P4.","P5.","P6.","P7.","P8.","P9."],
    ex: { q:"Q?", steps:["S1","S2","S3","S4","S5","S6","S7","S8","S9","S10","S11","S12","S13"], a:"A" },
    mistakes: ["M1","M2","M3","M4","M5"],
    practice: [{q:"Q1",a:"A1"},{q:"Q2",a:"A2"},{q:"Q3",a:"A3"},{q:"Q4",a:"A4"}],
    extraTop: "ignored"
  });
  const norm = gen.normalizeGeneratedLesson(surplus);
  assert.equal(norm.ok, true);
  assert.deepEqual(norm.stripped, ["extraTop"]);
  assert.equal(norm.trimmed.points, 1);
  assert.equal(norm.trimmed.practice, 1);
  let calls = 0;
  const fakeGenerate = async () => { calls++; return JSON.stringify(calls === 1 ? surplus : goodLesson()); };
  const result = await gen.run({ rootDir:root, subject:"math", form:null, limit:10, dryRun:false, force:false, rpm:6000, maxAttempts:4 }, { generate:fakeGenerate });
  assert.equal(result.written, 1);
  assert.equal(result.failed, 0);
  assert.equal(calls, 1);
  const out = JSON.parse(fs.readFileSync(path.join(root, "tools/generated.json"), "utf8"));
  const lesson = out["math:1:1.1"];
  assert.equal(lesson.points.length, 8);
  assert.equal(lesson.mistakes.length, 5);
  assert.equal(lesson.practice.length, 3);
  assert.equal(lesson.ex.steps.length, 12);
  assert.ok(!("extraTop" in lesson));
  assert.equal(gen.validateLesson(lesson), "");
  console.log("Mocked retry savings: 1 retry per surplus-only response");
});

test("generation failures file stores the exact validation reason", async () => {
  const root = tmpRoot();
  writeTopics(root, { math: { name:"Mathematics", topics:[{id:"math:1:1.1", f:1, c:"1.1", t:"Sets"}] } });
  writeLessons(root, {});
  const fakeGenerate = async () => JSON.stringify(goodLesson({ intro:"$x^2" }));
  const result = await gen.run({ rootDir:root, subject:"math", form:null, limit:10, dryRun:false, force:false, rpm:6000, maxAttempts:1 }, { generate:fakeGenerate });
  assert.equal(result.failed, 1);
  assert.equal(result.rejected.length, 1);
  const failures = JSON.parse(fs.readFileSync(path.join(root, "tools/generation-failures.json"), "utf8"));
  assert.match(failures[0].reason, /intro: unbalanced LaTeX delimiters/);
  assert.equal(failures[0].reason, result.rejected[0].reason);
});

test("buildJobs skips hidden/suspect/physics/commerce and uses unique ids; resume skips only when legacy key is unique", () => {
  const root = tmpRoot();
  writeTopics(root, {
    math: { name:"Mathematics", topics:[
      {id:"math:1:1.1", f:1, c:"1.1", t:"Sets"},
      {id:"math:1:1.2", f:1, c:"1.2", t:"Numbers"},
    ]},
    phys: { name:"Physics", topics:[
      {id:"phys:1:1.5.2", f:1, c:"1.5.2", t:"Linear Motion", verified:true},
      {id:"phys:1:1.5.3", f:1, c:"1.5.3", t:"X", hidden:true},
      {id:"phys:1:1.1.3", f:1, c:"1.1.3", t:"Safety", suspect:"needs checking against syllabus"},
    ]},
    bio: { name:"Biology", topics:[{id:"bio:1:1.1", f:1, c:"1.1", t:"Cells"}] },
    comm: { name:"Commerce & Accounts", topics:[
      {id:"comm:1:1.1:commerce", f:1, c:"1.1", t:"Commerce"},
      {id:"comm:1:1.1:principles-of-accounts", f:1, c:"1.1", t:"Principles of Accounts"},
    ]}
  });
  // existing lesson by legacy key for math:1.1 and by id for math:1.2
  writeLessons(root, { "math:1.1": goodLesson() }); // legacy key (unique mapping) -> skip
  fs.writeFileSync(path.join(root, "tools/generated.json"), JSON.stringify({ "math:1:1.2": goodLesson() }));

  const data = gen.loadTopics(root);
  const lessons = gen.loadLessons(root);
  const generated = JSON.parse(fs.readFileSync(path.join(root,"tools/generated.json"),"utf8"));
  const { jobs, skipped } = gen.buildJobs(data, lessons, generated, { subject:null, form:null, force:false });
  // math both skipped by resume; phys all skipped (blocked/hidden/suspect); comm blocked awaiting confirmation; bio eligible
  assert.deepEqual(jobs.map(j=>j.id), ["bio:1:1.1"]);
  assert.equal(skipped.phys.hidden, 1);
  assert.equal(skipped.phys.suspect, 1);
  assert.equal(skipped.phys["physics-blocked-until-confirmed"], 1);
  assert.equal(skipped.phys.total, 3);
  assert.equal(skipped.comm["commerce-awaiting-confirmation"], 2);
});

test("buildJobs --force includes already-generated topics and uses id keys", () => {
  const root = tmpRoot();
  writeTopics(root, { math: { name:"Mathematics", topics:[{id:"math:1:1.1", f:1, c:"1.1", t:"Sets"}] } });
  writeLessons(root, { "math:1.1": goodLesson() });
  const data = gen.loadTopics(root);
  const { jobs } = gen.buildJobs(data, gen.loadLessons(root), {}, { force:true });
  assert.deepEqual(jobs.map(j=>j.id), ["math:1:1.1"]);
  assert.equal(jobs[0].oldKey, "math:1.1");
});

test("comm strand mapping is explicit and prompt includes strand", () => {
  const commerce = gen.commStrand({ id:"comm:1:1.1:commerce", c:"1.1", t:"Commerce" });
  const accounts = gen.commStrand({ id:"comm:1:1.1:principles-of-accounts", c:"1.1", t:"Principles of Accounts" });
  assert.equal(commerce, "Commerce");
  assert.equal(accounts, "Principles of Accounts");
  const p = gen.promptFor({ subjectId:"comm", subjectName:"Commerce & Accounts", strand:"Principles of Accounts", form:1, code:"1.1", id:"comm:1:1.1:principles-of-accounts", title:"Principles of Accounts" });
  assert.match(p, /Strand: Principles of Accounts/);
  assert.match(p, /Principles of Accounts paper\/syllabus strand/);
  assert.match(p, /id comm:1:1.1:principles-of-accounts/);
});

test("generateOne retries bad JSON then accepts good JSON; sets draft and uses id key on save", async () => {
  const root = tmpRoot();
  writeTopics(root, { math: { name:"Mathematics", topics:[{id:"math:1:1.1", f:1, c:"1.1", t:"Sets"}] } });
  writeLessons(root, {});
  const calls = [];
  const fakeGenerate = async (opts) => {
    calls.push(opts);
    if (calls.length === 1) return "not json";
    if (calls.length === 2) return JSON.stringify({ intro:"x" }); // bad shape
    return JSON.stringify(goodLesson());
  };
  const result = await gen.run({ rootDir: root, subject:"math", form:null, limit:10, dryRun:false, force:false, rpm: 6000, maxAttempts:4 }, { generate: fakeGenerate });
  assert.equal(result.written, 1);
  assert.equal(result.failed, 0);
  assert.equal(calls.length, 3);
  const out = JSON.parse(fs.readFileSync(path.join(root, "tools/generated.json"), "utf8"));
  assert.ok(out["math:1:1.1"]);
  assert.equal(out["math:1:1.1"].draft, true);
  assert.ok(!out["math:1.1"]); // no legacy key
  const js = fs.readFileSync(path.join(root, "public/data/lessons.generated.js"), "utf8");
  assert.match(js, /"math:1:1.1"/);
  assert.match(js, /DRAFT/);
});

test("generateOne records failure after retries exhausted", async () => {
  const root = tmpRoot();
  writeTopics(root, { math: { name:"Mathematics", topics:[{id:"math:1:1.1", f:1, c:"1.1", t:"Sets"}] } });
  writeLessons(root, {});
  let n = 0;
  const fakeGenerate = async () => { n++; return "```json\n{broken\n```"; };
  const result = await gen.run({ rootDir: root, subject:"math", form:null, limit:10, dryRun:false, force:false, rpm: 6000, maxAttempts:3 }, { generate: fakeGenerate });
  assert.equal(result.written, 0);
  assert.equal(result.failed, 1);
  assert.equal(n, 3);
  const failures = JSON.parse(fs.readFileSync(path.join(root, "tools/generation-failures.json"), "utf8"));
  assert.equal(failures[0].id, "math:1:1.1");
  let out = {};
  try { out = JSON.parse(fs.readFileSync(path.join(root, "tools/generated.json"), "utf8")); } catch {}
  assert.deepEqual(out, {});
});

test("dry run makes no generate calls and reports selected IDs", async () => {
  const root = tmpRoot();
  writeTopics(root, { math: { name:"Mathematics", topics:[{id:"math:1:1.1", f:1, c:"1.1", t:"Sets"}] } });
  writeLessons(root, {});
  let called = 0;
  const result = await gen.run({ rootDir: root, subject:"math", form:null, limit:10, dryRun:true, force:false, rpm: 60 }, { generate: async ()=>{called++; return "{}";} });
  assert.equal(called, 0);
  assert.equal(result.dryRun, true);
  assert.equal(result.estimate.selected, 1);
  assert.equal(result.jobs[0].id, "math:1:1.1");
});

test("ambiguous legacy key does NOT cause twin to be skipped (resume uses unique id only for collisions)", () => {
  const root = tmpRoot();
  // two topics share legacy key comm:1.1
  writeTopics(root, { comm: { name:"Commerce & Accounts", topics:[
    {id:"comm:1:1.1:commerce", f:1, c:"1.1", t:"Commerce"},
    {id:"comm:1:1.1:principles-of-accounts", f:1, c:"1.1", t:"Principles of Accounts"},
  ] } });
  // only the Commerce lesson exists (by unique id) AND a legacy entry also exists
  writeLessons(root, { "comm:1.1": goodLesson({ intro: "legacy commerce lesson" }) });
  fs.writeFileSync(path.join(root, "tools/generated.json"), JSON.stringify({ "comm:1:1.1:commerce": goodLesson() }));
  const data = gen.loadTopics(root);
  const lessons = gen.loadLessons(root);
  const generated = JSON.parse(fs.readFileSync(path.join(root,"tools/generated.json"),"utf8"));
  // force=false but subject comm is normally blocked; test buildJobs directly with a non-blocked subject clone
  // Use a neutral subject id to exercise the ambiguous-legacy rule in isolation.
  writeTopics(root, { bus: { name:"Business", topics:[
    {id:"bus:1:1.1:alpha", f:1, c:"1.1", t:"Alpha"},
    {id:"bus:1:1.1:beta", f:1, c:"1.1", t:"Beta"},
  ] } });
  writeLessons(root, { "bus:1.1": goodLesson({ intro:"legacy alpha" }) }); // ambiguous legacy key
  fs.writeFileSync(path.join(root, "tools/generated.json"), JSON.stringify({ "bus:1:1.1:alpha": goodLesson() }));
  const data2 = gen.loadTopics(root);
  const res = gen.buildJobs(data2, gen.loadLessons(root), JSON.parse(fs.readFileSync(path.join(root,'tools/generated.json'),'utf8')), { force:false });
  // alpha is done by its unique id -> skipped. beta must NOT be skipped because legacy key is ambiguous.
  assert.deepEqual(res.jobs.map(j=>j.id), ["bus:1:1.1:beta"]);
});

test("generator prompt requires doubled backslashes, closed math delimiters and no money dollars", () => {
  assert.match(gen.SYS, /every backslash inside JSON must be written as two backslashes/);
  assert.match(gen.SYS, /every opening delimiter must be closed in the same string/);
  assert.match(gen.SYS, /never use a bare \$ for money/);
});

test("sanitizeLesson does not silently strip control characters from lesson text", () => {
  const dirty = goodLesson({ intro: "Broken $\f$ escape." });
  assert.match(gen.validateLesson(dirty), /intro: contains control character/);
  const clean = gen.sanitizeLesson(dirty);
  assert.ok(clean.intro.includes("\f"));
  assert.match(gen.validateLesson(clean), /intro: contains control character/);
});

test("single-backslash LaTeX from Gemini survives parse, sanitize and storage exactly", async () => {
  const root = tmpRoot();
  writeTopics(root, { math: { name:"Mathematics", topics:[{id:"math:1:1.1", f:1, c:"1.1", t:"Sets"}] } });
  writeLessons(root, {});
  const commands = "\\frac \\beta \\theta \\times \\neq \\rightarrow \\nu \\sqrt \\pi \\alpha \\div \\sin";
  const lesson = goodLesson({
    intro: "Use $" + commands + "$ throughout.",
    ex: { q:"Q?", steps:["$\\sqrt{16}=4$", "S2"], a:"A" }
  });
  const raw = JSON.stringify(lesson).replace(/\\\\/g, "\\");
  const result = await gen.run({ rootDir:root, subject:"math", form:null, limit:10, dryRun:false, force:false, rpm:6000, maxAttempts:1 }, { generate: async () => raw });
  assert.equal(result.written, 1);
  assert.equal(result.failed, 0);
  const out = JSON.parse(fs.readFileSync(path.join(root, "tools/generated.json"), "utf8"));
  const stored = out["math:1:1.1"];
  assert.equal(stored.intro, "Use $" + commands + "$ throughout.");
  assert.equal(stored.ex.steps[0], "$\\sqrt{16}=4$");
  assert.equal(gen.validateLesson(stored), "");
  assert.ok(!/[\u0000-\u001f]/.test(stored.intro));
});

test("one targeted field repair fixes LaTeX before whole-lesson regeneration", async () => {
  const root = tmpRoot();
  writeTopics(root, { math: { name:"Mathematics", topics:[{id:"math:1:1.1", f:1, c:"1.1", t:"Sets"}] } });
  writeLessons(root, {});
  const bad = goodLesson({ ex: { q:"Q?", steps:["Broken $x^2", "S2"], a:"A" } });
  const repaired = "Substitute $x = 4$, and keep $\\frac{3}{4}$.";
  const calls = [];
  const fakeGenerate = async (opts) => {
    calls.push(opts);
    if (calls.length === 1) return JSON.stringify(bad);
    if (calls.length === 2) {
      assert.equal(opts.temperature, 0);
      assert.match(opts.user, /ex\.steps\[0\]/);
      assert.match(opts.user, /unbalanced LaTeX delimiters/);
      assert.ok(!opts.user.includes("Intro text."));
      return JSON.stringify({ value: repaired });
    }
    throw new Error("whole lesson should not be regenerated after a successful repair");
  };
  const result = await gen.run({ rootDir:root, subject:"math", form:null, limit:10, dryRun:false, force:false, rpm:6000, maxAttempts:4 }, { generate:fakeGenerate });
  assert.equal(result.written, 1);
  assert.equal(result.failed, 0);
  assert.equal(calls.length, 2);
  const out = JSON.parse(fs.readFileSync(path.join(root, "tools/generated.json"), "utf8"));
  assert.equal(out["math:1:1.1"].ex.steps[0], repaired);
  const log = fs.readFileSync(path.join(root, "tools/generation-progress.log"), "utf8");
  assert.match(log, /requests=2 repairs=1/);
});

test("targeted repair is capped per topic and failures store request counts with exact failing text", async () => {
  const root = tmpRoot();
  writeTopics(root, { math: { name:"Mathematics", topics:[{id:"math:1:1.1", f:1, c:"1.1", t:"Sets"}] } });
  writeLessons(root, {});
  const bad = goodLesson({ intro:"$x^2" });
  const calls = [];
  const fakeGenerate = async (opts) => {
    calls.push(opts);
    if (opts.temperature === 0) return JSON.stringify({ value:"$x^2" });
    return JSON.stringify(bad);
  };
  const result = await gen.run({ rootDir:root, subject:"math", form:null, limit:10, dryRun:false, force:false, rpm:6000, maxAttempts:2 }, { generate:fakeGenerate });
  assert.equal(result.failed, 1);
  assert.equal(calls.length, 3);
  assert.equal(calls.filter(c => c.temperature === 0).length, 1);
  const failures = JSON.parse(fs.readFileSync(path.join(root, "tools/generation-failures.json"), "utf8"));
  assert.equal(failures[0].requests, 3);
  assert.equal(failures[0].repairs, 1);
  assert.equal(failures[0].field, "intro");
  assert.equal(failures[0].badText, "$x^2");
  const log = fs.readFileSync(path.join(root, "tools/generation-progress.log"), "utf8");
  assert.match(log, /requests=3 repairs=1/);
});
