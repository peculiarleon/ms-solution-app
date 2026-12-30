"use strict";
process.env.DATABASE_URL = "";
process.env.DATABASE_URL_POOLED = "";
process.env.POSTGRES_URL = "";
process.env.JWT_SECRET = "test-secret";

const test = require("node:test");
const assert = require("node:assert/strict");

function loadServer(dbMock) {
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/server.js") || k.includes("/db.js") || k.includes("/auth.js") || k.includes("/rate-limit.js") || k.includes("/gemini.js")) delete require.cache[k];
  }
  const db = Object.assign({
    configured: true,
    async query(){ return {rows:[], rowCount:0}; },
    async one(){ return null; },
    pool: { async end(){} }
  }, dbMock || {});
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded:true, exports: db };
  const auth = { who: async ()=>null };
  require.cache[require.resolve("../auth.js")] = { id: require.resolve("../auth.js"), filename: require.resolve("../auth.js"), loaded:true, exports: auth };
  // minimal gemini stub (server imports it)
  require.cache[require.resolve("../gemini.js")] = { id: require.resolve("../gemini.js"), filename: require.resolve("../gemini.js"), loaded:true, exports: { generate: async()=>"", generateText: async()=>"", generateContent: async()=>({text:""}), MODEL:"m",LIGHT:"l",DEEP:"d",IMAGE:"i",IMAGE_FALLBACK:"i2",info:()=>({}) } };
  // rate limit mock that always allows
  const rl = { async consume(){ return {limited:false,remaining:10,resetAt:Date.now()+60000}; }, async limitPair(){ return {limited:false}; } };
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded:true, exports: rl };
  const server = require("../server.js");
  return { server, db };
}

function makeReqRes(url) {
  const req = { method:"GET", url, headers:{ host:"localhost:3000" }, socket:{ remoteAddress:"127.0.0.1" } };
  const res = { status:0, headers:{}, body:"", writeHead(s,h){this.status=s; this.headers=Object.assign({},h||{}); this.headersSent=true;}, setHeader(k,v){this.headers[k]=v;}, end(b){this.body=String(b||""); this.headersSent=true;} };
  return {req,res};
}

test("GET /api/lesson returns approved lesson", async () => {
  const { server } = loadServer({
    async one(sql, params){
      if (String(sql).includes("FROM lessons")) {
        return { topic_id: params[0], subject_id:"math", form:1, content:{intro:"hi",points:["p1","p2","p3","p4","p5"],ex:{q:"q",steps:["s"],a:"a"},mistakes:["m1","m2","m3"],practice:[{q:"q1",a:"a1"},{q:"q2",a:"a2"},{q:"q3",a:"a3"}],kw:"a b c d e f g h"}, status:"approved", version:2, generated_at:"2026-01-01", reviewed_at:"2026-01-02" };
      }
      return null;
    }
  });
  const {req,res} = makeReqRes("/api/lesson?id=math:1:1.1");
  await server(req,res);
  assert.equal(res.status, 200);
  const j = JSON.parse(res.body);
  assert.equal(j.lesson.status, "approved");
  assert.equal(j.lesson.topicId, "math:1:1.1");
  assert.match(String(res.headers["Cache-Control"]||""), /max-age=300/);
});

test("GET /api/lesson never returns draft:true in approved content", async () => {
  const { server } = loadServer({
    async one(sql, params){
      if (String(sql).includes("FROM lessons")) {
        return { topic_id: params[0], subject_id:"math", form:1, content:{intro:"hi",points:["p1","p2","p3","p4","p5"],ex:{q:"q",steps:["s"],a:"a"},mistakes:["m1","m2","m3"],practice:[{q:"q1",a:"a1"},{q:"q2",a:"a2"},{q:"q3",a:"a3"}],kw:"a b c d e f g h",draft:true}, status:"approved", version:2, generated_at:"2026-01-01", reviewed_at:"2026-01-02" };
      }
      return null;
    }
  });
  const {req,res} = makeReqRes("/api/lesson?id=math:1:1.1");
  await server(req,res);
  assert.equal(res.status, 200);
  const j = JSON.parse(res.body);
  assert.equal(j.lesson.content.draft, false);
  assert.ok(!/"draft"\s*:\s*true/.test(res.body));
});

