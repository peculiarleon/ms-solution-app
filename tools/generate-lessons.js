/* Drafts a detailed lesson for every syllabus topic that does not have one yet.
   Usage:
     node tools/generate-lessons.js [subjectId] [--subject id] [--form 1-4] [--limit N] [--dry-run] [--force]
   Reads GEMINI_API_KEY from the environment or .env (same loader as gemini.js; values are never printed).
   Notes:
   - Uses stable unique topic.id as key for generation/progress/resume/output.
   - Skips topics marked hidden or suspect. Suspect becomes eligible only when verified:true.
   - Does not generate Physics until the Physics topic list is confirmed fixed (hard guard).
   - Comm topics get a strand label in prompt (Commerce / Principles of Accounts) from an explicit id map.
   - Output: tools/generated.json (map keyed by topic.id), public/data/lessons.generated.js (draft),
     tools/generation-progress.log, tools/generation-failures.json
   - Safe to stop and re-run: finished topic ids are skipped.
   - .env is loaded here the same way as gemini.js so real runs do not require exporting variables.
*/
"use strict";
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const root = path.join(__dirname, "..");
const { sanitizeAiText } = require("../sanitize.js");
const { parseJsonSafe } = require("../json-safe.js");
// Load .env the same way gemini.js does (no values printed). Generator can run without exporting vars.
try{require("fs").readFileSync(require("path").join(__dirname,"..",".env"),"utf8").split(/\r?\n/).forEach(l=>{
 const m=l.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/i);if(!m||l.trim().startsWith("#"))return;
 const v=m[2].replace(/^(["'])(.*)\1$/,"$2");if(process.env[m[1]]===undefined)process.env[m[1]]=v})}catch{}
const { validateGeneratedLesson, sanitizeLesson: _sanitizeLesson, balancedLatex } = require("../lesson-shape.js");

const SYS = "You write thorough lessons for Favour Solutions, a tutor for Zambian secondary school students (ECZ O-Level syllabus, Forms 1-4). Reply with JSON only, in exactly this shape: {\"intro\":string,\"points\":[string,...5 to 8 items],\"ex\":{\"q\":string,\"steps\":[string,...],\"a\":string},\"mistakes\":[string,...3 to 5 items],\"practice\":[{\"q\":string,\"a\":string},{\"q\":string,\"a\":string},{\"q\":string,\"a\":string}],\"kw\":string}. 'intro' starts with a clear definition in plain words and says why the topic matters. 'points' are the key concepts, rules or formulas, each explained in a full sentence. 'ex' is one fully worked example showing every step (Zambian context where natural, e.g. kwacha, Lusaka). 'mistakes' are common errors students make and how to avoid them. 'practice' has three questions of increasing difficulty, each with a complete correct answer. 'kw' is 8-15 lowercase search keywords separated by spaces. Write any mathematics in LaTeX with $...$ or $$...$$ (for example $\\\\frac{3}{4}$, $x^{2}$, $\\\\sqrt{16}$). IMPORTANT JSON/LaTeX rules: every backslash inside JSON must be written as two backslashes (\\\\frac not \\frac, \\\\times not \\times); put maths only inside $...$ or $$...$$; every opening delimiter must be closed in the same string; never use a bare $ for money (write K50 or 50 kwacha). Do not use LaTeX for ordinary words. Use simple clear English suited to the stated Form and stay within what that Form's syllabus topic covers. Be accurate; if unsure of a fact, leave it out.";

const COMM_STRAND_BY_ID = {
  "comm:1:1.1:commerce":"Commerce",
  "comm:1:1.2:production":"Commerce",
  "comm:1:1.3:home-trade":"Commerce",
  "comm:1:1.4:contracts":"Commerce",
  "comm:1:1.5:entrepreneurship":"Commerce",
  "comm:2:2.1:entrepreneurship":"Commerce",
  "comm:2:2.2:buying-and-selling-on-credit":"Commerce",
  "comm:2:2.3:international-trade":"Commerce",
  "comm:2:2.4:customs-and-excise-authority":"Commerce",
  "comm:2:2.5:online-business":"Commerce",
  "comm:2:2.6":"Commerce",
  "comm:3:3.1:business-units":"Commerce",
  "comm:3:3.2:capital-markets":"Commerce",
  "comm:3:3.3:banking-and-finance":"Commerce",
  "comm:3:3.4:insurance":"Commerce",
  "comm:4:4.1:communication":"Commerce",
  "comm:4:4.2:transport":"Commerce",
  "comm:4:4.3:warehousing":"Commerce",
  "comm:4:4.4:advertising":"Commerce",
  "comm:1:1.1:principles-of-accounts":"Principles of Accounts",
  "comm:1:1.2:ethics":"Principles of Accounts",
  "comm:1:1.3:business-transactions":"Principles of Accounts",
  "comm:1:1.4:the-ledger":"Principles of Accounts",
  "comm:1:1.5:books-of-prime-entry":"Principles of Accounts",
  "comm:2:2.1:books-of-prime-entry":"Principles of Accounts",
  "comm:2:2.2:trial-balance":"Principles of Accounts",
  "comm:2:2.3:capital-and-revenue-receipts-and-expenditure":"Principles of Accounts",
  "comm:2:2.4:financial-statements-of-a-sole-trader":"Principles of Accounts",
  "comm:2:2.5:introduction-to-accounting-ratios":"Principles of Accounts",
  "comm:3:3.1:adjustments-to-financial-statements":"Principles of Accounts",
  "comm:3:3.2:bank-reconciliation":"Principles of Accounts",
  "comm:3:3.3:limitations-of-the-trial-balance":"Principles of Accounts",
  "comm:3:3.4:control-accounts":"Principles of Accounts",
  "comm:3:3.5":"Principles of Accounts",
  "comm:4:4.1:accounts-of-non-profit-making-organisations-club-accounts":"Principles of Accounts",
  "comm:4:4.2:partnership-accounts":"Principles of Accounts",
  "comm:4:4.3:incomplete-records-and-single-entry":"Principles of Accounts",
  "comm:4:4.4:manufacturing-accounts":"Principles of Accounts",
  "comm:4:4.5":"Principles of Accounts"
};

function loadTopics(rootDir) {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, "public/data/topics.js"), "utf8"), box);
  return box.window.MS_DATA;
}
function loadLessons(rootDir) {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, "public/data/lessons.js"), "utf8"), box);
  return box.window.MS_LESSONS || {};
}
function legacyKey(subId, code) { return subId + ":" + code; }

