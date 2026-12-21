/* Clear ai_cache rows. SAFE DEFAULT: dry-run.
   Usage:
     node tools/clear-ai-cache.js --older-than 30          # dry-run
     node tools/clear-ai-cache.js --older-than 30 --apply  # delete after confirmation
     node tools/clear-ai-cache.js --all --apply            # delete all (after confirmation)
     node tools/clear-ai-cache.js --match "photosynthesis" --apply
   Prints DB host only (never credentials). Requires interactive YES confirmation before --apply.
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
  try { const u = new URL(raw); return u.hostname + (u.port ? ":" + u.port : "") + (u.pathname ? u.pathname : ""); }
  catch { const m = raw.match(/@([^/]+)/); return m ? m[1] : "(unparseable DATABASE_URL)"; }
}
function parseArgs(argv) {
  const args = argv.slice(2);
  const out = { apply:false, all:false, olderThan:null, match:null };
  for (let i=0;i<args.length;i++){
    const a=args[i];
    if (a==="--apply") out.apply=true;
    else if (a==="--all") out.all=true;
    else if (a==="--older-than") out.olderThan = Number(args[++i]);
    else if (a.startsWith("--older-than=")) out.olderThan = Number(a.split("=")[1]);
    else if (a==="--match") out.match = String(args[++i]||"");
    else if (a.startsWith("--match=")) out.match = a.slice("--match=".length);
  }
  return out;
}
async function confirm(question) {
  if (!process.stdin.isTTY) throw new Error("Refusing to write without interactive confirmation (no TTY). Re-run interactively.");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise(resolve => rl.question(question, resolve));
  rl.close();
  return String(answer || "").trim().toLowerCase() === "yes";
}

function buildWhere(opts) {
  const where = [];
  const params = [];
  if (opts.all) {
    // no filter
  } else if (opts.olderThan != null && Number.isFinite(opts.olderThan)) {
    params.push(Number(opts.olderThan));
    where.push(`created_at < now() - ($${params.length} * interval '1 day')`);
  } else if (opts.match) {
    params.push(`%${opts.match.toLowerCase()}%`);
    // match against answer text (jsonb) cast; avoid leaking secrets - this is local tool
    where.push(`lower(answer::text) LIKE $${params.length}`);
  } else {
    throw new Error("Specify --all, --older-than <days>, or --match <text>");
  }
  return { whereSql: where.length ? ("WHERE " + where.join(" AND ")) : "", params };
}

async function main() {
  const opts = parseArgs(process.argv);
  const root = path.join(__dirname, "..");
  loadEnv(path.join(root, ".env"));
  const db = require("../db.js");
  if (!db.configured) { console.error("DATABASE_URL is not set."); process.exit(1); }
  const { whereSql, params } = buildWhere(opts);
  console.log("Database host:", dbHost());
  console.log("Mode:", opts.apply ? "APPLY" : "DRY-RUN (no writes)");
  const count = await db.one(`SELECT COUNT(*)::int AS n FROM ai_cache ${whereSql}`, params);
  console.log("Rows matching:", count ? count.n : 0);
  if (!opts.apply) {
    console.log("Dry-run complete. Re-run with --apply to delete.");
    await db.pool.end().catch(()=>{}); return;
  }
  const ok = await confirm(`\nAbout to DELETE ${count ? count.n : 0} ai_cache row(s) on ${dbHost()}. Type YES to continue: `);
  if (!ok) { console.log("Cancelled. No writes performed."); await db.pool.end().catch(()=>{}); return; }
  const r = await db.query(`DELETE FROM ai_cache ${whereSql}`, params);
  console.log("Deleted:", r.rowCount || 0);
  await db.pool.end().catch(()=>{});
}

if (require.main === module) { main().catch(e => { console.error(e && e.message ? e.message : e); process.exit(1); }); }
module.exports = { parseArgs, buildWhere, dbHost };
