"use strict";
const { sanitizeAiText } = require("./sanitize.js");

function balancedLatex(s) {
  const str = String(s || "");
  const dbl = (str.match(/\$\$/g) || []).length;
  if (dbl % 2 !== 0) return false;
  const single = str.replace(/\$\$/g, "").match(/(?<!\\)\$/g);
  if (single && single.length % 2 !== 0) return false;
  const lpar = (str.match(/\\\(/g) || []).length;
  const rpar = (str.match(/\\\)/g) || []).length;
  const lbr = (str.match(/\\\[/g) || []).length;
  const rbr = (str.match(/\\\]/g) || []).length;
  if (lpar !== rpar || lbr !== rbr) return false;
  return true;
}

function _validateCommon(L) {
  if (!L || typeof L !== "object" || Array.isArray(L)) return "not an object";
  const allowed = new Set(["intro", "points", "ex", "mistakes", "practice", "kw", "draft"]);
  for (const k of Object.keys(L)) if (!allowed.has(k)) return "unexpected field: " + k;
  if (typeof L.intro !== "string" || !L.intro.trim()) return "intro missing";
  if (L.intro.length > 4000) return "intro too long";
  if (!Array.isArray(L.points)) return "points must be an array";
  if (L.points.some(p => typeof p !== "string" || !p.trim())) return "points must be strings";
  if (L.points.some(p => p.length > 1200)) return "point too long";
  if (!L.ex || typeof L.ex !== "object" || Array.isArray(L.ex)) return "ex missing";
  const exAllowed = new Set(["q", "steps", "a"]);
  for (const k of Object.keys(L.ex)) if (!exAllowed.has(k)) return "unexpected ex field: " + k;
  if (typeof L.ex.q !== "string" || !L.ex.q.trim()) return "ex.q missing";
  if (L.ex.q.length > 1200) return "ex.q too long";
  if (!Array.isArray(L.ex.steps) || L.ex.steps.length < 1 || L.ex.steps.length > 12) return "ex.steps missing";
  if (L.ex.steps.some(s => typeof s !== "string" || !s.trim())) return "ex.steps must be strings";
  if (L.ex.steps.some(s => s.length > 1200)) return "ex.step too long";
  if (typeof L.ex.a !== "string" || !L.ex.a.trim()) return "ex.a missing";
  if (L.ex.a.length > 1200) return "ex.a too long";
  if (!Array.isArray(L.mistakes)) return "mistakes must be an array";
  if (L.mistakes.some(m => typeof m !== "string" || !m.trim())) return "mistakes must be strings";
  if (L.mistakes.some(m => m.length > 1200)) return "mistake too long";
  if (!Array.isArray(L.practice)) return "practice must be an array";
  for (const p of L.practice) {
    if (!p || typeof p !== "object" || Array.isArray(p)) return "practice item invalid";
    const pAllowed = new Set(["q", "a"]);
    for (const k of Object.keys(p)) if (!pAllowed.has(k)) return "unexpected practice field: " + k;
    if (typeof p.q !== "string" || !p.q.trim() || typeof p.a !== "string" || !p.a.trim()) return "practice item invalid";
    if (p.q.length > 1200 || p.a.length > 2000) return "practice item too long";
  }
  if (typeof L.kw !== "string" || !L.kw.trim()) return "kw missing";
  if (L.kw.length > 300) return "kw too long";
  const all = [L.intro, ...L.points, L.ex.q, ...L.ex.steps, L.ex.a, ...L.mistakes, ...L.practice.flatMap(p => [p.q, p.a]), L.kw].join("\n");
  if (!balancedLatex(all)) return "unbalanced LaTeX delimiters";
  return "";
}

/* Permissive storage/serving/review validator: accepts real hand-written lessons and
   normal Gemini variation, but still enforces required fields, types, no unexpected
   fields, size limits, and balanced LaTeX. */
function validateLesson(L) {
  const err = _validateCommon(L);
  if (err) return err;
  if (L.points.length < 3 || L.points.length > 10) return "points must be 3-10 items";
  if (L.mistakes.length < 2 || L.mistakes.length > 8) return "mistakes must be 2-8 items";
  if (L.practice.length < 1 || L.practice.length > 8) return "practice must be 1-8 items";
  return "";
}

/* Strict generator-contract validator: matches the generator prompt/quality target. */
function validateGeneratedLesson(L) {
  const err = _validateCommon(L);
  if (err) return err;
  if (L.points.length < 5 || L.points.length > 8) return "points must be 5-8";
  if (L.mistakes.length < 3 || L.mistakes.length > 5) return "mistakes must be 3-5";
  if (L.practice.length !== 3) return "practice must be 3";
  return "";
}

function sanitizeLesson(L) {
  const out = {
    intro: sanitizeAiText(L.intro).trim(),
    points: L.points.map(p => sanitizeAiText(p).trim()),
    ex: { q: sanitizeAiText(L.ex.q).trim(), steps: L.ex.steps.map(s => sanitizeAiText(s).trim()), a: sanitizeAiText(L.ex.a).trim() },
    mistakes: L.mistakes.map(m => sanitizeAiText(m).trim()),
    practice: L.practice.map(p => ({ q: sanitizeAiText(p.q).trim(), a: sanitizeAiText(p.a).trim() })),
    kw: sanitizeAiText(L.kw).trim().toLowerCase()
  };
  out.draft = true;
  return out;
}

module.exports = { validateLesson, validateGeneratedLesson, sanitizeLesson, balancedLatex };