function commStrand(topic) {
  if (COMM_STRAND_BY_ID[topic.id]) return COMM_STRAND_BY_ID[topic.id];
  return null; // unknown - caller must report, not guess
}

function topicEligible(topic, subjectId) {
  if (topic.hidden) return { ok:false, reason:"hidden" };
  if (topic.suspect && !topic.verified) return { ok:false, reason:"suspect" };
  if (subjectId === "phys") return { ok:false, reason:"physics-blocked-until-confirmed" };
  if (subjectId === "comm") return { ok:false, reason:"commerce-awaiting-confirmation" };
  return { ok:true, reason:"" };
}

// Generator uses the strict contract matching its prompt; teacher UI uses the tolerant storage validator.
function validateLesson(L) {
  return validateGeneratedLesson(L);
}

function sanitizeLesson(L) {
  const out = _sanitizeLesson(L);
  out.draft = true;
  return out;
}

const GENERATED_ALLOWED = new Set(["intro", "points", "ex", "mistakes", "practice", "kw", "draft"]);
function normalizeGeneratedLesson(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok:false, error:"lesson: not an object", stripped:[], trimmed:{} };
  const stripped = Object.keys(raw).filter(k => !GENERATED_ALLOWED.has(k));
  const exRaw = raw.ex && typeof raw.ex === "object" && !Array.isArray(raw.ex) ? raw.ex : raw.ex;
  const ex = exRaw && typeof exRaw === "object" && !Array.isArray(exRaw) ? {
    q: exRaw.q,
    steps: Array.isArray(exRaw.steps) ? exRaw.steps.slice(0, 12) : exRaw.steps,
    a: exRaw.a
  } : exRaw;
  const lesson = {
    intro: raw.intro,
    points: Array.isArray(raw.points) ? raw.points.slice(0, 8) : raw.points,
    ex,
    mistakes: Array.isArray(raw.mistakes) ? raw.mistakes.slice(0, 5) : raw.mistakes,
    practice: Array.isArray(raw.practice) ? raw.practice.slice(0, 3).map(p => (p && typeof p === "object" && !Array.isArray(p)) ? { q:p.q, a:p.a } : p) : raw.practice,
    kw: raw.kw
  };
  if (Object.prototype.hasOwnProperty.call(raw, "draft")) lesson.draft = raw.draft;
  return {
    ok: true,
    lesson,
    stripped,
    trimmed: {
      points: Array.isArray(raw.points) ? Math.max(0, raw.points.length - lesson.points.length) : 0,
      mistakes: Array.isArray(raw.mistakes) ? Math.max(0, raw.mistakes.length - lesson.mistakes.length) : 0,
      practice: Array.isArray(raw.practice) ? Math.max(0, raw.practice.length - lesson.practice.length) : 0,
      steps: Array.isArray(ex && ex.steps) ? Math.max(0, exRaw.steps.length - ex.steps.length) : 0
    }
  };
}

function loadJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
function saveJson(file, value) { fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n"); }
function appendLog(file, line) { fs.appendFileSync(file, line + "\n"); }

function buildLegacyIndex(data) {
  const m = new Map();
  for (const sub of data.subjects) for (const t of sub.topics) {
    const k = legacyKey(sub.id, t.c);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(t.id);
  }
  return m;
}

function buildJobs(data, lessons, generated, opts) {
  const jobs = [];
  const skipped = {};
  const unknownComm = [];
  const legacyIndex = buildLegacyIndex(data);
  for (const sub of data.subjects) {
    if (opts.subject && sub.id !== opts.subject) continue;
    for (const t of sub.topics) {
      if (opts.form && String(t.f) !== String(opts.form)) continue;
      const elig = topicEligible(t, sub.id);
      if (!elig.ok) {
        skipped[sub.id] = skipped[sub.id] || { name: sub.name, hidden: 0, suspect: 0, "physics-blocked-until-confirmed": 0, "commerce-awaiting-confirmation": 0, total: 0 };
        skipped[sub.id][elig.reason] = (skipped[sub.id][elig.reason] || 0) + 1;
        skipped[sub.id].total++;
        continue;
      }
      if (sub.id === "comm") {
        const strand = commStrand(t);
        if (!strand) unknownComm.push({ id: t.id, title: t.t, code: t.c, form: t.f });
      }
      const id = t.id;
      const oldKey = legacyKey(sub.id, t.c);
      const legacyIds = legacyIndex.get(oldKey) || [];
      const legacyUnique = legacyIds.length === 1 && legacyIds[0] === id;
      // Resume by legacy key ONLY when it maps to exactly one topic. Ambiguous legacy keys use unique id only.
      const already = (!opts.force) && (generated[id] || lessons[id] || (legacyUnique && (generated[oldKey] || lessons[oldKey])));
      if (already) continue;
      jobs.push({ id, oldKey, legacyUnique, subjectId: sub.id, subjectName: sub.name, form: t.f, code: t.c, title: t.t, strand: sub.id === "comm" ? commStrand(t) : null });
    }
  }
  return { jobs, skipped, unknownComm };
}

function promptFor(job) {
  const strandLine = job.subjectId === "comm" ? ` Strand: ${job.strand}. Write this lesson for the ${job.strand} paper/syllabus strand (not the other strand).` : "";
  return `Subject: ${job.subjectName}.${strandLine} Form ${job.form}. Syllabus topic ${job.code} (id ${job.id}): ${job.title}. Write the lesson.`;
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const out = { subject: null, form: null, limit: Infinity, dryRun: false, force: false, rpm: 20, help: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--help" || a === "-h") out.help = true;
    else if (a === "--dry-run") out.dryRun = true;
    else if (a === "--force") out.force = true;
    else if (a === "--subject") out.subject = args[++i];
    else if (a === "--form") out.form = args[++i];
    else if (a === "--limit") out.limit = Number(args[++i]);
    else if (a === "--rpm") out.rpm = Number(args[++i]);
    else if (!a.startsWith("-") && !out.subject) out.subject = a; // backward compat positional
  }
  return out;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function withRateLimit(state, rpm) {
  const minGap = Math.ceil(60000 / Math.max(1, rpm));
  const now = Date.now();
  const wait = Math.max(0, (state.lastAt || 0) + minGap - now);
  if (wait) await sleep(wait);
  state.lastAt = Date.now();
}

function isRateLimitErr(e) {
  const msg = String((e && e.message) || e || "").toLowerCase();
  return (e && e.status === 429) || msg.includes("429") || msg.includes("rate") || msg.includes("quota") || msg.includes("resource_exhausted");
}

function maxRequestsPerTopic(opts) {
  const attempts = opts.maxAttempts || 4;
  const repairs = opts.maxRepairs == null ? 1 : Math.max(0, Number(opts.maxRepairs) || 0);
  return attempts + repairs;
}

function saveGenerated(rootDir, generated) {
  saveJson(path.join(rootDir, "tools/generated.json"), generated);
  fs.writeFileSync(path.join(rootDir, "public/data/lessons.generated.js"),
    "/* DRAFT lessons made by tools/generate-lessons.js. Review before publishing. */\nwindow.MS_LESSONS=Object.assign(window.MS_LESSONS||{}," + JSON.stringify(generated) + ");\n");
}

function getByPath(obj, path) {
  const parts = String(path || "").replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean);
  let cur = obj;
  for (const p of parts) {
    if (cur == null) return undefined;
    cur = cur[p];
  }
  return cur;
}
function setByPath(obj, path, value) {
  const parts = String(path || "").replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean);
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (cur[p] == null || typeof cur[p] !== "object") return false;
    cur = cur[p];
  }
  const last = parts[parts.length - 1];
  if (cur == null || !(last in cur)) return false;
  cur[last] = value;
  return true;
}

