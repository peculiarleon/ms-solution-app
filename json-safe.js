"use strict";

function repairJsonBackslashes(input) {
  const s = String(input == null ? "" : input);
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch !== "\\") { out += ch; continue; }
    const next = s[i + 1];
    if (next === undefined) { out += "\\\\"; continue; }
    if (next === "\\") { out += "\\\\"; i++; continue; }
    if (next === '"') { out += '\\"'; i++; continue; }
    if (next === "u" && /^[0-9a-fA-F]{4}/.test(s.slice(i + 2, i + 6))) {
      out += s.slice(i, i + 6);
      i += 5;
      continue;
    }
    out += "\\\\" + next;
    i++;
  }
  return out;
}

function parseJsonSafe(input) {
  const raw = String(input == null ? "" : input);
  const repaired = repairJsonBackslashes(raw);
  try {
    return { ok: true, value: JSON.parse(repaired), repaired: repaired !== raw, error: "" };
  } catch (e) {
    return { ok: false, value: null, repaired: repaired !== raw, error: e.message || "invalid JSON" };
  }
}

module.exports = { repairJsonBackslashes, parseJsonSafe };
