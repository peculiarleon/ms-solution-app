/* Daily curriculum quizzes. Quizzes run Monday to Thursday, one subject per
   day, with ten AI-generated multiple-choice questions. Each day is worth 25%
   of the weekly result. Friday is consolidation day; an 80% weekly result
   qualifies for the configured prize. Questions are personalised per student
   but follow the same subject, form and difficulty rules. */
const crypto = require("crypto"), fs = require("fs"), path = require("path"), vm = require("vm");
const auth = require("./auth.js"), SITE = require("./public/data/site.js"), CURRICULUM = require("./curriculum.js"), { generate } = require("./gemini.js");
const db = require("./db.js");
const { limitPair } = require("./rate-limit.js");
const { parseJsonSafe } = require("./json-safe.js");

const Q = SITE.quiz, DAY = 864e5, TZ = 2 * 60 * 60 * 1000;
const SUBJECTS = Q.subjects, FORMS = SITE.forms;
const PASS = Q.pass, QUESTIONS = Q.questions, WEIGHT = Q.weight;
const PRIZE = SITE.prize.amount, CURRENCY = SITE.prize.currency, PRIZE_LABEL = SITE.prize.label;
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const rid = n => crypto.randomBytes(n).toString("hex");
const json = (res, s, o) => { res.writeHead(s, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(o)); };
const iso = d => d.toISOString().slice(0, 10);
function isNonStudent(u) {
  if (typeof auth.isStudent === "function") return !auth.isStudent(u);
  return auth.isTeacher && auth.isTeacher(u);
}

function seedFor(uid, date, subjectId, form, attempt) {
  return crypto.createHash("sha256").update([uid, date, subjectId, String(form), String(attempt||0)].join("|")).digest("hex");
}

let TOPIC_DATA = null;
function topics() {
  if (TOPIC_DATA) return TOPIC_DATA;
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "public/data/topics.js"), "utf8"), box);
  TOPIC_DATA = box.window.MS_DATA;
  return TOPIC_DATA;
}

const ACCOUNT_TOPIC = /account|ledger|prime entry|trial balance|capital and revenue|financial statement|ratio|reconciliation|control account|partnership|incomplete records|manufacturing|data processing|business transaction|ethics/i;
function currentTopicsFor(subject, form) {
  const source = (CURRICULUM.DATA.subjects || []).find(s =>
    String(s.id) === String(subject.source) || String(s.id) === String(subject.id));
  if (!source) return null;
  let list = (source.topics || []).filter(t => Number(t.f) === Number(form));
  if (subject.filter === "accounts") list = list.filter(t => ACCOUNT_TOPIC.test(t.t));
  if (!list.length) list = (source.topics || []).filter(t => subject.filter !== "accounts" || ACCOUNT_TOPIC.test(t.t));
  const out = [];
  for (const t of list) {
    out.push({ id: t.id, f: t.f, c: t.c, t: t.t, kind: "topic" });
    for (const s of (t.subtopics || [])) {
      out.push({
        id: s.id, f: t.f, c: s.c, t: s.t, kind: "subtopic",
        parentCode: t.c, parentTitle: t.t
      });
    }
  }
  return out.length ? out : null;
}
function topicsFor(subject, form) {
  const current = currentTopicsFor(subject, form);
  if (current) return current;
  const source = topics().subjects.find(s => s.id === subject.source);
  if (!source) return [];
  let list = source.topics.filter(t => t.f === form);
  if (subject.filter === "accounts") list = list.filter(t => ACCOUNT_TOPIC.test(t.t));
  if (!list.length) list = source.topics.filter(t => subject.filter !== "accounts" || ACCOUNT_TOPIC.test(t.t));
  return list;
}

function pick(list, n) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a.slice(0, n);
}

