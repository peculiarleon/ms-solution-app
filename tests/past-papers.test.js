"use strict";
process.env.DATABASE_URL = "";
process.env.DATABASE_URL_POOLED = "";
process.env.POSTGRES_URL = "";
process.env.JWT_SECRET = "test-secret";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function paperRow(id, status, overrides) {
  return Object.assign({
    id, subject_id: "math", form: 1, year: 2026, paper_number: 1,
    title: status === "published" ? "Published paper" : "Draft paper",
    source_note: "", file_kind: "pdf", file_url: "",
    file_data: status === "published" ? Buffer.from("%PDF-1.4 test") : null,
    file_size: status === "published" ? 13 : 0,
    status, created_by: "teacher", created_at: null
  }, overrides || {});
}
function questionRow(id, paperId, status, overrides) {
  return Object.assign({
    id, paper_id: paperId, question_number: id - 10, topic_id: "math:1:1.1",
    text: "Question " + id, marks: 5, marking_scheme: "Scheme " + id, status
  }, overrides || {});
}
function makeStore() {
  return {
    papers: [paperRow(1, "published"), paperRow(2, "draft")],
    questions: [questionRow(11, 1, "published"), questionRow(12, 1, "draft"), questionRow(21, 2, "published")],
    nextPaper: 3,
    nextQuestion: 30,
    calls: []
  };
}
function makeDb(store) {
  async function query(sql, params = []) {
    const s = String(sql);
    store.calls.push({ sql: s, params });
    if (s.includes("FROM past_papers p WHERE p.status='published'")) {
      let rows = store.papers.filter(p => p.status === "published");
      if (params[0]) rows = rows.filter(p => p.subject_id === params[0]);
      if (params[1]) rows = rows.filter(p => Number(p.form) === Number(params[1]));
      if (params[2]) rows = rows.filter(p => Number(p.year) === Number(params[2]));
      return { rows: rows.map(p => Object.assign({}, p, { has_file: !!p.file_data, question_count: store.questions.filter(q => q.paper_id === p.id && q.status === "published").length })), rowCount: rows.length };
    }
    if (s.includes("FROM past_questions WHERE paper_id=$1 AND status='published'")) {
      const rows = store.questions.filter(q => q.paper_id === params[0] && q.status === "published");
      return { rows, rowCount: rows.length };
    }
    if (s.includes("FROM past_papers WHERE id=$1 AND status='published'")) {
      const row = store.papers.find(p => p.id === params[0] && p.status === "published");
      return { rows: row ? [Object.assign({}, row, { has_file: !!row.file_data })] : [], rowCount: row ? 1 : 0 };
    }
    if (s.includes("SELECT q.marking_scheme FROM past_questions q JOIN past_papers p")) {
      const q = store.questions.find(x => x.id === params[0] && x.status === "published");
      const p = q && store.papers.find(x => x.id === q.paper_id && x.status === "published");
      return { rows: p && q ? [{ marking_scheme: q.marking_scheme }] : [], rowCount: p && q ? 1 : 0 };
    }
    if (s.includes("SELECT q.id, q.question_number, q.topic_id, q.text, q.marks, p.id AS paper_id")) {
      const ids = params[0] || [];
      const rows = store.questions.filter(q => q.status === "published" && ids.includes(q.topic_id))
        .map(q => { const p = store.papers.find(x => x.id === q.paper_id && x.status === "published"); return p ? Object.assign({}, q, { paper_id: p.id, title: p.title, subject_id: p.subject_id, form: p.form, year: p.year, paper_number: p.paper_number }) : null; })
        .filter(Boolean);
      return { rows, rowCount: rows.length };
    }
    if (s.includes("SELECT file_kind, file_data, file_size FROM past_papers WHERE id=$1 AND status='published'")) {
      const row = store.papers.find(p => p.id === params[0] && p.status === "published");
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (s.includes("FROM past_papers p WHERE") && s.includes("question_count")) {
      const rows = store.papers.map(p => Object.assign({}, p, {
        has_file: !!p.file_data,
        question_count: store.questions.filter(q => q.paper_id === p.id).length
      }));
      return { rows, rowCount: rows.length };
    }
    if (s.includes("FROM past_papers WHERE id=$1") && !s.includes("status='published'")) {
      const row = store.papers.find(p => p.id === params[0]);
      return { rows: row ? [Object.assign({}, row, { has_file: !!row.file_data })] : [], rowCount: row ? 1 : 0 };
    }
    if (s.includes("FROM past_questions WHERE paper_id=$1 ORDER BY question_number")) {
      const rows = store.questions.filter(q => q.paper_id === params[0]);
      return { rows, rowCount: rows.length };
    }
    if (s.startsWith("UPDATE past_papers SET subject_id=")) {
      const [id, subject, form, year, number, title, source, kind, url] = params;
      const row = store.papers.find(p => p.id === id);
      if (!row) return { rows: [], rowCount: 0 };
      Object.assign(row, { subject_id: subject, form, year, paper_number: number, title, source_note: source, file_kind: kind, file_url: url });
      return { rows: [row], rowCount: 1 };
    }
    if (s.startsWith("INSERT INTO past_papers")) {
      const [subject, form, year, number, title, source, kind, url, createdBy] = params;
      const row = paperRow(store.nextPaper++, "draft", { subject_id: subject, form, year, paper_number: number, title, source_note: source, file_kind: kind, file_url: url, file_data: null, file_size: 0, created_by: createdBy });
      store.papers.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (s.startsWith("DELETE FROM past_questions")) {
      store.questions = store.questions.filter(q => q.paper_id !== params[0]);
      return { rows: [], rowCount: 1 };
    }
    if (s.startsWith("INSERT INTO past_questions")) {
      const [paperId, number, topicId, text, marks, scheme, status] = params;
      const row = questionRow(store.nextQuestion++, paperId, status, { question_number: number, topic_id: topicId, text, marks, marking_scheme: scheme });
      store.questions.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (s.includes("UPDATE past_papers SET status=$2::text")) {
      const row = store.papers.find(p => p.id === params[0]);
      if (!row) return { rows: [], rowCount: 0 };
      row.status = params[1];
      return { rows: [row], rowCount: 1 };
    }
    if (s.startsWith("DELETE FROM past_papers")) {
      const before = store.papers.length;
      store.papers = store.papers.filter(p => p.id !== params[0]);
      store.questions = store.questions.filter(q => q.paper_id !== params[0]);
      return { rows: store.papers.length < before ? [{ id: params[0] }] : [], rowCount: before - store.papers.length };
    }
    if (s.startsWith("UPDATE past_papers SET file_kind='pdf'")) {
      const row = store.papers.find(p => p.id === params[0]);
      if (!row) return { rows: [], rowCount: 0 };
      row.file_kind = "pdf"; row.file_data = Buffer.from(params[1]); row.file_size = params[2]; row.file_url = "";
      return { rows: [{ id: row.id, file_size: row.file_size }], rowCount: 1 };
    }
    if (s.includes("SELECT file_kind, file_url, (file_data IS NOT NULL) AS has_file FROM past_papers WHERE id=$1")) {
      const row = store.papers.find(p => p.id === params[0]);
      return { rows: row ? [{ file_kind: row.file_kind, file_url: row.file_url, has_file: !!row.file_data }] : [], rowCount: row ? 1 : 0 };
    }
    throw new Error("unexpected sql: " + s.slice(0, 140));
  }
  return {
    configured: true,
    query,
    async one(sql, params = []) { const r = await query(sql, params); return r.rows[0] || null; },
    async transaction(fn) { return fn({ query }); },
    pool: { async end() {} }
  };
}
function loadServer(opts) {
  opts = opts || {};
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/server.js") || k.includes("/db.js") || k.includes("/auth.js") || k.includes("/rate-limit.js") || k.includes("/gemini.js") || k.includes("/teacher.js") || k.includes("/community.js") || k.includes("/past-papers.js")) delete require.cache[k];
  }
  const store = opts.store || makeStore();
  const db = opts.db || makeDb(store);
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded: true, exports: db };
  const auth = Object.assign({
    who: async () => (opts.user === undefined ? null : opts.user),
    isTeacher: (u) => !!(u && u.teacher),
    handle: async (req, res, url) => {
      if (/^\/api\/me(\?|$)/.test(url)) { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ user: opts.user || null })); return true; }
      return false;
    }
  }, opts.auth || {});
  require.cache[require.resolve("../auth.js")] = { id: require.resolve("../auth.js"), filename: require.resolve("../auth.js"), loaded: true, exports: auth };
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded: true, exports: { async limitPair() { return { limited: !!opts.limited }; } } };
  require.cache[require.resolve("../gemini.js")] = { id: require.resolve("../gemini.js"), filename: require.resolve("../gemini.js"), loaded: true, exports: { generateText: async () => ({ text: "ok" }), generateContent: async () => ({ text: "ok" }), MODEL: "m", LIGHT: "l", DEEP: "d", IMAGE: "", IMAGE_FALLBACK: "" } };
  require.cache[require.resolve("../community.js")] = { id: require.resolve("../community.js"), filename: require.resolve("../community.js"), loaded: true, exports: { handle: async () => false } };
  const server = require("../server.js");
  return { server, store, db };
}
function makeReqRes(url, opts = {}) {
  const headers = Object.assign({ host: "localhost:3000" }, opts.headers || {});
  const req = { method: opts.method || "GET", url, headers, socket: { remoteAddress: "127.0.0.1" }, body: opts.body };
  const res = {
    status: 0, headers: {}, body: "", headersSent: false,
    writeHead(s, h) { this.status = s; this.headers = Object.assign({}, h || {}); this.headersSent = true; },
    setHeader(k, v) { this.headers[k] = v; },
    end(b) { this.body = Buffer.isBuffer(b) ? b : String(b == null ? "" : b); this.headersSent = true; }
  };
  return { req, res };
}
function json(res) { return JSON.parse(res.body.toString() || "{}"); }
function csrf() { return { origin: "http://localhost:3000", cookie: "fs_csrf=t", "x-csrf-token": "t", "content-type": "application/json" }; }
const student = { id: 2, email: "student@example.com", teacher: false };
const teacher = { id: 1, email: "teacher@example.com", teacher: true };

