"use strict";
process.env.DATABASE_URL = "";
process.env.DATABASE_URL_POOLED = "";
process.env.POSTGRES_URL = "";
process.env.JWT_SECRET = "test-secret";

const test = require("node:test");
const assert = require("node:assert/strict");

function makeRes() {
  return { status:0, headers:{}, body:"", writeHead(s,h){this.status=s; this.headers=Object.assign({},h||{}); this.headersSent=true;}, setHeader(k,v){this.headers[k]=v;}, end(b){this.body=String(b||""); this.headersSent=true;} };
}
function makeReq(method, url, body, opts={}) {
  const raw = body == null ? "" : JSON.stringify(body);
  const headers = Object.assign({ host:"localhost:3000", "content-type":"application/json", cookie:"fs_csrf=t", "x-csrf-token":"t", origin:"http://localhost:3000" }, opts.headers||{});
  return { method, url, headers, socket:{remoteAddress:"127.0.0.1"}, [Symbol.asyncIterator]: async function*(){ if(raw) yield Buffer.from(raw); } };
}

function baseLesson(contentOverride={}) {
  return Object.assign({
    intro:"Intro text", points:["P1","P2","P3","P4","P5"],
    ex:{q:"Q?",steps:["S1","S2"],a:"A"},
    mistakes:["M1","M2","M3"],
    practice:[{q:"Q1",a:"A1"},{q:"Q2",a:"A2"},{q:"Q3",a:"A3"}],
    kw:"a b c d e f g h"
  }, contentOverride);
}

function loadTeacher({ user=null, rows=[], topics=[], rateLimited=false }) {
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/teacher.js") || k.includes("/db.js") || k.includes("/auth.js") || k.includes("/rate-limit.js") || k.includes("/lesson-shape.js")) delete require.cache[k];
  }
  const store = { rows: rows.map(r=>Object.assign({},r)), revisions: [] };
  const db = {
    configured: true,
    async query(sql, params=[]) {
      const s = String(sql);
      if (s.includes("SELECT DISTINCT ON (topic_id) id, topic_id") && s.includes("ORDER BY topic_id, version DESC") && !s.includes("FOR UPDATE")) {
        const ids = params[0] || [];
        const out = ids.map(id => store.rows.filter(r=>r.topic_id===id).sort((a,b)=>b.version-a.version)[0]).filter(Boolean);
        return { rows: out, rowCount: out.length };
      }
      if (s.includes("FROM lessons WHERE topic_id=$1 ORDER BY version DESC LIMIT 1 FOR UPDATE")) {
        const out = store.rows.filter(r=>r.topic_id===params[0]).sort((a,b)=>b.version-a.version).slice(0,1);
        return { rows: out, rowCount: out.length };
      }
      if (s.includes("FROM lessons WHERE topic_id=$1 ORDER BY version DESC LIMIT 1")) {
        const out = store.rows.filter(r=>r.topic_id===params[0]).sort((a,b)=>b.version-a.version).slice(0,1);
        return { rows: out, rowCount: out.length };
      }
      if (s.includes("SELECT DISTINCT ON (topic_id) * FROM lessons WHERE topic_id = ANY") && s.includes("FOR UPDATE")) {
        const ids = params[0] || [];
        const out = ids.map(id => store.rows.filter(r=>r.topic_id===id).sort((a,b)=>b.version-a.version)[0]).filter(Boolean);
        return { rows: out, rowCount: out.length };
      }
      if (s.startsWith("INSERT INTO lesson_revisions")) {
        const [lesson_id, topic_id, version, contentJson, edited_by, note] = params;
        store.revisions.push({ lesson_id, topic_id, version, content: JSON.parse(contentJson), edited_by, edited_at: new Date().toISOString(), note });
        return { rows: [], rowCount: 1 };
      }
      if (s.startsWith("INSERT INTO lessons")) {
        const [topic_id, subject_id, form, contentJson, reviewed_by, note] = params;
        const row = { id: store.rows.length+1, topic_id, subject_id, form, content: JSON.parse(contentJson), status:'draft', version:1, generated_at:new Date().toISOString(), reviewed_by, reviewed_at:new Date().toISOString(), review_note:note };
        store.rows.push(row); return { rows:[row], rowCount:1 };
      }
      if (s.startsWith("UPDATE lessons SET content=$2::jsonb, status='approved'")) {
        const [id, contentJson, reviewed_by, note] = params;
        const row = store.rows.find(r=>r.id===id); Object.assign(row,{content:JSON.parse(contentJson),status:'approved',reviewed_by,reviewed_at:new Date().toISOString(),review_note:note});
        return { rows:[row], rowCount:1 };
      }
      if (s.startsWith("UPDATE lessons SET content=$2::jsonb, status='draft'")) {
        const [id, contentJson, reviewed_by, note] = params;
        const row = store.rows.find(r=>r.id===id); Object.assign(row,{content:JSON.parse(contentJson),status:'draft',reviewed_by,reviewed_at:new Date().toISOString(),review_note:note});
        return { rows:[row], rowCount:1 };
      }
      if (s.startsWith("UPDATE lessons SET content=$2::jsonb, status='rejected'")) {
        const [id, contentJson, reviewed_by, note] = params;
        const row = store.rows.find(r=>r.id===id); Object.assign(row,{content:JSON.parse(contentJson),status:'rejected',reviewed_by,reviewed_at:new Date().toISOString(),review_note:note});
        return { rows:[row], rowCount:1 };
      }
      if (s.startsWith("UPDATE lessons SET status='rejected'")) {
        const [id, reviewed_by, note] = params;
        const row = store.rows.find(r=>r.id===id); Object.assign(row,{status:'rejected',reviewed_by,reviewed_at:new Date().toISOString(),review_note:note});
        return { rows:[row], rowCount:1 };
      }
      if (s.startsWith("UPDATE lessons SET status='draft'")) {
        const [id, reviewed_by, note] = params;
        const row = store.rows.find(r=>r.id===id); Object.assign(row,{status:'draft',reviewed_by,reviewed_at:new Date().toISOString(),review_note:note});
        return { rows:[row], rowCount:1 };
      }
      if (s.includes("FROM lesson_revisions WHERE lesson_id=$1")) {
        return { rows: store.revisions.filter(r=>r.lesson_id===params[0]), rowCount: 0 };
      }
      throw new Error("unexpected sql: " + s.slice(0,120));
    },
    async one(sql, params=[]) { const r = await this.query(sql, params); return r.rows[0] || null; },
    async transaction(fn) { return fn(this); }
  };
  const auth = { who: async ()=>user, isTeacher: (u)=>!!(u && u.teacher) };
  const rate = { async limitPair(){ return {limited:rateLimited}; } };
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded:true, exports: db };
  require.cache[require.resolve("../auth.js")] = { id: require.resolve("../auth.js"), filename: require.resolve("../auth.js"), loaded:true, exports: auth };
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded:true, exports: rate };
  const teacher = require("../teacher.js");
  // monkey-patch topic loader for deterministic tests
  const realList = teacher._test.listTopics;
  const realFind = teacher._test.findTopic;
  teacher._test.listTopics = (subjectId, form) => {
    if (topics.length) return topics.filter(t => (!subjectId || t.subjectId===subjectId) && (!form || Number(t.form)===Number(form)));
    return realList(subjectId, form);
  };
  teacher._test.findTopic = (id) => {
    if (topics.length) return topics.find(t => t.id === id) || null;
    return realFind(id);
  };
  return { teacher, store, db };
}

