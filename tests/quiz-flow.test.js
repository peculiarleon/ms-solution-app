"use strict";
process.env.DATABASE_URL = "";
process.env.DATABASE_URL_POOLED = "";
process.env.POSTGRES_URL = "";
process.env.JWT_SECRET = "test-secret";

const test = require("node:test");
const assert = require("node:assert/strict");

function loadFresh() {
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/quiz.js") || k.includes("/db.js") || k.includes("/auth.js") || k.includes("/gemini.js") || k.includes("/rate-limit.js")) delete require.cache[k];
  }
}

function fakeDb() {
  const store = { attempts: [], rate_limits: [] };
  return {
    configured: true,
    async query(sql, params=[]) {
      const s = String(sql);
      if (s.includes("INSERT INTO rate_limits")) {
        const key=params[0], bucket=params[1].toISOString?params[1].toISOString():String(params[1]);
        let row = store.rate_limits.find(r=>r.key===key && r.bucket===bucket);
        if (!row) { row={key,bucket,count:0}; store.rate_limits.push(row); }
        row.count++; return { rows:[{count:row.count}], rowCount:1 };
      }
      if (s.includes("DELETE FROM rate_limits")) return { rows:[], rowCount:0 };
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
        const row = {
          id:params[0], user_id:params[1], user_name:params[2], form:params[3], quiz_date:params[4], week_key:params[5], day_index:params[6], subject_id:params[7], subject_name:params[8],
          status:'draft', questions:JSON.parse(params[9]), answers:[], score:0, total:params[10], percent:0, points:0, seed:params[11], created_at:new Date(), submitted_at:null
        };
        store.attempts.push(row); return { rows:[], rowCount:1 };
      }
      if (s.startsWith("UPDATE quiz_attempts")) {
        const row = store.attempts.find(a=>a.id===params[0] && a.user_id===params[1] && a.status==='draft');
        if (!row) return { rows:[], rowCount:0 };
        row.answers = JSON.parse(params[2]); row.score=params[3]; row.total=params[4]; row.percent=params[5]; row.points=params[6]; row.status='submitted'; row.submitted_at=new Date();
        return { rows:[row], rowCount:1 };
      }
      if (s.startsWith("SELECT * FROM quiz_attempts WHERE id=$1 AND user_id=$2")) {
        const row = store.attempts.find(a=>a.id===params[0] && a.user_id===params[1]);
        return { rows: row?[row]:[], rowCount: row?1:0 };
      }
      if (s.startsWith("SELECT * FROM quiz_attempts WHERE created_at")) {
        return { rows: store.attempts.slice(), rowCount: store.attempts.length };
      }
      return { rows: [], rowCount: 0 };
    },
    async one(sql, params=[]) { const r = await this.query(sql, params); return r.rows[0] || null; },
    async transaction(fn){ return fn({ query: this.query.bind(this) }); },
    _store: store
  };
}

function fakeAuth(me) {
  return {
    ensureLoaded: async()=>{},
    who: async()=>me,
    userById: async(id)=>({id, name:me.name, email:me.email, form:me.form, points:me.points||0}),
    setForm: async(id,form)=>{ me.form=form; },
    award: async(id,amount)=>{ me.points=(me.points||0)+amount; return me.points; },
    isTeacher: ()=>false,
    read: async()=>({items:[]}),
    store: async()=>{}
  };
}

function fakeGemini() {
  let n=0;
  return {
    async generate(){
      n++;
      const qs = [];
      for (let i=1;i<=10;i++){
        qs.push({
          topic: "Topic "+i,
          prompt: `Q${i} variant ${n}: What is ${i}+${n}?`,
          options: [String(i+n), String(i+n+1), String(i+n+2), String(i+n+3)],
          answer: 0,
          explanation: "Because it is correct."
        });
      }
      return JSON.stringify({questions:qs});
    }
  };
}

function makeRes(){ return {status:0,headers:{},body:"",writeHead(s,h){this.status=s;this.headers=h;},end(b){this.body=String(b||"");}}; }

