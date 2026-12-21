"use strict";
process.env.DATABASE_URL = "";
process.env.DATABASE_URL_POOLED = "";
process.env.POSTGRES_URL = "";
process.env.JWT_SECRET = "test-secret";
process.env.GEMINI_API_KEY = "test-key";

const test = require("node:test");
const assert = require("node:assert/strict");

function loadServer({ dbRows } = {}) {
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/server.js") || k.includes("/db.js") || k.includes("/auth.js") || k.includes("/rate-limit.js") || k.includes("/gemini.js")) delete require.cache[k];
  }
  const store = { rows: dbRows ? dbRows.slice() : [], deletes: 0 };
  const db = {
    configured: true,
    async query(sql, params=[]) {
      const s = String(sql);
      if (s.includes("FROM ai_cache WHERE key=$1 AND expires_at > now()")) {
        const row = store.rows.find(r => r.key === params[0] && new Date(r.expires_at).getTime() > Date.now());
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith("UPDATE ai_cache SET hit_count = hit_count + 1")) return { rows: [], rowCount: 0 };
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
      if (s.startsWith("DELETE FROM ai_cache")) { store.deletes++; return { rows:[], rowCount:0 }; }
      return { rows: [], rowCount: 0 };
    },
    async one(sql, params=[]) { const r = await this.query(sql, params); return r.rows[0] || null; },
    pool: { async end(){} },
    _store: store
  };
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded:true, exports: db };
  require.cache[require.resolve("../auth.js")] = { id: require.resolve("../auth.js"), filename: require.resolve("../auth.js"), loaded:true, exports: { who: async ()=>({ id:"u1" }) } };
  let genCalls=0;
  require.cache[require.resolve("../gemini.js")] = { id: require.resolve("../gemini.js"), filename: require.resolve("../gemini.js"), loaded:true, exports: { generate: async()=>"", generateText: async()=>"", generateContent: async()=>{ genCalls++; return {text:"A",model:"m1"}; }, MODEL:"m",LIGHT:"l",DEEP:"d",IMAGE:"i",IMAGE_FALLBACK:"i2",info:()=>({}) } };
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded:true, exports: { async consume(){ return {limited:false}; }, async limitPair(){ return {limited:false}; } } };
  const server = require("../server.js");
  return { server, store, get genCalls(){ return genCalls; } };
}

function req(body){
  const raw=JSON.stringify(body);
  return {
    req:{ method:"POST", url:"/api/ask", headers:{ host:"localhost:3000","content-type":"application/json", cookie:"fs_csrf=t","x-csrf-token":"t", origin:"http://localhost:3000" }, socket:{remoteAddress:"127.0.0.1"}, [Symbol.asyncIterator]: async function*(){ yield Buffer.from(raw);} },
    res:{ status:0, headers:{}, body:"", writeHead(s,h){this.status=s; this.headers=Object.assign({},h||{}); this.headersSent=true;}, setHeader(k,v){this.headers[k]=v;}, end(b){this.body=String(b||""); this.headersSent=true;} }
  };
}

test("ai_cache cleanup is occasional (not every write)", async () => {
  const ctx = loadServer({});
  // 10 distinct misses => 10 inserts; cleanup should NOT run 10 times (runs at modulus 0)
  for (let i=0;i<10;i++){
    const r=req({question:"What is topic "+i+"?", subject:"Biology", form:"1"});
    await ctx.server(r.req,r.res);
    assert.equal(r.res.status,200);
  }
  assert.equal(ctx.store.rows.length, 10);
  // with modulo 50, 10 writes should trigger 0 cleanup passes (first lands on count 1)
  assert.equal(ctx.store.deletes, 0);
});

test("ai_cache TTL is configurable via AI_CACHE_DAYS (default 7)", async () => {
  const prev = process.env.AI_CACHE_DAYS;
  delete process.env.AI_CACHE_DAYS;
  const ctx = loadServer({});
  const r=req({question:"Define diffusion", subject:"Biology", form:"1"});
  await ctx.server(r.req,r.res);
  const row = ctx.store.rows[0];
  const ttlMs = new Date(row.expires_at).getTime() - Date.now();
  // default 7 days ~ 604800000ms (allow slack)
  assert.ok(ttlMs > 6*24*3600*1000 && ttlMs < 8*24*3600*1000, "ttl ms " + ttlMs);

  // custom 1 day
  process.env.AI_CACHE_DAYS = "1";
  const ctx2 = loadServer({});
  const r2=req({question:"Define osmosis", subject:"Biology", form:"1"});
  await ctx2.server(r2.req,r2.res);
  const ttl2 = new Date(ctx2.store.rows[0].expires_at).getTime() - Date.now();
  assert.ok(ttl2 > 20*3600*1000 && ttl2 < 30*3600*1000, "ttl2 ms " + ttl2);
  if (prev == null) delete process.env.AI_CACHE_DAYS; else process.env.AI_CACHE_DAYS = prev;
});