function weekInfo(now = Date.now()) {
  const d = new Date(now + TZ), idx = (d.getUTCDay() + 6) % 7;
  const mon = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - idx));
  const key = iso(mon), weekNo = Math.floor(mon.getTime() / (7 * DAY));
  return {
    key, monday: key, today: iso(d), dayIndex: idx,
    isQuizDay: idx < Q.days, final: idx >= Q.days,
    subject: idx < Q.days ? subjectFor(key, weekNo, idx) : null,
    weekNo
  };
}
function weekFromKey(key) {
  const ts = Date.parse(key + "T00:00:00+02:00"), w = weekInfo(isFinite(ts) ? ts : Date.now());
  if (w.key < weekInfo().key) w.final = true;
  return w;
}
function subjectFor(weekKey, weekNo, dayIndex) {
  const override = Q.weekOverrides && Q.weekOverrides[weekKey];
  if (Array.isArray(override) && override.length) return override[dayIndex % override.length];
  const n = SUBJECTS.length, start = ((weekNo * Q.days) % n + n) % n;
  return SUBJECTS[(start + dayIndex) % n];
}
function dateForDay(weekKey, dayIndex) {
  return iso(new Date(Date.parse(weekKey + "T00:00:00Z") + dayIndex * DAY));
}
function durationMinutesFor(subject) {
  if (subject && subject.durationMinutes !== undefined && subject.durationMinutes !== null) {
    const n = Number(subject.durationMinutes);
    return isFinite(n) && n > 0 ? Math.min(180, n) : 0;
  }
  const fallback = Number(Q.durationMinutes);
  return isFinite(fallback) && fallback > 0 ? Math.min(180, fallback) : 0;
}
function durationMsFor(subject) { return Math.round(durationMinutesFor(subject) * 60000); }
function subjectForAttempt(item) {
  const ov = Q.weekOverrides && Q.weekOverrides[item && item.weekKey];
  if (Array.isArray(ov) && ov.length) {
    const at = ov[Number(item.dayIndex) % ov.length];
    if (at && String(at.id) === String(item.subjectId)) return at;
    const found = ov.find(x => x && String(x.id) === String(item.subjectId));
    if (found) return found;
  }
  return SUBJECTS.find(x => x && String(x.id) === String(item && item.subjectId)) || null;
}
function attemptDurationMs(item) { return durationMsFor(subjectForAttempt(item)); }
function retakesAllowedFor(subject) {
  const n = Number(subject && subject.retakes);
  return isFinite(n) && n > 0 ? Math.floor(n) : 0;
}
function seedRetakeCount(seed) {
  const m = /:retake-(\d+)$/.exec(String(seed || ""));
  return m ? Number(m[1]) || 0 : 0;
}
function retakesRemaining(subject, item) {
  return Math.max(0, retakesAllowedFor(subject) - seedRetakeCount(item && item.seed));
}
function pubSubject(s) { return s ? { id: s.id, name: s.name } : null; }
function schedule(weekKey) {
  const wi = weekFromKey(weekKey), out = [];
  for (let i = 0; i < Q.days; i++) {
    const subject = subjectFor(weekKey, wi.weekNo, i);
    out.push({ day: DAY_NAMES[i], date: dateForDay(weekKey, i), subject: pubSubject(subject), durationMinutes: durationMinutesFor(subject) });
  }
  return out;
}

function rowToAttempt(row){
  return {
    id: row.id, uid: row.user_id, name: row.user_name, form: Number(row.form)||0,
    date: row.quiz_date instanceof Date ? row.quiz_date.toISOString().slice(0,10) : String(row.quiz_date).slice(0,10),
    weekKey: row.week_key, dayIndex: Number(row.day_index)||0,
    subjectId: row.subject_id, subjectName: row.subject_name, status: row.status,
    questions: Array.isArray(row.questions)?row.questions:(row.questions||[]),
    answers: Array.isArray(row.answers)?row.answers:(row.answers||[]),
    score: Number(row.score)||0, total: Number(row.total)||0, percent: Number(row.percent)||0, points: Number(row.points)||0,
    seed: row.seed || "",
    createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
    submittedAt: row.submitted_at ? new Date(row.submitted_at).getTime() : null
  };
}

async function getData() {
  // compatibility shape for summary/leaders
  const rows = await db.query("SELECT * FROM quiz_attempts WHERE created_at > now() - interval '84 days' ORDER BY created_at DESC LIMIT 3000");
  return { items: rows.rows.map(rowToAttempt) };
}
async function saveData(_d) { /* DB is source of truth; noop for compatibility */ }

async function attemptForDate(_d, uid, date, subjectId) {
  const row = await db.one("SELECT * FROM quiz_attempts WHERE user_id=$1 AND quiz_date=$2::date AND subject_id=$3", [String(uid), String(date), String(subjectId)]);
  return row ? rowToAttempt(row) : null;
}

async function attemptsForDateSubject(date, subjectId, form) {
  const rows = await db.query("SELECT user_id, questions FROM quiz_attempts WHERE quiz_date=$1::date AND subject_id=$2 AND form=$3 ORDER BY created_at DESC", [String(date), String(subjectId), Number(form)]);
  return rows.rows || [];
}

