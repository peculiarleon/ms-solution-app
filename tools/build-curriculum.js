#!/usr/bin/env node
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "syllabi_website_json");
const OUT_JS = path.join(ROOT, "public/data/curriculum.js");
const OUT_JSON = path.join(ROOT, "public/data/curriculum.json");

const APP_SUBJECT = {
  "biology": "bio",
  "chemistry": "chem",
  "civic-education": "civic",
  "commerce": "commerce",
  "principles-of-accounts": "accounts",
  "computer-science": "cs",
  "english-language": "eng",
  "information-and-communication-technology": "ict",
  "literature-in-english": "lit",
  "mathematics-i": "math",
  "mathematics-ii": "math2",
  "physical-education": "pe",
  "physics": "phys",
  "religious-education": "re"
};
const APP_NAME = {
  "mathematics-i": "Mathematics",
  "mathematics-ii": "Mathematics II",
  "english-language": "English",
  "information-and-communication-technology": "ICT"
};
const OLD_SUBJECT = {
  "biology": "bio",
  "chemistry": "chem",
  "civic-education": "civic",
  "commerce": "comm",
  "principles-of-accounts": "comm",
  "computer-science": "cs",
  "english-language": "eng",
  "information-and-communication-technology": "ict",
  "literature-in-english": "lit",
  "mathematics-i": "math",
  "mathematics-ii": "math2",
  "physical-education": "pe",
  "physics": "phys",
  "religious-education": "re"
};

const FIXES = [
  [/\bnon-\s+profit\b/gi, "non-profit"],
  [/\bself-\s+esteem\b/gi, "self-esteem"],
  [/(^|[^A-Za-z])sport\s+s\b/gi, "$1sports"],
  [/\b3dimensional\b/gi, "3-dimensional"],
  [/\bBureau de-\s+Change\b/g, "Bureau de Change"],
  [/\bchildren-\s+parent\b/gi, "child-parent"]
];
function fixText(value) {
  let s = String(value == null ? "" : value);
  for (const [re, rep] of FIXES) s = s.replace(re, rep);
  return s;
}
function cleanList(value) {
  if (!Array.isArray(value)) return [];
  return value.map(fixText).filter(function (s) { return s.trim(); });
}
function normTitle(value) {
  return fixText(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
function topicForms(rawForm) {
  if (typeof rawForm === "number" && rawForm >= 1 && rawForm <= 4) return [rawForm];
  const m = String(rawForm || "").match(/^([1-4])\s*-\s*([1-4])$/);
  if (m && Number(m[1]) <= Number(m[2])) {
    const out = [];
    for (let f = Number(m[1]); f <= Number(m[2]); f++) out.push(f);
    return out;
  }
  return [];
}
function formLabel(forms) {
  return forms.length === 1 ? "Form " + forms[0] : "Forms " + forms[0] + "–" + forms[forms.length - 1];
}
function loadOldTopics() {
  const file = path.join(ROOT, "public/data/topics.js");
  if (!fs.existsSync(file)) return [];
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), box);
  const out = [];
  for (const sub of ((box.window.MS_DATA && box.window.MS_DATA.subjects) || [])) {
    for (const t of (sub.topics || [])) {
      out.push({
        subId: sub.id,
        f: Number(t.f),
        code: String(t.c),
        title: String(t.t),
        id: String(t.id || (sub.id + ":" + t.f + ":" + t.c)),
        norm: normTitle(t.t)
      });
    }
  }
  return out;
}
function scoreTitles(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 3;
  if (a.indexOf(b) !== -1 || b.indexOf(a) !== -1) {
    const lo = Math.min(a.length, b.length), hi = Math.max(a.length, b.length);
    return lo >= 5 && lo / hi >= 0.55 ? 2 : 0;
  }
  return 0;
}