async function repairLessonField(job, lesson, field, reason, opts, deps) {
  const value = getByPath(lesson, field);
  if (typeof value !== "string") return { ok:false, error:"field not repairable as string" };
  const limiterState = deps.limiterState;
  await withRateLimit(limiterState, opts.rpm || 20);
  const repairSystem = "You repair one lesson field for a Zambian ECZ lesson. Return JSON only: {\"value\": string}. Preserve meaning and difficulty. Use LaTeX only inside $...$ or $$...$$. Every backslash inside JSON must be doubled (\\\\frac, \\\\times). Every opening math delimiter must be closed. Never use a bare $ for money (write K50 or 50 kwacha). Return only the corrected field value.";
  const repairUser = `Subject: ${job.subjectName}. Form ${job.form}. Topic ${job.code}: ${job.title}.\nField: ${field}\nValidation error: ${reason}\nOriginal value:\n${JSON.stringify(value)}\n\nReturn corrected JSON only.`;
  const txt = await deps.generate({ system: repairSystem, user: repairUser, json: true, maxOutputTokens: 1200, temperature: 0 });
  const cleaned = String(txt || "").replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const parsed = parseJsonSafe(cleaned);
  if (!parsed.ok || !parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value) || typeof parsed.value.value !== "string") {
    return { ok:false, error:"repair response invalid JSON/shape" };
  }
  return { ok:true, value: parsed.value.value, repairedParse: parsed.repaired };
}

async function generateOne(job, opts, deps) {
  const gen = deps.generate;
  const limiterState = deps.limiterState;
  let attempt = 0;
  const maxAttempts = opts.maxAttempts || 4;
  const maxRepairs = opts.maxRepairs == null ? 1 : Math.max(0, Number(opts.maxRepairs) || 0);
  let requests = 0;
  let repairs = 0;
  let lastError = "unknown failure";
  let lastField = "";
  let lastBadText = "";
  while (attempt < maxAttempts) {
    attempt++;
    try {
      await withRateLimit(limiterState, opts.rpm || 20);
      requests++;
      const txt = await gen({ system: SYS, user: promptFor(job), json: true, maxOutputTokens: 8192, temperature: 0.5 });
      const cleaned = String(txt || "").replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
      const parsed = parseJsonSafe(cleaned);
      if (!parsed.ok) throw new Error("invalid JSON: " + parsed.error);
      const norm = normalizeGeneratedLesson(parsed.value);
      if (!norm.ok) throw new Error("bad shape: " + norm.error);
      let lessonCandidate = norm.lesson;
      let err = validateLesson(lessonCandidate);
      while (err && /unbalanced LaTeX delimiters|contains control character/.test(err) && repairs < maxRepairs) {
        const field = err.split(": ")[0];
        const bad = getByPath(lessonCandidate, field);
        lastError = err; lastField = field; lastBadText = typeof bad === "string" ? bad : "";
        const rep = await repairLessonField(job, lessonCandidate, field, err, opts, { generate: gen, limiterState });
        requests++; repairs++;
        if (!rep.ok) { err = err + " (repair failed: " + rep.error + ")"; break; }
        const copy = JSON.parse(JSON.stringify(lessonCandidate));
        if (!setByPath(copy, field, rep.value)) { err = err + " (repair failed: field path missing)"; break; }
        lessonCandidate = copy;
        err = validateLesson(lessonCandidate);
      }
      if (err) {
        const field = err.split(": ")[0];
        const bad = getByPath(lessonCandidate, field);
        lastField = field; lastBadText = typeof bad === "string" ? bad : lastBadText;
        throw new Error("bad shape: " + err);
      }
      const lesson = sanitizeLesson(lessonCandidate);
      const err2 = validateLesson(lesson);
      if (err2) throw new Error("bad shape after sanitize: " + err2);
      return { ok: true, lesson, attempts: attempt, requests, repairs, normalized: { stripped: norm.stripped, trimmed: norm.trimmed } };
    } catch (e) {
      lastError = String((e && e.message) || e);
      const retryable = attempt < maxAttempts;
      const waitMs = isRateLimitErr(e) ? Math.min(30000, 3000 * attempt) : (1000 * Math.pow(2, attempt - 1));
      if (!retryable) return { ok: false, error: lastError, attempts: attempt, requests, repairs, field: lastField, badText: lastBadText };
      await sleep(waitMs);
    }
  }
  return { ok: false, error: lastError, attempts: maxAttempts, requests, repairs, field: lastField, badText: lastBadText };
}

