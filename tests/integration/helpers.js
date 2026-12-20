"use strict";
const crypto = require("node:crypto");
const { Pool } = require("pg");

const TEST_DB_URL = String(process.env.TEST_DATABASE_URL || "").trim();
const hasDb = !!TEST_DB_URL;
const skipReason = hasDb ? false : "TEST_DATABASE_URL not set";

function safeDbInfo(urlStr) {
  const u = new URL(urlStr);
  const dbName = (u.pathname || "").replace(/^\//, "") || "(none)";
  return { host: u.hostname || "(unknown)", port: u.port || "(default)", dbName };
}

function assertSafeTestDb(urlStr) {
  const info = safeDbInfo(urlStr);
  if (!/test/i.test(info.dbName)) {
    throw new Error(
      'Refusing to run integration tests: database name must contain "test". ' +
      "Connected target (name only): " + info.dbName
    );
  }
  return info;
}

function freshRequire(relPath) {
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/db.js") || k.includes("/rate-limit.js") || k.includes("/quiz.js") ||
        k.includes("/auth.js") || k.includes("/roles-core.js") || k.includes("/roles.js") ||
        k.includes("/teacher.js") || k.includes("/past-papers.js") || k.includes("/community.js") ||
        k.includes("/server.js") || k.includes("/gemini.js") || k.includes("/mail.js")) {
      delete require.cache[k];
    }
  }
  return require(relPath);
}

async function setup(t, prefix) {
  if (!hasDb) return null;
  const info = assertSafeTestDb(TEST_DB_URL);
  const schema = (prefix || "it") + "_" + crypto.randomBytes(4).toString("hex");
  console.log("[integration] postgres target: host=" + info.host + " port=" + info.port + " db=" + info.dbName + " schema=" + schema);
  const adminPool = new Pool({ connectionString: TEST_DB_URL, max: 1, allowExitOnIdle: true });
  await adminPool.query(`CREATE SCHEMA ${schema}`);

  process.env.DATABASE_URL = TEST_DB_URL;
  process.env.PG_SCHEMA = schema;
  delete process.env.DATABASE_URL_POOLED;
  delete process.env.POSTGRES_URL;
  process.env.JWT_SECRET = "integration-test-secret";
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_KEY;

  const db = freshRequire("../../db.js");
  const teardown = async () => {
    try { await db.pool.end(); } catch {}
    try { await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); } catch (e) {
      console.error("[integration] schema cleanup failed:", e && e.message);
    }
    await adminPool.end();
    delete process.env.PG_SCHEMA;
    delete process.env.DATABASE_URL;
  };
  t.after(teardown);
  return { db, schema, adminPool, info };
}

module.exports = { TEST_DB_URL, hasDb, skipReason, assertSafeTestDb, safeDbInfo, freshRequire, setup };
