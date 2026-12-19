"use strict";
const { sanitizeLessonText } = require("./sanitize.js");

function _isCurrencyDollar(str, i) {
  return /^\$\s*\d+(?:[.,]\d+)*(?=\s|$|[,\.;:!\?\]'\"\)])/.test(str.slice(i));
}

// $<number> that starts a math expression (e.g. $25 \div 5 = 5$) looks like currency
// but is actually a LaTeX delimiter. Treat as currency only when there is no closing
// $ ahead with math signals between them, so real money like "$50." stays skipped.
function _isMathDollarNumber(str, i) {
  const rest = str.slice(i + 1); // after opening $
  // Find next unescaped single $ (not $$)
  for (let j = 0; j < rest.length; j++) {
    const c = rest[j];
    if (c === "\\") { j++; continue; }
    if (c === "$") {
      if (rest[j + 1] === "$") { j++; continue; } // skip $$, keep looking
      const inner = rest.slice(0, j);
      // Math commands/operators/braces, or a numeric/data list (commas/spaces between values)
      // but NOT a single plain currency-like number (which would be ambiguous).
      if (/\\[A-Za-z]|[=^_{}]/.test(inner)) return true;
      if (/^[\d\s,.;:+\-*\/()%]+$/.test(inner) && /\d[\s,;]+\d/.test(inner)) return true;
      return false;
    }
  }
  return false;
}

function _latexBalance(s, skipCurrency) {
  const str = String(s || "");
  let display = 0, single = 0, lpar = 0, rpar = 0, lbr = 0, rbr = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "\\") {
      const next = str[i + 1];
      if (next === "(") lpar++;
      else if (next === ")") rpar++;
      else if (next === "[") lbr++;
      else if (next === "]") rbr++;
      else if (next !== undefined) i++;
      continue;
    }
    if (ch === "$") {
      if (str[i + 1] === "$") { display++; i++; continue; }
      if (skipCurrency && _isCurrencyDollar(str, i) && !_isMathDollarNumber(str, i)) continue;
      single++;
    }
  }
  return { ok: display % 2 === 0 && single % 2 === 0 && lpar === rpar && lbr === rbr, single, display, lpar, rpar, lbr, rbr };
}

function balancedLatex(s) {
  return _latexBalance(s, true).ok;
}

function latexError(value, field) {
  const cc = controlCharError(value, field);
  if (cc) return cc;
  return balancedLatex(value) ? "" : field + ": unbalanced LaTeX delimiters";
}

function controlCharError(value, field) {
  const s = String(value == null ? "" : value);
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code < 32 || code === 127) return field + ": contains control character (possible broken escape)";
  }
  return "";
}