test("teacher endpoint returns 401 when logged out, 403 for student", async () => {
  for (const user of [null, {id:"s1", teacher:false}]) {
    const { teacher } = loadTeacher({ user });
    const res = makeRes();
    await teacher.handle(makeReq("GET","/api/teacher/topics?subject=math&form=1"), res);
    assert.equal(res.status, user ? 403 : 401);
  }
});

test("approve blocked for invalid lesson (missing required field)", async () => {
  const topics=[{id:"math:1:1.1",subjectId:"math",subjectName:"Mathematics",form:1,code:"1.1",title:"Sets",hidden:false,suspect:false,verified:false}];
  const bad = baseLesson(); delete bad.intro;
  const { teacher, store } = loadTeacher({ user:{id:"t1",teacher:true}, rows:[{id:1,topic_id:"math:1:1.1",subject_id:"math",form:1,content:bad,status:"draft",version:1,generated_at:new Date().toISOString()}], topics });
  // patch findTopic/listTopics used internally by requiring module and mutating exported _test isn't enough; instead use save/approve route on real module with real topic by using real topic id
  const res = makeRes();
  // call approve; teacher.js uses real topics loader for findTopic but not needed for approve (approve reads DB row). It does use db.transaction.
  await teacher.handle(makeReq("POST","/api/teacher/lesson/approve",{topicId:"math:1:1.1", expectedVersion:1}), res);
  assert.equal(res.status, 400);
  const j=JSON.parse(res.body);
  assert.match(j.detail || j.error, /intro/i);
  assert.equal(store.rows[0].status, "draft");
});

test("stale version returns 409", async () => {
  const good = baseLesson();
  const { teacher } = loadTeacher({ user:{id:"t1",teacher:true}, rows:[{id:1,topic_id:"math:1:1.1",subject_id:"math",form:1,content:good,status:"draft",version:2,generated_at:new Date().toISOString()}] });
  const res = makeRes();
  await teacher.handle(makeReq("POST","/api/teacher/lesson/save",{topicId:"math:1:1.1", expectedVersion:1, content:good, note:"x"}), res);
  assert.equal(res.status, 409);
});

test("save writes revision and updates lesson; approve/reject/revert record reviewed_by/at", async () => {
  const good = baseLesson();
  const { teacher, store } = loadTeacher({ user:{id:"teacher1",teacher:true}, rows:[{id:1,topic_id:"math:1:1.1",subject_id:"math",form:1,content:good,status:"draft",version:1,generated_at:new Date().toISOString(),reviewed_by:null,reviewed_at:null,review_note:null}] });
  // save
  let res = makeRes();
  await teacher.handle(makeReq("POST","/api/teacher/lesson/save",{topicId:"math:1:1.1", expectedVersion:1, content:good, note:"edit note"}), res);
  assert.equal(res.status, 200);
  assert.equal(store.rows[0].status, "draft");
  assert.equal(store.rows[0].content.draft, true);
  assert.equal(store.rows[0].reviewed_by, "teacher1");
  assert.ok(store.rows[0].reviewed_at);
  assert.equal(store.revisions.length, 1);
  assert.equal(store.revisions[0].note, "edit note");

  // approve
  res = makeRes();
  await teacher.handle(makeReq("POST","/api/teacher/lesson/approve",{topicId:"math:1:1.1", expectedVersion:1, note:"ok"}), res);
  assert.equal(res.status, 200);
  assert.equal(store.rows[0].status, "approved");
  assert.equal(store.rows[0].content.draft, false);
  assert.equal(store.rows[0].reviewed_by, "teacher1");

  // revert
  res = makeRes();
  await teacher.handle(makeReq("POST","/api/teacher/lesson/revert",{topicId:"math:1:1.1", expectedVersion:1, note:"back"}), res);
  assert.equal(res.status, 200);
  assert.equal(store.rows[0].status, "draft");
  assert.equal(store.rows[0].content.draft, true);

  // reject requires note
  res = makeRes();
  await teacher.handle(makeReq("POST","/api/teacher/lesson/reject",{topicId:"math:1:1.1", expectedVersion:1, note:""}), res);
  assert.equal(res.status, 400);
  res = makeRes();
  await teacher.handle(makeReq("POST","/api/teacher/lesson/reject",{topicId:"math:1:1.1", expectedVersion:1, note:"bad fact"}), res);
  assert.equal(res.status, 200);
  assert.equal(store.rows[0].status, "rejected");
  assert.equal(store.rows[0].content.draft, false);
  assert.equal(store.rows[0].review_note, "bad fact");
});

