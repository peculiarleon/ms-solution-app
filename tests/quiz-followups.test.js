"use strict";
process.env.DATABASE_URL = "";
process.env.JWT_SECRET = "test-secret";
const test = require("node:test");
const assert = require("node:assert/strict");

function loadFresh() {
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/quiz.js") || k.includes("/db.js") || k.includes("/auth.js") || k.includes("/gemini.js") || k.includes("/rate-limit.js")) delete require.cache[k];
  }
}
function qs(prefix, n=10){ return Array.from({length:n}, (_,i)=>({topic:"T"+i,prompt:`${prefix}${i}`,options:["A","B","C","D"],answer:i%4,explanation:"e"})); }

function makeEnv(opts={}) {
  const store = { attempts: opts.attempts || [], rate_limits: [] };
  const db = {
    configured:true,
    async query(sql, params=[]) {
      const s=String(sql);
      if (s.includes("INSERT INTO rate_limits")) {
        const key=params[0], bucket=params[1].toISOString?params[1].toISOString():String(params[1]);
        let row = store.rate_limits.find(r=>r.key===key && r.bucket===bucket);
        if (!row) { row={key,bucket,count:0}; store.rate_limits.push(row); }
        row.count++; return { rows:[{count:row.count}], rowCount:1 };
      }
      if (s.includes("DELETE FROM rate_limits")) return {rows:[],rowCount:0};
      if (s.startsWith("SELECT * FROM quiz_attempts WHERE user_id=$1 AND quiz_date=$2::date AND subject_id=$3")) {
        const row = store.attempts.find(a=>a.user_id===params[0] && a.quiz_date===params[1] && a.subject_id===params[2]);
        return { rows: row?[row]:[], rowCount: row?1:0 };
      }
      if (s.startsWith("SELECT user_id, questions FROM quiz_attempts WHERE quiz_date=$1::date AND subject_id=$2 AND form=$3")) {
        const rows = store.attempts.filter(a=>a.quiz_date===params[0] && a.subject_id===params[1] && Number(a.form)===Number(params[2]))
          .sort((a,b)=> new Date(b.created_at) - new Date(a.created_at))
          .map(a=>({user_id:a.user_id, questions:a.questions}));
        return { rows, rowCount: rows.length };
      }
      if (s.startsWith("INSERT INTO quiz_attempts")) {
        const exists = store.attempts.find(a=>a.user_id===params[1] && a.quiz_date===params[4] && a.subject_id===params[7]);
        if (exists) return { rows:[], rowCount:0 };
        const row = { id:params[0], user_id:params[1], user_name:params[2], form:params[3], quiz_date:params[4], week_key:params[5], day_index:params[6], subject_id:params[7], subject_name:params[8], status:'draft', questions:JSON.parse(params[9]), answers:[], score:0, total:params[10], percent:0, points:0, seed:params[11], created_at:new Date(), submitted_at:null };
        store.attempts.push(row); return { rows:[], rowCount:1 };
      }
      if (s.startsWith("SELECT * FROM quiz_attempts WHERE created_at")) return {rows:store.attempts.slice(), rowCount:store.attempts.length};
      return {rows:[],rowCount:0};
    },
    async one(sql, params=[]) { const r=await this.query(sql,params); return r.rows[0]||null; },
    _store: store
  };
  const genCalls = [];
  const gem = { async generate(arg){ genCalls.push(arg); return opts.generate ? opts.generate(arg, genCalls.length) : JSON.stringify({questions:qs("G"+genCalls.length+"_")}); } };
  const auth = { ensureLoaded:async()=>{}, who:async(req)=>req.user, userById:async(id)=>({id,form:2,name:id}), setForm:async()=>{}, award:async()=>0, isTeacher:()=>false, read:async()=>({items:[]}), store:async()=>{} };
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded:true, exports: db };
  require.cache[require.resolve("../gemini.js")] = { id: require.resolve("../gemini.js"), filename: require.resolve("../gemini.js"), loaded:true, exports: gem };
  const rate = require("../rate-limit.js");
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded:true, exports: rate };
  require.cache[require.resolve("../auth.js")] = { id: require.resolve("../auth.js"), filename: require.resolve("../auth.js"), loaded:true, exports: auth };
  delete require.cache[require.resolve("../quiz.js")];
  const quiz = require("../quiz.js");
  return { db, genCalls, quiz };
}