test("past papers schema is additive and cascades questions", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "db.js"), "utf8");
  assert.match(src, /CREATE TABLE IF NOT EXISTS past_papers/);
  assert.match(src, /CREATE TABLE IF NOT EXISTS past_questions/);
  assert.match(src, /REFERENCES past_papers\(id\) ON DELETE CASCADE/);
  assert.match(src, /marking_scheme text NOT NULL DEFAULT ''/);
});

test("student past paper routes require login and reject writes", async () => {
  {
    const { server } = loadServer({ user: null });
    const { req, res } = makeReqRes("/api/past-papers", { method: "GET" });
    await server(req, res);
    assert.equal(res.status, 401);
    assert.equal(res.headers["X-Robots-Tag"], "noindex");
  }
  {
    const { server } = loadServer({ user: student });
    const { req, res } = makeReqRes("/api/past-papers", { method: "POST", body: {}, headers: csrf() });
    await server(req, res);
    assert.equal(res.status, 403);
    assert.equal(res.headers["X-Robots-Tag"], "noindex");
  }
});

test("published listing and detail hide drafts and marking schemes", async () => {
  const { server, store } = loadServer({ user: student });
  const list = makeReqRes("/api/past-papers");
  await server(list.req, list.res);
  assert.equal(list.res.status, 200);
  assert.deepEqual(json(list.res).papers.map(p => p.id), [1]);
  assert.ok(!json(list.res).papers.some(p => p.markingScheme));

  const detail = makeReqRes("/api/past-paper?id=1");
  await server(detail.req, detail.res);
  assert.equal(detail.res.status, 200);
  assert.deepEqual(json(detail.res).questions.map(q => q.id), [11]);
  assert.ok(!Object.prototype.hasOwnProperty.call(json(detail.res).questions[0], "markingScheme"));
  assert.ok(store.calls.some(c => c.sql.includes("SELECT id, question_number, topic_id, topic_scheme, text, marks, status FROM past_questions")));

  const hidden = makeReqRes("/api/past-paper?id=2");
  await server(hidden.req, hidden.res);
  assert.equal(hidden.res.status, 404);

  const scheme = makeReqRes("/api/past-paper/marking-scheme?id=11");
  await server(scheme.req, scheme.res);
  assert.equal(scheme.res.status, 200);
  assert.equal(json(scheme.res).markingScheme, "Scheme 11");

  const hiddenScheme = makeReqRes("/api/past-paper/marking-scheme?id=12");
  await server(hiddenScheme.req, hiddenScheme.res);
  assert.equal(hiddenScheme.res.status, 404);
});