test("quiz: same user reload returns identical set; different students get different sets; no answers before submit; resubmission returns already:true (200) and no double award", async () => {
  loadFresh();
  const db = fakeDb();
  const gem = fakeGemini();
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded:true, exports: db };
  require.cache[require.resolve("../gemini.js")] = { id: require.resolve("../gemini.js"), filename: require.resolve("../gemini.js"), loaded:true, exports: gem };
  const rate = require("../rate-limit.js");
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded:true, exports: rate };
  const authA = fakeAuth({id:"u1", name:"Alice", email:"a@x.com", form:2, points:0});
  const authModPath = require.resolve("../auth.js");
  require.cache[authModPath] = { id: authModPath, filename: authModPath, loaded:true, exports: authA };
  delete require.cache[require.resolve("../quiz.js")];
  let quiz = require("../quiz.js");

  const realNow = Date.now;
  Date.now = () => Date.parse("2026-03-09T08:00:00+02:00"); // Monday
  try {
    const res1 = makeRes();
    await quiz.handle({headers:{},socket:{remoteAddress:"1.1.1.1"}}, res1, {id:"u1",name:"Alice",email:"a@x.com",form:2,points:0}, "http://x/api/community?view=quiz", {action:"startQuiz"}, "POST");
    assert.equal(res1.status, 200);
    const j1 = JSON.parse(res1.body);
    assert.equal(j1.attempt.status, "draft");
    assert.equal(j1.attempt.questions.length, 10);
    for (const q of j1.attempt.questions) {
      assert.equal(Object.prototype.hasOwnProperty.call(q, "answer"), false);
      assert.equal(Object.prototype.hasOwnProperty.call(q, "explanation"), false);
      assert.ok(Array.isArray(q.options));
      assert.equal(q.options.length, 4);
    }

    const res2 = makeRes();
    await quiz.handle({headers:{},socket:{remoteAddress:"1.1.1.1"}}, res2, {id:"u1",name:"Alice",email:"a@x.com",form:2,points:0}, "http://x/api/community?view=quiz", {action:"startQuiz"}, "POST");
    const j2 = JSON.parse(res2.body);
    assert.deepEqual(j2.attempt.questions, j1.attempt.questions);
    assert.equal(j2.attempt.id, j1.attempt.id);

    const authB = fakeAuth({id:"u2", name:"Bob", email:"b@x.com", form:2, points:0});
    require.cache[authModPath].exports = authB;
    delete require.cache[require.resolve("../quiz.js")];
    quiz = require("../quiz.js");
    const res3 = makeRes();
    await quiz.handle({headers:{},socket:{remoteAddress:"2.2.2.2"}}, res3, {id:"u2",name:"Bob",email:"b@x.com",form:2,points:0}, "http://x/api/community?view=quiz", {action:"startQuiz"}, "POST");
    const j3 = JSON.parse(res3.body);
    assert.notDeepEqual(j3.attempt.questions.map(q=>q.prompt), j1.attempt.questions.map(q=>q.prompt));

    const stored = db._store.attempts.find(a=>a.user_id==="u1");
    const answers = stored.questions.map(q=>q.answer);
    require.cache[authModPath].exports = authA;
    delete require.cache[require.resolve("../quiz.js")];
    quiz = require("../quiz.js");
    const res4 = makeRes();
    await quiz.handle({headers:{},socket:{remoteAddress:"1.1.1.1"}}, res4, {id:"u1",name:"Alice",email:"a@x.com",form:2,points:0}, "http://x/api/community?view=quiz", {action:"submitQuiz", quizId: j1.attempt.id, answers}, "POST");
    assert.equal(res4.status, 200);
    const j4 = JSON.parse(res4.body);
    assert.equal(j4.result.score, 10);
    const beforePoints = (await authA.award("u1",0));
    const res5 = makeRes();
    await quiz.handle({headers:{},socket:{remoteAddress:"1.1.1.1"}}, res5, {id:"u1",name:"Alice",email:"a@x.com",form:2,points:0}, "http://x/api/community?view=quiz", {action:"submitQuiz", quizId: j1.attempt.id, answers:[0,0,0,0,0,0,0,0,0,0]}, "POST");
    assert.equal(res5.status, 200);
    const j5 = JSON.parse(res5.body);
    assert.equal(j5.already, true);
    assert.equal(j5.result.score, 10);
    const afterPoints = (await authA.award("u1",0));
    assert.equal(afterPoints, beforePoints);
  } finally {
    Date.now = realNow;
  }
});