test("rejected lesson is not served by /api/lesson (approved-only query)", async () => {
  // use lesson-api style by loading server
  for (const k of Object.keys(require.cache)) { if (k.includes('/server.js')||k.includes('/db.js')||k.includes('/auth.js')||k.includes('/rate-limit.js')||k.includes('/gemini.js')) delete require.cache[k]; }
  const db = { configured:true, async one(sql){ if(String(sql).includes("status='approved'")) return null; return {status:'rejected'}; }, async query(){return {rows:[],rowCount:0};}, pool:{async end(){}} };
  require.cache[require.resolve('../db.js')] = {id:require.resolve('../db.js'),filename:require.resolve('../db.js'),loaded:true,exports:db};
  require.cache[require.resolve('../auth.js')] = {id:require.resolve('../auth.js'),filename:require.resolve('../auth.js'),loaded:true,exports:{who:async()=>null}};
  require.cache[require.resolve('../gemini.js')] = {id:require.resolve('../gemini.js'),filename:require.resolve('../gemini.js'),loaded:true,exports:{generateContent:async()=>({text:''}),MODEL:'m',LIGHT:'l',DEEP:'d',IMAGE:'i',IMAGE_FALLBACK:'i2',info:()=>({})}};
  require.cache[require.resolve('../rate-limit.js')] = {id:require.resolve('../rate-limit.js'),filename:require.resolve('../rate-limit.js'),loaded:true,exports:{async limitPair(){return {limited:false};}, async consume(){return {limited:false};}}};
  const server = require('../server.js');
  const req = { method:'GET', url:'/api/lesson?id=math:1:1.1', headers:{host:'localhost:3000'}, socket:{remoteAddress:'127.0.0.1'} };
  const res = makeRes();
  await server(req,res);
  assert.equal(res.status, 404);
});

test("approve-all approves only valid drafts and records audit fields", async () => {
  const good = baseLesson();
  const bad = baseLesson(); delete bad.kw; // invalid
  const rows = [
    {id:1,topic_id:"math:1:1.1",subject_id:"math",form:1,content:good,status:"draft",version:1,generated_at:new Date().toISOString(),reviewed_by:null,reviewed_at:null,review_note:null},
    {id:2,topic_id:"math:1:1.2",subject_id:"math",form:1,content:bad,status:"draft",version:1,generated_at:new Date().toISOString(),reviewed_by:null,reviewed_at:null,review_note:null},
    {id:3,topic_id:"math:1:1.3",subject_id:"math",form:1,content:good,status:"approved",version:2,generated_at:new Date().toISOString(),reviewed_by:"old",reviewed_at:new Date().toISOString(),review_note:null}
  ];
  const { teacher, store } = loadTeacher({ user:{id:"teacher1",teacher:true}, rows });
  const res = makeRes();
  await teacher.handle(makeReq("POST","/api/teacher/lessons/approve-all",{subject:"math", form:1, note:"bulk"}), res);
  assert.equal(res.status, 200);
  const j = JSON.parse(res.body);
  assert.deepEqual(j.approved, ["math:1:1.1"]);
  assert.deepEqual((j.skippedInvalid||[]).map(x=>x.id||x), ["math:1:1.2"]);
  assert.ok((j.skippedNotDraft||[]).includes("math:1:1.3"));
  const a = store.rows.find(r=>r.topic_id==="math:1:1.1");
  const b = store.rows.find(r=>r.topic_id==="math:1:1.2");
  assert.equal(a.status, "approved");
  assert.equal(a.content.draft, false);
  assert.equal(a.reviewed_by, "teacher1");
  assert.ok(a.reviewed_at);
  assert.equal(b.status, "draft"); // invalid untouched
  // audit revisions created for approved one
  assert.ok(store.revisions.some(r=>r.topic_id==="math:1:1.1" && r.note==="bulk"));
});

test("CSRF required for teacher POST endpoints (server)", async () => {
  for (const k of Object.keys(require.cache)) { if (k.includes('/server.js')||k.includes('/teacher.js')||k.includes('/db.js')||k.includes('/auth.js')||k.includes('/rate-limit.js')||k.includes('/gemini.js')) delete require.cache[k]; }
  const db = { configured:true, async one(){return null;}, async query(){return {rows:[],rowCount:0};}, async transaction(fn){return fn(this);} };
  require.cache[require.resolve('../db.js')] = {id:require.resolve('../db.js'),filename:require.resolve('../db.js'),loaded:true,exports:db};
  require.cache[require.resolve('../auth.js')] = {id:require.resolve('../auth.js'),filename:require.resolve('../auth.js'),loaded:true,exports:{who:async()=>({id:'t1',teacher:true}), isTeacher:()=>true}};
  require.cache[require.resolve('../gemini.js')] = {id:require.resolve('../gemini.js'),filename:require.resolve('../gemini.js'),loaded:true,exports:{generateContent:async()=>({text:''}),MODEL:'m',LIGHT:'l',DEEP:'d',IMAGE:'i',IMAGE_FALLBACK:'i2',info:()=>({})}};
  require.cache[require.resolve('../rate-limit.js')] = {id:require.resolve('../rate-limit.js'),filename:require.resolve('../rate-limit.js'),loaded:true,exports:{async limitPair(){return {limited:false};}, async consume(){return {limited:false};}}};
  const server = require('../server.js');
  // missing csrf/origin
  const req = { method:'POST', url:'/api/teacher/lesson/save', headers:{host:'localhost:3000','content-type':'application/json'}, socket:{remoteAddress:'127.0.0.1'}, [Symbol.asyncIterator]: async function*(){ yield Buffer.from(JSON.stringify({topicId:'math:1:1.1'})); } };
  const res = makeRes();
  await server(req,res);
  assert.equal(res.status, 403);
});