test("PDF file route requires login and returns protected bytes", async () => {
  {
    const { server } = loadServer({ user: null });
    const { req, res } = makeReqRes("/api/past-paper/file?id=1");
    await server(req, res);
    assert.equal(res.status, 401);
  }
  const { server } = loadServer({ user: student });
  const { req, res } = makeReqRes("/api/past-paper/file?id=1");
  await server(req, res);
  assert.equal(res.status, 200);
  assert.equal(res.headers["Content-Type"], "application/pdf");
  assert.equal(res.headers["X-Content-Type-Options"], "nosniff");
  assert.equal(res.headers["X-Robots-Tag"], "noindex");
  assert.match(res.body.toString("latin1"), /%PDF-/);
});

test("related questions resolve legacy topic keys and stay published-only", async () => {
  const pp = require("../past-papers.js");
  assert.equal(pp._test.canonicalTopicId("math:1.1"), "math:1:1.1");
  const { server, store } = loadServer({ user: student });
  const { req, res } = makeReqRes("/api/past-papers/related?topic=math:1.1");
  await server(req, res);
  assert.equal(res.status, 200);
  assert.deepEqual(json(res).items.map(i => i.questionId), [11]);
  const relatedCall = store.calls.filter(c => c.sql.includes("q.topic_id=ANY")).pop();
  assert.deepEqual(relatedCall.params[0], ["math:1:1.1"]);
});

