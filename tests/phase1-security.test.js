"use strict";
process.env.DATABASE_URL = "";
process.env.DATABASE_URL_POOLED = "";
process.env.POSTGRES_URL = "";
process.env.JWT_SECRET = "test-secret";

const test = require("node:test");
const assert = require("node:assert/strict");

function loadRateLimitWithMock(dbMock) {
  for (const k of Object.keys(require.cache)) {
    if (k.endsWith("/rate-limit.js") || k.endsWith("/db.js")) delete require.cache[k];
  }
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded: true, exports: dbMock };
  return require("../rate-limit.js");
}

function makeFakeDb() {
  const store = new Map();
  return {
    configured: true,
    store,
    async query(sql, params=[]) {
      const s = String(sql);
      if (s.includes("INSERT INTO rate_limits")) {
        const key = params[0];
        const bucket = params[1] instanceof Date ? params[1].toISOString() : String(params[1]);
        const k = key + "|" + bucket;
        const row = store.get(k) || { key, bucket, count: 0 };
        row.count += 1;
        store.set(k, row);
        return { rows: [{ count: row.count }], rowCount: 1 };
      }
      if (s.includes("DELETE FROM rate_limits")) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    },
    async one(sql, params=[]) { const r = await this.query(sql, params); return r.rows[0] || null; }
  };
}

test("rate limiter blocks Nth+1 request in a window (in-memory mock, no production DB)", async () => {
  const db = makeFakeDb();
  const rate = loadRateLimitWithMock(db);
  const key = "test:nth:" + Date.now();
  for (let i = 0; i < 3; i++) {
    const r = await rate.hit(key, 60_000, 3);
    assert.equal(r.limited, false);
  }
  const fourth = await rate.hit(key, 60_000, 3);
  assert.equal(fourth.limited, true);
  assert.equal(fourth.count, 4);
});

test("rate limiter resets after window (bucket changes)", async () => {
  const db = makeFakeDb();
  const rate = loadRateLimitWithMock(db);
  const realNow = Date.now;
  const base = Date.parse("2026-03-09T10:00:00Z");
  Date.now = () => base;
  try {
    for (let i = 0; i < 2; i++) await rate.hit("reset:key", 1000, 2);
    const blocked = await rate.hit("reset:key", 1000, 2);
    assert.equal(blocked.limited, true);
    Date.now = () => base + 1001; // next window bucket
    const after = await rate.hit("reset:key", 1000, 2);
    assert.equal(after.limited, false);
    assert.equal(after.count, 1);
  } finally { Date.now = realNow; }
});

test("rate limiter atomic upsert has no lost updates under 20 parallel hits", async () => {
  const db = makeFakeDb();
  const rate = loadRateLimitWithMock(db);
  const key = "parallel:key";
  const results = await Promise.all(Array.from({ length: 20 }, () => rate.hit(key, 60_000, 100)));
  const counts = results.map(r => r.count).sort((a,b)=>a-b);
  assert.deepEqual(counts, Array.from({length:20}, (_,i)=>i+1));
  const row = db.store.get(key + "|" + new Date(Math.floor(Date.now()/60000)*60000).toISOString());
  assert.ok(row);
  assert.equal(row.count, 20);
});

test("per-user and per-IP limits are independent", async () => {
  const db = makeFakeDb();
  const rate = loadRateLimitWithMock(db);
  const req = { headers: { "x-forwarded-for": "9.9.9.9" }, socket: { remoteAddress: "1.1.1.1" } };
  // exhaust user limit
  for (let i=0;i<2;i++) await rate.limitUser("userA", "act", 2, 60000);
  const userBlocked = await rate.limitPair(req, "userA", "act", 2, 60000, 100, 60000);
  assert.equal(userBlocked.limited, true);
  assert.equal(userBlocked.source, "user");
  // different user same IP should not be user-blocked
  const other = await rate.limitPair(req, "userB", "act", 2, 60000, 100, 60000);
  assert.equal(other.limited, false);
  // IP backstop blocks when user has no id / IP exhausted (limitPair uses name+":ip")
  for (let i=0;i<100;i++) await rate.limitIp({ headers:{ "x-forwarded-for":"7.7.7.7" }, socket:{} }, "iponly:ip", 100, 60000);
  const ipBlocked = await rate.limitPair({ headers:{ "x-forwarded-for":"7.7.7.7" }, socket:{} }, null, "iponly", 2, 60000, 100, 60000);
  assert.equal(ipBlocked.limited, true);
  assert.equal(ipBlocked.source, "ip");
});

test("clientIp prefers x-forwarded-for first entry, then x-real-ip, then remoteAddress", async () => {
  const db = makeFakeDb();
  const rate = loadRateLimitWithMock(db);
  assert.equal(rate.clientIp({ headers:{ "x-forwarded-for":"1.2.3.4, 5.6.7.8", "x-real-ip":"9.9.9.9" }, socket:{remoteAddress:"8.8.8.8"} }), "1.2.3.4");
  assert.equal(rate.clientIp({ headers:{ "x-real-ip":"9.9.9.9" }, socket:{remoteAddress:"8.8.8.8"} }), "9.9.9.9");
  assert.equal(rate.clientIp({ headers:{}, socket:{remoteAddress:"8.8.8.8"} }), "8.8.8.8");
});
