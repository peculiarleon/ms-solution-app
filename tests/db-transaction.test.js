"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("db.transaction provides tx.one helper (regression for teacher tx.one usage)", async () => {
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/db.js")) delete require.cache[k];
  }
  process.env.DATABASE_URL = "postgres://example.test/db";
  delete process.env.DATABASE_URL_POOLED;
  delete process.env.POSTGRES_URL;
  process.env.PG_SCHEMA = "";
  const db = require("../db.js");

  const calls = [];
  const fakeClient = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (String(sql).includes("SELECT 1 AS one")) return { rows: [{ one: 1 }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
    release() { calls.released = true; }
  };
  // stub pool.connect/ready path by calling transaction internals through pool
  const origConnect = db.pool.connect;
  const origQuery = db.pool.query;
  db.pool.connect = async () => fakeClient;
  db.pool.query = async () => ({ rows: [], rowCount: 0 }); // for ready()/schema not used
  // bypass ready() by making configured path readyPromise already resolved
  // easiest: call transaction but it will await ready(); ready() will try initialize() which queries pool.
  // Our pool.query stub returns empty ok.
  try {
    const out = await db.transaction(async (tx) => {
      assert.equal(typeof tx.one, "function");
      const row = await tx.one("SELECT 1 AS one", []);
      return row;
    });
    assert.deepEqual(out, { one: 1 });
    assert.ok(calls.some(c => c.sql === "BEGIN"));
    assert.ok(calls.some(c => c.sql === "COMMIT"));
    assert.equal(calls.released, true);
  } finally {
    db.pool.connect = origConnect;
    db.pool.query = origQuery;
    // reset ready promise by reloading not necessary; module stays cached but test isolated
  }
});