test("quiz: two simultaneous generate requests from one user create only one stored set", async () => {
  loadFresh();
  const store = { attempts: [], rate_limits: [] };
  const db = {
    configured: true,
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
        return { rows: store.attempts.filter(a=>a.quiz_date===params[0]&&a.subject_id===params[1]&&Number(a.form)===Number(params[2])).map(a=>({user_id:a.user_id,questions:a.questions})), rowCount:0 };
      }
      if (s.startsWith("INSERT INTO quiz_attempts")) {
        const exists = store.attempts.find(a=>a.user_id===params[1] && a.quiz_date===params[4] && a.subject_id===params[7]);
        if (exists) return { rows:[], rowCount:0 };
        await new Promise(r=>setTimeout(r,10));
        const exists2 = store.attempts.find(a=>a.user_id===params[1] && a.quiz_date===params[4] && a.subject_id===params[7]);
        if (exists2) return { rows:[], rowCount:0 };
        const row = { id:params[0], user_id:params[1], user_name:params[2], form:params[3], quiz_date:params[4], week_key:params[5], day_index:params[6], subject_id:params[7], subject_name:params[8], status:'draft', questions:JSON.parse(params[9]), answers:[], score:0, total:params[10], percent:0, points:0, seed:params[11], created_at:new Date(), submitted_at:null };
        store.attempts.push(row); return { rows:[], rowCount:1 };
      }
      if (s.startsWith("SELECT * FROM quiz_attempts WHERE created_at")) return {rows:store.attempts.slice(), rowCount:store.attempts.length};
      return { rows:[], rowCount:0 };
    },
    async one(sql, params=[]) { const r = await this.query(sql, params); return r.rows[0] || null; },
    async transaction(fn){ return fn({ query: this.query.bind(this) }); },
    _store: store
  };
  let genCount = 0;
  const gem = { async generate(){ genCount++; await new Promise(r=>setTimeout(r,5)); return JSON.stringify({questions:Array.from({length:10},(_,i)=>({topic:"T"+i,prompt:`Q${i} g${genCount}`,options:["a","b","c","d"],answer:0,explanation:"e"}))}); } };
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
    const makeRes=()=>({status:0,headers:{},body:"",writeHead(s,h){this.status=s;this.headers=h;},end(b){this.body=String(b||"");}});
    const r1 = makeRes(); const r2 = makeRes();
    await Promise.all([
      quiz.handle({headers:{},socket:{remoteAddress:"1.1.1.1"}}, r1, {id:"u1",name:"Alice",email:"a@x.com",form:2,points:0}, "http://x/api/community?view=quiz", {action:"startQuiz"}, "POST"),
      quiz.handle({headers:{},socket:{remoteAddress:"1.1.1.1"}}, r2, {id:"u1",name:"Alice",email:"a@x.com",form:2,points:0}, "http://x/api/community?view=quiz", {action:"startQuiz"}, "POST")
    ]);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    const j1 = JSON.parse(r1.body); const j2 = JSON.parse(r2.body);
    const rows = store.attempts.filter(a=>a.user_id==="u1");
    assert.equal(rows.length, 1);
    assert.equal(j1.attempt.id, rows[0].id);
    assert.equal(j2.attempt.id, rows[0].id);
  } finally { Date.now = realNow; }
});
