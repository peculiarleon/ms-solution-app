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

test("quiz: overlap cap/regeneration limit (max 3) prevents >3 shared prompts when alternatives exist", async () => {
  loadFresh();
  const store = { attempts: [], rate_limits: [] };
  // existing other student's attempt with known prompts
  store.attempts.push({
    id:"old1", user_id:"u2", user_name:"Bob", form:2, quiz_date:"2026-03-09", week_key:"2026-03-09", day_index:0,
    subject_id:"math", subject_name:"Mathematics", status:"draft",
    questions: Array.from({length:10}, (_,i)=>({topic:"T"+i,prompt:`SAME${i}`,options:["a","b","c","d"],answer:0,explanation:"e"})),
    answers:[], score:0,total:10,percent:0,points:0,seed:"s",created_at:new Date(),submitted_at:null
  });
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
  let genCalls = 0;
  const gem = { async generate(){
    genCalls++;
    // first two attempts return overlapping set, third returns different set
    if (genCalls < 3) {
      return JSON.stringify({questions:Array.from({length:10},(_,i)=>({topic:"T"+i,prompt:`SAME${i}`,options:["a","b","c","d"],answer:0,explanation:"e"}))});
    }
    return JSON.stringify({questions:Array.from({length:10},(_,i)=>({topic:"T"+i,prompt:`DIFF${i}`,options:["a","b","c","d"],answer:0,explanation:"e"}))});
  }};
  const auth = { ensureLoaded:async()=>{}, who:async()=>({id:"u1",name:"Alice",email:"a@x.com",form:2,points:0}), userById:async()=>({id:"u1",form:2,name:"Alice"}), setForm:async()=>{}, award:async()=>0, isTeacher:()=>false, read:async()=>({items:[]}), store:async()=>{} };
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded:true, exports: db };
  require.cache[require.resolve("../gemini.js")] = { id: require.resolve("../gemini.js"), filename: require.resolve("../gemini.js"), loaded:true, exports: gem };
  const rate = require("../rate-limit.js");
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded:true, exports: rate };
  require.cache[require.resolve("../auth.js")] = { id: require.resolve("../auth.js"), filename: require.resolve("../auth.js"), loaded:true, exports: auth };
  delete require.cache[require.resolve("../quiz.js")];
  const quiz = require("../quiz.js");
  const realNow = Date.now;
  Date.now = () => Date.parse("2026-03-09T08:00:00+02:00");
  try {
    const res = {status:0,headers:{},body:"",writeHead(s,h){this.status=s;this.headers=h;},end(b){this.body=String(b||"");}};
    await quiz.handle({headers:{},socket:{remoteAddress:"1.1.1.1"}}, res, {id:"u1",name:"Alice",email:"a@x.com",form:2,points:0}, "http://x/api/community?view=quiz", {action:"startQuiz"}, "POST");
    assert.equal(res.status, 200);
    const j = JSON.parse(res.body);
    const prompts = j.attempt.questions.map(q=>q.prompt);
    const overlap = prompts.filter(p=>/^SAME/.test(p)).length;
    assert.ok(overlap <= 3, "overlap should be <=3 but was " + overlap);
    assert.ok(genCalls >= 3, "should have regenerated up to max attempts");
    assert.ok(genCalls <= 3, "should not exceed max generation attempts");
  } finally { Date.now = realNow; }
});
