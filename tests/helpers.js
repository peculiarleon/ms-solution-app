"use strict";
const assert = require("node:assert/strict");

function makeRes() {
  return {
    statusCode: 0,
    headers: {},
    body: "",
    headersSent: false,
    writeHead(code, headers) { this.statusCode = code; this.headers = Object.assign({}, this.headers, headers || {}); this.headersSent = true; },
    setHeader(k, v) { this.headers[k] = v; },
    end(chunk) { this.body += String(chunk || ""); this.headersSent = true; }
  };
}

function req(opts={}) {
  return {
    method: opts.method || "GET",
    url: opts.url || "/",
    headers: Object.assign({ host: "localhost:3000" }, opts.headers || {}),
    socket: { remoteAddress: opts.ip || "127.0.0.1", encrypted: !!opts.secure },
    body: opts.body,
    async *[Symbol.asyncIterator]() { if (opts.rawBody) yield Buffer.from(opts.rawBody); }
  };
}

function jsonReq(method, url, body, opts={}) {
  const raw = body == null ? "" : JSON.stringify(body);
  return req({ method, url, ip: opts.ip, headers: Object.assign({ "content-type": "application/json", "x-forwarded-for": opts.ip || "127.0.0.1" }, opts.headers || {}), rawBody: raw, body: undefined });
}

function parseJson(res) { return JSON.parse(res.body || "{}"); }

module.exports = { assert, makeRes, req, jsonReq, parseJson };
