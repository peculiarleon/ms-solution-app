#!/usr/bin/env node
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");

function loadOldTopics() {
  const file = path.join(ROOT, "public/data/topics.js");
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), box);
  const out = [];
  for (const sub of ((box.window.MS_DATA && box.window.MS_DATA.subjects) || [])) {
    for (const topic of (sub.topics || [])) {
      out.push({
        sub: sub.id,
        subName: sub.name,
        f: Number(topic.f),
        c: String(topic.c),
        t: String(topic.t),
        id: String(topic.id || (sub.id + ":" + topic.f + ":" + topic.c)),
        key: sub.id + ":" + String(topic.c)
      });
    }
  }
  return out;
}

function collectStaticAudit(curriculum) {
  const oldTopics = loadOldTopics();
  const oldById = new Map();
  const oldByKey = new Map();
  for (const old of oldTopics) {
    oldById.set(old.id, old);
    if (!oldByKey.has(old.key)) oldByKey.set(old.key, []);
    oldByKey.get(old.key).push(old);
  }
  const currentItems = [];
  const currentById = new Map();
  for (const subject of (curriculum.DATA.subjects || [])) {
    for (const topic of (subject.topics || [])) {
      const items = [topic].concat(topic.subtopics || []);
      for (const item of items) {
        const current = {
          sub: subject.id,
          subName: subject.name,
          id: String(item.id),
          sid: String(item.sid || ""),
          f: Number(item.f),
          c: String(item.c),
          t: String(item.t),
          kind: item === topic ? "topic" : "subtopic",
          legacyId: String(item.legacyId || ""),
          legacy: String(item.legacy || "")
        };
        currentItems.push(current);
        currentById.set(current.id, current);
      }
    }
  }

  const matchedOldIds = new Set();
  const same = [];
  const safeAliases = [];
  const collisions = [];
  for (const current of currentItems) {
    if (!current.legacyId) continue;
    matchedOldIds.add(current.legacyId);
    if (current.legacyId === current.id) same.push(current);
    else if (currentById.has(current.legacyId)) collisions.push(current);
    else safeAliases.push(current);
  }
  const unmappedOld = oldTopics.filter(old => !matchedOldIds.has(old.id));
  const ambiguousKeys = [];
  for (const [key, items] of oldByKey.entries()) {
    if (items.length > 1) ambiguousKeys.push({ key, items });
  }
  ambiguousKeys.sort((a, b) => a.key.localeCompare(b.key));

  return {
    oldTopics,
    oldById,
    oldByKey,
    currentItems,
    currentById,
    matchedOldIds,
    same,
    safeAliases,
    collisions,
    unmappedOld,
    ambiguousKeys
  };
}

function loadEnv(file) {
  try {
    const text = fs.readFileSync(file, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m || process.env[m[1]] !== undefined) continue;
      let value = m[2];
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      process.env[m[1]] = value;
    }
  } catch (e) {
    if (e && e.code !== "ENOENT") throw e;
  }
}

function dbHostFromUrl(raw) {
  try { return new URL(raw).host; }
  catch { return "(unparseable DATABASE_URL)"; }
}

function classifyStoredTopic(id, staticAudit) {
  const current = staticAudit.currentById.get(id) || null;
  const old = staticAudit.oldById.get(id) || null;
  if (current && old && current.t.trim().toLowerCase() !== old.t.trim().toLowerCase()) return "ambiguous-collision";
  if (current && old) return "shared-same-title";
  if (current) return "current-only";
  if (old) return "legacy-only";
  return "unknown";
}

function summarizeStoredRows(rows, staticAudit) {
  const counts = {};
  const findings = [];
  for (const row of rows) {
    const kind = classifyStoredTopic(row.topic_id, staticAudit);
    counts[kind] = (counts[kind] || 0) + 1;
    const current = staticAudit.currentById.get(row.topic_id) || null;
    const old = staticAudit.oldById.get(row.topic_id) || null;
    findings.push({
      topic_id: row.topic_id,
      scheme: row.topic_scheme || "",
      rows: Number(row.rows),
      statuses: row.statuses || [],
      kind,
      currentTitle: current ? current.t : "",
      oldTitle: old ? old.t : ""
    });
  }
  return { counts, findings };
}

