"use strict";
process.env.DATABASE_URL = "";
process.env.DATABASE_URL_POOLED = "";
process.env.POSTGRES_URL = "";
process.env.JWT_SECRET = "test-secret";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function loadServer(opts) {
  opts = opts || {};
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/server.js") || k.includes("/db.js") || k.includes("/auth.js") || k.includes("/rate-limit.js") || k.includes("/gemini.js") || k.includes("/teacher.js") || k.includes("/community.js") || k.includes("/past-papers.js")) delete require.cache[k];
  }
  const db = Object.assign({
    configured: true,
    async query(){ return {rows:[], rowCount:0}; },
    async one(){ return null; },
    pool: { async end(){} }
  }, opts.db || {});
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded:true, exports: db };
  const auth = Object.assign({
    who: async ()=> (opts.user === undefined ? null : opts.user),
    isTeacher: (u)=> !!(u && u.email === "peculiarleonard@gmail.com"),
  }, opts.auth || {});
  if (!auth.handle) auth.handle = async (req,res,url) => {
    if (/^\/api\/(login|logout|register|forgot|reset|me|saved)(\?|$)/.test(url)) {
      res.writeHead(200, {"Content-Type":"application/json"}); res.end(JSON.stringify({ok:true, route:"auth", url, method:req.method, body:req.body||null})); return true;
    }
    return false;
  };
  require.cache[require.resolve("../auth.js")] = { id: require.resolve("../auth.js"), filename: require.resolve("../auth.js"), loaded:true, exports: auth };

  const community = Object.assign({
    handle: async (req,res,url) => {
      if (/^\/api\/(community|leaderboard|reward)(\?|$)/.test(url)) {
        res.writeHead(200, {"Content-Type":"application/json"}); res.end(JSON.stringify({ok:true, route:"community", url, method:req.method, body:req.body||null})); return true;
      }
      return false;
    }
  }, opts.community || {});
  require.cache[require.resolve("../community.js")] = { id: require.resolve("../community.js"), filename: require.resolve("../community.js"), loaded:true, exports: community };

  const teacher = Object.assign({
    handle: async (req,res) => {
      res.writeHead(200, {"Content-Type":"application/json"}); res.end(JSON.stringify({ok:true, route:"teacher", url:req.url, method:req.method, body:req.body||null})); return true;
    }
  }, opts.teacher || {});
  require.cache[require.resolve("../teacher.js")] = { id: require.resolve("../teacher.js"), filename: require.resolve("../teacher.js"), loaded:true, exports: teacher };

  require.cache[require.resolve("../gemini.js")] = { id: require.resolve("../gemini.js"), filename: require.resolve("../gemini.js"), loaded:true, exports: Object.assign({ generate: async()=>({text:"ok"}), generateText: async()=>({text:"ok"}), generateContent: async()=>({text:"ok"}), MODEL:"m",LIGHT:"l",DEEP:"d",IMAGE:"i",IMAGE_FALLBACK:"i2",info:()=>({}) }, opts.gemini || {}) };
  const rl = { async consume(){ return {limited:false,remaining:10,resetAt:Date.now()+60000}; }, async limitPair(){ return {limited:false}; } };
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded:true, exports: opts.rateLimit || rl };

  const server = require("../server.js");
  return { server, db, auth };
}

function makeReqRes(url, opts) {
  opts = opts || {};
  const headers = Object.assign({ host:"localhost:3000" }, opts.headers || {});
  const req = { method: opts.method || "GET", url, headers, socket:{ remoteAddress:"127.0.0.1" }, body: opts.body };
  const res = {
    status:0, headers:{}, body:"", headersSent:false,
    writeHead(s,h){this.status=s; this.headers=Object.assign({},h||{}); this.headersSent=true;},
    setHeader(k,v){this.headers[k]=v;},
    end(b){this.body=String(b==null?"":b); this.headersSent=true;}
  };
  return {req,res};
}

function json(res){ return JSON.parse(res.body || "{}"); }

test("single api entry routes original paths (rewrite simulation) with query preserved", async () => {
  const { server } = loadServer({
    db: { configured:true, async query(){ return {rows:[],rowCount:0}; }, async one(){ return { topic_id:"math:1:1.1", subject_id:"math", form:1, status:"approved", version:1, content:{intro:"i",points:["p1","p2","p3","p4","p5"],ex:{q:"q",steps:["s"],a:"a"},mistakes:["m1","m2","m3"],practice:[{q:"q1",a:"a1"},{q:"q2",a:"a2"},{q:"q3",a:"a3"}],kw:"a b c d e f g h"} }; }, pool:{async end(){}} }
  });

  const cases = [
    ["GET", "/api/me", "auth"],
    ["GET", "/api/saved", "auth"],
    ["POST", "/api/login", "auth"],
    ["POST", "/api/logout", "auth"],
    ["POST", "/api/register", "auth"],
    ["POST", "/api/forgot", "auth"],
    ["POST", "/api/reset", "auth"],
    ["GET", "/api/community?view=activity&limit=5", "community"],
    ["GET", "/api/leaderboard?top=10", "community"],
    ["POST", "/api/reward?action=claim", "community"],
  ];
  for (const [method, url, route] of cases) {
    const body = method === "POST" ? { marker:url } : undefined;
    const {req,res} = makeReqRes(url, { method, body });
    await server(req,res);
    assert.equal(res.status, 200, method+" "+url);
    const j = json(res);
    assert.equal(j.route, route, method+" "+url);
    assert.equal(j.url, url, "original path+query must reach handler: "+url);
    if (method === "POST") assert.deepEqual(j.body, body, "POST body unchanged: "+url);
  }
});

