/* Daily curriculum quizzes. Quizzes run Monday to Thursday, one subject per
   day, with ten AI-generated multiple-choice questions. Each day is worth 25%
   of the weekly result. Friday is consolidation day; an 80% weekly result
   qualifies for the configured prize. Questions are personalised per student
   but follow the same subject, form and difficulty rules. */
const crypto = require("crypto"), fs = require("fs"), path = require("path"), vm = require("vm");
const auth = require("./auth.js"), SITE = require("./public/data/site.js"), { generate } = require("./gemini.js");

const Q = SITE.quiz, DAY = 864e5, TZ = 2 * 60 * 60 * 1000;
const SUBJECTS = Q.subjects, FORMS = SITE.forms;
const PASS = Q.pass, QUESTIONS = Q.questions, WEIGHT = Q.weight;
const PRIZE = SITE.prize.amount, CURRENCY = SITE.prize.currency, PRIZE_LABEL = SITE.prize.label;
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const rid = n => crypto.randomBytes(n).toString("hex");
const starts = new Map();
function limited(k, max, ms) { const n = Date.now(), a = (starts.get(k) || []).filter(t => n - t < ms); a.push(n); starts.set(k, a); return a.length > max; }
const json = (res, s, o) => { res.writeHead(s, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(o)); };
const iso = d => d.toISOString().slice(0, 10);

let TOPIC_DATA = null;
function topics() {
  if (TOPIC_DATA) return TOPIC_DATA;
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "public/data/topics.js"), "utf8"), box);
  TOPIC_DATA = box.window.MS_DATA;
  return TOPIC_DATA;
}

const ACCOUNT_TOPIC = /account|ledger|prime entry|trial balance|capital and revenue|financial statement|ratio|reconciliation|control account|partnership|incomplete records|manufacturing|data processing|business transaction|ethics/i;
function topicsFor(subject, form) {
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
    subject: idx < Q.days ? subjectFor(weekNo, idx) : null,
    weekNo
  };
}
function weekFromKey(key) {
  const ts = Date.parse(key + "T00:00:00+02:00"), w = weekInfo(isFinite(ts) ? ts : Date.now());
  if (w.key < weekInfo().key) w.final = true;
  return w;
}
function subjectFor(weekNo, dayIndex) {
  const n = SUBJECTS.length, start = ((weekNo * Q.days) % n + n) % n;
  return SUBJECTS[(start + dayIndex) % n];
}
function dateForDay(weekKey, dayIndex) {
  return iso(new Date(Date.parse(weekKey + "T00:00:00Z") + dayIndex * DAY));
}
function pubSubject(s) { return s ? { id: s.id, name: s.name } : null; }
function schedule(weekKey) {
  const wi = weekFromKey(weekKey), out = [];
  for (let i = 0; i < Q.days; i++) out.push({ day: DAY_NAMES[i], date: dateForDay(weekKey, i), subject: pubSubject(subjectFor(wi.weekNo, i)) });
  return out;
}

async function getData() {
  const d = await auth.read("quiz.json", { items: [] });
  return d && Array.isArray(d.items) ? d : { items: [] };
}
async function saveData(d) {
  const cut = Date.now() - 84 * DAY;
  d.items = d.items.filter(x => x.createdAt >= cut);
  if (d.items.length > 3000) d.items.length = 3000;
  await auth.store("quiz.json", d);
}
const attemptForDate = (d, uid, date) => d.items.find(x => x.uid === uid && x.date === date) || null;