function publicQuestions(item) {
  return (item.questions || []).map((q, i) => ({ n: i + 1, topic: q.topic, prompt: q.prompt, options: q.options }));
}
function publicAttempt(item) {
  const durationMs = attemptDurationMs(item);
  const durationSeconds = Math.round(durationMs / 1000);
  const remainingSeconds = durationMs > 0
    ? Math.max(0, Math.ceil(((Number(item.createdAt) || 0) + durationMs - Date.now()) / 1000))
    : null;
  return {
    id: item.id, date: item.date, weekKey: item.weekKey, dayIndex: item.dayIndex, status: item.status,
    subject: { id: item.subjectId, name: item.subjectName }, form: item.form,
    total: item.questions.length, questions: publicQuestions(item),
    durationMinutes: durationMinutesFor(subjectForAttempt(item)),
    durationSeconds, remainingSeconds, startedAt: item.createdAt || null
  };
}
function publicResult(item) {
  return {
    id: item.id, date: item.date, weekKey: item.weekKey, subject: { id: item.subjectId, name: item.subjectName },
    form: item.form, status: item.status, score: item.score, total: item.total, percent: item.percent,
    points: item.points || 0, submittedAt: item.submittedAt,
    review: (item.questions || []).map((q, i) => ({
      n: i + 1, topic: q.topic, prompt: q.prompt, options: q.options, answer: q.answer,
      chosen: (item.answers || [])[i], correct: (item.answers || [])[i] === q.answer, explanation: q.explanation
    }))
  };
}
function publicResultFor(subject, item) {
  const out = publicResult(item);
  if (item && item.status === "submitted" && retakesRemaining(subject, item) > 0) out.canRetake = true;
  return out;
}

function summary(d, uid, wi) {
  let score = 0, completed = 0, points = 0;
  const days = schedule(wi.key).map((s, i) => {
    const a = d.items.find(x => x.uid === uid && x.date === s.date && x.status === "submitted");
    let status = a ? "done" : "upcoming";
    if (!a && s.date === wi.today) status = "today";
    if (!a && s.date < wi.today) status = "missed";
    if (a) { score += a.score; completed++; points += a.points || 0; }
    return Object.assign({}, s, {
      status, score: a ? a.score : null, total: a ? a.total : QUESTIONS,
      percent: a ? a.percent : null, points: a ? a.points || 0 : 0
    });
  });
  const possible = Q.days * QUESTIONS, percent = Math.round(score / possible * 100);
  const average = completed ? Math.round(score / (completed * QUESTIONS) * 100) : 0;
  return {
    weekKey: wi.key, final: wi.final, days, completed, score, possible: possible,
    percent, average, pass: PASS, weight: WEIGHT,
    qualifies: wi.final && percent >= PASS,
    status: wi.final ? (percent >= PASS ? "qualified" : "not_qualified") : (completed ? "in_progress" : "not_started"),
    prize: { amount: PRIZE, currency: CURRENCY, label: PRIZE_LABEL }
  };
}

function leaders(d, wi, limit = 20) {
  const map = new Map();
  for (const a of d.items) {
    if (a.weekKey !== wi.key || a.status !== "submitted") continue;
    let row = map.get(a.uid);
    if (!row) { row = { id: a.uid, name: a.name, form: a.form, score: 0, completed: 0, possible: Q.days * QUESTIONS }; map.set(a.uid, row); }
    row.score += a.score; row.completed++;
  }
  return [...map.values()].map(r => {
    const percent = wi.final ? Math.round(r.score / r.possible * 100) : Math.round(r.score / (r.completed * QUESTIONS) * 100);
    return Object.assign(r, { percent, qualifies: wi.final && r.completed === Q.days && percent >= PASS });
  }).sort((a, b) => b.percent - a.percent || b.completed - a.completed || a.name.localeCompare(b.name)).slice(0, limit);
}

