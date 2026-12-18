"use strict";

function clientIp(req) {
  const h = (req && req.headers) || {};
  const xff = String(h["x-forwarded-for"] || "");
  if (xff) {
    const first = xff.split(",")[0].trim();
    if (first) return first.slice(0, 120);
  }
  const real = String(h["x-real-ip"] || "").trim();
  if (real) return real.slice(0, 120);
  const ra = req && req.socket && (req.socket.remoteAddress || (req.socket.address && req.socket.address().address));
  return String(ra || "unknown").slice(0, 120);
}

function isSecure(req) {
  const h = (req && req.headers) || {};
  const xfProto = String(h["x-forwarded-proto"] || "").toLowerCase();
  if (xfProto === "https") return true;
  if (req && req.socket && req.socket.encrypted) return true;
  return String(process.env.NODE_ENV || "").toLowerCase() === "production";
}

function originOf(req) {
  const h = (req && req.headers) || {};
  const proto = String(h["x-forwarded-proto"] || (isSecure(req) ? "https" : "http")).split(",")[0].trim();
  const host = String(h["x-forwarded-host"] || h.host || "").split(",")[0].trim();
  if (!host) return "";
  return proto + "://" + host;
}

module.exports = { clientIp, isSecure, originOf };