async function auditDatabase(staticAudit, envFile) {
  loadEnv(envFile);
  const url = String(process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL || process.env.POSTGRES_URL || "").trim();
  if (!url) return { ok: false, host: "(not set)", error: "DATABASE_URL is not set" };
  const host = dbHostFromUrl(url);
  const { Pool } = require("pg");
  const production = process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL) || /^https:/i.test(process.env.PUBLIC_URL || "");
  let localDb = false;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, "");
    localDb = host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {}
  const sslDisabled = /[?&]sslmode=disable(?:&|$)/i.test(url);
  const sslRequired = /[?&]sslmode=require(?:&|$)/i.test(url);
  const useSsl = !sslDisabled && (sslRequired || (production && !localDb));
  const pool = new Pool({
    connectionString: url,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    max: 2,
    connectionTimeoutMillis: 10000
  });
  try {
    const result = { ok: true, host, lessons: null, pastQuestions: null };
    const hasLessons = await pool.query("SELECT 1 FROM information_schema.tables WHERE table_name='lessons'");
    if (hasLessons.rowCount) {
      const totals = await pool.query("SELECT status, COUNT(*)::int AS rows FROM lessons GROUP BY status ORDER BY status");
      const rows = await pool.query(
        `SELECT topic_id, COUNT(*)::int AS rows, MIN(version) AS min_version, MAX(version) AS max_version,
                array_agg(DISTINCT status ORDER BY status) AS statuses
         FROM lessons GROUP BY topic_id ORDER BY topic_id`
      );
      const summary = summarizeStoredRows(rows.rows, staticAudit);
      result.lessons = {
        totalRows: totals.rows.reduce((n, r) => n + Number(r.rows || 0), 0),
        statusTotals: totals.rows,
        topicCount: rows.rowCount,
        counts: summary.counts,
        findings: summary.findings
      };
    }
    const hasQuestions = await pool.query("SELECT 1 FROM information_schema.tables WHERE table_name='past_questions'");
    if (hasQuestions.rowCount) {
      const hasScheme = await pool.query("SELECT 1 FROM information_schema.columns WHERE table_name='past_questions' AND column_name='topic_scheme'");
      let totals;
      let rows;
      if (hasScheme.rowCount) {
        totals = await pool.query("SELECT topic_scheme, status, COUNT(*)::int AS rows FROM past_questions GROUP BY topic_scheme, status ORDER BY topic_scheme, status");
        rows = await pool.query(
          `SELECT topic_id, topic_scheme, COUNT(*)::int AS rows,
                  array_agg(DISTINCT status ORDER BY status) AS statuses
           FROM past_questions GROUP BY topic_id, topic_scheme ORDER BY topic_scheme, topic_id`
        );
      } else {
        totals = await pool.query("SELECT status, COUNT(*)::int AS rows FROM past_questions GROUP BY status ORDER BY status");
        rows = await pool.query(
          `SELECT topic_id, NULL::text AS topic_scheme, COUNT(*)::int AS rows,
                  array_agg(DISTINCT status ORDER BY status) AS statuses
           FROM past_questions GROUP BY topic_id ORDER BY topic_id`
        );
      }
      const summary = summarizeStoredRows(rows.rows, staticAudit);
      result.pastQuestions = {
        hasScheme: Boolean(hasScheme.rowCount),
        totalRows: totals.rows.reduce((n, r) => n + Number(r.rows || 0), 0),
        statusTotals: totals.rows,
        topicCount: rows.rowCount,
        counts: summary.counts,
        findings: summary.findings
      };
    }
    return result;
  } catch (e) {
    return { ok: false, host, error: String(e && e.code ? e.code + ": " + e.message : e && e.message || e) };
  } finally {
    await pool.end().catch(() => {});
  }
}