function build() {
  const index = JSON.parse(fs.readFileSync(path.join(SRC, "index.json"), "utf8"));
  const sourceAliases = JSON.parse(fs.readFileSync(path.join(SRC, "aliases.json"), "utf8"));
  const oldTopics = loadOldTopics();
  const oldBySubject = new Map();
  for (const item of oldTopics) {
    if (!oldBySubject.has(item.subId)) oldBySubject.set(item.subId, []);
    oldBySubject.get(item.subId).push(item);
  }

  const subjects = [];
  const allItems = [];
  for (const entry of (index.subjects || [])) {
    const slug = entry.slug;
    const appId = APP_SUBJECT[slug];
    if (!appId) throw new Error("Unknown subject slug: " + slug);
    const doc = JSON.parse(fs.readFileSync(path.join(SRC, entry.file), "utf8"));
    const subject = {
      id: appId,
      name: APP_NAME[slug] || String(doc.subject || entry.subject || slug),
      sourceName: String(doc.subject || entry.subject || slug),
      slug: slug,
      forms: [],
      provenance: doc.provenance || null,
      topics: []
    };
    for (const fm of (doc.forms || [])) {
      const forms = topicForms(fm.form);
      if (!forms.length) throw new Error("Bad form " + fm.form + " in " + slug);
      for (const f of forms) if (subject.forms.indexOf(f) === -1) subject.forms.push(f);
      for (const topic of (fm.topics || [])) {
        const topicId = appId + ":" + forms[0] + ":" + topic.code;
        const topicItem = {
          kind: "topic",
          subject: subject,
          id: topicId,
          sid: topic.id || (slug + ":" + topic.code),
          f: forms[0],
          forms: forms.slice(),
          fl: formLabel(forms),
          c: String(topic.code),
          t: fixText(topic.title),
          strand: topic.strand ? fixText(topic.strand) : undefined,
          needsReview: !!topic.needs_review,
          subtopics: []
        };
        for (const st of (topic.subtopics || [])) {
          const subItem = {
            kind: "subtopic",
            subject: subject,
            parent: topicItem,
            id: appId + ":" + forms[0] + ":" + st.code,
            sid: st.id || (slug + ":" + st.code),
            f: forms[0],
            forms: forms.slice(),
            fl: formLabel(forms),
            c: String(st.code),
            t: fixText(st.title),
            needsReview: !!st.needs_review,
            competences: []
          };
          for (const comp of (st.competences || [])) {
            subItem.competences.push({
              id: comp.id || (slug + ":" + comp.code),
              sid: comp.id || (slug + ":" + comp.code),
              c: String(comp.code),
              t: fixText(comp.title),
              la: cleanList(comp.learning_activities),
              es: cleanList(comp.expected_standards),
              sp: comp.source_page != null ? Number(comp.source_page) : undefined,
              needsReview: !!comp.needs_review
            });
          }
          topicItem.subtopics.push(subItem);
          allItems.push(subItem);
        }
        subject.topics.push(topicItem);
        allItems.push(topicItem);
      }
    }
    subjects.push(subject);
  }

  for (const item of allItems) {
    item.norm = normTitle(item.t);
  }

  const usedOld = new Set();
  for (const subject of subjects) {
    const oldSubIds = Array.from(new Set([OLD_SUBJECT[subject.slug], subject.id].filter(Boolean)));
    const candidates = [];
    for (const oldId of oldSubIds) for (const o of (oldBySubject.get(oldId) || [])) candidates.push(o);
    const items = allItems.filter(function (x) { return x.subject === subject; });
    const oldForSubject = candidates.slice();
    const sortedOld = oldForSubject.slice().sort(function (a, b) {
      const ac = items.filter(function (x) { return x.forms.indexOf(a.f) !== -1 && x.c === a.code; }).length;
      const bc = items.filter(function (x) { return x.forms.indexOf(b.f) !== -1 && x.c === b.code; }).length;
      return bc - ac;
    });
    for (const old of sortedOld) {
      if (usedOld.has(old.id)) continue;
      let best = null, bestScore = 0;
      for (const item of items) {
        if (usedOld.has(item._oldId)) continue;
        if (item.forms.indexOf(old.f) === -1) continue;
        const sameCode = item.c === old.code;
        const sc = scoreTitles(old.norm, item.norm);
        if (!sc) continue;
        const total = sc + (sameCode ? 2 : 0);
        if (total > bestScore) { best = item; bestScore = total; }
      }
      if (best) {
        if (bestScore < 2) continue;
        best._oldId = old.id;
        best._oldKey = old.subId + ":" + old.code;
        usedOld.add(old.id);
      }
    }
  }

  const aliases = {};
  const allIdMap = new Map();
  for (const item of allItems) {
    allIdMap.set(item.sid, item.id);
    allIdMap.set(item.id, item.id);
  }
  for (const [oldId, info] of Object.entries(sourceAliases || {})) {
    const targets = (info.targets || []).map(function (t) { return allIdMap.get(t) || t; });
    aliases[oldId] = { targets: targets, also_a_live_id: !!info.also_a_live_id };
  }

  const fullSubjects = subjects.map(function (s) {
    return {
      id: s.id,
      name: s.name,
      sourceName: s.sourceName,
      slug: s.slug,
      forms: s.forms,
      provenance: s.provenance,
      topics: s.topics.map(function (t) { return fullTopic(t, false); })
    };
  });
  const compactSubjects = subjects.map(function (s) {
    return {
      id: s.id,
      name: s.name,
      slug: s.slug,
      forms: s.forms,
      topics: s.topics.map(function (t) { return compactTopic(t); })
    };
  });

  const full = {
    version: 1,
    source: "syllabi_website_json",
    subjects: fullSubjects,
    aliases: aliases
  };
  const compact = { version: 1, subjects: compactSubjects };
  fs.writeFileSync(OUT_JSON, JSON.stringify(full) + "\n");
  fs.writeFileSync(OUT_JS, "window.MS_CURRICULUM=" + JSON.stringify(compact) + ";\n");
  return { full, compact };
}