test("real dispatcher path (api/index.js -> server.js) admin+CSRF can create link-only, upload small PDF, add question, publish", async () => {
  const store = makeStore();
  store.papers = [];
  store.questions = [];
  store.nextPaper = 1;
  store.nextQuestion = 1;
  // load through real api entry
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/server.js") || k.includes("/db.js") || k.includes("/auth.js") || k.includes("/rate-limit.js") || k.includes("/gemini.js") || k.includes("/teacher.js") || k.includes("/community.js") || k.includes("/past-papers.js") || k.includes("/roles-core.js") || k.includes("/roles.js") || k.includes("/api/index.js")) delete require.cache[k];
  }
  const db = makeDb(store);
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded: true, exports: db };
  const admin = { id: 99, email: "peculiarleonard@gmail.com", teacher: true, admin: true, account_type: "student", role_status: "" };
  require.cache[require.resolve("../auth.js")] = { id: require.resolve("../auth.js"), filename: require.resolve("../auth.js"), loaded: true, exports: { who: async () => admin, isTeacher: (u) => !!(u && (u.teacher || u.admin)), handle: async () => false } };
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded: true, exports: { async limitPair() { return { limited: false }; } } };
  require.cache[require.resolve("../gemini.js")] = { id: require.resolve("../gemini.js"), filename: require.resolve("../gemini.js"), loaded: true, exports: { generateText: async () => ({ text: "ok" }), generateContent: async () => ({ text: "ok" }), MODEL: "m", LIGHT: "l", DEEP: "d", IMAGE: "", IMAGE_FALLBACK: "" } };
  require.cache[require.resolve("../community.js")] = { id: require.resolve("../community.js"), filename: require.resolve("../community.js"), loaded: true, exports: { handle: async () => false } };
  const handler = require("../api/index.js");
  const call = async (url, opts) => { const r = makeReqRes(url, opts); await handler(r.req, r.res); return r; };

  // (a) link-only paper
  let r = await call("/api/teacher/past-paper/save", { method: "POST", headers: csrf(), body: JSON.stringify({ subjectId:"math", form:1, year:2024, paperNumber:1, title:"Math 2024 P1", sourceNote:"link only", fileKind:"link", fileUrl:"https://example.com/paper.pdf", questions:[] }) });
  assert.equal(r.res.status, 200);
  assert.equal(json(r.res).ok, true);
  const paperId = json(r.res).id;

  // (b) small PDF
  r = await call("/api/teacher/past-paper/save", { method: "POST", headers: csrf(), body: JSON.stringify({ subjectId:"math", form:1, year:2024, paperNumber:2, title:"Math 2024 P2", sourceNote:"", fileKind:"pdf", fileUrl:"", questions:[] }) });
  assert.equal(r.res.status, 200);
  const pid2 = json(r.res).id;
  const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(100, 0x20), Buffer.from("\n%%EOF")]);
  r = await call("/api/teacher/past-paper/file?id=" + pid2, { method: "POST", headers: Object.assign(csrf(), { "content-type": "application/pdf" }), body: pdf });
  assert.equal(r.res.status, 200);
  assert.equal(json(r.res).ok, true);

  // (c) question with topic+marks
  r = await call("/api/teacher/past-paper/save", { method: "POST", headers: csrf(), body: JSON.stringify({ id: paperId, subjectId:"math", form:1, year:2024, paperNumber:1, title:"Math 2024 P1", sourceNote:"link only", fileKind:"link", fileUrl:"https://example.com/paper.pdf", questions:[{questionNumber:1, topicId:"math:1:1.1", text:"What is 2+2?", marks:2, markingScheme:"Answer is 4", status:"published"}] }) });
  assert.equal(r.res.status, 200);
  assert.equal(json(r.res).ok, true);

  // (d) publish
  r = await call("/api/teacher/past-paper/status", { method: "POST", headers: csrf(), body: JSON.stringify({ id: paperId, status:"published" }) });
  assert.equal(r.res.status, 200);
  assert.equal(json(r.res).status, "published");
});