test("quiz: when all 3 generation attempts exceed overlap cap, store lowest-overlap set (never fail student)", async () => {
  loadFresh();
  const other = { id:"old", user_id:"u2", user_name:"Bob", form:2, quiz_date:"2026-03-09", week_key:"2026-03-09", day_index:0, subject_id:"math", subject_name:"Mathematics", status:"draft", questions:qs("SAME"), answers:[], score:0,total:10,percent:0,points:0,seed:"s",created_at:new Date(),submitted_at:null };
  let n=0;
  const env = makeEnv({ attempts:[other], generate: () => {
    n++;
    // attempt 1: overlap 10, attempt 2: overlap 5 (best), attempt 3: overlap 7
    if (n===1) return JSON.stringify({questions:qs("SAME")});
    if (n===2) return JSON.stringify({questions:[...qs("SAME",5), ...qs("DIFF",5)]});
    return JSON.stringify({questions:[...qs("SAME",7), ...qs("DIFFX",3)]});
  }});
  const realNow = Date.now; Date.now = () => Date.parse("2026-03-09T08:00:00+02:00");
  try {
    const res = {status:0,headers:{},body:"",writeHead(s,h){this.status=s;this.headers=h;},end(b){this.body=String(b||"");}};
    await env.quiz.handle({headers:{},socket:{remoteAddress:"1.1.1.1"}, user:{id:"u1",name:"Alice",form:2}}, res, {id:"u1",name:"Alice",form:2}, "http://x/api/community?view=quiz", {action:"startQuiz"}, "POST");
    assert.equal(res.status, 200);
    const j = JSON.parse(res.body);
    const prompts = j.attempt.questions.map(q=>q.prompt);
    const overlap = prompts.filter(p=>/^SAME/.test(p)).length;
    assert.equal(overlap, 5, "should store lowest-overlap valid set");
    assert.equal(env.genCalls.length, 3);
    assert.equal(env.db._store.attempts.filter(a=>a.user_id==="u1").length, 1);
  } finally { Date.now = realNow; }
});

test("quiz: avoid prompt is bounded to most recent 40 questions", async () => {
  loadFresh();
  const many = [];
  for (let u=0; u<10; u++) many.push({ id:"o"+u, user_id:"other"+u, user_name:"O", form:2, quiz_date:"2026-03-09", week_key:"2026-03-09", day_index:0, subject_id:"math", subject_name:"Mathematics", status:"draft", questions:qs("OLD"+u+"_"), answers:[], score:0,total:10,percent:0,points:0,seed:"s",created_at:new Date(),submitted_at:null });
  const env = makeEnv({ attempts: many });
  const realNow = Date.now; Date.now = () => Date.parse("2026-03-09T08:00:00+02:00");
  try {
    const res = {status:0,headers:{},body:"",writeHead(s,h){this.status=s;this.headers=h;},end(b){this.body=String(b||"");}};
    await env.quiz.handle({headers:{},socket:{remoteAddress:"1.1.1.1"}, user:{id:"u1",name:"Alice",form:2}}, res, {id:"u1",name:"Alice",form:2}, "http://x/api/community?view=quiz", {action:"startQuiz"}, "POST");
    assert.equal(res.status, 200);
    const prompt = env.genCalls[0].user;
    const avoidBlock = (prompt.split("Do NOT reuse these question prompts:\n")[1] || "");
    const lines = avoidBlock.split("\n").filter(l=>l.startsWith("- ")).length;
    assert.ok(lines <= 40, "avoid list should be <= 40 but was " + lines);
    assert.ok(lines === 40, "should include up to 40 recent prompts");
  } finally { Date.now = realNow; }
});

test("quiz: when generate() throws, no quiz_attempts row is created and student can retry", async () => {
  loadFresh();
  let n=0;
  const env = makeEnv({ generate: () => { n++; if (n===1) throw new Error("AI down"); return JSON.stringify({questions:qs("OK")}); } });
  const realNow = Date.now; Date.now = () => Date.parse("2026-03-09T08:00:00+02:00");
  try {
    const reqUser = {id:"u1",name:"Alice",form:2};
    const res1 = {status:0,headers:{},body:"",writeHead(s,h){this.status=s;this.headers=h;},end(b){this.body=String(b||"");}};
    await env.quiz.handle({headers:{},socket:{remoteAddress:"1.1.1.1"}, user:reqUser}, res1, reqUser, "http://x/api/community?view=quiz", {action:"startQuiz"}, "POST");
    assert.equal(res1.status, 502);
    assert.equal(env.db._store.attempts.filter(a=>a.user_id==="u1").length, 0, "no row should be created on generate failure");

    const res2 = {status:0,headers:{},body:"",writeHead(s,h){this.status=s;this.headers=h;},end(b){this.body=String(b||"");}};
    await env.quiz.handle({headers:{},socket:{remoteAddress:"1.1.1.1"}, user:reqUser}, res2, reqUser, "http://x/api/community?view=quiz", {action:"startQuiz"}, "POST");
    assert.equal(res2.status, 200);
    assert.equal(env.db._store.attempts.filter(a=>a.user_id==="u1").length, 1);
    assert.equal(env.genCalls.length, 2);
  } finally { Date.now = realNow; }
});

