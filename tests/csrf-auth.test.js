"use strict";
process.env.DATABASE_URL = "";
process.env.JWT_SECRET = "test-secret";

const test = require("node:test");
const assert = require("node:assert/strict");

function loadAuthWithMocks() {
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/auth.js") || k.includes("/db.js") || k.includes("/rate-limit.js") || k.includes("/mail.js")) delete require.cache[k];
  }
  const users = [];
  const resets = [];
  const db = {
    configured: true,
    async query(sql, params=[]) {
      const s=String(sql);
      if (s.includes("INSERT INTO rate_limits")) return {rows:[{count:1}], rowCount:1};
      if (s.includes("DELETE FROM rate_limits")) return {rows:[], rowCount:0};
      if (s.startsWith("SELECT id,name,email,password_hash,points,form,session_version,created_at FROM users WHERE lower(email)")) {
        const row = users.find(u=>u.email.toLowerCase()===String(params[0]).toLowerCase());
        return {rows: row?[row]:[], rowCount: row?1:0};
      }
      if (s.startsWith("SELECT 1 FROM users WHERE lower(email)")) {
        const row = users.find(u=>u.email.toLowerCase()===String(params[0]).toLowerCase());
        return {rows: row?[{x:1}]:[], rowCount: row?1:0};
      }
      if (s.startsWith("INSERT INTO users")) {
        const row = { id:params[0], email:params[1], name:params[2], password_hash:params[3], form:params[4], points:0, session_version:0, created_at:new Date() };
        users.push(row); return {rows:[row], rowCount:1};
      }
      if (s.startsWith("UPDATE users SET password_hash")) {
        const u = users.find(x=>x.id===params[0]); if(u){u.password_hash=params[1];} return {rows:[],rowCount:1};
      }
      if (s.startsWith("SELECT id FROM users WHERE lower(email)")) {
        const row = users.find(u=>u.email.toLowerCase()===String(params[0]).toLowerCase());
        return {rows: row?[{id:row.id}]:[], rowCount: row?1:0};
      }
      if (s.startsWith("SELECT * FROM quiz_attempts")) return {rows:[],rowCount:0};
      return {rows:[], rowCount:0};
    },
    async one(sql, params=[]) { const r = await this.query(sql, params); return r.rows[0] || null; },
    async transaction(fn){ return fn({ query: this.query.bind(this) }); },
    _users: users,
  };
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded:true, exports: db };
  require.cache[require.resolve("../mail.js")] = { id: require.resolve("../mail.js"), filename: require.resolve("../mail.js"), loaded:true, exports: { status: ()=>({ok:false}), send: async()=>{} } };
  // real rate-limit module (will use our mock db)
  const rate = require("../rate-limit.js");
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded:true, exports: rate };
  const auth = require("../auth.js");
  return { auth, db };
}

function makeRes() {
  return {
    statusCode: 0,
    headers: {},
    body: "",
    writeHead(code, headers) { this.statusCode = code; this.headers = Object.assign({}, this.headers, headers || {}); this.headersSent = true; },
    setHeader(k, v) { this.headers[k] = v; },
    end(chunk) { this.body += String(chunk || ""); this.headersSent = true; }
  };
}
function cookieHeaderFromSet(res) {
  const set = res.headers["Set-Cookie"] || [];
  return (Array.isArray(set)?set:[set]).map(v=>String(v).split(";")[0]).join("; ");
}
function mergeCookies(...parts){ return parts.filter(Boolean).join("; "); }
function req(method, url, body, headers={}, ip="127.0.0.1") {
  const raw = body == null ? "" : JSON.stringify(body);
  return { method, url, headers: Object.assign({ host:"localhost:3000", "content-type":"application/json", "x-forwarded-for":ip }, headers), socket:{remoteAddress:ip}, async *[Symbol.asyncIterator](){ if(raw) yield Buffer.from(raw); } };
}

test("CSRF/auth: GET /api/me is not blocked and sets csrf cookie", async () => {
  const { auth } = loadAuthWithMocks();
  const res = makeRes();
  const handled = await auth.handle(req("GET","/api/me",null,{host:"localhost:3000"}), res, "http://x/api/me");
  assert.equal(handled, true);
  assert.equal(res.statusCode, 200);
  const j = JSON.parse(res.body);
  assert.equal(j.user, null);
  assert.match(String(j.csrf||""), /^[a-f0-9]{32,}$/i);
  const set = [].concat(res.headers["Set-Cookie"]||[]).join(";");
  assert.match(set, /fs_csrf=/);
});

test("CSRF/auth: POST without token/origin is rejected with 403; with token works; GET unaffected", async () => {
  const { auth } = loadAuthWithMocks();
  // get csrf
  const meRes = makeRes();
  await auth.handle(req("GET","/api/me",null,{host:"localhost:3000"}), meRes, "http://x/api/me");
  const csrf = JSON.parse(meRes.body).csrf;
  const cookie = cookieHeaderFromSet(meRes);

  // missing token/origin
  const bad = makeRes();
  await auth.handle(req("POST","/api/register",{name:"A User",email:"a@example.com",password:"password123",form:2},{host:"localhost:3000","content-type":"application/json",cookie}), bad, "http://x/api/register");
  assert.equal(bad.statusCode, 403);

  // wrong token
  const bad2 = makeRes();
  await auth.handle(req("POST","/api/register",{name:"A User",email:"a@example.com",password:"password123",form:2},{host:"localhost:3000","content-type":"application/json",cookie,"x-csrf-token":"wrong",origin:"http://localhost:3000"}), bad2, "http://x/api/register");
  assert.equal(bad2.statusCode, 403);

  // correct token + same origin
  const ok = makeRes();
  await auth.handle(req("POST","/api/register",{name:"A User",email:"a@example.com",password:"password123",form:2},{host:"localhost:3000","content-type":"application/json",cookie,"x-csrf-token":csrf,origin:"http://localhost:3000"}), ok, "http://x/api/register");
  assert.equal(ok.statusCode, 200);
  const j = JSON.parse(ok.body);
  assert.equal(j.user.email, "a@example.com");
  assert.match(String(j.csrf||""), /^[a-f0-9]{32,}$/i);
});

test("password reset responses are generic (no account enumeration)", async () => {
  const { auth } = loadAuthWithMocks();
  const meRes = makeRes();
  await auth.handle(req("GET","/api/me",null,{host:"localhost:3000"}), meRes, "http://x/api/me");
  const csrf = JSON.parse(meRes.body).csrf;
  const cookie = cookieHeaderFromSet(meRes);

  const r1 = makeRes();
  await auth.handle(req("POST","/api/forgot",{email:"missing@example.com"},{host:"localhost:3000","content-type":"application/json",cookie,"x-csrf-token":csrf,origin:"http://localhost:3000"}), r1, "http://x/api/forgot");
  const r2 = makeRes();
  await auth.handle(req("POST","/api/forgot",{email:"also-missing@example.com"},{host:"localhost:3000","content-type":"application/json",cookie,"x-csrf-token":csrf,origin:"http://localhost:3000"}), r2, "http://x/api/forgot");
  assert.equal(r1.statusCode, 200);
  assert.equal(r2.statusCode, 200);
  assert.equal(JSON.parse(r1.body).ok, true);
  assert.equal(JSON.parse(r1.body).message, JSON.parse(r2.body).message);
  assert.match(JSON.parse(r1.body).message, /If an account matches/i);
});