test("past-paper student routes: 401 logged out, 403 on write", async () => {
  {
    const { server } = loadServer({ user: null });
    const { req, res } = makeReqRes("/api/past-papers");
    await server(req, res);
    assert.equal(res.status, 401);
  }
  {
    const { server } = loadServer({ user: student });
    const { req, res } = makeReqRes("/api/past-papers", { method:"POST", headers: csrf(), body: JSON.stringify({}) });
    await server(req, res);
    assert.equal(res.status, 403);
  }
});

test("past-paper PDF upload accepts JSON base64 body (Vercel/proxy-safe path) and rejects oversized PDF", async () => {
  const store = makeStore();
  store.papers = [paperRow(1, "draft", { file_kind: "pdf", file_data: null, file_size: 0 })];
  const { server } = loadServer({ user: teacher, store });
  const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(100, 0x20), Buffer.from("\n%%EOF")]);
  const b64 = pdf.toString("base64");
  const { req, res } = makeReqRes("/api/teacher/past-paper/file?id=1", {
    method: "POST",
    headers: Object.assign(csrf(), { "content-type": "application/json" }),
    body: JSON.stringify({ data: "data:application/pdf;base64," + b64 })
  });
  await server(req, res);
  assert.equal(res.status, 200);
  assert.equal(json(res).ok, true);
  assert.equal(store.papers[0].file_size, pdf.length);

  // too large
  const big = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(3 * 1024 * 1024 + 10, 0x20)]);
  const { req: req2, res: res2 } = makeReqRes("/api/teacher/past-paper/file?id=1", {
    method: "POST",
    headers: Object.assign(csrf(), { "content-type": "application/pdf" }),
    body: big
  });
  await server(req2, res2);
  assert.equal(res2.status, 413);
  assert.match(json(res2).error, /maximum 3 MB/);
});


