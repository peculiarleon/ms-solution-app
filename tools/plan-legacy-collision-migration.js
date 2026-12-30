#!/usr/bin/env node
/* Audit and explicitly migrate legacy topic-ID collisions.
   SAFE DEFAULT: read-only plan. Writes require --apply plus interactive YES.
   Usage:
     node tools/plan-legacy-collision-migration.js --static
     node tools/plan-legacy-collision-migration.js [--markdown|--json]
     node tools/plan-legacy-collision-migration.js --apply [--decisions=FILE]
   Decisions file shape:
     { "lessons": [ { "id": 123, "from": "bio:1:1.2.2", "to": "bio:1:1.2.3" } ] }
*/
"use strict";
const fs = require("fs");
const path = require("path");
const readline = require("readline");
const ROOT = path.join(__dirname, "..");
const audit = require("./audit-legacy-topics.js");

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

function buildCollisionMappings(curriculum) {
  const staticAudit = audit.collectStaticAudit(curriculum);
  return staticAudit.collisions.map(item => {
    const old = staticAudit.oldById.get(item.legacyId);
    const conflictingCurrent = staticAudit.currentById.get(item.legacyId);
    return {
      storedId: item.legacyId,
      oldTitle: old ? old.t : "",
      targetId: item.id,
      targetTitle: item.t,
      conflictingCurrentTitle: conflictingCurrent ? conflictingCurrent.t : ""
    };
  }).sort((a, b) => a.storedId.localeCompare(b.storedId));
}

function mappingByStoredId(mappings) {
  const map = new Map();
  for (const mapping of mappings) map.set(mapping.storedId, mapping);
  return map;
}

function planPastQuestions(rows, mappings) {
  const byStored = mappingByStoredId(mappings);
  const actions = [];
  for (const row of rows) {
    const mapping = byStored.get(String(row.topic_id || ""));
    if (!mapping) continue;
    const scheme = String(row.topic_scheme || "legacy");
    if (scheme === "curriculum") {
      actions.push({
        rowId: row.id,
        paperId: row.paper_id,
        questionNumber: row.question_number,
        storedId: row.topic_id,
        scheme,
        targetId: null,
        action: "keep-curriculum",
        preview: row.preview || "",
        reason: "already tagged as curriculum; belongs to the current item with this canonical ID"
      });
    } else {
      actions.push({
        rowId: row.id,
        paperId: row.paper_id,
        questionNumber: row.question_number,
        storedId: row.topic_id,
        scheme,
        targetId: mapping.targetId,
        action: "retag-to-curriculum",
        preview: row.preview || "",
        reason: "legacy-scheme tag maps old topic to " + mapping.targetId
      });
    }
  }
  return actions;
}

function planLessons(rows, mappings) {
  const byStored = mappingByStoredId(mappings);
  const byTopic = new Map();
  for (const row of rows) {
    const id = String(row.topic_id || "");
    if (!byTopic.has(id)) byTopic.set(id, []);
    byTopic.get(id).push(row);
  }
  const actions = [];
  for (const row of rows) {
    const storedId = String(row.topic_id || "");
    const mapping = byStored.get(storedId);
    if (!mapping) continue;
    const targetRows = byTopic.get(mapping.targetId) || [];
    const version = Number(row.version);
    const conflicts = targetRows.filter(other => Number(other.version) === version).map(other => other.id);
    actions.push({
      rowId: row.id,
      storedId,
      targetId: mapping.targetId,
      subjectId: row.subject_id,
      form: Number(row.form),
      status: row.status,
      version,
      generatedAt: row.generated_at,
      preview: row.preview || "",
      targetRowIds: targetRows.map(other => other.id),
      versionConflictRowIds: conflicts,
      action: "review-required",
      reason: "lessons has no scheme column; row could be old legacy content or a new canonical lesson. Review before moving."
    });
  }
  return actions;
}

function normalizeLessonDecisions(raw) {
  const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.lessons) ? raw.lessons : null);
  if (!list) return { ok: false, error: "decisions file must be an array or an object with a lessons array", list: [] };
  return { ok: true, error: "", list };
}