function escCell(value) {
  return String(value == null ? "" : value).replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function table(headers, rows) {
  const out = [];
  out.push("| " + headers.join(" | ") + " |");
  out.push("| " + headers.map(() => "---").join(" | ") + " |");
  for (const row of rows) out.push("| " + row.map(escCell).join(" | ") + " |");
  return out.join("\n");
}

function renderMarkdown(staticAudit, dbAudit, generatedAt) {
  const lines = [];
  lines.push("# Curriculum Legacy & Collision Audit");
  lines.push("");
  lines.push("Generated: " + generatedAt);
  lines.push("");
  lines.push("## Summary");
  lines.push("");
  lines.push("- Old `public/data/topics.js` topics: **" + staticAudit.oldTopics.length + "**");
  lines.push("- Current curriculum items: **" + staticAudit.currentItems.length + "** (" + staticAudit.currentItems.filter(x => x.kind === "topic").length + " topics, " + staticAudit.currentItems.filter(x => x.kind === "subtopic").length + " subtopics)");
  lines.push("- Old topics linked to a current item via `legacyId`: **" + staticAudit.matchedOldIds.size + "**");
  lines.push("- Current items with the same ID as their legacy ID: **" + staticAudit.same.length + "**");
  lines.push("- Safe legacy aliases (legacy ID differs and does not collide): **" + staticAudit.safeAliases.length + "**");
  lines.push("- Colliding legacy IDs (legacy ID is another current item's canonical ID): **" + staticAudit.collisions.length + "**");
  lines.push("- Ambiguous legacy keys (`subject:code`, multiple old topics): **" + staticAudit.ambiguousKeys.length + "** keys / **" + staticAudit.ambiguousKeys.reduce((n, k) => n + k.items.length, 0) + "** old topics");
  lines.push("- Old topics not linked to any current item by `legacyId`: **" + staticAudit.unmappedOld.length + "**");
  lines.push("");
  lines.push("Current curriculum canonical IDs are unique. The collisions below are cross-scheme overlaps: an old identifier from `public/data/topics.js` equals the new canonical ID of a different item after the new syllabus renumbered or shifted topics.");
  lines.push("");
  lines.push("## Why the collisions exist");
  lines.push("");
  lines.push("IDs are built as `subject:form:syllabusCode`. The new syllabus source renumbered some topics relative to the old `topics.js` data. The legacy matcher then records the old ID as `legacyId`; when the new code of one item equals the old code of another, an old stored tag and a new canonical ID share the same string but mean different topics. Examples:");
  lines.push("");
  lines.push("- Biology Form 1 swapped cell-structure codes `1.2.2` and `1.2.3`.");
  lines.push("- Biology Form 1 inserted/moved `The Soil - Composition and Fertility` to `1.6.4`; old `1.6.3` is now `Waste Management` in the new data.");
  lines.push("- Computer Science Form 3 inserted `Database` at `3.7`, shifting Artificial Intelligence, IoT, Mobile application, Cloud computing, and Robotics down one position (`3.8`-`3.12`).");
  lines.push("");
  lines.push("Do **not** change the current syllabus display codes just to avoid this: they are the official curriculum codes shown to students and used by the curriculum data. Changing old codes would also break historical records. The correct safeguard is to distinguish ID schemes explicitly (for example `past_questions.topic_scheme`, already implemented) and migrate ambiguous rows only after checking live data.");
  lines.push("");
  lines.push("## Colliding IDs (manual decision required)");
  lines.push("");
  const collisionRows = staticAudit.collisions.map(item => {
    const oldAtLegacy = staticAudit.oldById.get(item.legacyId);
    const conflictingCurrent = staticAudit.currentById.get(item.legacyId);
    return [
      item.id,
      item.t,
      item.legacyId,
      oldAtLegacy ? oldAtLegacy.t : "(not in old topics.js)",
      conflictingCurrent ? conflictingCurrent.t : "(not a current ID)"
    ];
  });
  lines.push(table([
    "New item ID", "New item title", "Mapped legacy ID", "Old title stored at legacy ID", "Conflicting current title at same ID"
  ], collisionRows));
  lines.push("");
  lines.push("## Safe legacy aliases");
  lines.push("");
  lines.push("These legacy IDs differ from the new canonical ID and do not collide with another current item. Lesson lookup may safely fall back to them after trying the canonical ID.");
  lines.push("");
  lines.push(table([
    "Current ID", "Current title", "Legacy ID", "Old title"
  ], staticAudit.safeAliases.map(item => [
    item.id,
    item.t,
    item.legacyId,
    (staticAudit.oldById.get(item.legacyId) || {}).t || ""
  ])));
  lines.push("");
  lines.push("## Ambiguous legacy keys");
  lines.push("");
  lines.push("Bare `subject:code` keys that match more than one old topic. The old `topics.js` unique IDs with slug suffixes remain unique; bare keys must not be guessed.");
  lines.push("");
  lines.push(table([
    "Ambiguous key", "Old unique IDs and titles"
  ], staticAudit.ambiguousKeys.map(entry => [
    entry.key,
    entry.items.map(x => x.id + " — " + x.t).join("; ")
  ])));
  lines.push("");
  lines.push("## Unmapped old topics");
  lines.push("");
  lines.push("Old topics with no `legacyId` on any current item. These are candidates for review/retirement; old data tagged with these IDs will not resolve to a current topic automatically.");
  lines.push("");
  lines.push(table([
    "Subject", "Form", "Code", "Old ID", "Old title"
  ], staticAudit.unmappedOld.map(old => [
    old.sub, old.f, old.c, old.id, old.t
  ])));
  lines.push("");
  lines.push("## Database cross-check");
  lines.push("");
  if (!dbAudit) {
    lines.push("Not run. Pass `--db` to query the database configured by `.env`.");
  } else if (!dbAudit.ok) {
    lines.push("Not completed: database host `" + dbAudit.host + "` failed with `" + dbAudit.error + "`.");
    lines.push("");
    lines.push("Re-run in an environment with database access:");
    lines.push("");
    lines.push("```bash");
    lines.push("node tools/audit-legacy-topics.js --db --markdown");
    lines.push("```");
  } else {
    lines.push("Database host: `" + dbAudit.host + "`");
    lines.push("");
    if (dbAudit.lessons) {
      lines.push("### Lessons");
      lines.push("");
      lines.push("- Total rows: **" + dbAudit.lessons.totalRows + "**");
      lines.push("- Distinct `topic_id` values: **" + dbAudit.lessons.topicCount + "**");
      lines.push("- By status: " + dbAudit.lessons.statusTotals.map(r => r.status + "=" + r.rows).join(", "));
      lines.push("- By classification: " + Object.entries(dbAudit.lessons.counts).map(([k, v]) => k + "=" + v).join(", "));
      lines.push("");
      lines.push(table([
        "Topic ID", "Classification", "Rows", "Statuses", "Current title", "Old title"
      ], dbAudit.lessons.findings.map(f => [f.topic_id, f.kind, f.rows, f.statuses.join(","), f.currentTitle, f.oldTitle])));
    } else {
      lines.push("Lessons table not found.");
    }
    lines.push("");
    if (dbAudit.pastQuestions) {
      lines.push("### Past questions");
      lines.push("");
      lines.push("- `topic_scheme` column present: **" + (dbAudit.pastQuestions.hasScheme ? "yes" : "no") + "**");
      lines.push("- Total rows: **" + dbAudit.pastQuestions.totalRows + "**");
      lines.push("- Distinct `(topic_id, topic_scheme)` values: **" + dbAudit.pastQuestions.topicCount + "**");
      lines.push("- By scheme/status: " + dbAudit.pastQuestions.statusTotals.map(r => (r.topic_scheme || "(none)") + "/" + r.status + "=" + r.rows).join(", "));
      lines.push("- By classification: " + Object.entries(dbAudit.pastQuestions.counts).map(([k, v]) => k + "=" + v).join(", "));
      lines.push("");
      lines.push(table([
        "Topic ID", "Scheme", "Classification", "Rows", "Statuses", "Current title", "Old title"
      ], dbAudit.pastQuestions.findings.map(f => [f.topic_id, f.scheme || "(none)", f.kind, f.rows, f.statuses.join(","), f.currentTitle, f.oldTitle])));
    } else {
      lines.push("Past questions table not found.");
    }
  }
  lines.push("");
  return lines.join("\n");
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const out = { db: false, markdown: false, out: null };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--db") out.db = true;
    else if (a === "--markdown") out.markdown = true;
    else if (a === "--out") out.out = args[++i] || null;
    else if (a.startsWith("--out=")) out.out = a.slice("--out=".length);
  }
  return out;
}