function loadSignupServer() {
  for (const k of Object.keys(require.cache)) {
    if (k.includes('/server.js')||k.includes('/teacher.js')||k.includes('/db.js')||k.includes('/auth.js')||k.includes('/rate-limit.js')||k.includes('/roles-core.js')||k.includes('/roles.js')||k.includes('/gemini.js')||k.includes('/mail.js')) delete require.cache[k];
  }
  const db = {
    configured: true,
    async query(sql, params=[]) {
      const s=String(sql);
      if (s.includes('FROM rate_limits')) return { rows: [], rowCount: 0 }; // in-memory limiter will be used by helper; but we use real rate-limit module with db-backed? simplify by mocking rate-limit
      if (s.includes('FROM users WHERE email=$1')) return { rows: [], rowCount: 0 };
      if (s.startsWith('INSERT INTO role_email_codes')) return { rows: [], rowCount: 1 };
      if (s.startsWith('DELETE FROM role_email_codes')) return { rows: [], rowCount: 1 };
      if (s.includes('FROM role_email_codes')) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    },
    async one(sql, params=[]) { const r = await this.query(sql, params); return r.rows[0] || null; },
    async transaction(fn){ return fn(this); },
    async ready(){}
  };
  const calls = { sent: [] };
  require.cache[require.resolve('../db.js')] = {id:require.resolve('../db.js'),filename:require.resolve('../db.js'),loaded:true,exports:db};
  require.cache[require.resolve('../auth.js')] = {id:require.resolve('../auth.js'),filename:require.resolve('../auth.js'),loaded:true,exports:{who:async()=>null,isTeacher:()=>false,isAdmin:()=>false,handle:async()=>false}};
  require.cache[require.resolve('../mail.js')] = {id:require.resolve('../mail.js'),filename:require.resolve('../mail.js'),loaded:true,exports:{status:()=>({ok:true}),send:async(m)=>{calls.sent.push(m); return true;}}};
  require.cache[require.resolve('../gemini.js')] = {id:require.resolve('../gemini.js'),filename:require.resolve('../gemini.js'),loaded:true,exports:{generateContent:async()=>({text:''}),MODEL:'m',LIGHT:'l',DEEP:'d',IMAGE:'i',IMAGE_FALLBACK:'i2',info:()=>({})}};
  // use real rate-limit with injected db by not mocking; but rate-limit imports db - easier mock with stateful limiter
  const hits = new Map();
  require.cache[require.resolve('../rate-limit.js')] = {id:require.resolve('../rate-limit.js'),filename:require.resolve('../rate-limit.js'),loaded:true,exports:{async limitPair(req, userKey, action, userLimit, userWindowMs, ipLimit, ipWindowMs){
    const ip=(req.headers['x-forwarded-for']||req.socket?.remoteAddress||'').split(',')[0].trim()||'unknown';
    const k=`${action}|${userKey}|${ip}|${userLimit}|${ipLimit}`;
    const n=(hits.get(k)||0)+1; hits.set(k,n);
    return { limited: n > userLimit, retryAfterSec: 60 };
  }}};
  const server = require('../server.js');
  return { server, calls, hits };
}
async function runReq(server, {method, url, body, headers={}, remoteAddress='127.0.0.1'}) {
  const raw = body == null ? '' : (typeof body === 'string' ? body : JSON.stringify(body));
  const req = { method, url, headers: Object.assign({host:'localhost:3000','content-type':'application/json'}, headers), socket:{remoteAddress}, [Symbol.asyncIterator]: async function*(){ if(raw) yield Buffer.from(raw); } };
  const res = makeRes();
  await server(req, res);
  let j=null; try{ j=JSON.parse(res.body||'null'); }catch{}
  return { code: res.status, body: j, headers: res.headers, raw: res.body };
}

test('teacher signup code route is reachable without teacher auth but requires CSRF and rate limits', async () => {
  const { server, calls } = loadSignupServer();
  const ok = await runReq(server, {
    method: 'POST', url: '/api/teacher/signup/code',
    headers: { 'content-type': 'application/json', cookie: 'fs_csrf=t', 'x-csrf-token': 't', origin:'http://localhost:3000' },
    remoteAddress: '10.9.0.1', body: { email: 'newteacher@example.com' }
  });
  assert.notEqual(ok.code, 401);
  assert.equal(ok.code, 200);
  assert.equal(calls.sent.length, 1);
  assert.equal(calls.sent[0].to, 'newteacher@example.com');

  const bad = await runReq(server, {
    method: 'POST', url: '/api/teacher/signup/code',
    headers: { 'content-type': 'application/json', cookie: 'fs_csrf=t', 'x-csrf-token': 'WRONG', origin:'http://localhost:3000' },
    remoteAddress: '10.9.0.2', body: { email: 'newteacher2@example.com' }
  });
  assert.equal(bad.code, 403);

  let limited = 0;
  for (let i = 0; i < 8; i++) {
    const r = await runReq(server, {
      method: 'POST', url: '/api/teacher/signup/code',
      headers: { 'content-type': 'application/json', cookie: 'fs_csrf=t', 'x-csrf-token': 't', origin:'http://localhost:3000' },
      remoteAddress: '10.9.0.3', body: { email: 'ratelimit@example.com' }
    });
    if (r.code === 429) limited = r.code;
  }
  assert.equal(limited, 429);
});