async function teacherWeek() {
  const wi = weekInfo();
  const d = await getData();
  let key = wi.key;
  if (!wi.final) key = dateForDay(wi.key, -7);
  const w = weekFromKey(key);

  const students = (await auth.getUsers()).filter(u => !isNonStudent(u));
  const qualifiers = [];
  for (const u of students) {
    const s = summary(d, u.id, w);
    if (s.final && s.percent >= PASS && s.completed === Q.days) {
      qualifiers.push({ studentId: u.id, name: u.name, form: u.form || 0, percent: s.percent, score: s.score, total: s.possible });
    }
  }
  qualifiers.sort((a, b) => b.percent - a.percent || a.name.localeCompare(b.name));
  return { weekKey: key, weekLabel: "Week of " + key, final: w.final, qualifiers, pass: PASS, prize: { amount: PRIZE, currency: CURRENCY, label: PRIZE_LABEL } };
}
async function qualifier(studentId, weekKey) {
  const w = weekFromKey(weekKey);
  if (!w.final && w.key !== weekInfo().key) return null;
  const d = await getData(), s = summary(d, String(studentId), w);
  const u = await auth.userById(String(studentId));
  if (!u || isNonStudent(u) || !s.final || s.completed !== Q.days || s.percent < PASS) return null;
  return { studentId: u.id, name: u.name, form: u.form || 0, percent: s.percent, score: s.score, total: s.possible, weekKey: w.key };
}

const SYSTEM = "You write fair, curriculum-based multiple-choice quizzes for Zambian secondary school students (ECZ O-Level, Forms 1-4). Questions must test understanding, reasoning and application, not trivia or trick knowledge. Every question must have one clearly correct answer and three plausible but wrong options. Use simple, precise English and familiar Zambian contexts where natural. All questions must be answerable from the stated form's syllabus topics. Do not use markdown or LaTeX. Return only the requested JSON.";

function promptFor(subject, form, list, seedHex, count) {
  const total = Number(count) || QUESTIONS;
  const pickCount = Math.min(list.length, subject.hard ? 18 : 13);
  const chosen = pick(list, pickCount).map(t => {
    if (t.parentTitle) return "- " + t.t + " (" + t.c + " subtopic under " + t.parentCode + " " + t.parentTitle + ")";
    return "- " + t.t + (t.c ? " (" + t.c + ")" : "");
  }).join("\n");
  const styles = ["real-life Zambian scenario", "short calculation or data interpretation", "cause-and-effect", "compare/contrast", "common mistake to avoid", "apply a rule to a new situation"];
  // seed used only to vary prompt emphasis for this student; it never selects from a stored question bank
  const n = parseInt(String(seedHex || "0").slice(0, 8), 16) || 0;
  const style = styles[n % styles.length];
  const angle = styles[(n >> 3) % styles.length];
  const logicalNote = subject.logical
    ? "- Every question must be logical and reasoning-based: give a short scenario, statement, argument, data set or rule and ask the student to infer, deduce, evaluate, compare or apply it. Avoid simple recall or definition-only questions.\n"
    : "";
  const hardNote = subject.hard
    ? "- Make this quiz genuinely challenging and thought-provoking: most questions should need at least two or three thinking steps, careful analysis, dialogue or data interpretation, or a calculation before choosing an answer. Use subtle, plausible distractors based on common misconceptions. Avoid straightforward recall, one-step questions and obvious wrong options. Keep every question fair, unambiguous and solvable from the syllabus.\n"
    : "";
  const ictNote = subject.id === "ict"
    ? "- For ICT, include practical scenarios such as file management, online safety, digital tools, spreadsheets, databases, networking, website design and troubleshooting. At least half the questions must require reasoning from a scenario, data, rule or comparison rather than recalling a definition. Cover the newer topics and subtopics listed above.\n"
    : "";
  return "Create exactly " + total + " multiple-choice questions for " + subject.name + ", Form " + form + ".\n\n"
    + "Syllabus topics to draw from:\n" + chosen + "\n\n"
    + "Personalisation note (same syllabus/form, but make this student's set distinct): emphasise " + style + " questions and include at least one " + angle + " question. Use fresh wording and numbers; do not copy common textbook examples.\n\n"
    + "Rules:\n"
    + "- Test logical thinking and competent application of the syllabus, including short calculations, scenarios, interpretation or cause-and-effect where suitable.\n"
    + logicalNote
    + hardNote
    + ictNote
    + "- Vary the topics and style. Do not make all questions definitions.\n"
    + "- Keep each question and option short and clear.\n"
    + "- Use exactly 4 options per question.\n"
    + "- answer must be the 0-based index of the correct option.\n"
    + "- explanation must be one short sentence.\n\n"
    + "Return only JSON in this shape: {\"questions\":[{\"topic\":\"...\",\"prompt\":\"...\",\"options\":[\"A\",\"B\",\"C\",\"D\"],\"answer\":0,\"explanation\":\"...\"}]}";
}