function buildLessonMovePlan(allRows, mappings, decisionsRaw) {
  const byStored = mappingByStoredId(mappings);
  const normalized = normalizeLessonDecisions(decisionsRaw == null ? [] : decisionsRaw);
  if (!normalized.ok) return { ok: false, errors: [normalized.error], moves: [], alreadyApplied: [], conflicts: [] };
  const rowById = new Map(allRows.map(row => [Number(row.id), row]));
  const errors = [];
  const moves = [];
  const alreadyApplied = [];
  const seen = new Set();
  for (let i = 0; i < normalized.list.length; i++) {
    const decision = normalized.list[i] || {};
    const id = Number(decision.id);
    const from = String(decision.from || "");
    const to = String(decision.to || "");
    if (!Number.isInteger(id) || id <= 0) {
      errors.push("decision[" + i + "]: id must be a positive integer");
      continue;
    }
    if (seen.has(id)) {
      errors.push("decision[" + i + "]: duplicate lesson row id " + id);
      continue;
    }
    seen.add(id);
    const mapping = byStored.get(from);
    if (!mapping) {
      errors.push("decision[" + i + "]: " + from + " is not a colliding legacy ID");
      continue;
    }
    if (mapping.targetId !== to) {
      errors.push("decision[" + i + "]: " + from + " maps to " + mapping.targetId + ", not " + to);
      continue;
    }
    const row = rowById.get(id);
    if (!row) {
      errors.push("decision[" + i + "]: lesson row " + id + " not found");
      continue;
    }
    const current = String(row.topic_id || "");
    if (current === to) {
      alreadyApplied.push({ rowId: id, from, to });
      continue;
    }
    if (current !== from) {
      errors.push("decision[" + i + "]: lesson row " + id + " is at " + current + ", expected " + from + " or already at " + to);
      continue;
    }
    moves.push({
      rowId: id,
      from,
      to,
      version: Number(row.version),
      status: row.status,
      subjectId: row.subject_id,
      form: Number(row.form)
    });
  }
  if (errors.length) return { ok: false, errors, moves: [], alreadyApplied, conflicts: [] };

  const moveById = new Map(moves.map(move => [move.rowId, move]));
  const byFinalVersion = new Map();
  for (const row of allRows) {
    const id = Number(row.id);
    const move = moveById.get(id);
    const finalTopic = move ? move.to : String(row.topic_id || "");
    const key = finalTopic + "\u0000" + Number(row.version);
    if (!byFinalVersion.has(key)) byFinalVersion.set(key, []);
    byFinalVersion.get(key).push(id);
  }
  const conflicts = [];
  for (const [key, rowIds] of byFinalVersion.entries()) {
    if (rowIds.length < 2) continue;
    const parts = key.split("\u0000");
    conflicts.push({ topicId: parts[0], version: Number(parts[1]), rowIds });
  }
  if (conflicts.length) {
    const messages = conflicts.map(c => "version conflict at " + c.topicId + " v" + c.version + ": rows " + c.rowIds.join(", "));
    return { ok: false, errors: messages, moves: [], alreadyApplied, conflicts };
  }
  return { ok: true, errors: [], moves, alreadyApplied, conflicts: [] };
}

function buildApplyPlan(mappings, pastQuestionRows, lessonRows, decisionsRaw) {
  const pastQuestionActions = planPastQuestions(pastQuestionRows, mappings);
  const pastQuestionMoves = pastQuestionActions.filter(a => a.action === "retag-to-curriculum");
  const lessonPlan = buildLessonMovePlan(lessonRows, mappings, decisionsRaw);
  const errors = lessonPlan.errors.slice();
  return {
    ok: errors.length === 0,
    errors,
    pastQuestionActions,
    pastQuestionMoves,
    lessonMoves: lessonPlan.moves,
    lessonAlreadyApplied: lessonPlan.alreadyApplied,
    lessonConflicts: lessonPlan.conflicts
  };
}