function fullTopic(t) {
  return {
    id: t.id,
    sid: t.sid,
    f: t.f,
    forms: t.forms,
    fl: t.fl,
    c: t.c,
    t: t.t,
    strand: t.strand,
    needsReview: t.needsReview || undefined,
    legacy: t._oldKey || undefined,
    legacyId: t._oldId || undefined,
    subtopics: t.subtopics.map(function (s) {
      return {
        id: s.id,
        sid: s.sid,
        f: s.f,
        forms: s.forms,
        fl: s.fl,
        c: s.c,
        t: s.t,
        needsReview: s.needsReview || undefined,
        legacy: s._oldKey || undefined,
        legacyId: s._oldId || undefined,
        competences: s.competences.map(function (c) {
          return {
            id: c.id,
            sid: c.sid,
            c: c.c,
            t: c.t,
            la: c.la,
            es: c.es,
            sp: c.sp,
            needsReview: c.needsReview || undefined
          };
        })
      };
    })
  };
}
function compactTopic(t) {
  return {
    id: t.id,
    sid: t.sid,
    f: t.f,
    forms: t.forms,
    fl: t.fl,
    c: t.c,
    t: t.t,
    strand: t.strand,
    needsReview: t.needsReview || undefined,
    legacy: t._oldKey || undefined,
    legacyId: t._oldId || undefined,
    subtopics: t.subtopics.map(function (s) {
      return {
        id: s.id,
        sid: s.sid,
        f: s.f,
        forms: s.forms,
        fl: s.fl,
        c: s.c,
        t: s.t,
        needsReview: s.needsReview || undefined,
        legacy: s._oldKey || undefined,
        legacyId: s._oldId || undefined,
        ct: s.competences.map(function (c) { return c.t; })
      };
    })
  };
}

if (require.main === module) {
  const out = build();
  const subjects = out.full.subjects;
  let topics = 0, subs = 0, comps = 0, legacy = 0;
  for (const s of subjects) for (const t of s.topics) {
    topics++;
    if (t.legacy) legacy++;
    for (const st of t.subtopics) { subs++; comps += st.competences.length; if (st.legacy) legacy++; }
  }
  console.log("Wrote " + path.relative(ROOT, OUT_JSON) + " (" + fs.statSync(OUT_JSON).size + " bytes)");
  console.log("Wrote " + path.relative(ROOT, OUT_JS) + " (" + fs.statSync(OUT_JS).size + " bytes)");
  console.log("Subjects: " + subjects.length + ", topics: " + topics + ", subtopics: " + subs + ", competences: " + comps + ", legacy mappings: " + legacy);
}
module.exports = { build, fixText, APP_SUBJECT, OLD_SUBJECT };