function normaliseAnswer(q) {
  let a = q.answer;
  if (typeof a === "string") {
    const t = a.trim().toUpperCase(), letter = t.match(/^[A-D](?![A-Z])/);
    if (letter) return letter[0].charCodeAt(0) - 65;
    a = Number(t);
  }
  if (!Number.isInteger(a)) {
    a = q.correctIndex !== undefined ? Number(q.correctIndex) : q.correct !== undefined ? Number(q.correct) : NaN;
  }
  return Number.isInteger(a) ? a : -1;
}
function cleanQuestion(q) {
  if (!q || typeof q.prompt !== "string" || !Array.isArray(q.options)) return null;
  const options = q.options.map(o => String(o || "").replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 4);
  const answer = normaliseAnswer(q);
  if (options.length !== 4 || answer < 0 || answer > 3) return null;
  if (new Set(options.map(o => o.toLowerCase())).size !== 4) return null;
  return {
    topic: String(q.topic || "Syllabus").replace(/\s+/g, " ").trim().slice(0, 80),
    prompt: q.prompt.replace(/\s+/g, " ").trim().slice(0, 700),
    options: options.map(o => o.slice(0, 260)),
    answer,
    explanation: String(q.explanation || "Review this topic and the reason for the correct answer.").replace(/\s+/g, " ").trim().slice(0, 500)
  };
}

function parseQuestions(text) {
  let raw = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const parsed = parseJsonSafe(raw);
  if (!parsed.ok) throw new Error("bad quiz JSON: " + parsed.error);
  const obj = parsed.value;
  const list = Array.isArray(obj) ? obj : obj.questions;
  if (!Array.isArray(list)) throw new Error("bad quiz JSON");
  return list.map(cleanQuestion).filter(Boolean);
}

const MAX_OVERLAP = 3; // cap overlapping questions between any two students in same form/subject/day
const MAX_GEN_ATTEMPTS = 3;

function normPrompt(p){ return String(p||"").toLowerCase().replace(/\s+/g," ").trim(); }
function overlapCount(a, b){
  const A = new Set((a||[]).map(q=>normPrompt(q.prompt)));
  let n=0; (b||[]).forEach(q=>{ if(A.has(normPrompt(q.prompt))) n++; });
  return n;
}
function maxOverlap(candidate, others){
  let max = 0;
  for (const o of others) {
    const qs = Array.isArray(o.questions)?o.questions:(o.questions||[]);
    if (!qs.length) continue;
    const n = overlapCount(candidate, qs);
    if (n > max) max = n;
  }
  return max;
}
function violatesOverlap(candidate, others){
  return maxOverlap(candidate, others) > MAX_OVERLAP;
}

async function generateQuiz(subject, form, list, seedHex, avoidSets) {
  let last = [];
  let best = null; // { out, overlap } lowest-overlap valid 10-question set
  const recentSets = (avoidSets || []).slice(0, 20); // most recent 20 attempts = up to 200 questions for overlap check
  for (let i = 0; i < MAX_GEN_ATTEMPTS; i++) {
    // seed varies prompt emphasis only; questions are always AI-generated via generate()
    const avoidPrompts = [];
    for (const row of recentSets) {
      const qs = Array.isArray(row.questions) ? row.questions : (row.questions || []);
      for (const q of qs) { const p = normPrompt(q && q.prompt); if (p) avoidPrompts.push(p); }
    }
    // prompt gets only the most recent 40 prompts for this form/subject/day (rows are DESC)
    const avoid = Array.from(new Set(avoidPrompts)).slice(0, 40).map((p) => "- " + p).join("\n");
    const user = promptFor(subject, form, list, seedFor(seedHex, i, subject.id, form, "prompt"))
      + (avoid ? ("\n\nDo NOT reuse these question prompts:\n" + avoid) : "");
    const text = await generate({ system: SYSTEM, user, json: true, maxOutputTokens: 6000, temperature: i ? 0.45 : 0.7 });
    last = parseQuestions(text);
    const seen = new Set(), out = [];
    for (const q of last) {
      const k = normPrompt(q.prompt);
      if (!k || seen.has(k)) continue;
      seen.add(k); out.push(q);
      if (out.length === QUESTIONS) break;
    }
    if (out.length === QUESTIONS) {
      const ov = maxOverlap(out, recentSets);
      if (!best || ov < best.overlap) best = { out, overlap: ov };
      if (ov <= MAX_OVERLAP) return out;
      // overlap too high -> regenerate (capped)
    }
  }
  // if all attempts exceeded overlap cap, return lowest-overlap valid set (never fail student for overlap)
  if (best) return best.out;
  // final fallback: return best valid set we got rather than failing student
  if (last && last.length) {
    const seen = new Set(), out = [];
    for (const q of last) { const k = normPrompt(q.prompt); if (!k || seen.has(k)) continue; seen.add(k); out.push(q); if (out.length === QUESTIONS) break; }
    if (out.length === QUESTIONS) return out;
  }
  const e = new Error("The AI did not return ten usable questions. Please try again.");
  e.status = 502;
  throw e;
}