test("GET /api/lesson returns 404 for missing lesson", async () => {
  const { server } = loadServer({ async one(){ return null; } });
  const {req,res} = makeReqRes("/api/lesson?id=math:1:1.1");
  await server(req,res);
  assert.equal(res.status, 404);
});

test("GET /api/lesson never returns draft/rejected (query filters by approved; defensive)", async () => {
  let seenSql = "";
  const { server } = loadServer({ async one(sql){ seenSql = String(sql); return { topic_id:"math:1:1.1", subject_id:"math", form:1, content:{}, status:"draft", version:1 }; } });
  const {req,res} = makeReqRes("/api/lesson?id=math:1:1.1");
  await server(req,res);
  assert.match(seenSql.toLowerCase(), /status='approved'/);
  // defensive: even if row leaked, endpoint must not serve it
  assert.equal(res.status, 404);
});

test("GET /api/lesson never returns draft content imported from tools/generated.json", async () => {
  const marker = "UNREVIEWED-DRAFT-MUST-NOT-LEAK";
  const { server } = loadServer({
    async one(){
      return { topic_id:"math:1:1.1", subject_id:"math", form:1, status:"draft", version:1,
        content:{ intro:marker, points:["p1","p2","p3","p4","p5"], ex:{q:"q",steps:["s"],a:"a"}, mistakes:["m1","m2","m3"], practice:[{q:"q1",a:"a1"},{q:"q2",a:"a2"},{q:"q3",a:"a3"}], kw:"a b c d e f g h", draft:true } };
    }
  });
  const {req,res} = makeReqRes("/api/lesson?id=math:1:1.1");
  await server(req,res);
  assert.equal(res.status, 404);
  assert.ok(!res.body.includes(marker));
});

test("GET /api/lesson rejects invalid id", async () => {
  const { server } = loadServer({ async one(){ throw new Error("should not query"); } });
  for (const bad of ["", "math", "math:1", "math:1:1.1:../../etc", "a".repeat(200), "MATH:1:1.1;drop table lessons"]) {
    const {req,res} = makeReqRes("/api/lesson?id=" + encodeURIComponent(bad));
    await server(req,res);
    assert.equal(res.status, 400, "bad id should be rejected: " + bad);
  }
});

function approvedRow(topicId) {
  return {
    topic_id: topicId, subject_id: "chem", form: 1, status: "approved", version: 1,
    generated_at: "2026-01-01", reviewed_at: "2026-01-02",
    content: { intro:"hi",points:["p1","p2","p3","p4","p5"],ex:{q:"q",steps:["s"],a:"a"},mistakes:["m1","m2","m3"],practice:[{q:"q1",a:"a1"},{q:"q2",a:"a2"},{q:"q3",a:"a3"}],kw:"a b c d e f g h" }
  };
}

test("GET /api/lesson resolves unambiguous legacy topic ids", async () => {
  const seen = [];
  const { server } = loadServer({
    async one(sql, params) {
      if (!String(sql).includes("FROM lessons")) return null;
      seen.push(params[0]);
      return params[0] === "chem:1:1.5.1" ? approvedRow(params[0]) : null;
    }
  });
  const {req,res} = makeReqRes("/api/lesson?id=chem:1:1.4.4");
  await server(req,res);
  assert.equal(res.status, 200);
  assert.deepEqual(seen, ["chem:1:1.4.4", "chem:1:1.5.1"]);
});

test("GET /api/lesson does not alias colliding legacy topic ids", async () => {
  const { server } = loadServer({
    async one(sql, params) {
      if (!String(sql).includes("FROM lessons")) return null;
      return params[0] === "bio:1:1.2.3" ? approvedRow(params[0]) : null;
    }
  });
  let pair = makeReqRes("/api/lesson?id=bio:1:1.2.2");
  await server(pair.req, pair.res);
  assert.equal(pair.res.status, 404);
  pair = makeReqRes("/api/lesson?id=bio:1:1.2.3");
  await server(pair.req, pair.res);
  assert.equal(pair.res.status, 200);
});