async function executeApply(client, plan) {
  for (const move of plan.pastQuestionMoves) {
    await client.query(
      "UPDATE past_questions SET topic_id=$1, topic_scheme='curriculum' WHERE id=$2 AND topic_scheme<>'curriculum'",
      [move.targetId, move.rowId]
    );
  }
  if (plan.lessonMoves.length) {
    const rowIds = plan.lessonMoves.map(move => move.rowId);
    const targets = plan.lessonMoves.map(move => move.to);
    await client.query(
      "UPDATE lessons SET topic_id='__legacy_collision_migration__:' || id WHERE id = ANY($1::bigint[])",
      [rowIds]
    );
    await client.query(
      `UPDATE lessons AS l SET topic_id = v.target_id
       FROM unnest($1::bigint[], $2::text[]) AS v(id, target_id)
       WHERE l.id = v.id`,
      [rowIds, targets]
    );
    await client.query(
      `UPDATE lesson_revisions AS r SET topic_id = v.target_id
       FROM unnest($1::bigint[], $2::text[]) AS v(lesson_id, target_id)
       WHERE r.lesson_id = v.lesson_id`,
      [rowIds, targets]
    );
  }
  return { pastQuestionsUpdated: plan.pastQuestionMoves.length, lessonsMoved: plan.lessonMoves.length };
}

function sumBy(actions, field) {
  const out = {};
  for (const action of actions) out[action[field]] = (out[action[field]] || 0) + 1;
  return out;
}

function createPool() {
  loadEnv(path.join(ROOT, ".env"));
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
  return {
    ok: true,
    host,
    pool: new Pool({
      connectionString: url,
      ssl: useSsl ? { rejectUnauthorized: false } : undefined,
      max: 2,
      connectionTimeoutMillis: 10000
    })
  };
}

function collisionLookupIds(mappings) {
  const ids = [];
  for (const mapping of mappings) {
    if (ids.indexOf(mapping.storedId) === -1) ids.push(mapping.storedId);
    if (ids.indexOf(mapping.targetId) === -1) ids.push(mapping.targetId);
  }
  return ids;
}

async function loadDatabasePlan(mappings) {
  const conn = createPool();
  if (!conn.ok) return { ok: false, host: conn.host, error: conn.error };
  const { host, pool } = conn;
  try {
    const ids = collisionLookupIds(mappings);
    const result = { ok: true, host, tables: { pastQuestions: false, lessons: false }, pastQuestions: [], lessons: [] };
    const hasQuestions = await pool.query("SELECT 1 FROM information_schema.tables WHERE table_name='past_questions'");
    if (hasQuestions.rowCount) {
      result.tables.pastQuestions = true;
      const rows = await pool.query(
        `SELECT id, paper_id, question_number, topic_id, topic_scheme, status, left(text, 200) AS preview
         FROM past_questions WHERE topic_id = ANY($1::text[])
         ORDER BY topic_id, topic_scheme, id`,
        [ids]
      );
      result.pastQuestions = planPastQuestions(rows.rows, mappings);
    }
    const hasLessons = await pool.query("SELECT 1 FROM information_schema.tables WHERE table_name='lessons'");
    if (hasLessons.rowCount) {
      result.tables.lessons = true;
      const rows = await pool.query(
        `SELECT id, topic_id, subject_id, form, status, version, generated_at, left(content::text, 240) AS preview
         FROM lessons WHERE topic_id = ANY($1::text[])
         ORDER BY topic_id, version DESC, id DESC`,
        [ids]
      );
      result.lessons = planLessons(rows.rows, mappings);
    }
    return result;
  } catch (e) {
    return { ok: false, host, error: String(e && e.code ? e.code + ": " + e.message : e && e.message || e) };
  } finally {
    await pool.end().catch(() => {});
  }
}

function loadDecisionsFile(file) {
  if (!file) return null;
  const raw = JSON.parse(fs.readFileSync(path.resolve(ROOT, file), "utf8"));
  const normalized = normalizeLessonDecisions(raw);
  if (!normalized.ok) throw new Error(normalized.error);
  return normalized.list;
}

async function confirm(question) {
  if (!process.stdin.isTTY) throw new Error("Refusing to write without interactive confirmation (no TTY).");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise(resolve => rl.question(question, resolve));
  rl.close();
  return String(answer || "").trim().toLowerCase() === "yes";
}