async function weekendQuestions(subjectId, form, count) {
  const subject = SUBJECTS.find(s => String(s.id) === String(subjectId || ""));
  if (!subject) return null;
  const f = FORMS.includes(Number(form)) ? Number(form) : 4;
  const list = topicsFor(subject, f);
  if (!list.length) return null;
  const total = Math.max(2, Math.min(10, Number(count) || 5));
  const seed = crypto.randomBytes(8).toString("hex");
  const text = await generate({
    system: SYSTEM,
    user: promptFor(subject, f, list, seed, total),
    json: true, maxOutputTokens: Math.max(2048, total * 450), temperature: 0.7,
    deadline: Date.now() + 20000
  });
  const questions = parseQuestions(text).slice(0, total);
  if (questions.length < 2) return null;
  return { subject: { id: subject.id, name: subject.name }, questions };
}

async function start(req, res, me, b) {
  if (isNonStudent(me)) return json(res, 403, { error: "Non-student accounts cannot take student quizzes." });
  const wi = weekInfo();
  if (!wi.isQuizDay) return json(res, 400, { error: "There is no new quiz today. " + (wi.dayIndex === 4 ? "Friday is consolidation day." : "The next quiz is on Monday."), week: summary(await getData(), me.id, wi) });
  if (!wi.subject) return json(res, 500, { error: "The quiz schedule is not available." });
  const lim = await limitPair(req, me.id, "quiz-start", 8, 36e5, 60, 36e5);
  if (lim.limited) return json(res, 429, { error: "You have tried to start the quiz too many times. Please try again later." });

  const old = await attemptForDate(null, me.id, wi.today, wi.subject.id);
  if (old && old.status !== "submitted") return json(res, 200, { attempt: publicAttempt(old), week: summary(await getData(), me.id, wi) });
  if (old && old.status === "submitted") {
    const left = retakesRemaining(wi.subject, old);
    if (left <= 0) return json(res, 200, { already: true, attempt: publicResultFor(wi.subject, old), result: publicResultFor(wi.subject, old), week: summary(await getData(), me.id, wi) });
  }

  let form = Number(me.form) || 0;
  if (!form) form = Number(b.form) || 0;
  if (!FORMS.includes(form)) return json(res, 400, { error: "Please choose your form before starting.", needsForm: true });
  const user = await auth.userById(me.id);
  if (user && !user.form) { await auth.setForm(me.id, form); me.form = form; }

  const list = topicsFor(wi.subject, form);
  if (!list.length) return json(res, 400, { error: "No syllabus topics were found for that subject and form." });

  // per-student deterministic seed (user+date+subject+form); retakes get a fresh seed
  const retakeNum = old ? seedRetakeCount(old.seed) + 1 : 0;
  const genSeed = old ? seedFor(me.id, wi.today, wi.subject.id, form, "retake-" + retakeNum) : seedFor(me.id, wi.today, wi.subject.id, form, 0);
  const baseSeed = old ? genSeed + ":retake-" + retakeNum : genSeed;
  let questions;
  try {
    const others = await attemptsForDateSubject(wi.today, wi.subject.id, form);
    const avoid = [];
    for (const o of others) {
      const qs = Array.isArray(o.questions)?o.questions:(o.questions||[]);
      for (const q of qs) avoid.push(normPrompt(q.prompt));
    }
    const avoidOthers = old ? others : others.filter(o=>String(o.user_id)!==String(me.id));
    questions = await generateQuiz(wi.subject, form, list, baseSeed, avoidOthers);
  }
  catch (e) {
    console.error("Quiz generation failed:", e && e.message);
    return json(res, e.status === 429 ? 429 : 502, { error: e.status === 429 ? "The AI is busy right now. Please try again in a minute." : "The quiz could not be prepared. Please try again." });
  }

  let stored = null;
  if (old) {
    try {
      const updated = await db.one(
        `UPDATE quiz_attempts
         SET form=$3, status='draft', questions=$4::jsonb, answers='[]'::jsonb, score=0, total=$5, percent=0, points=0, seed=$6, created_at=now(), submitted_at=NULL
         WHERE id=$1 AND user_id=$2 AND status='submitted'
         RETURNING *`,
        [old.id, String(me.id), form, JSON.stringify(questions), QUESTIONS, baseSeed]
      );
      if (updated) {
        if (Number(old.points) > 0) {
          const p = await auth.award(me.id, -Number(old.points));
          if (typeof p === "number") me.points = p;
        }
        stored = rowToAttempt(updated);
      }
    } catch (e) {
      console.error("Quiz retake save failed:", e && e.message);
      return json(res, 500, { error: "Could not prepare your retake. Please try again." });
    }
    if (!stored) {
      const current = await attemptForDate(null, me.id, wi.today, wi.subject.id);
      if (!current) return json(res, 500, { error: "Could not prepare the quiz. Please try again." });
      if (current.status === "submitted") return json(res, 200, { already: true, attempt: publicResultFor(wi.subject, current), result: publicResultFor(wi.subject, current), week: summary(await getData(), me.id, wi) });
      stored = current;
    }
  } else {
    const item = {
      id: rid(10), uid: me.id, name: me.name, form, date: wi.today, weekKey: wi.key, dayIndex: wi.dayIndex,
      subjectId: wi.subject.id, subjectName: wi.subject.name, status: "draft", questions,
      answers: [], score: 0, total: QUESTIONS, percent: 0, points: 0, seed: baseSeed, createdAt: Date.now()
    };
    try {
      await db.query(
        `INSERT INTO quiz_attempts (id,user_id,user_name,form,quiz_date,week_key,day_index,subject_id,subject_name,status,questions,answers,score,total,percent,points,seed,created_at)
         VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,'draft',$10::jsonb,'[]'::jsonb,0,$11,0,0,$12,now())
         ON CONFLICT (user_id, quiz_date, subject_id) DO NOTHING`,
        [item.id, item.uid, item.name, item.form, item.date, item.weekKey, item.dayIndex, item.subjectId, item.subjectName, JSON.stringify(item.questions), QUESTIONS, item.seed]
      );
    } catch (e) {
      console.error("Quiz save failed:", e && e.message);
      return json(res, 500, { error: "Could not save the quiz. Please try again." });
    }
    // Source of truth: stored row
    stored = await attemptForDate(null, me.id, wi.today, wi.subject.id);
    if (!stored) return json(res, 500, { error: "Could not prepare the quiz. Please try again." });
  }
  json(res, 200, { attempt: publicAttempt(stored), week: summary(await getData(), me.id, wi), form, points: me.points || 0 });
}