test("real dispatcher path (api/index.js -> server.js) admin+CSRF can create link-only, upload small PDF, add question, publish", async () => {
  const store = makeStore();
  store.papers = [];
  store.questions = [];
  store.nextPaper = 1;
  store.nextQuestion = 1;
  // load through real api entry
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/server.js") || k.includes("/db.js") || k.includes("/auth.js") || k.includes("/rate-limit.js") || k.includes("/gemini.js") || k.includes("/teacher.js") || k.includes("/community.js") || k.includes("/past-papers.js") || k.includes("/roles-core.js") || k.includes("/roles.js") || k.includes("/api/index.js")) delete require.cache[k];
  }
  const db = makeDb(store);
  require.cache[require.resolve("../db.js")] = { id: require.resolve("../db.js"), filename: require.resolve("../db.js"), loaded: true, exports: db };
  const admin = { id: 99, email: "peculiarleonard@gmail.com", teacher: true, admin: true, account_type: "student", role_status: "" };
  require.cache[require.resolve("../auth.js")] = { id: require.resolve("../auth.js"), filename: require.resolve("../auth.js"), loaded: true, exports: { who: async () => admin, isTeacher: (u) => !!(u && (u.teacher || u.admin)), handle: async () => false } };
  require.cache[require.resolve("../rate-limit.js")] = { id: require.resolve("../rate-limit.js"), filename: require.resolve("../rate-limit.js"), loaded: true, exports: { async limitPair() { return { limited: false }; } } };
  require.cache[require.resolve("../gemini.js")] = { id: require.resolve("../gemini.js"), filename: require.resolve("../gemini.js"), loaded: true, exports: { generateText: async () => ({ text: "ok" }), generateContent: async () => ({ text: "ok" }), MODEL: "m", LIGHT: "l", DEEP: "d", IMAGE: "", IMAGE_FALLBACK: "" } };
  require.cache[require.resolve("../community.js")] = { id: require.resolve("../community.js"), filename: require.resolve("../community.js"), loaded: true, exports: { handle: async () => false } };
  const handler = require("../api/index.js");
  const call = async (url, opts) => { const r = makeReqRes(url, opts); await handler(r.req, r.res); return r; };

  // (a) link-only paper
  let r = await call("/api/teacher/past-paper/save", { method: "POST", headers: csrf(), body: JSON.stringify({ subjectId:"math", form:1, year:2024, paperNumber:1, title:"Math 2024 P1", sourceNote:"link only", fileKind:"link", fileUrl:"https://example.com/paper.pdf", questions:[] }) });
  assert.equal(r.res.status, 200);
  assert.equal(json(r.res).ok, true);
  const paperId = json(r.res).id;

  // (b) small PDF
  r = await call("/api/teacher/past-paper/save", { method: "POST", headers: csrf(), body: JSON.stringify({ subjectId:"math", form:1, year:2024, paperNumber:2, title:"Math 2024 P2", sourceNote:"", fileKind:"pdf", fileUrl:"", questions:[] }) });
  assert.equal(r.res.status, 200);
  const pid2 = json(r.res).id;
  const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(100, 0x20), Buffer.from("\n%%EOF")]);
  r = await call("/api/teacher/past-paper/file?id=" + pid2, { method: "POST", headers: Object.assign(csrf(), { "content-type": "application/pdf" }), body: pdf });
  assert.equal(r.res.status, 200);
  assert.equal(json(r.res).ok, true);

  // (c) question with topic+marks
  r = await call("/api/teacher/past-paper/save", { method: "POST", headers: csrf(), body: JSON.stringify({ id: paperId, subjectId:"math", form:1, year:2024, paperNumber:1, title:"Math 2024 P1", sourceNote:"link only", fileKind:"link", fileUrl:"https://example.com/paper.pdf", questions:[{questionNumber:1, topicId:"math:1:1.1", text:"What is 2+2?", marks:2, markingScheme:"Answer is 4", status:"published"}] }) });
  assert.equal(r.res.status, 200);
  assert.equal(json(r.res).ok, true);

  // (d) publish
  r = await call("/api/teacher/past-paper/status", { method: "POST", headers: csrf(), body: JSON.stringify({ id: paperId, status:"published" }) });
  assert.equal(r.res.status, 200);
  assert.equal(json(r.res).status, "published");
});

test("past-paper student routes: 401 logged out, 403 on write", async () => {
  {
    const { server } = loadServer({ user: null });
    const { req, res } = makeReqRes("/api/past-papers");
    await server(req, res);
    assert.equal(res.status, 401);
  }
  {
    const { server } = loadServer({ user: student });
    const { req, res } = makeReqRes("/api/past-papers", { method:"POST", headers: csrf(), body: JSON.stringify({}) });
    await server(req, res);
    assert.equal(res.status, 403);
  }
});

test("past-paper PDF upload accepts JSON base64 body (Vercel/proxy-safe path) and rejects oversized PDF", async () => {
  const store = makeStore();
  store.papers = [paperRow(1, "draft", { file_kind: "pdf", file_data: null, file_size: 0 })];
  const { server } = loadServer({ user: teacher, store });
  const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(100, 0x20), Buffer.from("\n%%EOF")]);
  const b64 = pdf.toString("base64");
  const { req, res } = makeReqRes("/api/teacher/past-paper/file?id=1", {
    method: "POST",
    headers: Object.assign(csrf(), { "content-type": "application/json" }),
    body: JSON.stringify({ data: "data:application/pdf;base64," + b64 })
  });
  await server(req, res);
  assert.equal(res.status, 200);
  assert.equal(json(res).ok, true);
  assert.equal(store.papers[0].file_size, pdf.length);

  // too large
  const big = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(3 * 1024 * 1024 + 10, 0x20)]);
  const { req: req2, res: res2 } = makeReqRes("/api/teacher/past-paper/file?id=1", {
    method: "POST",
    headers: Object.assign(csrf(), { "content-type": "application/pdf" }),
    body: big
  });
  await server(req2, res2);
  assert.equal(res2.status, 413);
  assert.match(json(res2).error, /maximum 3 MB/);
});


