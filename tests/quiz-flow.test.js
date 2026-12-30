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
        const rows = store.attempts.filter(a=>a.user_id===params[0] && a.quiz_date===params[1] && a.subject_id===params[2]);
        rows.sort((a,b)=>{
          if ((a.status==='draft') !== (b.status==='draft')) return a.status==='draft' ? -1 : 1;
          return (new Date(b.created_at) - new Date(a.created_at)) || (b._seq||0)-(a._seq||0);
        });
        const row = rows[0];
        return { rows: row?[row]:[], rowCount: row?1:0 };
      }
      if (s.includes("SELECT points FROM quiz_attempts")) {
        const rows = store.attempts.filter(a=>a.user_id===params[0] && a.quiz_date===params[1] && a.subject_id===params[2] && a.status==='submitted' && a.id!==params[3])
          .sort((a,b)=>(new Date(b.created_at)-new Date(a.created_at)) || (b._seq||0)-(a._seq||0));
        return { rows: rows.slice(0,1).map(a=>({points:a.points})), rowCount: rows.length ? 1 : 0 };
      }
      if (s.startsWith("SELECT user_id, questions FROM quiz_attempts WHERE quiz_date=$1::date AND subject_id=$2 AND form=$3")) {
        const rows = store.attempts.filter(a=>a.quiz_date===params[0] && a.subject_id===params[1] && Number(a.form)===Number(params[2]))
          .map(a=>({user_id:a.user_id, questions:a.questions}));
        return { rows, rowCount: rows.length };
      }
      if (s.startsWith("INSERT INTO quiz_attempts")) {
        const exists = store.attempts.find(a=>a.user_id===params[1] && a.quiz_date===params[4] && a.subject_id===params[7] && a.status==='draft');
        if (exists) return { rows:[], rowCount:0 };
        const row = {
          id:params[0], user_id:params[1], user_name:params[2], form:params[3], quiz_date:params[4], week_key:params[5], day_index:params[6], subject_id:params[7], subject_name:params[8],
          status:'draft', questions:JSON.parse(params[9]), answers:[], score:0, total:params[10], percent:0, points:0, seed:params[11], created_at:new Date(Date.now()), submitted_at:null, _seq: store.attempts.length
        };
        store.attempts.push(row); return { rows:[], rowCount:1 };
      }
      if (s.startsWith("UPDATE quiz_attempts")) {
        if (s.includes("SET form=")) {
          const row = store.attempts.find(a=>a.id===params[0] && a.user_id===params[1] && a.status==='submitted');
          if (!row) return { rows:[], rowCount:0 };
          row.form=params[2]; row.status='draft'; row.questions=JSON.parse(params[3]); row.answers=[]; row.score=0; row.total=params[4]; row.percent=0; row.points=0; row.seed=params[5]; row.created_at=new Date(Date.now()); row.submitted_at=null;
          return { rows:[row], rowCount:1 };
        }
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
        const rows = store.attempts.slice().sort((a,b)=>(new Date(b.created_at)-new Date(a.created_at)) || (b._seq||0)-(a._seq||0));
        return { rows, rowCount: rows.length };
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
        const row = { id:params[0], user_id:params[1], user_name:params[2], form:params[3], quiz_date:params[4], week_key:params[5], day_index:params[6], subject_id:params[7], subject_name:params[8], status:'draft', questions:JSON.parse(params[9]), answers:[], score:0, total:params[10], percent:0, points:0, seed:params[11], created_at:new Date(Date.now()), submitted_at:null };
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

test("quiz: ICT and Mathematics II are timed for 6 minutes, prompt harder reasoning, and enforce the deadline server-side", async () => {
  loadFresh();
  const db = fakeDb();
  const prompts = [];
  let n = 0;
  const gem = {
    async generate(opts) {
      prompts.push(String(opts && opts.user || ""));
      n++;
      const qs = [];
      for (let i = 1; i <= 10; i++) qs.push({
        topic: "Topic " + i,
        prompt: "Hard Q" + i + " variant " + n,
        options: ["A" + n, "B" + n, "C" + n, "D" + n],
        answer: i % 4,
        explanation: "Because it is correct."
      });
      return JSON.stringify({ questions: qs });
    }
  };
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded: true, exports: db };
  require.cache[require.resolve("../gemini.js")] = { id: require.resolve("../gemini.js"), filename: require.resolve("../gemini.js"), loaded: true, exports: gem };
  const rate = require("../rate-limit.js");
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded: true, exports: rate };
  const me = { id: "u9", name: "Zoe", email: "z@x.com", form: 3, points: 0 };
  const auth = fakeAuth(me);
  const authModPath = require.resolve("../auth.js");
  require.cache[authModPath] = { id: authModPath, filename: authModPath, loaded: true, exports: auth };
  delete require.cache[require.resolve("../quiz.js")];
  const quiz = require("../quiz.js");

  const sched = quiz.schedule("2026-12-28");
  assert.deepEqual(sched.map(d => d.subject.id), ["re", "eng", "ict", "math2"]);
  assert.deepEqual(sched.map(d => d.durationMinutes), [0, 0, 6, 6]);

  const realNow = Date.now;
  let now = Date.parse("2026-12-30T08:00:00+02:00"); // Wednesday: ICT
  Date.now = () => now;
  try {
    const cfgRes = makeRes();
    await quiz.handle({ headers: {}, socket: { remoteAddress: "9.9.9.9" } }, cfgRes, me, "http://x/api/community?view=quiz", {}, "GET");
    assert.equal(cfgRes.status, 200);
    const cfg = JSON.parse(cfgRes.body);
    assert.equal(cfg.config.durationMinutes, 6);
    assert.equal(cfg.today.subject.id, "ict");
    assert.equal(cfg.today.durationMinutes, 6);

    const startRes = makeRes();
    await quiz.handle({ headers: {}, socket: { remoteAddress: "9.9.9.9" } }, startRes, me, "http://x/api/community?view=quiz", { action: "startQuiz" }, "POST");
    assert.equal(startRes.status, 200);
    const started = JSON.parse(startRes.body);
    assert.equal(started.attempt.durationMinutes, 6);
    assert.equal(started.attempt.durationSeconds, 360);
    assert.equal(started.attempt.remainingSeconds, 360);
    assert.match(prompts[0], /genuinely challenging/);
    assert.match(prompts[0], /two or three thinking steps/);
    assert.match(prompts[0], /Website design/);
    assert.match(prompts[0], /Website Design Using Templates/);
    assert.match(prompts[0], /subtopic under 3\.1 Website design/);
    assert.match(prompts[0], /For ICT/);
    assert.match(prompts[0], /Cover the newer topics and subtopics/);

    const early = makeRes();
    await quiz.handle({ headers: {}, socket: { remoteAddress: "9.9.9.9" } }, early, me, "http://x/api/community?view=quiz", { action: "submitQuiz", quizId: started.attempt.id, answers: [0, 1, 2] }, "POST");
    assert.equal(early.status, 400);

    now += 6 * 60000 + 5000;
    const row = db._store.attempts.find(a => a.id === started.attempt.id);
    const late = makeRes();
    await quiz.handle({ headers: {}, socket: { remoteAddress: "9.9.9.9" } }, late, me, "http://x/api/community?view=quiz", { action: "submitQuiz", quizId: started.attempt.id, answers: [row.questions[0].answer] }, "POST");
    assert.equal(late.status, 200);
    const done = JSON.parse(late.body);
    assert.equal(done.timedOut, true);
    assert.equal(done.result.score, 1);
    assert.equal(done.result.review[0].chosen, row.questions[0].answer);
    assert.equal(done.result.review[1].chosen, -1);
    assert.equal(done.result.review[1].correct, false);
    assert.equal(done.result.canRetake, true);

    const retakeRes = makeRes();
    await quiz.handle({ headers: {}, socket: { remoteAddress: "9.9.9.9" } }, retakeRes, me, "http://x/api/community?view=quiz", { action: "startQuiz" }, "POST");
    assert.equal(retakeRes.status, 200);
    const retaken = JSON.parse(retakeRes.body);
    assert.equal(retaken.attempt.status, "draft");
    assert.notEqual(retaken.attempt.id, started.attempt.id);
    assert.equal(retaken.attempt.subject.id, "ict");
    assert.equal(retaken.attempt.durationSeconds, 360);
    assert.equal(retaken.attempt.remainingSeconds, 360);
    const originalRow = db._store.attempts.find(a => a.id === started.attempt.id);
    assert.equal(originalRow.status, "submitted");
    assert.equal(originalRow.score, 1);
    assert.equal(originalRow.points, 1);
    const retakeRow = db._store.attempts.find(a => a.id === retaken.attempt.id);
    assert.match(retakeRow.seed, /:retake-1$/);
    assert.notDeepEqual(retaken.attempt.questions.map(q => q.prompt), started.attempt.questions.map(q => q.prompt));
    assert.equal(me.points, 1);

    const retakeDoneRes = makeRes();
    await quiz.handle({ headers: {}, socket: { remoteAddress: "9.9.9.9" } }, retakeDoneRes, me, "http://x/api/community?view=quiz", { action: "submitQuiz", quizId: retaken.attempt.id, answers: retakeRow.questions.map(q => q.answer) }, "POST");
    assert.equal(retakeDoneRes.status, 200);
    const retakeDone = JSON.parse(retakeDoneRes.body);
    assert.equal(retakeDone.result.score, 10);
    assert.equal(retakeDone.result.canRetake, true);
    assert.equal(me.points, 10);
    assert.equal(db._store.attempts.find(a => a.id === started.attempt.id).points, 1);

    const secondRetakeRes = makeRes();
    await quiz.handle({ headers: {}, socket: { remoteAddress: "9.9.9.9" } }, secondRetakeRes, me, "http://x/api/community?view=quiz", { action: "startQuiz" }, "POST");
    assert.equal(secondRetakeRes.status, 200);
    const secondRetaken = JSON.parse(secondRetakeRes.body);
    assert.notEqual(secondRetaken.attempt.id, retaken.attempt.id);
    const secondRetakeRow = db._store.attempts.find(a => a.id === secondRetaken.attempt.id);
    assert.match(secondRetakeRow.seed, /:retake-2$/);
    const secondRetakeDoneRes = makeRes();
    await quiz.handle({ headers: {}, socket: { remoteAddress: "9.9.9.9" } }, secondRetakeDoneRes, me, "http://x/api/community?view=quiz", { action: "submitQuiz", quizId: secondRetaken.attempt.id, answers: secondRetakeRow.questions.map(q => q.answer) }, "POST");
    assert.equal(secondRetakeDoneRes.status, 200);
    const secondRetakeDone = JSON.parse(secondRetakeDoneRes.body);
    assert.equal(secondRetakeDone.result.score, 10);
    assert.equal(secondRetakeDone.result.canRetake, undefined);
    assert.equal(secondRetakeDone.week.days.find(d => d.subject.id === "ict").score, 10);
    assert.equal(secondRetakeDone.weekLeaders.find(x => x.id === "u9").score, 10);

    const noMoreRes = makeRes();
    await quiz.handle({ headers: {}, socket: { remoteAddress: "9.9.9.9" } }, noMoreRes, me, "http://x/api/community?view=quiz", { action: "startQuiz" }, "POST");
    const noMore = JSON.parse(noMoreRes.body);
    assert.equal(noMore.already, true);
    assert.equal(noMore.result.score, 10);
    assert.equal(db._store.attempts.filter(a => a.user_id === "u9").length, 3);

    now = Date.parse("2026-12-31T08:00:00+02:00"); // Thursday: Mathematics II
    const mathRes = makeRes();
    await quiz.handle({ headers: {}, socket: { remoteAddress: "9.9.9.9" } }, mathRes, me, "http://x/api/community?view=quiz", { action: "startQuiz" }, "POST");
    assert.equal(mathRes.status, 200);
    const math = JSON.parse(mathRes.body);
    assert.equal(math.attempt.subject.id, "math2");
    assert.equal(math.attempt.durationSeconds, 360);
    assert.match(prompts[prompts.length - 1], /genuinely challenging/);
  } finally {
    Date.now = realNow;
  }
});