async function submit(req, res, me, b) {
  if (isNonStudent(me)) return json(res, 403, { error: "Non-student accounts cannot take student quizzes." });
  const lim = await limitPair(req, me.id, "quiz-submit", 10, 36e5, 60, 36e5);
  if (lim.limited) return json(res, 429, { error: "Too many attempts. Please try again later." });
  const id = String(b.quizId || "").slice(0, 80);
  const answers = Array.isArray(b.answers) ? b.answers : [];
  const row = await db.one("SELECT * FROM quiz_attempts WHERE id=$1 AND user_id=$2", [id, String(me.id)]);
  if (!row) return json(res, 404, { error: "That quiz was not found. Please reload and try again." });
  const item = rowToAttempt(row);
  if (item.status === "submitted") {
    const d = await getData();
    return json(res, 200, { result: publicResultFor(subjectForAttempt(item), item), week: summary(d, me.id, weekFromKey(item.weekKey)), points: me.points || 0, already: true });
  }
  if (!Array.isArray(item.questions) || item.questions.length !== QUESTIONS) return json(res, 400, { error: "This quiz is incomplete. Please start a new one." });
  const durationMs = attemptDurationMs(item);
  const deadline = durationMs > 0 ? (Number(item.createdAt) || 0) + durationMs : 0;
  const now = Date.now();
  const normOne = a => {
    if (a === null || a === undefined || a === "") return -1;
    const n = Number(a);
    return Number.isInteger(n) && n >= 0 && n <= 3 ? n : -1;
  };
  const parsed = answers.map(normOne);
  let timedOut = false;
  let normal;
  if (durationMs > 0 && now >= deadline) {
    timedOut = true;
    if (now > deadline + 30000) {
      normal = new Array(QUESTIONS).fill(-1);
    } else {
      normal = new Array(QUESTIONS).fill(-1);
      for (let i = 0; i < Math.min(QUESTIONS, parsed.length); i++) if (parsed[i] >= 0) normal[i] = parsed[i];
    }
  } else {
    if (answers.length !== QUESTIONS) return json(res, 400, { error: "Please answer all " + QUESTIONS + " questions before submitting." });
    if (parsed.some(a => a < 0)) return json(res, 400, { error: "One or more answers are invalid. Please check them and submit again." });
    normal = parsed;
  }

  const correct = item.questions.reduce((n, q, i) => n + (normal[i] === q.answer ? 1 : 0), 0);
  const score = correct;
  const percent = Math.round(correct / QUESTIONS * 100);
  const pointsAward = correct * (Q.pointsPerCorrect || 1);

  // atomic: only mark submitted once; never re-award points
  const updated = await db.one(
    `UPDATE quiz_attempts
     SET answers=$3::jsonb, score=$4, total=$5, percent=$6, points=$7, status='submitted', submitted_at=now()
     WHERE id=$1 AND user_id=$2 AND status='draft'
     RETURNING *`,
    [id, String(me.id), JSON.stringify(normal), score, QUESTIONS, percent, pointsAward]
  );
  if (!updated) {
    const again = await db.one("SELECT * FROM quiz_attempts WHERE id=$1 AND user_id=$2", [id, String(me.id)]);
    const done = again ? rowToAttempt(again) : item;
    const d = await getData();
    return json(res, 200, { already: true, result: publicResultFor(subjectForAttempt(done), done), week: summary(d, me.id, weekFromKey(done.weekKey)), points: me.points || 0 });
  }
  const finalItem = rowToAttempt(updated);
  const points = finalItem.points ? await auth.award(me.id, finalItem.points) : (me.points || 0);
  me.points = points;
  const d = await getData();
  const wi = weekFromKey(finalItem.weekKey);
  json(res, 200, { result: publicResultFor(subjectForAttempt(finalItem), finalItem), week: summary(d, me.id, wi), points, weekLeaders: leaders(d, wi, 20), timedOut });
}