function publicQuestions(item) {
  return (item.questions || []).map((q, i) => ({ n: i + 1, topic: q.topic, prompt: q.prompt, options: q.options }));
}
function publicAttempt(item) {
  return {
    id: item.id, date: item.date, weekKey: item.weekKey, dayIndex: item.dayIndex, status: item.status,
    subject: { id: item.subjectId, name: item.subjectName }, form: item.form,
    total: item.questions.length, questions: publicQuestions(item)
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

  const students = Object.values(auth.getUsers()).filter(u => !auth.isTeacher(u));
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
  const u = auth.userById(String(studentId));
  if (!u || auth.isTeacher(u) || !s.final || s.completed !== Q.days || s.percent < PASS) return null;
  return { studentId: u.id, name: u.name, form: u.form || 0, percent: s.percent, score: s.score, total: s.possible, weekKey: w.key };
}

const SYSTEM = "You write fair, curriculum-based multiple-choice quizzes for Zambian secondary school students (ECZ O-Level, Forms 1-4). Questions must test understanding, reasoning and application, not trivia or trick knowledge. Every question must have one clearly correct answer and three plausible but wrong options. Use simple, precise English and familiar Zambian contexts where natural. All questions must be answerable from the stated form's syllabus topics. Do not use markdown or LaTeX. Return only the requested JSON.";

function promptFor(subject, form, list) {
  const chosen = pick(list, 13).map(t => "- " + t.t + (t.c ? " (" + t.c + ")" : "")).join("\n");
  return "Create exactly " + QUESTIONS + " multiple-choice questions for " + subject.name + ", Form " + form + ".\n\n"
    + "Syllabus topics to draw from:\n" + chosen + "\n\n"
    + "Rules:\n"
    + "- Test logical thinking and competent application of the syllabus, including short calculations, scenarios, interpretation or cause-and-effect where suitable.\n"
    + "- Each question must be fair and unambiguous, with exactly one correct answer and three realistic distractors.\n"
    + "- Do not repeat a question, and cover as many of the listed topics as possible.\n"
    + "- Keep each question and option concise. Use plain text only: no markdown, no LaTeX, no letters like A) inside the option text.\n"
    + "- The explanation must briefly say why the correct answer is right and why the main distractor is wrong.\n\n"
    + 'Return only JSON in this shape: {"questions":[{"topic":"topic name","prompt":"question text","options":["option 0","option 1","option 2","option 3"],"answer":0,"explanation":"short explanation"}]}';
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
    explanation: String(q.explanation || "").replace(/\s+/g, " ").trim().slice(0, 500)
  };
}
function parseQuestions(text) {
  let obj;
  try { obj = JSON.parse(text); }
  catch {
    const a = text.indexOf("{"), b = text.lastIndexOf("}");
    if (a < 0 || b < a) return [];
    try { obj = JSON.parse(text.slice(a, b + 1)); } catch { return []; }
  }
  const list = Array.isArray(obj) ? obj : obj && Array.isArray(obj.questions) ? obj.questions : [];
  return list.map(cleanQuestion).filter(Boolean);
}

async function generateQuiz(subject, form, list) {
  let last = [];
  for (let i = 0; i < 2; i++) {
    const text = await generate({ system: SYSTEM, user: promptFor(subject, form, list), json: true, maxOutputTokens: 6000, temperature: i ? 0.45 : 0.65 });
    last = parseQuestions(text);
    const seen = new Set(), out = [];
    for (const q of last) {
      const k = q.prompt.toLowerCase();
      if (!seen.has(k)) { seen.add(k); out.push(q); }
      if (out.length === QUESTIONS) break;
    }
    if (out.length === QUESTIONS) return out;
  }
  const e = new Error("The AI did not return ten usable questions. Please try again.");
  e.status = 502;
  throw e;
}