function _validateCommon(L) {
  if (!L || typeof L !== "object" || Array.isArray(L)) return "lesson: not an object";
  const allowed = new Set(["intro", "points", "ex", "mistakes", "practice", "kw", "draft"]);
  for (const k of Object.keys(L)) if (!allowed.has(k)) return "lesson: unexpected field: " + k;
  if (typeof L.intro !== "string" || !L.intro.trim()) return "intro: missing";
  if (L.intro.length > 4000) return "intro: too long";
  let err = controlCharError(L.intro, "intro");
  if (err) return err;
  err = latexError(L.intro, "intro");
  if (err) return err;
  if (!Array.isArray(L.points)) return "points: must be an array";
  for (let i = 0; i < L.points.length; i++) {
    const p = L.points[i];
    if (typeof p !== "string" || !p.trim()) return "points[" + i + "]: must be a non-empty string";
    if (p.length > 1200) return "points[" + i + "]: too long";
    err = latexError(p, "points[" + i + "]");
    if (err) return err;
  }
  if (!L.ex || typeof L.ex !== "object" || Array.isArray(L.ex)) return "ex: missing";
  const exAllowed = new Set(["q", "steps", "a"]);
  for (const k of Object.keys(L.ex)) if (!exAllowed.has(k)) return "ex: unexpected field: " + k;
  if (typeof L.ex.q !== "string" || !L.ex.q.trim()) return "ex.q: missing";
  if (L.ex.q.length > 1200) return "ex.q: too long";
  err = latexError(L.ex.q, "ex.q");
  if (err) return err;
  if (!Array.isArray(L.ex.steps) || L.ex.steps.length < 1 || L.ex.steps.length > 12) return "ex.steps: must be 1-12 items";
  for (let i = 0; i < L.ex.steps.length; i++) {
    const s = L.ex.steps[i];
    if (typeof s !== "string" || !s.trim()) return "ex.steps[" + i + "]: must be a non-empty string";
    if (s.length > 1200) return "ex.steps[" + i + "]: too long";
    err = latexError(s, "ex.steps[" + i + "]");
    if (err) return err;
  }
  if (typeof L.ex.a !== "string" || !L.ex.a.trim()) return "ex.a: missing";
  if (L.ex.a.length > 1200) return "ex.a: too long";
  err = latexError(L.ex.a, "ex.a");
  if (err) return err;
  if (!Array.isArray(L.mistakes)) return "mistakes: must be an array";
  for (let i = 0; i < L.mistakes.length; i++) {
    const m = L.mistakes[i];
    if (typeof m !== "string" || !m.trim()) return "mistakes[" + i + "]: must be a non-empty string";
    if (m.length > 1200) return "mistakes[" + i + "]: too long";
    err = latexError(m, "mistakes[" + i + "]");
    if (err) return err;
  }
  if (!Array.isArray(L.practice)) return "practice: must be an array";
  for (let i = 0; i < L.practice.length; i++) {
    const p = L.practice[i];
    if (!p || typeof p !== "object" || Array.isArray(p)) return "practice[" + i + "]: item invalid";
    const pAllowed = new Set(["q", "a"]);
    for (const k of Object.keys(p)) if (!pAllowed.has(k)) return "practice[" + i + "]: unexpected practice field: " + k;
    if (typeof p.q !== "string" || !p.q.trim()) return "practice[" + i + "].q: missing";
    if (typeof p.a !== "string" || !p.a.trim()) return "practice[" + i + "].a: missing";
    if (p.q.length > 1200) return "practice[" + i + "].q: too long";
    if (p.a.length > 2000) return "practice[" + i + "].a: too long";
    err = latexError(p.q, "practice[" + i + "].q");
    if (err) return err;
    err = latexError(p.a, "practice[" + i + "].a");
    if (err) return err;
  }
  if (typeof L.kw !== "string" || !L.kw.trim()) return "kw: missing";
  if (L.kw.length > 300) return "kw: too long";
  err = latexError(L.kw, "kw");
  if (err) return err;
  return "";
}

/* Permissive storage/serving/review validator: accepts real hand-written lessons and
   normal Gemini variation, but still enforces required fields, types, no unexpected
   fields, size limits, and balanced LaTeX. */
function validateLesson(L) {
  const err = _validateCommon(L);
  if (err) return err;
  if (L.points.length < 3 || L.points.length > 10) return "points: must be 3-10 items";
  if (L.mistakes.length < 2 || L.mistakes.length > 8) return "mistakes: must be 2-8 items";
  if (L.practice.length < 1 || L.practice.length > 8) return "practice: must be 1-8 items";
  return "";
}

/* Strict generator-contract validator: matches the generator prompt/quality target. */
function validateGeneratedLesson(L) {
  const err = _validateCommon(L);
  if (err) return err;
  if (L.points.length < 5 || L.points.length > 8) return "points: must be 5-8 items";
  if (L.mistakes.length < 3 || L.mistakes.length > 5) return "mistakes: must be 3-5 items";
  if (L.practice.length !== 3) return "practice: must be 3 items";
  return "";
}

function sanitizeLesson(L, draft = true) {
  const out = {
    intro: sanitizeLessonText(L.intro).trim(),
    points: L.points.map(p => sanitizeLessonText(p).trim()),
    ex: { q: sanitizeLessonText(L.ex.q).trim(), steps: L.ex.steps.map(s => sanitizeLessonText(s).trim()), a: sanitizeLessonText(L.ex.a).trim() },
    mistakes: L.mistakes.map(m => sanitizeLessonText(m).trim()),
    practice: L.practice.map(p => ({ q: sanitizeLessonText(p.q).trim(), a: sanitizeLessonText(p.a).trim() })),
    kw: sanitizeLessonText(L.kw).trim().toLowerCase()
  };
  out.draft = !!draft;
  return out;
}

function setDraftFlag(L, draft) {
  if (!L || typeof L !== "object" || Array.isArray(L)) return L;
  const out = Object.assign({}, L);
  out.draft = !!draft;
  return out;
}

function publicLessonContent(content, status) {
  if (!content || typeof content !== "object" || Array.isArray(content)) return content;
  return setDraftFlag(content, status === "draft");
}

module.exports = { validateLesson, validateGeneratedLesson, sanitizeLesson, balancedLatex, setDraftFlag, publicLessonContent };
