/* Import generated draft lessons (tools/generated.json, keyed by topic id) into DB.
   SAFE DEFAULT: dry-run. Pass --apply to write.
   - Prints DB host (never credentials) and asks for confirmation before writing.
   - Idempotent: never overwrites an existing row for same (topic_id, version).
   - Never touches approved/edited lessons. --force adds a NEW draft version only.
   Usage:
     node tools/import-lessons.js                 # dry-run
     node tools/import-lessons.js --apply         # insert after confirmation
     node tools/import-lessons.js --apply --force # add next draft version (never overwrite)
*/
"use strict";
const fs = require("fs");
const path = require("path");
const readline = require("readline");

function loadEnv(file){
  try{
    const text=fs.readFileSync(file,"utf8");
    for(const line of text.split(/\r?\n/)){
      const m=line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if(!m||process.env[m[1]]!==undefined)continue;
      let v=m[2]; if((v.startsWith('"')&&v.endsWith('"'))||(v.startsWith("'")&&v.endsWith("'"))) v=v.slice(1,-1);
      process.env[m[1]]=v;
    }
  }catch(e){ if(e&&e.code!=="ENOENT") console.warn("Could not load .env:",e.message); }
}

function dbHost() {
  const raw = String(process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL || process.env.POSTGRES_URL || "").trim();
  if (!raw) return "(not set)";
  try {
    const u = new URL(raw);
    return u.hostname + (u.port ? ":" + u.port : "") + (u.pathname ? u.pathname : "");
  } catch {
    // don't leak creds; show only host-ish tail
    const m = raw.match(/@([^/]+)/);
    return m ? m[1] : "(unparseable DATABASE_URL)";
  }
}

function parseArgs(argv) {
  const args = argv.slice(2);
  return { apply: args.includes("--apply"), force: args.includes("--force"), file: (args.find(a=>a.startsWith("--file="))||"").split("=")[1] || null };
}

function loadGenerated(file) {
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("generated.json must be an object keyed by topic id");
  return raw;
}

function subjectFromId(id) { return String(id||"").split(":")[0] || ""; }
function formFromId(id) { const p=String(id||"").split(":"); return Number(p[1]||0)||0; }

async function confirm(question) {
  if (!process.stdin.isTTY) throw new Error("Refusing to write without interactive confirmation (no TTY). Re-run interactively.");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise(resolve => rl.question(question, resolve));
  rl.close();
  return String(answer || "").trim().toLowerCase() === "yes";
}

async function planImport(db, generated, opts) {
  const entries = Object.entries(generated);
  const plan = [];
  for (const [topicId, content] of entries) {
    if (!topicId || typeof topicId !== "string" || !topicId.includes(":")) {
      plan.push({ topicId, action: "skip-invalid-id" });
      continue;
    }
    if (!content || typeof content !== "object" || Array.isArray(content)) {
      plan.push({ topicId, action: "skip-invalid-content" });
      continue;
    }
    const subjectId = subjectFromId(topicId);
    const form = formFromId(topicId);
    const existing = await db.query("SELECT id, version, status FROM lessons WHERE topic_id=$1 ORDER BY version DESC LIMIT 5", [topicId]);
    const rows = existing.rows || [];
    const hasApprovedOrEdited = rows.some(r => r.status === "approved" || r.status === "edited");
    const latest = rows[0] || null;
    if (hasApprovedOrEdited && !opts.force) {
      plan.push({ topicId, action: "skip-approved-or-edited", latestVersion: latest ? latest.version : null });
      continue;
    }
    if (!latest) {
      plan.push({ topicId, action: "insert", version: 1, subjectId, form });
      continue;
    }
    if (opts.force) {
      plan.push({ topicId, action: "insert-new-version", version: Number(latest.version) + 1, subjectId, form, note: "force: new draft version (existing preserved)" });
      continue;
    }
    // latest exists and is draft/rejected but not approved/edited -> do not overwrite
    plan.push({ topicId, action: "skip-existing", latestVersion: latest.version, latestStatus: latest.status });
  }
  return plan;
}

async function applyPlan(db, generated, plan) {
  const summary = { inserted: 0, skipped: 0, failed: 0, details: [] };
  for (const item of plan) {
    if (!item.action.startsWith("insert")) { summary.skipped++; summary.details.push(item); continue; }
    const content = generated[item.topicId];
    try {
      await db.query(
        `INSERT INTO lessons (topic_id, subject_id, form, content, status, version, generated_at)
         VALUES ($1,$2,$3,$4::jsonb,'draft',$5,now())
         ON CONFLICT (topic_id, version) DO NOTHING`,
        [item.topicId, item.subjectId, item.form, JSON.stringify(content), item.version]
      );
      // verify (idempotent/conflict -> may be 0)
      const row = await db.one("SELECT id, version, status FROM lessons WHERE topic_id=$1 AND version=$2", [item.topicId, item.version]);
      if (row) { summary.inserted++; summary.details.push({ ...item, result: "inserted" }); }
      else { summary.skipped++; summary.details.push({ ...item, result: "skipped-conflict" }); }
    } catch (e) {
      summary.failed++;
      summary.details.push({ ...item, result: "failed", error: String(e && e.message || e) });
    }
  }
  return summary;
}

async function main() {
  const opts = parseArgs(process.argv);
  const root = path.join(__dirname, "..");
  loadEnv(path.join(root, ".env"));
  const file = opts.file ? path.resolve(opts.file) : path.join(root, "tools/generated.json");
  const generated = loadGenerated(file);
  const db = require("../db.js");
  if (!db.configured) {
    console.error("DATABASE_URL is not set. Cannot import.");
    process.exit(1);
  }

  console.log("Import source:", file);
  console.log("Topics in file:", Object.keys(generated).length);
  console.log("Database host:", dbHost());
  console.log("Mode:", opts.apply ? (opts.force ? "APPLY + FORCE (new draft versions only)" : "APPLY") : "DRY-RUN (no writes)");
  console.log("Rule: never overwrite existing rows; never touch approved/edited lessons; --force only adds a new draft version.");

  const plan = await planImport(db, generated, opts);
  const counts = plan.reduce((a,p)=>{a[p.action]=(a[p.action]||0)+1; return a;},{});
  console.log("Plan:", JSON.stringify(counts, null, 2));
  const show = plan.slice(0, 30);
  for (const p of show) console.log(" -", p.action, p.topicId, p.version ? `(v${p.version})` : "", p.latestStatus ? `(latest ${p.latestStatus} v${p.latestVersion})` : "");
  if (plan.length > show.length) console.log(` ... and ${plan.length-show.length} more`);

  if (!opts.apply) {
    console.log("Dry-run complete. No database writes performed. Re-run with --apply to write.");
    await db.pool.end().catch(()=>{});
    return;
  }

  const ok = await confirm(`\nAbout to write to database ${dbHost()} (draft lessons only). Type YES to continue: `);
  if (!ok) {
    console.log("Cancelled. No writes performed.");
    await db.pool.end().catch(()=>{});
    return;
  }

  const summary = await applyPlan(db, generated, plan);
  console.log("Summary:", JSON.stringify({ inserted: summary.inserted, skipped: summary.skipped, failed: summary.failed }, null, 2));
  if (summary.failed) process.exitCode = 1;
  await db.pool.end().catch(()=>{});
}

if (require.main === module) {
  main().catch(e => { console.error(e && e.message ? e.message : e); process.exit(1); });
}

module.exports = { parseArgs, dbHost, loadGenerated, planImport, applyPlan, subjectFromId, formFromId };
