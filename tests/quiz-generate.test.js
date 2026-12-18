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

function makeQuestions(prefix) {
  return Array.from({ length: 10 }, (_, i) => ({ topic: "T"+i, prompt: `${prefix} Q${i+1}`, options: ["A","B","C","D"], answer: i % 4, explanation: "e" }));
}

test("quiz: two different users trigger two generate() calls and get different AI sets; same student reload uses stored set (no new generate); new day triggers new generate()", async () => {
  loadFresh();
  const store = { attempts: [], rate_limits: [] };
  const db = {
    configured: true,
    async query(sql, params=[]) {
      const s = String(sql);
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
  const gem = { async generate(opts){
    genCalls.push({ user: opts.user, system: opts.system });
    const n = genCalls.length;
    return JSON.stringify({ questions: makeQuestions("GEN"+n+" USER"+(opts.user.includes("emphasise")?"":"")) });
  }};
  const auth = { ensureLoaded:async()=>{}, who:async(req)=> req.user, userById:async(id)=>({id,form:2,name:id}), setForm:async()=>{}, award:async()=>0, isTeacher:()=>false, read:async()=>({items:[]}), store:async()=>{} };
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded:true, exports: db };
  require.cache[require.resolve("../gemini.js")] = { id: require.resolve("../gemini.js"), filename: require.resolve("../gemini.js"), loaded:true, exports: gem };
  const rate = require("../rate-limit.js");
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded:true, exports: rate };
  require.cache[require.resolve("../auth.js")] = { id: require.resolve("../auth.js"), filename: require.resolve("../auth.js"), loaded:true, exports: auth };
  delete require.cache[require.resolve("../quiz.js")];
  const quiz = require("../quiz.js");

  const realNow = Date.now;
  async function startAs(user, iso) {
    Date.now = () => Date.parse(iso);
    const res = {status:0,headers:{},body:"",writeHead(s,h){this.status=s;this.headers=h;},end(b){this.body=String(b||"");}};
    const req = {headers:{},socket:{remoteAddress:"1.1.1.1"}, user};
    await quiz.handle(req, res, user, "http://x/api/community?view=quiz", {action:"startQuiz"}, "POST");
    return { status: res.status, body: JSON.parse(res.body) };
  }
  try {
    const u1 = {id:"u1",name:"Alice",email:"a@x.com",form:2,points:0};
    const u2 = {id:"u2",name:"Bob",email:"b@x.com",form:2,points:0};
    const day1 = "2026-03-09T08:00:00+02:00"; // Monday
    const r1 = await startAs(u1, day1);
    const r2 = await startAs(u2, day1);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(genCalls.length, 2, "two different users must trigger two separate generate() calls");
    const p1 = r1.body.attempt.questions.map(q=>q.prompt);
    const p2 = r2.body.attempt.questions.map(q=>q.prompt);
    assert.notDeepEqual(p1, p2, "different students must receive different AI-generated sets");
    // seed used in prompt (personalisation note) but no stored bank
    assert.match(genCalls[0].user, /Personalisation note/);
    assert.match(genCalls[1].user, /Personalisation note/);

    // same student reload same day/subject -> stored set, NO new generate()
    const r1b = await startAs(u1, day1);
    assert.equal(r1b.status, 200);
    assert.equal(genCalls.length, 2, "reload must not trigger a new generate() call");
    assert.deepEqual(r1b.body.attempt.questions.map(q=>q.prompt), p1);

    // new day -> fresh AI-generated set
    const day2 = "2026-03-10T08:00:00+02:00"; // Tuesday (different subject)
    const r1c = await startAs(u1, day2);
    assert.equal(r1c.status, 200);
    assert.equal(genCalls.length, 3, "new day/subject must trigger a new generate() call");
    assert.notDeepEqual(r1c.body.attempt.questions.map(q=>q.prompt), p1);
  } finally { Date.now = realNow; }
});
