"use strict";
process.env.DATABASE_URL = "";
process.env.JWT_SECRET = "test-secret";

const test = require("node:test");
const assert = require("node:assert/strict");

function loadCommunity() {
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/community.js") || k.includes("/db.js") || k.includes("/auth.js") || k.includes("/quiz.js") || k.includes("/rate-limit.js") || k.includes("/mail.js")) delete require.cache[k];
  }
  const store = { prize_audit: [], rate_limits: [], kv: {} };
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
      if (s.includes("SELECT week_key, student_id FROM prize_audit")) {
        const week=params[0]; return { rows: store.prize_audit.filter(r=>r.week_key===week).map(r=>({week_key:r.week_key,student_id:r.student_id})), rowCount:0 };
      }
      if (s.startsWith("INSERT INTO prize_audit")) {
        const row = { id:params[0], kind:'quiz', week_key:params[1], student_id:params[2], student_name:params[3], amount:params[4], currency:params[5], percent:params[6], marked_by:params[7], marked_by_name:params[8], note:params[9], created_at:new Date() };
        if (store.prize_audit.find(r=>r.kind===row.kind && r.week_key===row.week_key && r.student_id===row.student_id)) {
          const e = new Error("duplicate"); e.code='23505'; throw e;
        }
        store.prize_audit.push(row); return {rows:[],rowCount:1};
      }
      return {rows:[],rowCount:0};
    },
    async one(sql, params=[]) { const r = await this.query(sql, params); return r.rows[0] || null; }
  };
  const auth = {
    ensureLoaded: async()=>{},
    who: async()=>({id:"teacher1", name:"Teacher", email:"teacher@example.com", form:0, points:0}),
    isTeacher: (u)=>u && u.email==="teacher@example.com",
    isAdmin: (u)=>u && u.email==="teacher@example.com",
    getUsers: async()=>[
      {id:"teacher1", name:"Teacher", email:"teacher@example.com", form:0, points:0},
      {id:"s1", name:"Student One", email:"s1@example.com", form:2, points:10}
    ],
    read: async(_name, fallback)=>fallback,
    store: async()=>{}
  };
  const quiz = {
    teacherWeek: async()=>({weekKey:'2026-03-09', weekLabel:'Week of 2026-03-09', final:true, qualifiers:[{studentId:'s1',name:'Student One',form:2,percent:90,score:36,total:40}], pass:80, prize:{amount:50,currency:'ZMW',label:'kwacha'}}),
    qualifier: async(studentId, weekKey)=> (studentId==='s1' && weekKey==='2026-03-09') ? {studentId:'s1',name:'Student One',form:2,percent:90,score:36,total:40,weekKey:'2026-03-09'} : null,
    handle: async()=>false
  };
  const rate = require("../rate-limit.js");
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded:true, exports: db };
  require.cache[require.resolve("../auth.js")] = { id: require.resolve("../auth.js"), filename: require.resolve("../auth.js"), loaded:true, exports: auth };
  require.cache[require.resolve("../quiz.js")] = { id: require.resolve("../quiz.js"), filename: require.resolve("../quiz.js"), loaded:true, exports: quiz };
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded:true, exports: rate };
  require.cache[require.resolve("../mail.js")] = { id: require.resolve("../mail.js"), filename: require.resolve("../mail.js"), loaded:true, exports: { status: ()=>({ok:false}), send: async()=>{} } };
  const community = require("../community.js");
  return { community, db, store };
}

function makeRes(){ return {status:0,headers:{},body:"",writeHead(s,h){this.status=s;this.headers=h;},end(b){this.body=String(b||"");}}; }
function req(body){ const raw=JSON.stringify(body); return {method:'POST', url:'/api/community?view=reward', headers:{host:'localhost:3000','content-type':'application/json', cookie:'fs_csrf=abc', 'x-csrf-token':'abc', origin:'http://localhost:3000','x-forwarded-for':'1.1.1.1'}, socket:{remoteAddress:'1.1.1.1'}, async *[Symbol.asyncIterator](){ yield Buffer.from(raw); } }; }

test("prize: second award for same student/week is rejected and audit row recorded once", async () => {
  const { community, store } = loadCommunity();
  const res1 = makeRes();
  await community.handle(req({kind:'quiz', weekKey:'2026-03-09', studentId:'s1', note:'paid'}), res1, 'http://x/api/community?view=reward');
  assert.equal(res1.status, 200);
  assert.equal(store.prize_audit.length, 1);
  assert.equal(store.prize_audit[0].week_key, '2026-03-09');
  assert.equal(store.prize_audit[0].student_id, 's1');
  assert.equal(store.prize_audit[0].marked_by, 'teacher1');

  const res2 = makeRes();
  await community.handle(req({kind:'quiz', weekKey:'2026-03-09', studentId:'s1', note:'paid again'}), res2, 'http://x/api/community?view=reward');
  assert.equal(res2.status, 409);
  const j2 = JSON.parse(res2.body);
  assert.match(j2.error, /already been recorded/i);
  assert.equal(store.prize_audit.length, 1);
});