async function handle(req, res, me, url, b, method) {
  const u = new URL(url, "http://x");
  if (u.pathname !== "/api/community" || u.searchParams.get("view") !== "quiz") return false;
  await auth.ensureLoaded();
  if (!me) { json(res, 401, { error: "Please log in first" }); return true; }
  const lim = await limitPair(req, me.id, method === "POST" ? "quiz-action" : "quiz-view", 60, 60000, 240, 60000);
  if (lim.limited) { json(res, 429, { error: "Too many requests. Please wait a moment." }); return true; }
  if (method === "GET") {
    const d = await getData(), wi = weekInfo();
    const attempt = wi.subject ? await attemptForDate(d, me.id, wi.today, wi.subject.id) : null;
    const current = attempt ? (attempt.status === "draft" ? publicAttempt(attempt) : publicResultFor(wi.subject, attempt)) : null;
    json(res, 200, {
      config: { questions: QUESTIONS, days: Q.days, weight: WEIGHT, pass: PASS, prize: { amount: PRIZE, currency: CURRENCY, label: PRIZE_LABEL }, pointsPerCorrect: Q.pointsPerCorrect || 1, durationMinutes: durationMinutesFor(null) },
      today: { date: wi.today, dayIndex: wi.dayIndex, day: DAY_NAMES[wi.dayIndex], quizDay: wi.isQuizDay, final: wi.final, subject: pubSubject(wi.subject), durationMinutes: wi.subject ? durationMinutesFor(wi.subject) : 0 },
      schedule: schedule(wi.key), week: summary(d, me.id, wi), attempt: current,
      leaders: leaders(d, wi, 20), form: me.form || 0, forms: FORMS, needsForm: !me.form,
      points: me.points || 0, teacher: auth.isTeacher(me)
    });
    return true;
  }
  if (method === "POST") {
    if (b.action === "startQuiz") { await start(req, res, me, b); return true; }
    if (b.action === "submitQuiz") { await submit(req, res, me, b); return true; }
    json(res, 400, { error: "Unknown quiz action" }); return true;
  }
  json(res, 405, { error: "Not allowed" }); return true;
}

module.exports = { handle, teacherWeek, qualifier, weekInfo, summary, schedule, getData, parseQuestions, weekendQuestions };
