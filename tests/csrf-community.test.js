"use strict";
process.env.DATABASE_URL = "";
process.env.JWT_SECRET = "test-secret";
const test = require("node:test");
const assert = require("node:assert/strict");

function load() {
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/community.js") || k.includes("/db.js") || k.includes("/auth.js") || k.includes("/quiz.js") || k.includes("/rate-limit.js") || k.includes("/mail.js")) delete require.cache[k];
  }
  const db = { configured:true, async query(){ return {rows:[],rowCount:0}; }, async one(){ return null; } };
  const auth = { ensureLoaded:async()=>{}, who:async()=>({id:'u1',name:'A',email:'a@x.com',form:2,points:0}), isTeacher:()=>false, getUsers:async()=>[], read:async()=>({items:[]}), store:async()=>{} };
  require.cache[require.resolve("../db.js")] = {id:require.resolve("../db.js"),filename:require.resolve("../db.js"),loaded:true,exports:db};
  require.cache[require.resolve("../auth.js")] = {id:require.resolve("../auth.js"),filename:require.resolve("../auth.js"),loaded:true,exports:auth};
  require.cache[require.resolve("../quiz.js")] = {id:require.resolve("../quiz.js"),filename:require.resolve("../quiz.js"),loaded:true,exports:{handle:async()=>false}};
  require.cache[require.resolve("../mail.js")] = {id:require.resolve("../mail.js"),filename:require.resolve("../mail.js"),loaded:true,exports:{status:()=>({ok:false}),send:async()=>{}}};
  return require("../community.js");
}
function makeRes(){ return {status:0,headers:{},body:"",writeHead(s,h){this.status=s;this.headers=h;},end(b){this.body=String(b||"");}}; }

test("community POST rejects missing/wrong CSRF with 403", async () => {
  const community = load();
  const bad = makeRes();
  await community.handle({method:'POST',url:'/api/community',headers:{host:'localhost:3000','content-type':'application/json',cookie:'fs_csrf=abc','x-forwarded-for':'1.1.1.1'},socket:{remoteAddress:'1.1.1.1'},async *[Symbol.asyncIterator](){ yield Buffer.from('{}'); }}, bad, 'http://x/api/community');
  assert.equal(bad.status, 403);

  const bad2 = makeRes();
  await community.handle({method:'POST',url:'/api/community',headers:{host:'localhost:3000','content-type':'application/json',cookie:'fs_csrf=abc','x-csrf-token':'wrong',origin:'http://localhost:3000','x-forwarded-for':'1.1.1.1'},socket:{remoteAddress:'1.1.1.1'},async *[Symbol.asyncIterator](){ yield Buffer.from('{}'); }}, bad2, 'http://x/api/community');
  assert.equal(bad2.status, 403);
});

test("community GET is not blocked by CSRF", async () => {
  const community = load();
  const res = makeRes();
  await community.handle({method:'GET',url:'/api/community',headers:{host:'localhost:3000','x-forwarded-for':'1.1.1.1'},socket:{remoteAddress:'1.1.1.1'}}, res, 'http://x/api/community');
  assert.equal(res.status, 200);
});