async function run(opts, deps) {
  const rootDir = opts.rootDir || root;
  const data = loadTopics(rootDir);
  const lessons = loadLessons(rootDir);
  const generatedPath = path.join(rootDir, "tools/generated.json");
  const failuresPath = path.join(rootDir, "tools/generation-failures.json");
  const progressPath = path.join(rootDir, "tools/generation-progress.log");
  const generated = loadJson(generatedPath, {});
  const { jobs, skipped, unknownComm } = buildJobs(data, lessons, generated, opts);
  const selected = jobs.slice(0, Number.isFinite(opts.limit) ? opts.limit : jobs.length);
  const estimate = {
    selected: selected.length,
    totalEligiblePending: jobs.length,
    skippedBySubject: skipped,
    unknownCommStrand: unknownComm,
    requestsPerTopicMax: maxRequestsPerTopic(opts),
    estimatedRequestsMax: selected.length * maxRequestsPerTopic(opts),
    estimatedRequestsLikely: selected.length,
    rpm: opts.rpm || 20,
    note: "Estimate counts 1 request per topic (likely), up to max attempts plus one targeted field repair. No requests made in --dry-run."
  };

  if (opts.dryRun) {
    return { ok: true, dryRun: true, estimate, skippedBySubject: skipped, rejected: [], jobs: selected.map(j => ({ id: j.id, subject: j.subjectId, form: j.form, title: j.title, strand: j.strand })) };
  }

  if (!deps || typeof deps.generate !== "function") throw new Error("generate function required");
  if (unknownComm.length) {
    const err = new Error("Unknown Commerce strand for topic ids: " + unknownComm.map(x => x.id).join(", "));
    err.unknownComm = unknownComm;
    throw err;
  }

  const failures = loadJson(failuresPath, []);
  const limiterState = { lastAt: 0 };
  let ok = 0, fail = 0;
  const rejected = [];
  appendLog(progressPath, `[${new Date().toISOString()}] START selected=${selected.length} subject=${opts.subject||"all"} form=${opts.form||"all"} force=${!!opts.force}`);
  for (let i = 0; i < selected.length; i++) {
    const job = selected[i];
    appendLog(progressPath, `[${new Date().toISOString()}] BEGIN ${i + 1}/${selected.length} ${job.id} :: ${job.subjectName} F${job.form} ${job.code} ${job.title}`);
    const res = await generateOne(job, opts, { generate: deps.generate, limiterState });
    if (res.ok) {
      generated[job.id] = res.lesson;
      saveGenerated(rootDir, generated);
      ok++;
      const normalized = res.normalized || { stripped:[], trimmed:{} };
      const tolerated = normalized.stripped.length + Object.keys(normalized.trimmed).reduce((sum, k) => sum + (Number(normalized.trimmed[k]) || 0), 0);
      appendLog(progressPath, `[${new Date().toISOString()}] OK ${job.id} attempts=${res.attempts} requests=${res.requests||res.attempts} repairs=${res.repairs||0} tolerated=${tolerated}`);
      console.log(`OK ${ok}/${selected.length} ${job.subjectName} F${job.form} ${job.code} ${job.title} [${job.id}]${tolerated ? " (tolerated " + tolerated + " extra item" + (tolerated === 1 ? "" : "s") + ")" : ""}`);
    } else {
      fail++;
      const rec = { id: job.id, subject: job.subjectId, form: job.form, code: job.code, title: job.title, error: res.error, reason: res.error, at: new Date().toISOString(), attempts: res.attempts, requests: res.requests || res.attempts || 0, repairs: res.repairs || 0, field: res.field || "", badText: res.badText || "" };
      failures.push(rec);
      rejected.push(rec);
      saveJson(failuresPath, failures);
      appendLog(progressPath, `[${new Date().toISOString()}] FAIL ${job.id} attempts=${res.attempts} requests=${res.requests||res.attempts} repairs=${res.repairs||0} error=${res.error}`);
      console.log(`FAIL ${job.id}: ${res.error}`);
    }
  }
  appendLog(progressPath, `[${new Date().toISOString()}] END ok=${ok} fail=${fail} selected=${selected.length}`);
  return { ok: true, dryRun: false, estimate, written: ok, failed: fail, skippedBySubject: skipped, rejected, failuresPath, progressPath, generatedPath };
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    console.log("Usage: node tools/generate-lessons.js [subjectId] [--subject id] [--form 1-4] [--limit N] [--dry-run] [--force] [--rpm N]");
    process.exit(0);
  }
  // Safety: never generate Physics until confirmed. Never generate Commerce until strand map confirmed.
  if (opts.subject === "phys") {
    console.error("Physics generation is blocked until the Physics topic list is confirmed fixed. Use math, bio, chem, etc.");
    process.exit(2);
  }
  if (opts.subject === "comm") {
    console.error("Commerce generation is blocked until the Commerce/Principles of Accounts strand map is confirmed.");
    process.exit(2);
  }
  const data = loadTopics(root);
  const lessons = loadLessons(root);
  const generated = loadJson(path.join(root, "tools/generated.json"), {});
  const { jobs, skipped, unknownComm } = buildJobs(data, lessons, generated, opts);
  const selected = jobs.slice(0, Number.isFinite(opts.limit) ? opts.limit : jobs.length);

  console.log("Skipped (hidden/suspect/physics-blocked) by subject:");
  console.log(JSON.stringify(skipped, null, 2));
  if (unknownComm.length) {
    console.log("UNKNOWN Commerce strand (not guessing):");
    console.log(JSON.stringify(unknownComm, null, 2));
  }
  console.log(`Eligible pending topics: ${jobs.length}. Selected: ${selected.length}.`);
  console.log(`Estimated requests: likely ${selected.length}, max ${selected.length * maxRequestsPerTopic(opts)} (retries/bad JSON plus one field repair). RPM cap: ${opts.rpm || 20}.`);

  if (opts.dryRun) {
    console.log("Dry run - no Gemini requests made.");
    console.log("Selected IDs:");
    selected.forEach(j => console.log(` - ${j.id} | ${j.subjectName} F${j.form} ${j.code} | ${j.title}${j.strand ? " | strand=" + j.strand : ""}`));
    console.log("Summary: " + JSON.stringify({ generated:0, rejected:[], skipped:skipped }, null, 2));
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    console.error("GEMINI_API_KEY is missing. Set it in .env (loaded the same way as gemini.js) or export it. Use --dry-run to inspect selection without calling Gemini.");
    process.exit(1);
  }
  if (unknownComm.length) {
    console.error("Refusing to generate: unknown Commerce strand assignments exist. See list above.");
    process.exit(3);
  }

  const { generate } = require("../gemini.js");
  const result = await run(opts, { generate });
  console.log("Summary: " + JSON.stringify({
    generated: result.written,
    rejected: result.rejected.map(r => ({ id:r.id, reason:r.reason || r.error })),
    skipped: result.skippedBySubject,
    files: { drafts: result.generatedPath, failures: result.failuresPath, progress: result.progressPath }
  }, null, 2));
}

if (require.main === module) {
  main().catch(e => { console.error(e && e.stack || e); process.exit(1); });
}

module.exports = { SYS, COMM_STRAND_BY_ID, loadTopics, loadLessons, commStrand, topicEligible, buildLegacyIndex, validateLesson, normalizeGeneratedLesson, sanitizeLesson, buildJobs, promptFor, parseArgs, generateOne, run, saveGenerated };
