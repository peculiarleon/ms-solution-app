#!/usr/bin/env node
/* Read-only dry-run plan for legacy topic-ID collisions.
   Usage:
     node tools/plan-legacy-collision-migration.js --static
     node tools/plan-legacy-collision-migration.js [--markdown|--json]
*/
"use strict";
const fs = require("fs");
const path = require("path");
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

function sumBy(actions, field) {
  const out = {};
  for (const action of actions) out[action[field]] = (out[action[field]] || 0) + 1;
  return out;
}

async function loadDatabasePlan(mappings) {
  loadEnv(path.join(ROOT, ".env"));
  const url = String(process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL || process.env.POSTGRES_URL || "").trim();
  if (!url) return { ok: false, host: "(not set)", error: "DATABASE_URL is not set" };
  const host = dbHostFromUrl(url);
  const { Pool } = require("pg");
  const production = process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL) || /^https:/i.test(process.env.PUBLIC_URL || "");
  const useSsl = production || /sslmode=require/i.test(url);
  const pool = new Pool({
    connectionString: url,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    max: 2,
    connectionTimeoutMillis: 10000
  });
  try {
    const ids = [];
    for (const mapping of mappings) {
      if (ids.indexOf(mapping.storedId) === -1) ids.push(mapping.storedId);
      if (ids.indexOf(mapping.targetId) === -1) ids.push(mapping.targetId);
    }
    const result = { ok: true, host, pastQuestions: [], lessons: [] };
    const hasQuestions = await pool.query("SELECT 1 FROM information_schema.tables WHERE table_name='past_questions'");
    if (hasQuestions.rowCount) {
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
  if (dbPlan.pastQuestions.length) {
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
  if (dbPlan.lessons.length) {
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
  lines.push("No writes were performed. This script is read-only.");
  lines.push("");
  return lines.join("\n");
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const out = { staticOnly: false, markdown: false, json: false };
  for (const a of args) {
    if (a === "--static") out.staticOnly = true;
    else if (a === "--markdown") out.markdown = true;
    else if (a === "--json") out.json = true;
  }
  return out;
}

async function main() {
  const opts = parseArgs(process.argv);
  const curriculum = require(path.join(ROOT, "curriculum.js"));
  const mappings = buildCollisionMappings(curriculum);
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
  renderMarkdown,
  parseArgs
};
