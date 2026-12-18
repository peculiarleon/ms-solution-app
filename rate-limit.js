"use strict";
const db = require("./db.js");
const { clientIp } = require("./lib_http.js");

function now() { return Date.now(); }

async function hitPg(key, windowMs, max) {
  const bucket = new Date(Math.floor(now() / windowMs) * windowMs);
  // atomic upsert: count within bucket window
  const row = await db.one(
    `INSERT INTO rate_limits (key, bucket, count, updated_at)
     VALUES ($1, $2, 1, now())
     ON CONFLICT (key, bucket) DO UPDATE SET count = rate_limits.count + 1, updated_at = now()
     RETURNING count`,
    [String(key).slice(0, 200), bucket]
  );
  const count = Number(row && row.count) || 0;
  // best-effort cleanup of old buckets (cheap, bounded)
  if (Math.random() < 0.02) {
    db.query("DELETE FROM rate_limits WHERE updated_at < now() - interval '2 days'").catch(() => {});
  }
  return { limited: count > max, count, max, windowMs };
}

const mem = new Map();
function hitMem(key, windowMs, max) {
  const n = now();
  const a = (mem.get(key) || []).filter(t => n - t < windowMs);
  a.push(n);
  mem.set(key, a);
  return { limited: a.length > max, count: a.length, max, windowMs, memory: true };
}

async function hit(key, windowMs, max, opts) {
  const o = opts || {};
  try {
    if (db.configured) return await hitPg(key, windowMs, max);
  } catch (e) {
    console.warn("[rate-limit] DB limiter error:", e && e.message || e);
    if (o.failClosed) return { limited: true, count: max + 1, max, windowMs, error: true };
    // fail open for availability on non-auth endpoints, but log
  }
  if (o.failClosed && !db.configured) {
    // no DB configured: use strict in-memory fallback (fail-closed relative to DB absence)
    return hitMem(key, windowMs, max);
  }
  return hitMem(key, windowMs, max);
}

async function limitIp(req, name, max, windowMs, opts) {
  const ip = clientIp(req) || "unknown";
  return hit(`ip:${name}:${ip}`, windowMs, max, opts);
}
async function limitUser(userId, name, max, windowMs, opts) {
  if (!userId) return { limited: false, skipped: true };
  return hit(`user:${name}:${userId}`, windowMs, max, opts);
}

async function limitPair(req, userId, name, userMax, userWindowMs, ipMax, ipWindowMs, opts) {
  // strict per-user; high per-IP backstop only (schools share IPs)
  const user = userId ? await limitUser(userId, name, userMax, userWindowMs, opts) : { limited: false, skipped: true };
  if (user.limited) return { limited: true, source: "user", ...user };
  const ip = await limitIp(req, name + ":ip", ipMax, ipWindowMs, opts);
  if (ip.limited) return { limited: true, source: "ip", ...ip };
  return { limited: false, source: null, user, ip };
}

module.exports = { hit, limitIp, limitUser, limitPair, clientIp };