test('teacher signup code response is generic for invalid and valid emails', async () => {
  const { server } = loadSignupServer();
  const headers = { cookie:'fs_csrf=t', 'x-csrf-token':'t', origin:'http://localhost:3000' };
  const invalid = await runReq(server, { method:'POST', url:'/api/teacher/signup/code', headers, remoteAddress:'10.9.0.40', body:{ email:'not-an-email' } });
  const valid = await runReq(server, { method:'POST', url:'/api/teacher/signup/code', headers, remoteAddress:'10.9.0.41', body:{ email:'someone@example.com' } });
  assert.equal(invalid.code, 200);
  assert.equal(valid.code, 200);
  assert.equal(invalid.body.message, valid.body.message);
  assert.match(valid.body.message, /If that email can be used/i);
  assert.ok(!("exists" in valid.body));
});

test('teacher signup verify creates a pending teacher account without updated_at SQL', async () => {
  for (const k of Object.keys(require.cache)) { if (k.includes('/server.js')||k.includes('/teacher.js')||k.includes('/db.js')||k.includes('/auth.js')||k.includes('/rate-limit.js')||k.includes('/gemini.js')||k.includes('/roles-core.js')||k.includes('/roles.js')||k.includes('/mail.js')) delete require.cache[k]; }
  const store = { users:[], roles:[], audit:[], sql:[] };
  const db = {
    configured:true,
    async one(sql){ store.sql.push(String(sql)); return String(sql).includes('FROM users WHERE email=$1') ? null : null; },
    async query(sql, params=[]){
      const s = String(sql); store.sql.push(s);
      if (s.startsWith('INSERT INTO users')) { store.users.push({ id:params[0], name:params[1], email:params[2], account_type:'teacher' }); return {rows:[],rowCount:1}; }
      if (s.startsWith('INSERT INTO teacher_roles')) { store.roles.push({ user_id:params[0], subjects:JSON.parse(params[1]), school:params[2], full_name:params[3], forms:JSON.parse(params[4]) }); return {rows:[],rowCount:1}; }
      if (s.startsWith('INSERT INTO role_audit')) { store.audit.push({ user_id:params[0], note:params[1] }); return {rows:[],rowCount:1}; }
      return {rows:[],rowCount:0};
    },
    async transaction(fn){ return fn(this); }
  };
  require.cache[require.resolve('../db.js')] = {id:require.resolve('../db.js'),filename:require.resolve('../db.js'),loaded:true,exports:db};
  require.cache[require.resolve('../auth.js')] = {id:require.resolve('../auth.js'),filename:require.resolve('../auth.js'),loaded:true,exports:{who:async()=>null,isTeacher:()=>false,isAdmin:()=>false,handle:async()=>false}};
  require.cache[require.resolve('../mail.js')] = {id:require.resolve('../mail.js'),filename:require.resolve('../mail.js'),loaded:true,exports:{status:()=>({ok:false,reason:'mock'}),send:async()=>false}};
  require.cache[require.resolve('../gemini.js')] = {id:require.resolve('../gemini.js'),filename:require.resolve('../gemini.js'),loaded:true,exports:{generateContent:async()=>({text:''}),MODEL:'m',LIGHT:'l',DEEP:'d',IMAGE:'i',IMAGE_FALLBACK:'i2',info:()=>({})}};
  require.cache[require.resolve('../rate-limit.js')] = {id:require.resolve('../rate-limit.js'),filename:require.resolve('../rate-limit.js'),loaded:true,exports:{async limitPair(){return {limited:false};}, async consume(){return {limited:false};}}};
  require.cache[require.resolve('../roles-core.js')] = {id:require.resolve('../roles-core.js'),filename:require.resolve('../roles-core.js'),loaded:true,exports:{issueCode:async()=>true,checkCode:async()=>({ok:true})}};
  const server = require('../server.js');
  const res = await runReq(server, { method:'POST', url:'/api/teacher/signup/verify', headers:{cookie:'fs_csrf=t','x-csrf-token':'t',origin:'http://localhost:3000'}, remoteAddress:'10.9.0.60', body:{ email:'verifyteacher@example.com', code:'123456', name:'Verify Teacher', password:'password123', school:'School', subjects:['math','eng'] } });
  assert.equal(res.code, 200);
  assert.equal(store.users.length, 1);
  assert.equal(store.users[0].account_type, 'teacher');
  assert.equal(store.roles.length, 1);
  assert.equal(store.roles[0].status, undefined);
  assert.deepEqual(store.roles[0].subjects, ['math','eng']);
  assert.equal(store.audit.length, 1);
  assert.equal(store.audit[0].note, 'self-applied');
  assert.ok(store.sql.some(s => s.includes('INSERT INTO teacher_roles') && !s.includes('updated_at')));
});

test('teacher signup verify requires CSRF and rate limits', async () => {
  const { server } = loadSignupServer();
  const bad = await runReq(server, {
    method: 'POST', url: '/api/teacher/signup/verify',
    headers: { 'content-type': 'application/json', cookie: 'fs_csrf=t', 'x-csrf-token': 'WRONG', origin:'http://localhost:3000' },
    remoteAddress: '10.9.0.20', body: { email: 'x@example.com', code: '123456', name: 'X', password: 'password123' }
  });
  assert.equal(bad.code, 403);

  let limited = 0;
  for (let i = 0; i < 8; i++) {
    const r = await runReq(server, {
      method: 'POST', url: '/api/teacher/signup/verify',
      headers: { 'content-type': 'application/json', cookie: 'fs_csrf=t', 'x-csrf-token': 't', origin:'http://localhost:3000' },
      remoteAddress: '10.9.0.21', body: { email: 'v@example.com', code: '000000', name: 'V', password: 'password123' }
    });
    if (r.code === 429) limited = r.code;
  }
  assert.equal(limited, 429);
});