test("quiz: avoid prompt uses newest 40 prompts (not oldest) when >40 exist", async () => {
  loadFresh();
  const many = [];
  // 6 older attempts (60 prompts) then 4 newer attempts (40 prompts) = 100 prompts total
  for (let u=0; u<6; u++) many.push({ id:"old"+u, user_id:"other"+u, user_name:"O", form:2, quiz_date:"2026-03-09", week_key:"2026-03-09", day_index:0, subject_id:"math", subject_name:"Mathematics", status:"draft", questions:qs("OLD"+u+"_"), answers:[], score:0,total:10,percent:0,points:0,seed:"s",created_at:new Date(Date.now()- (100-u)*1000),submitted_at:null });
  for (let u=0; u<4; u++) many.push({ id:"new"+u, user_id:"nother"+u, user_name:"N", form:2, quiz_date:"2026-03-09", week_key:"2026-03-09", day_index:0, subject_id:"math", subject_name:"Mathematics", status:"draft", questions:qs("NEW"+u+"_"), answers:[], score:0,total:10,percent:0,points:0,seed:"s",created_at:new Date(Date.now()- (10-u)*1000),submitted_at:null });
  const env = makeEnv({ attempts: many });
  const realNow = Date.now; Date.now = () => Date.parse("2026-03-09T08:00:00+02:00");
  try {
    const res = {status:0,headers:{},body:"",writeHead(s,h){this.status=s;this.headers=h;},end(b){this.body=String(b||"");}};
    await env.quiz.handle({headers:{},socket:{remoteAddress:"1.1.1.1"}, user:{id:"u1",name:"Alice",form:2}}, res, {id:"u1",name:"Alice",form:2}, "http://x/api/community?view=quiz", {action:"startQuiz"}, "POST");
    assert.equal(res.status, 200);
    const prompt = env.genCalls[0].user;
    const avoidBlock = (prompt.split("Do NOT reuse these question prompts:\n")[1] || "");
    const lines = avoidBlock.split("\n").filter(l=>l.startsWith("- ")).map(l=>l.slice(2));
    assert.equal(lines.length, 40);
    assert.ok(lines.every(p => p.startsWith("new")), "all 40 prompt-avoids should come from newest attempts");
    assert.ok(lines.some(p => p.startsWith("new3_")), "should include newest attempt prompts");
    assert.ok(!lines.some(p => p.startsWith("old0_")), "must not include oldest prompts");
  } finally { Date.now = realNow; }
});

test("quiz: overlap check uses wider recent set than prompt (catches overlap beyond prompt's 40)", async () => {
  loadFresh();
  const many = [];
  // 10 older attempts (100 prompts) that are NOT the newest 4 (so they won't be in prompt's 40)
  // make them all share SAME* prompts so candidate overlaps heavily with them
  for (let u=0; u<10; u++) many.push({ id:"old"+u, user_id:"other"+u, user_name:"O", form:2, quiz_date:"2026-03-09", week_key:"2026-03-09", day_index:0, subject_id:"math", subject_name:"Mathematics", status:"draft", questions:qs("SAME"), answers:[], score:0,total:10,percent:0,points:0,seed:"s",created_at:new Date(Date.now()- (100-u)*1000),submitted_at:null });
  // 4 newest attempts with different prompts (these fill the prompt's 40)
  for (let u=0; u<4; u++) many.push({ id:"new"+u, user_id:"nother"+u, user_name:"N", form:2, quiz_date:"2026-03-09", week_key:"2026-03-09", day_index:0, subject_id:"math", subject_name:"Mathematics", status:"draft", questions:qs("NEW"+u+"_"), answers:[], score:0,total:10,percent:0,points:0,seed:"s",created_at:new Date(Date.now()- (10-u)*1000),submitted_at:null });
  let n=0;
  const env = makeEnv({ attempts: many, generate: () => { n++; if (n===1) return JSON.stringify({questions:qs("SAME")}); return JSON.stringify({questions:qs("FRESH")}); } });
  const realNow = Date.now; Date.now = () => Date.parse("2026-03-09T08:00:00+02:00");
  try {
    const res = {status:0,headers:{},body:"",writeHead(s,h){this.status=s;this.headers=h;},end(b){this.body=String(b||"");}};
    await env.quiz.handle({headers:{},socket:{remoteAddress:"1.1.1.1"}, user:{id:"u1",name:"Alice",form:2}}, res, {id:"u1",name:"Alice",form:2}, "http://x/api/community?view=quiz", {action:"startQuiz"}, "POST");
    assert.equal(res.status, 200);
    // prompt contained only newest 40 (NEW*), but overlap check must still detect SAME* against wider set and regenerate
    assert.equal(env.genCalls.length, 2, "should regenerate because overlap check saw older SAME* prompts beyond prompt's 40");
    const prompt = env.genCalls[0].user;
    const avoidBlock = (prompt.split("Do NOT reuse these question prompts:\n")[1] || "");
    const lines = avoidBlock.split("\n").filter(l=>l.startsWith("- ")).map(l=>l.slice(2));
    assert.ok(lines.every(p=>p.startsWith("new")), "prompt itself should only contain newest 40");
  } finally { Date.now = realNow; }
});