test("version route returns the build id through the single dispatcher", async () => {
  const previous = process.env.VERCEL_GIT_COMMIT_SHA;
  try {
    process.env.VERCEL_GIT_COMMIT_SHA = "smoke-build-123";
    const { server } = loadServer();
    delete require.cache[require.resolve("../api/index.js")];
    assert.equal(require("../api/index.js"), server, "api/index.js delegates to the same handler");

    const { req, res } = makeReqRes("/api/version", { method:"GET" });
    await server(req, res);
    assert.equal(res.status, 200);
    assert.deepEqual(json(res), { version:"smoke-build-123" });
    assert.equal(res.headers["Cache-Control"], "no-store");

    delete process.env.VERCEL_GIT_COMMIT_SHA;
    const fallback = loadServer();
    const fallbackPair = makeReqRes("/api/version", { method:"GET" });
    await fallback.server(fallbackPair.req, fallbackPair.res);
    assert.deepEqual(json(fallbackPair.res), { version:"dev" });

    const limited = loadServer({ rateLimit: { async limitPair(){ return {limited:true}; }, async consume(){ return {limited:true}; } } });
    const limitedPair = makeReqRes("/api/version", { method:"GET" });
    await limited.server(limitedPair.req, limitedPair.res);
    assert.equal(limitedPair.res.status, 429);
    assert.equal(limitedPair.res.headers["Cache-Control"], "no-store");
  } finally {
    if (previous === undefined) delete process.env.VERCEL_GIT_COMMIT_SHA;
    else process.env.VERCEL_GIT_COMMIT_SHA = previous;
  }
});

test("vercel config keeps one function and rewrites all API paths before SPA fallback", () => {
  const root = path.join(__dirname, "..");
  const cfg = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  assert.deepEqual(Object.keys(cfg.functions || {}), ["api/index.js"]);
  assert.equal(cfg.functions["api/index.js"].maxDuration, 60);
  assert.ok(fs.existsSync(path.join(root, "api/index.js")));
  const rewrites = cfg.rewrites || [];
  assert.equal(rewrites[0].source, "/api/(.*)");
  assert.equal(rewrites[0].destination, "/api/index");
  const apiIdx = rewrites.findIndex(r => r.source === "/api/(.*)");
  const spaIdx = rewrites.findIndex(r => r.destination === "/index.html");
  assert.ok(apiIdx > -1 && spaIdx > -1 && apiIdx < spaIdx, "API rewrite must come before SPA fallback");
  const spa = rewrites[spaIdx].source;
  for (const p of ["api/", "css/", "js/", "data/", "vendor/", "pics/", "og-image\\.png", "robots\\.txt", "favicon\\.ico", "\\.well-known/", "teacher\\.html", "past-papers\\.html"]) {
    assert.ok(spa.includes(p), "SPA fallback must still exclude "+p);
  }
  for (const name of ["ask","community","csp-report","explain","forgot","login","logout","me","register","reset","saved","teacher"]) {
    assert.ok(!fs.existsSync(path.join(root, "api", name+".js")), "deleted wrapper must not exist: "+name);
  }
});

test("lesson route keeps original path+query (approved only)", async () => {
  let seen = null;
  const { server } = loadServer({
    db: { configured:true, async query(){ return {rows:[],rowCount:0}; }, async one(sql, params){ seen = {sql:String(sql), params}; return { topic_id:"math:1:1.1", subject_id:"math", form:1, status:"approved", version:1, content:{intro:"i",points:["p1","p2","p3","p4","p5"],ex:{q:"q",steps:["s"],a:"a"},mistakes:["m1","m2","m3"],practice:[{q:"q1",a:"a1"},{q:"q2",a:"a2"},{q:"q3",a:"a3"}],kw:"a b c d e f g h"} }; }, pool:{async end(){}} }
  });
  const {req,res} = makeReqRes("/api/lesson?id=math:1:1.1&v=2", {method:"GET"});
  await server(req,res);
  assert.equal(res.status, 200);
  assert.equal(seen.params[0], "math:1:1.1");
  assert.equal(json(res).lesson.topicId, "math:1:1.1");
});