test("every teacher route returns 401 logged out and 403 for students", async () => {
  const routes = [
    ["GET", "/api/teacher/topics"],
    ["GET", "/api/teacher/lesson?id=math:1:1.1"],
    ["POST", "/api/teacher/lesson/save", {}],
    ["POST", "/api/teacher/lesson/approve", {}],
    ["POST", "/api/teacher/lesson/reject", {}],
    ["POST", "/api/teacher/lesson/revert", {}],
    ["POST", "/api/teacher/lessons/approve-all", {}]
  ];
  for (const [method, url, body] of routes) {
    for (const user of [null, { id: "s1", teacher: false }]) {
      const { teacher } = loadTeacher({ user });
      const res = makeRes();
      await teacher.handle(makeReq(method, url, body), res);
      assert.equal(res.status, user ? 403 : 401, method + " " + url);
    }
  }
});

test("no student personal data is returned by teacher dashboard/lesson endpoints", async () => {
  const good = baseLesson();
  const { teacher } = loadTeacher({
    user: { id: "teacher1", teacher: true },
    rows: [{ id:1, topic_id:"math:1:1.1", subject_id:"math", form:1, content:good, status:"draft", version:1, generated_at:new Date().toISOString(), reviewed_by:"teacher1", reviewed_at:new Date().toISOString(), review_note:"x" }]
  });
  for (const url of ["/api/teacher/topics?subject=math&form=1", "/api/teacher/lesson?id=math:1:1.1"]) {
    const res = makeRes();
    await teacher.handle(makeReq("GET", url), res);
    assert.equal(res.status, 200);
    const j = JSON.parse(res.body);
    assert.ok(!Object.keys(j).some(k => /password|email|phone|student|points/i.test(k)), url + " must not expose student fields");
    assert.ok(!JSON.stringify(j.topic || {}).match(/password|email|phone|student/i), url + " topic must not expose student data");
  }
});

test("all state-changing teacher routes use the shared rate limiter", async () => {
  const routes = [
    "/api/teacher/lesson/save",
    "/api/teacher/lesson/approve",
    "/api/teacher/lesson/reject",
    "/api/teacher/lesson/revert",
    "/api/teacher/lessons/approve-all"
  ];
  for (const url of routes) {
    const { teacher } = loadTeacher({ user:{id:'t1',teacher:true}, rateLimited:true });
    const res = makeRes();
    await teacher.handle(makeReq("POST", url, {}), res);
    assert.equal(res.status, 429, url);
  }
});

test("GET teacher routes use the shared rate limiter", async () => {
  for (const url of ["/api/teacher/topics", "/api/teacher/lesson?id=math:1:1.1"]) {
    const { teacher } = loadTeacher({ user:{id:'t1',teacher:true}, rateLimited:true });
    const res = makeRes();
    await teacher.handle(makeReq("GET", url), res);
    assert.equal(res.status, 429, url);
  }
});

test("teacher signup code/verify routes are reachable without teacher auth but require CSRF and rate limits", async () => {
  for (const k of Object.keys(require.cache)) { if (k.includes('/server.js')||k.includes('/teacher.js')||k.includes('/db.js')||k.includes('/auth.js')||k.includes('/rate-limit.js')||k.includes('/gemini.js')||k.includes('/roles-core.js')||k.includes('/roles.js')) delete require.cache[k]; }
  const calls = [];
  const db = { configured:true,
    async one(sql, params){ calls.push({sql:String(sql),params}); if(String(sql).includes('FROM users WHERE email')) return null; return null; },
    async query(sql, params){ calls.push({sql:String(sql),params}); return {rows:[],rowCount:0}; },
    async transaction(fn){ return fn(this); }
  };
  require.cache[require.resolve('../db.js')] = {id:require.resolve('../db.js'),filename:require.resolve('../db.js'),loaded:true,exports:db};
  require.cache[require.resolve('../auth.js')] = {id:require.resolve('../auth.js'),filename:require.resolve('../auth.js'),loaded:true,exports:{ who: async()=>null, isTeacher:()=>false }};
  require.cache[require.resolve('../rate-limit.js')] = {id:require.resolve('../rate-limit.js'),filename:require.resolve('../rate-limit.js'),loaded:true,exports:{async limitPair(){return {limited:false};}, async consume(){return {limited:false};}}};
  require.cache[require.resolve('../gemini.js')] = {id:require.resolve('../gemini.js'),filename:require.resolve('../gemini.js'),loaded:true,exports:{generateContent:async()=>({text:''}),MODEL:'m',LIGHT:'l',DEEP:'d',IMAGE:'i',IMAGE_FALLBACK:'i2',info:()=>({})}};
  require.cache[require.resolve('../roles-core.js')] = {id:require.resolve('../roles-core.js'),filename:require.resolve('../roles-core.js'),loaded:true,exports:{ issueCode: async()=>true, checkCode: async()=>({ok:true}) }};
  const server = require('../server.js');

  // missing CSRF -> 403
  const reqBad = () => ({ method:'POST', url:'/api/teacher/signup/code', headers:{host:'localhost:3000','content-type':'application/json', origin:'http://localhost:3000'}, socket:{remoteAddress:'127.0.0.1'}, [Symbol.asyncIterator]: async function*(){ yield Buffer.from(JSON.stringify({email:'t@example.com'})); } });
  let res = makeRes(); await server(reqBad(), res); assert.equal(res.status, 403);

  // valid CSRF -> reaches handler (no teacher auth required)
  const reqOk = () => ({ method:'POST', url:'/api/teacher/signup/code', headers:{host:'localhost:3000','content-type':'application/json', origin:'http://localhost:3000', cookie:'fs_csrf=t', 'x-csrf-token':'t'}, socket:{remoteAddress:'127.0.0.1'}, [Symbol.asyncIterator]: async function*(){ yield Buffer.from(JSON.stringify({email:'newteacher@example.com'})); } });
  res = makeRes(); await server(reqOk(), res);
  assert.equal(res.status, 200);
  const body = JSON.parse(res.body);
  assert.equal(body.ok, true);
});

