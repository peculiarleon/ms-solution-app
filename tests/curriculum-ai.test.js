"use strict";
process.env.DATABASE_URL = "";
process.env.DATABASE_URL_POOLED = "";
process.env.POSTGRES_URL = "";
process.env.JWT_SECRET = "test-secret";
process.env.GEMINI_API_KEY = "test-key";

const test = require("node:test");
const assert = require("node:assert/strict");
const cur = require("../curriculum.js");

function loadServer() {
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/server.js") || k.includes("/db.js") || k.includes("/auth.js") || k.includes("/rate-limit.js") || k.includes("/gemini.js")) delete require.cache[k];
  }
  const db = { configured: false, async query(){ return { rows: [], rowCount: 0 }; }, async one(){ return null; } };
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded: true, exports: db };
  const auth = { who: async () => ({ id: "u1" }) };
  require.cache[require.resolve("../auth.js")] = { id: require.resolve("../auth.js"), filename: require.resolve("../auth.js"), loaded: true, exports: auth };
  const calls = [];
  const gem = {
    generate: async () => "", generateText: async () => "",
    generateContent: async (opts) => { calls.push(opts); return { text: "Curriculum answer", model: "m1" }; },
    MODEL: "m", LIGHT: "l", DEEP: "d", IMAGE: "i", IMAGE_FALLBACK: "i2", info: () => ({})
  };
  require.cache[require.resolve("../gemini.js")] = { id: require.resolve("../gemini.js"), filename: require.resolve("../gemini.js"), loaded: true, exports: gem };
  const rl = { async consume(){ return { limited: false }; }, async limitPair(){ return { limited: false }; } };
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded: true, exports: rl };
  const server = require("../server.js");
  return { server, calls };
}

function makeReqRes(url, body) {
  const raw = JSON.stringify(body);
  const req = {
    method: "POST", url,
    headers: { host: "localhost:3000", "content-type": "application/json", cookie: "fs_csrf=t", "x-csrf-token": "t", origin: "http://localhost:3000" },
    socket: { remoteAddress: "127.0.0.1" },
    [Symbol.asyncIterator]: async function* () { yield Buffer.from(raw); }
  };
  const res = {
    status: 0, headers: {}, body: "", headersSent: false,
    writeHead(s, h) { this.status = s; this.headers = Object.assign({}, h || {}); this.headersSent = true; },
    setHeader(k, v) { this.headers[k] = v; },
    end(b) { this.body = String(b || ""); this.headersSent = true; }
  };
  return { req, res };
}

test("/api/ask injects authoritative subtopic context and isolates cache by curriculum id", async () => {
  const ctx = loadServer();
  const q = "Help me understand the selected curriculum item";
  const firstId = "math:1:1.1.1";
  const secondId = "math:1:1.1.2";
  const first = makeReqRes("/api/ask", { question: q, curriculumId: firstId });
  await ctx.server(first.req, first.res);
  assert.equal(first.res.status, 200);
  assert.equal(ctx.calls.length, 1);
  const user1 = ctx.calls[0].user;
  assert.match(user1, /Subject: Mathematics I/);
  assert.match(user1, /Classification of Numbers/);
  assert.match(user1, /Learning activity:/);
  assert.match(user1, /Expected standard:/);
  assert.match(user1, /use this curriculum context/i);
  assert.equal(ctx.calls[0].maxOutputTokens, 8192);

  const second = makeReqRes("/api/ask", { question: q, curriculumId: secondId });
  await ctx.server(second.req, second.res);
  assert.equal(second.res.status, 200);
  assert.equal(ctx.calls.length, 2);
  const secondTitle = cur.contextFor(secondId).title;
  assert.ok(secondTitle);
  assert.match(ctx.calls[1].user, new RegExp(secondTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.notEqual(ctx.calls[1].user, user1);

  const repeat = makeReqRes("/api/ask", { question: q, curriculumId: firstId });
  await ctx.server(repeat.req, repeat.res);
  assert.equal(repeat.res.status, 200);
  assert.equal(JSON.parse(repeat.res.body).cached, true);
  assert.equal(ctx.calls.length, 2);
});

test("/api/explain also uses curriculum context and source ids", async () => {
  const ctx = loadServer();
  const r = makeReqRes("/api/explain", { prompt: "Help me teach this selected item", curriculumId: "chemistry:1.1.1" });
  await ctx.server(r.req, r.res);
  assert.equal(r.res.status, 200);
  assert.equal(ctx.calls.length, 1);
  assert.match(ctx.calls[0].user, /Branches of Chemistry/);
  assert.match(ctx.calls[0].user, /Learning activity:/);
});