async function main() {
  const opts = parseArgs(process.argv);
  const curriculum = require(path.join(ROOT, "curriculum.js"));
  const staticAudit = collectStaticAudit(curriculum);
  const dbAudit = opts.db ? await auditDatabase(staticAudit, path.join(ROOT, ".env")) : null;
  const generatedAt = new Date().toISOString().slice(0, 10);
  const text = opts.markdown
    ? renderMarkdown(staticAudit, dbAudit, generatedAt)
    : JSON.stringify({ generatedAt, static: {
        oldTopics: staticAudit.oldTopics.length,
        currentTopics: staticAudit.currentItems.filter(x => x.kind === "topic").length,
        currentSubtopics: staticAudit.currentItems.filter(x => x.kind === "subtopic").length,
        matchedOldIds: staticAudit.matchedOldIds.size,
        safeAliases: staticAudit.safeAliases.length,
        collisions: staticAudit.collisions.map(x => ({ id: x.id, title: x.t, legacyId: x.legacyId })),
        ambiguousKeys: staticAudit.ambiguousKeys.map(x => ({ key: x.key, count: x.items.length })),
        unmappedOld: staticAudit.unmappedOld
      }, db: dbAudit }, null, 2);
  if (opts.out) fs.writeFileSync(path.resolve(ROOT, opts.out), text + (text.endsWith("\n") ? "" : "\n"));
  else process.stdout.write(text + (text.endsWith("\n") ? "" : "\n"));
}

if (require.main === module) {
  main().catch(e => { console.error(e && e.message ? e.message : e); process.exit(1); });
}

module.exports = { collectStaticAudit, renderMarkdown, classifyStoredTopic, parseArgs };