test("teacher route keeps original path and enforces auth/CSRF unchanged", async () => {
  {
    const { server } = loadServer({ user:null });
    const {req,res} = makeReqRes("/api/teacher/lessons?status=draft", {method:"GET"});
    await server(req,res);
    assert.equal(res.status, 401);
  }
  {
    const { server } = loadServer({ user:{id:2,email:"s@example.com"} });
    const {req,res} = makeReqRes("/api/teacher/lessons?status=draft", {method:"GET"});
    await server(req,res);
    assert.equal(res.status, 403);
  }
  {
    const { server } = loadServer({ user:{id:1,email:"peculiarleonard@gmail.com"} });
    const {req,res} = makeReqRes("/api/teacher/lessons?status=draft&form=1", {method:"GET"});
    await server(req,res);
    assert.equal(res.status, 200);
    assert.equal(json(res).url, "/api/teacher/lessons?status=draft&form=1");
  }
  {
    const { server } = loadServer({ user:{id:1,email:"peculiarleonard@gmail.com"} });
    const {req,res} = makeReqRes("/api/teacher/lessons/x/approve", {method:"POST", headers:{host:"localhost:3000","content-type":"application/json"}, body:{}});
    await server(req,res);
    assert.equal(res.status, 403);
  }
  {
    const { server } = loadServer({ user:{id:1,email:"peculiarleonard@gmail.com"} });
    const token = "csrf-token-123";
    const {req,res} = makeReqRes("/api/teacher/lessons/x/approve?dry=1", {method:"POST", headers:{host:"localhost:3000",origin:"http://localhost:3000",cookie:"fs_csrf="+token,"x-csrf-token":token,"content-type":"application/json"}, body:{ok:true}});
    await server(req,res);
    assert.equal(res.status, 200);
    const j = json(res);
    assert.equal(j.route, "teacher");
    assert.equal(j.url, "/api/teacher/lessons/x/approve?dry=1");
    assert.deepEqual(j.body, {ok:true});
  }
});

test("csp-report keeps original path and POST body reaches handler", async () => {
  const { server } = loadServer();
  const payload = '{"csp-report":{"blocked-uri":"x"}}';
  const savedWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => { warnings.push(args.join(" ")); };
  try {
    const {req,res} = makeReqRes("/api/csp-report?x=1", {method:"POST", headers:{host:"localhost:3000","content-type":"application/csp-report"}, body:payload});
    await server(req,res);
    assert.equal(res.status, 204);
    assert.ok(warnings.some(w => w.includes("blocked-uri")), "POST body must reach cspReport handler unchanged");
  } finally {
    console.warn = savedWarn;
  }
});

test("ask/explain keep original path and POST body reaches handler unchanged", async () => {
  const prev = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-key";
  try {
    const seen = [];
    const { server } = loadServer({
      gemini: { generateContent: async (opts)=>{ seen.push(opts); return {text:"answer"}; }, MODEL:"m",LIGHT:"l",DEEP:"d",IMAGE:"i",IMAGE_FALLBACK:"i2",info:()=>({}) },
      auth: { who: async()=>({id:7,email:"s@example.com"}), isTeacher:()=>false, handle: async()=>false }
    });
    const token = "csrf-token-abc";
    const body = { question:"What is 2+2?", subject:"math", form:1 };
    const {req,res} = makeReqRes("/api/ask?src=test", {method:"POST", headers:{host:"localhost:3000",origin:"http://localhost:3000",cookie:"fs_csrf="+token,"x-csrf-token":token,"content-type":"application/json"}, body});
    await server(req,res);
    assert.equal(res.status, 200);
    const j = json(res);
    assert.equal(j.answer, "answer");
    assert.equal(seen.length, 1);
    assert.match(seen[0].userText || JSON.stringify(seen[0]), /What is 2\+2\?/);

    const {req: req2, res: res2} = makeReqRes("/api/explain?src=test", {method:"POST", headers:{host:"localhost:3000",origin:"http://localhost:3000",cookie:"fs_csrf="+token,"x-csrf-token":token,"content-type":"application/json"}, body:{prompt:"Explain fractions", wrong:"1/2+1/2=2/4", subject:"math", form:1}});
    await server(req2,res2);
    assert.equal(res2.status, 200);
    const j2 = json(res2);
    assert.ok(typeof j2.answer === "string" && j2.answer.length > 0);
  } finally {
    if (prev === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = prev;
  }
});

test("unknown /api path returns 404 JSON through same handler", async () => {
  const { server } = loadServer();
  for (const url of ["/api/does-not-exist?x=1", "/api/rooms/lobby/list?limit=5"]) {
    const {req,res} = makeReqRes(url, {method:"GET"});
    await server(req,res);
    assert.equal(res.status, 404, url);
    assert.equal(json(res).error, "Not found", url);
  }
});

test("session and CSRF cookie flags are unchanged", () => {
  const authSrc = fs.readFileSync(require.resolve("../auth.js"), "utf8");
  assert.match(authSrc, /"HttpOnly"/);
  assert.match(authSrc, /"SameSite=Lax"/);
  assert.match(authSrc, /if \(isSecure\(req\)\) parts\.push\("Secure"\)/);
  assert.match(authSrc, /"fs_csrf=" \+ encodeURIComponent/);
});
