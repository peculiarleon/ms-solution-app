"use strict";
process.env.DATABASE_URL = "";
process.env.DATABASE_URL_POOLED = "";
process.env.POSTGRES_URL = "";
process.env.JWT_SECRET = "test-secret";
process.env.GEMINI_API_KEY = "test-key";

const test = require("node:test");
const assert = require("node:assert/strict");

function loadServer({ dbRows, dbConfigured=true, generateImpl, limitImpl } = {}) {
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/server.js") || k.includes("/db.js") || k.includes("/auth.js") || k.includes("/rate-limit.js") || k.includes("/gemini.js")) delete require.cache[k];
  }
  const store = { rows: dbRows ? dbRows.slice() : [], hits: 0 };
  const db = {
    configured: dbConfigured,
    async query(sql, params=[]) {
      const s = String(sql);
      if (s.includes("FROM ai_cache WHERE key=$1 AND expires_at > now()")) {
        const row = store.rows.find(r => r.key === params[0] && new Date(r.expires_at).getTime() > Date.now());
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith("UPDATE ai_cache SET hit_count = hit_count + 1")) {
        const row = store.rows.find(r => r.key === params[0]); if (row) { row.hit_count = (row.hit_count||0)+1; store.hits++; }
        return { rows: [], rowCount: row?1:0 };
      }
      if (s.startsWith("INSERT INTO ai_cache")) {
        const [key, answerJson, ttl] = params;
        const now = Date.now();
        const exp = new Date(now + (Number(ttl)*1000)).toISOString();
        const existing = store.rows.find(r=>r.key===key);
        const answer = JSON.parse(answerJson);
        if (existing) { existing.answer = answer; existing.expires_at = exp; existing.created_at = new Date(now).toISOString(); }
        else store.rows.push({ key, answer, expires_at: exp, hit_count:0, created_at:new Date(now).toISOString() });
        return { rows: [], rowCount: 1 };
      }
      if (s.startsWith("DELETE FROM ai_cache WHERE key IN")) {
        // keep newest 5000 by created_at desc
        store.rows.sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
        const del = store.rows.splice(5000);
        return { rows:[], rowCount: del.length };
      }
      return { rows: [], rowCount: 0 };
    },
    async one(sql, params=[]) { const r = await this.query(sql, params); return r.rows[0] || null; },
    pool: { async end(){} },
    _store: store
  };
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded:true, exports: db };
  const auth = { who: async ()=>({ id:"u1" }) };
  require.cache[require.resolve("../auth.js")] = { id: require.resolve("../auth.js"), filename: require.resolve("../auth.js"), loaded:true, exports: auth };
  let genCalls = 0;
  const gem = { generate: async()=>"", generateText: async()=>"", generateContent: async(opts)=>{ genCalls++; return (generateImpl?generateImpl(opts):{text:"Answer text",model:"m1"}); }, MODEL:"m",LIGHT:"l",DEEP:"d",IMAGE:"i",IMAGE_FALLBACK:"i2",info:()=>({}) };
  require.cache[require.resolve("../gemini.js")] = { id: require.resolve("../gemini.js"), filename: require.resolve("../gemini.js"), loaded:true, exports: gem };
  let limitCalls = 0;
  const rl = { async consume(){ limitCalls++; return (limitImpl?limitImpl(limitCalls):{limited:false,remaining:10,resetAt:Date.now()+60000}); }, async limitPair(){ limitCalls++; return (limitImpl?limitImpl(limitCalls):{limited:false}); } };
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded:true, exports: rl };
  const server = require("../server.js");
  return { server, db, get genCalls(){ return genCalls; }, get limitCalls(){ return limitCalls; }, store };
}

function makeReqRes(body) {
  const raw = JSON.stringify(body);
  const req = { method:"POST", url:"/api/ask", headers:{ host:"localhost:3000", "content-type":"application/json", cookie:"fs_csrf=t", "x-csrf-token":"t", origin:"http://localhost:3000" }, socket:{ remoteAddress:"127.0.0.1" }, [Symbol.asyncIterator]: async function*(){ yield Buffer.from(raw); } };
  const res = { status:0, headers:{}, body:"", writeHead(s,h){this.status=s; this.headers=Object.assign({},h||{}); this.headersSent=true;}, setHeader(k,v){this.headers[k]=v;}, end(b){this.body=String(b||""); this.headersSent=true;} };
  return {req,res};
}

