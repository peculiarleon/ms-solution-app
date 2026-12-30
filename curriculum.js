"use strict";
const DATA = require("./public/data/curriculum.json");

const BY_ID = Object.create(null);
const BY_SID = Object.create(null);
const BY_LEGACY_ID = Object.create(null);
const BY_LEGACY_KEY = Object.create(null);
const SUBJECTS = Object.create(null);

function add(map, key, value) {
  if (!key) return;
  if (!map[key]) map[key] = [];
  map[key].push(value);
}

for (const subject of DATA.subjects || []) {
  SUBJECTS[subject.id] = subject;
  for (const topic of subject.topics || []) {
    const t = { kind: "topic", subject: subject, item: topic, parent: null };
    BY_ID[topic.id] = t;
    if (topic.sid) BY_SID[topic.sid] = t;
    if (topic.legacyId) add(BY_LEGACY_ID, topic.legacyId, t);
    if (topic.legacy) add(BY_LEGACY_KEY, topic.legacy, t);
    for (const sub of topic.subtopics || []) {
      const s = { kind: "subtopic", subject: subject, item: sub, parent: topic };
      BY_ID[sub.id] = s;
      if (sub.sid) BY_SID[sub.sid] = s;
      for (const comp of sub.competences || []) {
        if (comp.sid) BY_SID[comp.sid] = s;
        if (comp.id) BY_SID[comp.id] = s;
      }
      if (sub.legacyId) add(BY_LEGACY_ID, sub.legacyId, s);
      if (sub.legacy) add(BY_LEGACY_KEY, sub.legacy, s);
    }
  }
}

function one(map, key) {
  const list = map[key];
  return list && list.length === 1 ? list[0] : null;
}
function resolve(id) {
  const key = String(id == null ? "" : id).trim();
  if (!key || key.length > 180) return null;
  if (BY_ID[key]) return BY_ID[key];
  if (BY_SID[key]) return BY_SID[key];
  const al = (DATA.aliases || {})[key];
  if (al && Array.isArray(al.targets) && al.targets.length === 1) {
    const hit = BY_ID[al.targets[0]] || BY_SID[al.targets[0]];
    if (hit) return hit;
  }
  const old = one(BY_LEGACY_ID, key) || one(BY_LEGACY_KEY, key);
  return old || null;
}

function lessonLookupIds(id) {
  const raw = String(id == null ? "" : id).trim();
  const hit = resolve(raw);
  if (!hit || !hit.item || !hit.item.id) return [];
  const itemId = String(hit.item.id);
  const ids = [itemId];
  if (raw && raw !== itemId) {
    const rawHit = resolve(raw);
    if (rawHit && rawHit.item && rawHit.item.id === itemId) ids.push(raw);
  }
  const legacyId = String(hit.item.legacyId || "");
  if (legacyId && ids.indexOf(legacyId) === -1) {
    const legacyHit = resolve(legacyId);
    if (legacyHit && legacyHit.item && legacyHit.item.id === itemId) ids.push(legacyId);
  }
  return ids;
}

function clip(value, max) {
  const s = String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max - 1).trim() + "…" : s;
}
function bulletList(values, prefix) {
  const out = [];
  for (const value of (Array.isArray(values) ? values : [])) {
    const s = clip(value, 500);
    if (s) out.push((prefix || "") + s);
  }
  return out;
}
function competenceLines(comp, maxActivities) {
  const lines = [];
  const title = clip(comp.t, 320);
  if (!title) return lines;
  lines.push("- " + (comp.c ? comp.c + " " : "") + title);
  const la = bulletList(comp.la, "  Learning activity: ").slice(0, maxActivities);
  const es = bulletList(comp.es, "  Expected standard: ").slice(0, maxActivities);
  for (const line of la) lines.push(line);
  for (const line of es) lines.push(line);
  return lines;
}

function buildPrompt(hit) {
  const subject = hit.subject;
  const item = hit.item;
  const formLabel = item.fl || ("Form " + item.f);
  const lines = [];
  lines.push("Authoritative ECZ O-Level curriculum context:");
  lines.push("Subject: " + (subject.sourceName || subject.name));
  lines.push("Form: " + formLabel);
  if (hit.kind === "subtopic") {
    lines.push("Topic: " + hit.parent.c + " " + clip(hit.parent.t, 400));
    lines.push("Subtopic: " + item.c + " " + clip(item.t, 400));
    const comps = item.competences || [];
    if (comps.length) {
      lines.push("Competences for this subtopic:");
      for (const comp of comps.slice(0, 12)) {
        lines.push.apply(lines, competenceLines(comp, 2));
        if (lines.join("\n").length > 6500) break;
      }
      if (comps.length > 12) lines.push("- (Plus " + (comps.length - 12) + " more competences in this subtopic.)");
    } else {
      lines.push("Competences: none recorded for this subtopic.");
    }
    if (item.needsReview) lines.push("Note: this curriculum item is flagged for review because the source has missing or incomplete details. Teach only what is stated and do not invent missing content.");
  } else {
    lines.push("Topic: " + item.c + " " + clip(item.t, 400));
    const subs = item.subtopics || [];
    if (subs.length) {
      lines.push("Subtopics in this topic:");
      for (const sub of subs.slice(0, 24)) lines.push("- " + sub.c + " " + clip(sub.t, 300));
      if (subs.length > 24) lines.push("- (Plus " + (subs.length - 24) + " more subtopics in this topic.)");
      const focus = [];
      for (const sub of subs.slice(0, 8)) {
        for (const comp of (sub.competences || []).slice(0, 2)) {
          const title = clip(comp.t, 240);
          if (title) focus.push("- " + sub.c + ": " + title);
          if (focus.length >= 14) break;
        }
        if (focus.length >= 14) break;
      }
      if (focus.length) {
        lines.push("Sample competences across this topic:");
        lines.push.apply(lines, focus);
      }
    } else {
      lines.push("Subtopics: none recorded. The source topic is flagged as needing review.");
    }
    if (item.needsReview) lines.push("Note: this curriculum item is flagged for review because the source has missing or incomplete details. Teach only what is stated and do not invent missing content.");
  }
  lines.push("");
  lines.push("Use this curriculum context as the scope for the explanation. Match the stated subject and form, teach the competences and expected standards above, and do not silently substitute content from a different topic. If the learner asks about something outside this item, answer briefly and connect back to the selected curriculum item.");
  let text = lines.join("\n");
  if (text.length > 7500) text = text.slice(0, 7499).trim() + "\n…";
  return text;
}

function contextFor(id) {
  const hit = resolve(id);
  if (!hit) return null;
  const item = hit.item;
  const parent = hit.parent;
  let prompt;
  try { prompt = buildPrompt(hit); } catch (e) { prompt = ""; }
  return {
    id: item.id,
    kind: hit.kind,
    subject: hit.subject.sourceName || hit.subject.name,
    subjectId: hit.subject.id,
    form: item.f,
    formLabel: item.fl || ("Form " + item.f),
    code: item.c,
    title: item.t,
    topicCode: hit.kind === "subtopic" ? parent.c : item.c,
    topicTitle: hit.kind === "subtopic" ? parent.t : item.t,
    needsReview: !!item.needsReview,
    prompt: prompt
  };
}

module.exports = {
  DATA,
  resolve,
  lessonLookupIds,
  contextFor,
  _indexes: { BY_ID, BY_SID, BY_LEGACY_ID, BY_LEGACY_KEY, SUBJECTS }
};