test("server returns 401/403 before CSRF on teacher state-changing routes", async () => {
  for (const k of Object.keys(require.cache)) { if (k.includes('/server.js')||k.includes('/teacher.js')||k.includes('/db.js')||k.includes('/auth.js')||k.includes('/rate-limit.js')||k.includes('/gemini.js')) delete require.cache[k]; }
  const db = { configured:true, async one(){return null;}, async query(){return {rows:[],rowCount:0};}, async transaction(fn){return fn(this);} };
  require.cache[require.resolve('../db.js')] = {id:require.resolve('../db.js'),filename:require.resolve('../db.js'),loaded:true,exports:db};
  const mkAuth = (user) => ({ who: async()=>user, isTeacher:(u)=>!!(u&&u.teacher) });
  require.cache[require.resolve('../gemini.js')] = {id:require.resolve('../gemini.js'),filename:require.resolve('../gemini.js'),loaded:true,exports:{generateContent:async()=>({text:''}),MODEL:'m',LIGHT:'l',DEEP:'d',IMAGE:'i',IMAGE_FALLBACK:'i2',info:()=>({})}};
  require.cache[require.resolve('../rate-limit.js')] = {id:require.resolve('../rate-limit.js'),filename:require.resolve('../rate-limit.js'),loaded:true,exports:{async limitPair(){return {limited:false};}, async consume(){return {limited:false};}}};
  const req = () => ({ method:'POST', url:'/api/teacher/lesson/save', headers:{host:'localhost:3000','content-type':'application/json'}, socket:{remoteAddress:'127.0.0.1'}, [Symbol.asyncIterator]: async function*(){ yield Buffer.from('{}'); } });
  require.cache[require.resolve('../auth.js')] = {id:require.resolve('../auth.js'),filename:require.resolve('../auth.js'),loaded:true,exports:mkAuth(null)};
  let server = require('../server.js');
  let res = makeRes(); await server(req(),res); assert.equal(res.status,401);
  for (const k of Object.keys(require.cache)) { if (k.includes('/server.js')||k.includes('/auth.js')) delete require.cache[k]; }
  require.cache[require.resolve('../auth.js')] = {id:require.resolve('../auth.js'),filename:require.resolve('../auth.js'),loaded:true,exports:mkAuth({id:'s1',teacher:false})};
  server = require('../server.js');
  res = makeRes(); await server(req(),res); assert.equal(res.status,403);
});

test('non-student accounts cannot start or submit quiz; admin may open quiz view', async () => {
  for (const k of Object.keys(require.cache)) { if (k.includes('/server.js')||k.includes('/teacher.js')||k.includes('/db.js')||k.includes('/auth.js')||k.includes('/rate-limit.js')||k.includes('/gemini.js')||k.includes('/quiz.js')||k.includes('/community.js')||k.includes('/roles-core.js')||k.includes('/roles.js')) delete require.cache[k]; }
  const db = { configured:true, async one(){return null;}, async query(sql){ if(String(sql).includes('FROM quiz_attempts')) return {rows:[],rowCount:0}; if(String(sql).includes('FROM users')) return {rows:[],rowCount:0}; return {rows:[],rowCount:0}; }, async ready(){}, async transaction(fn){return fn(this);} };
  const teacherUser = { id:'t1', name:'Teacher', email:'teacher@example.com', points:0, form:2, teacher:true, admin:false, account_type:'teacher', role_status:'approved' };
  const authFor = user => ({who:async()=>user,isTeacher:(u)=>!!u&&u.teacher,isAdmin:(u)=>!!u&&u.admin,isStudent:(u)=>!!u&&!u.teacher,ensureLoaded:async()=>{},getUsers:async()=>[],userById:async()=>user,award:async()=>0,setForm:async()=>{},handle:async()=>false});
  const postHeaders = { 'content-type':'application/json', cookie:'fs_csrf=t', 'x-csrf-token':'t', origin:'http://localhost:3000' };
  require.cache[require.resolve('../db.js')] = {id:require.resolve('../db.js'),filename:require.resolve('../db.js'),loaded:true,exports:db};
  require.cache[require.resolve('../auth.js')] = {id:require.resolve('../auth.js'),filename:require.resolve('../auth.js'),loaded:true,exports:authFor(teacherUser)};
  require.cache[require.resolve('../rate-limit.js')] = {id:require.resolve('../rate-limit.js'),filename:require.resolve('../rate-limit.js'),loaded:true,exports:{async limitPair(){return {limited:false};}, async consume(){return {limited:false};}}};
  require.cache[require.resolve('../gemini.js')] = {id:require.resolve('../gemini.js'),filename:require.resolve('../gemini.js'),loaded:true,exports:{generateContent:async()=>({text:''}),generateText:async()=>({text:''}),MODEL:'m',LIGHT:'l',DEEP:'d',IMAGE:'i',IMAGE_FALLBACK:'i2',info:()=>({})}};
  const server = require('../server.js');
  const start = await runReq(server, { method:'POST', url:'/api/community?view=quiz', headers:postHeaders, remoteAddress:'10.9.1.1', body: { action:'startQuiz', form:2 } });
  assert.equal(start.code, 403);
  assert.match(String(start.body.error||''), /cannot take student quizzes/i);
  const submit = await runReq(server, { method:'POST', url:'/api/community?view=quiz', headers:postHeaders, remoteAddress:'10.9.1.2', body: { action:'submitQuiz', quizId:'x', answers:[] } });
  assert.equal(submit.code, 403);

  for (const k of Object.keys(require.cache)) { if (k.includes('/server.js')||k.includes('/quiz.js')||k.includes('/community.js')||k.includes('/auth.js')) delete require.cache[k]; }
  const adminUser = { id:'admin', name:'Admin', email:'peculiarleonard@gmail.com', points:0, form:0, teacher:true, admin:true, account_type:'student', role_status:'' };
  require.cache[require.resolve('../auth.js')] = {id:require.resolve('../auth.js'),filename:require.resolve('../auth.js'),loaded:true,exports:authFor(adminUser)};
  const server2 = require('../server.js');
  const adminStart = await runReq(server2, { method:'POST', url:'/api/community?view=quiz', headers:postHeaders, remoteAddress:'10.9.1.4', body: { action:'startQuiz', form:2 } });
  assert.equal(adminStart.code, 403);
  const view = await runReq(server2, { method:'GET', url:'/api/community?view=quiz', headers:{ cookie:'fs_csrf=t', origin:'http://localhost:3000' }, remoteAddress:'10.9.1.3' });
  assert.equal(view.code, 200);
  assert.equal(view.body.teacher, true);
});