async function runApply(mappings, decisions) {
  const conn = createPool();
  if (!conn.ok) return { ok: false, host: conn.host, error: conn.error };
  const { host, pool } = conn;
  let client = null;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const ids = collisionLookupIds(mappings);
    const pqRows = await client.query(
      `SELECT id, paper_id, question_number, topic_id, topic_scheme, status, left(text, 200) AS preview
       FROM past_questions WHERE topic_id = ANY($1::text[])
       ORDER BY topic_id, topic_scheme, id FOR UPDATE`,
      [ids]
    );
    const lessonRows = await client.query(
      `SELECT id, topic_id, subject_id, form, status, version, generated_at
       FROM lessons WHERE topic_id = ANY($1::text[])
       ORDER BY topic_id, version DESC, id DESC FOR UPDATE`,
      [ids]
    );
    const plan = buildApplyPlan(mappings, pqRows.rows, lessonRows.rows, decisions || []);
    console.log("Apply mode: database host " + host);
    console.log("Past questions to retag:", plan.pastQuestionMoves.length);
    console.log("Lessons to move:", plan.lessonMoves.length);
    console.log("Lesson moves already applied:", plan.lessonAlreadyApplied.length);
    if (!decisions || !decisions.length) console.log("No lesson decisions supplied; lessons will not be changed.");
    if (plan.errors.length) {
      console.error("Migration refused:");
      for (const error of plan.errors) console.error(" - " + error);
      await client.query("ROLLBACK");
      return { ok: false, host, refused: true, errors: plan.errors };
    }
    if (!plan.pastQuestionMoves.length && !plan.lessonMoves.length) {
      await client.query("ROLLBACK");
      console.log("No changes to apply.");
      return { ok: true, host, changed: false, pastQuestionsUpdated: 0, lessonsMoved: 0 };
    }
    for (const move of plan.pastQuestionMoves) {
      console.log(" - past_questions", move.rowId, move.storedId + " (" + move.scheme + ") ->", move.targetId);
    }
    for (const move of plan.lessonMoves) {
      console.log(" - lessons", move.rowId, move.from + " ->", move.to, "(v" + move.version + ", " + move.status + ")");
    }
    const confirmed = await confirm("\nAbout to write to database " + host + ". Type YES to continue: ");
    if (!confirmed) {
      await client.query("ROLLBACK");
      console.log("Cancelled. No writes performed.");
      return { ok: true, host, changed: false, cancelled: true, pastQuestionsUpdated: 0, lessonsMoved: 0 };
    }
    const summary = await executeApply(client, plan);
    await client.query("COMMIT");
    return { ok: true, host, changed: true, ...summary };
  } catch (e) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    return { ok: false, host, error: String(e && e.code ? e.code + ": " + e.message : e && e.message || e) };
  } finally {
    if (client) client.release();
    await pool.end().catch(() => {});
  }
}