async function start(req, res, me, b) {
  const wi = weekInfo();
  if (!wi.isQuizDay) return json(res, 400, { error: "There is no new quiz today. " + (wi.dayIndex === 4 ? "Friday is consolidation day." : "The next quiz is on Monday."), week: summary(await getData(), me.id, wi) });
  if (!wi.subject) return json(res, 500, { error: "The quiz schedule is not available." });
  if (limited("start" + me.id, 8, 36e5)) return json(res, 429, { error: "You have tried to start the quiz too many times. Please try again later." });
  const d = await getData(), old = attemptForDate(d, me.id, wi.today);
  if (old) {
    if (old.status === "submitted") return json(res, 409, { error: "You have already completed today's quiz.", attempt: publicResult(old), week: summary(d, me.id, wi) });
    return json(res, 200, { attempt: publicAttempt(old), week: summary(d, me.id, wi) });
  }

  let form = Number(me.form) || 0;
  if (!form) form = Number(b.form) || 0;
  if (!FORMS.includes(form)) return json(res, 400, { error: "Please choose your form before starting.", needsForm: true });
  const user = auth.userById(me.id);
  if (user && !user.form) { user.form = form; await auth.store("users.json", auth.getUsers()); me.form = form; }

  const list = topicsFor(wi.subject, form);
  if (!list.length) return json(res, 400, { error: "No syllabus topics were found for that subject and form." });

  let questions;
  try { questions = await generateQuiz(wi.subject, form, list); }
  catch (e) {
    console.error("Quiz generation failed:", e && e.message);
    return json(res, e.status === 429 ? 429 : 502, { error: e.status === 429 ? "The AI is busy right now. Please try again in a minute." : "The quiz could not be prepared. Please try again." });
  }

  const item = {
    id: rid(10), uid: me.id, name: me.name, form, date: wi.today, weekKey: wi.key, dayIndex: wi.dayIndex,
    subjectId: wi.subject.id, subjectName: wi.subject.name, status: "draft", questions,
    answers: [], score: 0, total: QUESTIONS, percent: 0, points: 0, createdAt: Date.now()
  };
  d.items.push(item);
  await saveData(d);
  json(res, 200, { attempt: publicAttempt(item), week: summary(d, me.id, wi), form, points: me.points || 0 });
}

async function submit(req, res, me, b) {
  const id = String(b.quizId || ""), answers = Array.isArray(b.answers) ? b.answers : [];
  const d = await getData(), item = d.items.find(x => x.id === id && x.uid === me.id);
  if (!item) return json(res, 404, { error: "That quiz was not found. Please reload and try again." });
  if (item.status === "submitted") return json(res, 200, { result: publicResult(item), week: summary(d, me.id, weekFromKey(item.weekKey)), points: me.points || 0, already: true });
  if (item.questions.length !== QUESTIONS) return json(res, 400, { error: "This quiz is incomplete. Please start a new one." });
  if (answers.length !== QUESTIONS) return json(res, 400, { error: "Please answer all " + QUESTIONS + " questions before submitting." });
  const normal = answers.map(a => Number(a));
  if (normal.some(a => !Number.isInteger(a) || a < 0 || a > 3)) return json(res, 400, { error: "One or more answers are invalid. Please check them and submit again." });

  const correct = item.questions.reduce((n, q, i) => n + (normal[i] === q.answer ? 1 : 0), 0);
  item.answers = normal;
  item.score = correct;
  item.total = QUESTIONS;
  item.percent = Math.round(correct / QUESTIONS * 100);
  item.points = correct * (Q.pointsPerCorrect || 1);
  item.status = "submitted";
  item.submittedAt = Date.now();
  const points = item.points ? await auth.award(me.id, item.points) : (me.points || 0);
  me.points = points;
  await saveData(d);
  const wi = weekFromKey(item.weekKey);
  json(res, 200, { result: publicResult(item), week: summary(d, me.id, wi), points, weekLeaders: leaders(d, wi, 20) });
}

async function handle(req, res, me, url, b, method) {
  const u = new URL(url, "http://x");
  if (u.pathname !== "/api/community" || u.searchParams.get("view") !== "quiz") return false;
  await auth.ensureLoaded();
  if (!me) { json(res, 401, { error: "Please log in first" }); return true; }
  if (method === "GET") {
    const d = await getData(), wi = weekInfo(), attempt = attemptForDate(d, me.id, wi.today);
    const current = attempt ? (attempt.status === "draft" ? publicAttempt(attempt) : publicResult(attempt)) : null;
    json(res, 200, {
      config: { questions: QUESTIONS, days: Q.days, weight: WEIGHT, pass: PASS, prize: { amount: PRIZE, currency: CURRENCY, label: PRIZE_LABEL }, pointsPerCorrect: Q.pointsPerCorrect || 1 },
      today: { date: wi.today, dayIndex: wi.dayIndex, day: DAY_NAMES[wi.dayIndex], quizDay: wi.isQuizDay, final: wi.final, subject: pubSubject(wi.subject) },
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

module.exports = { handle, teacherWeek, qualifier, weekInfo, summary, schedule, getData };
