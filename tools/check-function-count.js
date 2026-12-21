#!/usr/bin/env node
"use strict";
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "api");
const limit = 12;
const exts = new Set([".js", ".mjs", ".ts"]);

function walk(dir) {
  let out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out = out.concat(walk(full));
    else if (ent.isFile() && exts.has(path.extname(ent.name)) && !ent.name.startsWith("_")) out.push(full);
  }
  return out;
}

const files = fs.existsSync(root) ? walk(root) : [];
const rel = files.map((f) => path.relative(path.join(__dirname, ".."), f)).sort();
console.log("Vercel function files in api/: " + rel.length + " (limit " + limit + ")");
for (const f of rel) console.log(" - " + f);
if (rel.length > limit) {
  console.error("FAIL: " + rel.length + " function files exceeds Hobby limit of " + limit + ". New endpoints go through api/index.js, never as new files.");
  process.exit(1);
}