test("teacher dashboard exposes new curriculum subjects, topics and subtopics", async () => {
  const { teacher } = loadTeacher({ user:{id:"t1",teacher:true} });
  let res = makeRes();
  await teacher.handle(makeReq("GET","/api/teacher/topics?subject=accounts&form=1"), res);
  assert.equal(res.status, 200);
  const j = JSON.parse(res.body);
  const topic = j.items.find(x => x.id === "accounts:1:1.1");
  const sub = j.items.find(x => x.id === "accounts:1:1.1.1");
  assert.ok(topic && topic.kind === "topic" && topic.subjectName === "Principles of Accounts");
  assert.ok(sub && sub.kind === "subtopic" && sub.parentId === "accounts:1:1.1");
  assert.equal(j.items.some(x => x.subjectId === "comm"), false);

  res = makeRes();
  await teacher.handle(makeReq("GET","/api/teacher/topics?subject=bio&form=1&q=Types%20of%20Cells"), res);
  assert.equal(res.status, 200);
  const found = JSON.parse(res.body).items;
  assert.equal(found.length, 1);
  assert.equal(found[0].id, "bio:1:1.2.3");
  assert.equal(found[0].title, "Types of Cells");

  res = makeRes();
  await teacher.handle(makeReq("GET","/api/teacher/lesson?id=chemistry:1.1.1"), res);
  assert.equal(res.status, 200);
  const lesson = JSON.parse(res.body);
  assert.equal(lesson.topic.id, "chem:1:1.1.1");
  assert.equal(lesson.topic.kind, "subtopic");
  assert.equal(lesson.topic.title, "Branches of Chemistry");
});

test("legacy combined commerce teacher subjects still cover split curriculum subjects", () => {
  const core = require("../roles-core.js");
  const user = { role_status: "approved", role_subjects: ["comm"] };
  assert.equal(core.canReviewSubject(user, "commerce"), true);
  assert.equal(core.canReviewSubject(user, "accounts"), true);
  assert.equal(core.canReviewSubject(user, "math"), false);
});

test("teacher lessons resolve unambiguous legacy topic ids and keep colliding ids separate", async () => {
  const good = baseLesson();
  const legacyRow = {
    id: 1, topic_id: "chem:1:1.5.1", subject_id: "chem", form: 1,
    content: good, status: "draft", version: 3,
    generated_at: new Date().toISOString(), reviewed_by: null, reviewed_at: null, review_note: null
  };
  const { teacher, store } = loadTeacher({ user: { id: "t1", teacher: true }, rows: [legacyRow] });

  let res = makeRes();
  await teacher.handle(makeReq("GET", "/api/teacher/lesson?id=chem:1:1.4.4"), res);
  assert.equal(res.status, 200);
  let body = JSON.parse(res.body);
  assert.equal(body.topic.id, "chem:1:1.4.4");
  assert.equal(body.lesson.id, 1);
  assert.equal(body.lesson.version, 3);

  res = makeRes();
  await teacher.handle(makeReq("GET", "/api/teacher/topics?subject=chem&form=1&q=Chemical%20Symbols"), res);
  assert.equal(res.status, 200);
  body = JSON.parse(res.body);
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].status, "draft");

  res = makeRes();
  await teacher.handle(makeReq("POST", "/api/teacher/lesson/save", {
    topicId: "chem:1:1.4.4", expectedVersion: 3, content: good, note: "legacy edit"
  }), res);
  assert.equal(res.status, 200);
  assert.equal(store.rows.length, 1);
  assert.equal(store.rows[0].id, 1);
  assert.equal(store.revisions[0].topic_id, "chem:1:1.4.4");

  const colliding = {
    id: 2, topic_id: "bio:1:1.2.3", subject_id: "bio", form: 1,
    content: good, status: "draft", version: 1,
    generated_at: new Date().toISOString(), reviewed_by: null, reviewed_at: null, review_note: null
  };
  const collisionCase = loadTeacher({ user: { id: "t1", teacher: true }, rows: [colliding] });
  res = makeRes();
  await collisionCase.teacher.handle(makeReq("GET", "/api/teacher/lesson?id=bio:1:1.2.2"), res);
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(res.body).lesson, null);
});