function escCell(value) {
  return String(value == null ? "" : value).replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function table(headers, rows) {
  const out = ["| " + headers.join(" | ") + " |", "| " + headers.map(() => "---").join(" | ") + " |"];
  for (const row of rows) out.push("| " + row.map(escCell).join(" | ") + " |");
  return out.join("\n");
}

function renderMarkdown(mappings, dbPlan, staticOnly) {
  const lines = [];
  lines.push("# Legacy Collision Migration Plan");
  lines.push("");
  lines.push("- Mode: " + (staticOnly ? "static mapping only (no database connection)" : "read-only database plan (no writes)"));
  lines.push("");
  lines.push("## Explicit mappings");
  lines.push("");
  lines.push(table([
    "Stored legacy ID", "Old title", "Target current ID", "Target title", "Current title at stored ID"
  ], mappings.map(m => [
    m.storedId, m.oldTitle, m.targetId, m.targetTitle, m.conflictingCurrentTitle
  ])));
  lines.push("");
  if (staticOnly) {
    lines.push("Run without `--static` in an environment with database access to classify stored rows.");
    lines.push("");
    return lines.join("\n");
  }
  lines.push("## Database");
  lines.push("");
  if (!dbPlan.ok) {
    lines.push("Connection failed on host `" + dbPlan.host + "`: `" + dbPlan.error + "`.");
    lines.push("");
    lines.push("No writes were attempted.");
    lines.push("");
    return lines.join("\n");
  }
  lines.push("Host: `" + dbPlan.host + "`");
  lines.push("");
  lines.push("### past_questions");
  lines.push("");
  lines.push("- Action counts: " + (Object.keys(sumBy(dbPlan.pastQuestions, "action")).length ? JSON.stringify(sumBy(dbPlan.pastQuestions, "action")) : "none"));
  lines.push("");
  if (!dbPlan.tables.pastQuestions) {
    lines.push("`past_questions` table is not present in this database.");
  } else if (dbPlan.pastQuestions.length) {
    lines.push(table([
      "Row", "Paper/Q", "Stored ID", "Scheme", "Action", "Target ID", "Preview"
    ], dbPlan.pastQuestions.map(a => [
      a.rowId, a.paperId + "/" + a.questionNumber, a.storedId, a.scheme, a.action, a.targetId || "", a.preview
    ])));
  } else {
    lines.push("No past_questions rows at colliding IDs.");
  }
  lines.push("");
  lines.push("### lessons");
  lines.push("");
  lines.push("- Action counts: " + (Object.keys(sumBy(dbPlan.lessons, "action")).length ? JSON.stringify(sumBy(dbPlan.lessons, "action")) : "none"));
  lines.push("");
  if (!dbPlan.tables.lessons) {
    lines.push("`lessons` table is not present in this database.");
  } else if (dbPlan.lessons.length) {
    lines.push("Every lesson row is review-only because `lessons` has no scheme column.");
    lines.push("");
    lines.push(table([
      "Row", "Stored ID", "Target ID", "Status", "Version", "Generated", "Target version conflicts", "Preview"
    ], dbPlan.lessons.map(a => [
      a.rowId, a.storedId, a.targetId, a.status, a.version, a.generatedAt || "",
      a.versionConflictRowIds.length ? a.versionConflictRowIds.join(",") : "",
      a.preview
    ])));
  } else {
    lines.push("No lessons rows at colliding IDs.");
  }
  lines.push("");
  lines.push("No writes were performed. This script is read-only unless `--apply` is passed.");
  lines.push("");
  return lines.join("\n");
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const out = { staticOnly: false, markdown: false, json: false, apply: false, decisions: null };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--static") out.staticOnly = true;
    else if (a === "--markdown") out.markdown = true;
    else if (a === "--json") out.json = true;
    else if (a === "--apply") out.apply = true;
    else if (a === "--decisions") out.decisions = args[++i] || null;
    else if (a.startsWith("--decisions=")) out.decisions = a.slice("--decisions=".length) || null;
  }
  return out;
}

async function main() {
  const opts = parseArgs(process.argv);
  const curriculum = require(path.join(ROOT, "curriculum.js"));
  const mappings = buildCollisionMappings(curriculum);
  if (opts.apply) {
    if (opts.staticOnly) {
      console.error("--apply cannot be combined with --static.");
      process.exit(1);
    }
    const decisions = loadDecisionsFile(opts.decisions);
    const result = await runApply(mappings, decisions || []);
    if (opts.json) process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    if (!result.ok) process.exitCode = 1;
    return;
  }
  const dbPlan = opts.staticOnly ? null : await loadDatabasePlan(mappings);
  if (opts.json) {
    process.stdout.write(JSON.stringify({ mappings, db: dbPlan }, null, 2) + "\n");
  } else if (opts.markdown) {
    process.stdout.write(renderMarkdown(mappings, dbPlan, opts.staticOnly));
  } else {
    process.stdout.write(JSON.stringify({ mappings, db: dbPlan }, null, 2) + "\n");
  }
  if (dbPlan && !dbPlan.ok) process.exitCode = 1;
}

if (require.main === module) {
  main().catch(e => { console.error(e && e.message ? e.message : e); process.exit(1); });
}

module.exports = {
  buildCollisionMappings,
  planPastQuestions,
  planLessons,
  buildLessonMovePlan,
  buildApplyPlan,
  executeApply,
  renderMarkdown,
  parseArgs
};