test("quiz: Mathematics uses typed final-answer questions with flexible grading and keeps difficulty instructions", async () => {
  loadFresh();
  const db = fakeDb();
  const seen = [];
  const answers = ["12 cm", "0.5", "1,000", "x = 7", "3/4", "45%", "2.5", "4", "9", "10"];
  const gem = {
    async generate(opts) {
      seen.push(opts);
      const qs = answers.map((a, i) => ({
        topic: "Math topic " + (i + 1),
        prompt: "Work out question " + (i + 1) + " and give the final answer.",
        answer: a,
        acceptedAnswers: i === 0 ? ["12 cm", "12cm", "12"] : i === 1 ? ["0.5", "1/2"] : i === 2 ? ["1000", "1,000"] : i === 4 ? ["3/4", "0.75"] : [a],
        explanation: "Key step for question " + (i + 1) + "."
      }));
      return JSON.stringify({ questions: qs });
    }
  };
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded: true, exports: db };
  require.cache[require.resolve("../gemini.js")] = { id: require.resolve("../gemini.js"), filename: require.resolve("../gemini.js"), loaded: true, exports: gem };
  const rate = require("../rate-limit.js");
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded: true, exports: rate };
  const me = { id: "u10", name: "Mia", email: "m@x.com", form: 2, points: 0 };
  const auth = fakeAuth(me);
  const authModPath = require.resolve("../auth.js");
  require.cache[authModPath] = { id: authModPath, filename: authModPath, loaded: true, exports: auth };
  delete require.cache[require.resolve("../quiz.js")];
  const quiz = require("../quiz.js");

  const realNow = Date.now;
  Date.now = () => Date.parse("2026-03-09T08:00:00+02:00"); // Monday: Mathematics
  try {
    const res = makeRes();
    await quiz.handle({ headers: {}, socket: { remoteAddress: "9.9.9.9" } }, res, me, "http://x/api/community?view=quiz", { action: "startQuiz" }, "POST");
    assert.equal(res.status, 200);
    const started = JSON.parse(res.body);
    assert.equal(started.attempt.subject.id, "math");
    assert.equal(started.attempt.questions.length, 10);
    for (const q of started.attempt.questions) {
      assert.equal(q.type, "short");
      assert.equal(Object.prototype.hasOwnProperty.call(q, "options"), false);
      assert.equal(Object.prototype.hasOwnProperty.call(q, "answer"), false);
      assert.equal(Object.prototype.hasOwnProperty.call(q, "accepted"), false);
    }
    assert.match(seen[0].system, /short-answer mathematics/);
    assert.match(seen[0].user, /short-answer questions/);
    assert.match(seen[0].user, /same logical difficulty/);
    assert.match(seen[0].user, /acceptedAnswers/);
    assert.match(seen[0].user, /Never give options/);

    const submitted = ["12cm", "1/2", "1000", "x=7", "0.75", "45%", "2.50", "4", "9", "10"];
    const doneRes = makeRes();
    await quiz.handle({ headers: {}, socket: { remoteAddress: "9.9.9.9" } }, doneRes, me, "http://x/api/community?view=quiz", { action: "submitQuiz", quizId: started.attempt.id, answers: submitted }, "POST");
    assert.equal(doneRes.status, 200);
    const done = JSON.parse(doneRes.body);
    assert.equal(done.result.score, 10);
    assert.equal(done.result.percent, 100);
    assert.equal(done.result.review[0].type, "short");
    assert.equal(done.result.review[0].answer, "12 cm");
    assert.equal(done.result.review[0].chosen, "12cm");
    assert.equal(done.result.review[0].correct, true);
    assert.equal(Object.prototype.hasOwnProperty.call(done.result.review[0], "options"), false);
    assert.equal(done.result.review[1].correct, true);
    assert.equal(done.result.review[4].correct, true);

    const row = db._store.attempts.find(a => a.id === started.attempt.id);
    assert.deepEqual(row.answers, submitted);

    // A typed math quiz must reject unanswered short questions.
    const start2 = makeRes();
    const me2 = { id: "u11", name: "Noah", email: "n@x.com", form: 2, points: 0 };
    require.cache[authModPath].exports = fakeAuth(me2);
    delete require.cache[require.resolve("../quiz.js")];
    const quiz2 = require("../quiz.js");
    await quiz2.handle({ headers: {}, socket: { remoteAddress: "8.8.8.8" } }, start2, me2, "http://x/api/community?view=quiz", { action: "startQuiz" }, "POST");
    const started2 = JSON.parse(start2.body);
    const bad = makeRes();
    await quiz2.handle({ headers: {}, socket: { remoteAddress: "8.8.8.8" } }, bad, me2, "http://x/api/community?view=quiz", { action: "submitQuiz", quizId: started2.attempt.id, answers: submitted.map((a, i) => i === 3 ? "  " : a) }, "POST");
    assert.equal(bad.status, 400);

    const wrong = makeRes();
    const wrongAns = submitted.slice(); wrongAns[0] = "13 cm";
    await quiz2.handle({ headers: {}, socket: { remoteAddress: "8.8.8.8" } }, wrong, me2, "http://x/api/community?view=quiz", { action: "submitQuiz", quizId: started2.attempt.id, answers: wrongAns }, "POST");
    assert.equal(wrong.status, 200);
    const wrongDone = JSON.parse(wrong.body);
    assert.equal(wrongDone.result.score, 9);
    assert.equal(wrongDone.result.review[0].correct, false);
    assert.equal(wrongDone.result.review[0].chosen, "13 cm");
  } finally {
    Date.now = realNow;
  }
});