function makeExplainReqRes(body) {
  const o = makeReqRes(body); o.req.url = "/api/explain"; return o;
}

test("ai_cache miss stores answer; hit returns cached and skips Gemini but still rate-limits", async () => {
  const ctx = loadServer({});
  // miss
  const r1 = makeReqRes({ question: "What is photosynthesis?", subject:"Biology", form:"1" });
  await ctx.server(r1.req, r1.res);
  assert.equal(r1.res.status, 200);
  const j1 = JSON.parse(r1.res.body);
  assert.equal(j1.answer, "Answer text");
  assert.equal(ctx.genCalls, 1);
  assert.equal(ctx.store.rows.length, 1);
  assert.ok(ctx.limitCalls >= 1); // rate limited checked

  // hit - new server instance but same db store
  const ctx2 = loadServer({ dbRows: ctx.store.rows });
  const r2 = makeReqRes({ question: "  what   is   photosynthesis? ", subject:"Biology", form:"1" }); // normalized same
  await ctx2.server(r2.req, r2.res);
  assert.equal(r2.res.status, 200);
  const j2 = JSON.parse(r2.res.body);
  assert.equal(j2.cached, true);
  assert.equal(j2.cache, "db");
  assert.equal(j2.answer, "Answer text");
  assert.equal(ctx2.genCalls, 0); // Gemini skipped
  assert.ok(ctx2.limitCalls >= 1); // rate limit still counted
});

test("personal data (email/phone) is not cached", async () => {
  const ctx = loadServer({});
  const r1 = makeReqRes({ question: "My email is test@example.com what is algebra?", subject:"Mathematics", form:"1" });
  await ctx.server(r1.req, r1.res);
  assert.equal(r1.res.status, 200);
  assert.equal(ctx.store.rows.length, 0);

  const r2 = makeReqRes({ question: "Call +260 97 1234567 about algebra", subject:"Mathematics", form:"1" });
  await ctx.server(r2.req, r2.res);
  assert.equal(ctx.store.rows.length, 0);
});

test("over-long question (>300 chars) is not cached", async () => {
  const ctx = loadServer({});
  const longQ = "Explain photosynthesis in detail please. " + "x".repeat(300);
  const r1 = makeReqRes({ question: longQ, subject:"Biology", form:"1" });
  await ctx.server(r1.req, r1.res);
  assert.equal(r1.res.status, 200);
  assert.equal(ctx.store.rows.length, 0);
});

test("expired cache is ignored (miss -> Gemini called)", async () => {
  const old = { key: "whatever", answer:{answer:"old"}, expires_at: new Date(Date.now()-1000).toISOString(), hit_count:0, created_at:new Date().toISOString() };
  // but key won't match; easier to use real key via one miss
  const ctx0 = loadServer({});
  const r0 = makeReqRes({ question: "Define osmosis", subject:"Biology", form:"1" });
  await ctx0.server(r0.req, r0.res);
  assert.equal(ctx0.store.rows.length, 1);
  ctx0.store.rows[0].expires_at = new Date(Date.now()-1000).toISOString(); // expire it
  const ctx = loadServer({ dbRows: ctx0.store.rows });
  const r1 = makeReqRes({ question: "Define osmosis", subject:"Biology", form:"1" });
  await ctx.server(r1.req, r1.res);
  assert.equal(ctx.genCalls, 1);
  const j = JSON.parse(r1.res.body);
  assert.notEqual(j.cache, "db");
});

test("explain endpoint uses cache too (miss then hit)", async () => {
  const ctx = loadServer({});
  const r1 = makeExplainReqRes({ prompt: "Explain diffusion", subject:"Biology", form:"1" });
  await ctx.server(r1.req, r1.res);
  assert.equal(r1.res.status, 200);
  assert.equal(ctx.genCalls, 1);
  assert.equal(ctx.store.rows.length, 1);
  const ctx2 = loadServer({ dbRows: ctx.store.rows });
  const r2 = makeExplainReqRes({ prompt: "Explain   diffusion", subject:"Biology", form:"1" });
  await ctx2.server(r2.req, r2.res);
  assert.equal(JSON.parse(r2.res.body).cached, true);
  assert.equal(ctx2.genCalls, 0);
});