test("teacher save enforces CSRF, canonical topic ids and safe links", async () => {
  {
    const { server } = loadServer({ user: teacher });
    const body = { subjectId: "math", form: 1, year: 2026, paperNumber: 2, title: "New", questions: [] };
    const { req, res } = makeReqRes("/api/teacher/past-paper/save", { method: "POST", body });
    await server(req, res);
    assert.equal(res.status, 403);
  }
  const { server, store } = loadServer({ user: teacher });
  const body = { subjectId: "math", form: 1, year: 2026, paperNumber: 2, title: "New paper", sourceNote: "", fileKind: "none", fileUrl: "", questions: [{ questionNumber: 1, topicId: "math:1.1", text: "Q", marks: 2, markingScheme: "S", status: "published" }] };
  const { req, res } = makeReqRes("/api/teacher/past-paper/save", { method: "POST", body, headers: csrf() });
  await server(req, res);
  assert.equal(res.status, 200);
  assert.equal(store.questions.filter(q => q.paper_id === json(res).id)[0].topic_id, "math:1:1.1");

  const bad = makeReqRes("/api/teacher/past-paper/save", { method: "POST", headers: csrf(), body: Object.assign({}, body, { fileKind: "link", fileUrl: "javascript:alert(1)" }) });
  await server(bad.req, bad.res);
  assert.equal(bad.res.status, 400);
});

test("teacher PDF upload rejects other types and oversized files", async () => {
  const { server, store } = loadServer({ user: teacher });
  const pp = require("../past-papers.js");
  const uploadHeaders = Object.assign(csrf(), { "content-type": "application/pdf" });
  const bad = makeReqRes("/api/teacher/past-paper/file?id=1", { method: "POST", headers: uploadHeaders, body: Buffer.from("not a pdf") });
  await server(bad.req, bad.res);
  assert.equal(bad.res.status, 400);

  const big = makeReqRes("/api/teacher/past-paper/file?id=1", { method: "POST", headers: uploadHeaders, body: Buffer.alloc(pp.MAX_PDF + 1, 0x41) });
  await server(big.req, big.res);
  assert.equal(big.res.status, 413);

  const good = makeReqRes("/api/teacher/past-paper/file?id=1", { method: "POST", headers: uploadHeaders, body: Buffer.from("%PDF-1.4 ok") });
  await server(good.req, good.res);
  assert.equal(good.res.status, 200);
  assert.equal(store.papers.find(p => p.id === 1).file_size, 11);
});

test("past-paper tagging uses canonical curriculum topics, subtopics and legacy ids", () => {
  const pp = require("../past-papers.js");
  assert.equal(pp._test.canonicalTopicId("math:1:1.1.1"), "math:1:1.1.1");
  assert.equal(pp._test.canonicalTopicId("comm:1:1.1:principles-of-accounts"), "accounts:1:1.1");
  assert.equal(pp._test.canonicalTopicId("mathematics-i:1.1"), "math:1:1.1");
  assert.equal(pp._test.canonicalTopicId("does-not-exist"), null);
  const ok = pp._test.normalizeQuestions([
    { questionNumber: 1, topicId: "math:1:1.1.1", text: "Q1", marks: 2, status: "published" },
    { questionNumber: 2, topicId: "comm:1:1.1:principles-of-accounts", text: "Q2", marks: 2, status: "published" }
  ]);
  assert.ok(ok);
  assert.equal(ok[0].topicId, "math:1:1.1.1");
  assert.equal(ok[1].topicId, "accounts:1:1.1");
  assert.equal(pp._test.normalizeQuestions([{ questionNumber: 1, topicId: "math:99:9.9", text: "Q", marks: 1 }]), null);
});

test("related questions resolve canonical subtopics to legacy stored tags", async () => {
  const store = makeStore();
  store.questions = [questionRow(31, 1, "published", { topic_id: "bio:1:1.2.2" })];
  const { server } = loadServer({ user: student, store });
  const { req, res } = makeReqRes("/api/past-papers/related?topic=bio:1:1.2.3");
  await server(req, res);
  assert.equal(res.status, 200);
  const items = json(res).items;
  assert.equal(items.length, 1);
  assert.equal(items[0].questionId, 31);
  assert.equal(items[0].topicId, "bio:1:1.2.3");
  const relatedCall = store.calls.filter(c => c.sql.includes("q.topic_id=ANY")).pop();
  assert.deepEqual(relatedCall.params[1], ["bio:1:1.2.3"]);
  assert.deepEqual(relatedCall.params[2], ["bio:1:1.2.2"]);
});
