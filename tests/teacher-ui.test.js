"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync(require.resolve("../public/teacher.html"), "utf8");
const js = fs.readFileSync(require.resolve("../public/js/teacher.js"), "utf8");

function loadTeacherPortal() {
  const pick = (start, end) => {
    const a = js.indexOf(start);
    const b = js.indexOf(end, a);
    if (a < 0 || b < 0) throw new Error("missing teacher.js block: " + start);
    return js.slice(a, b).trimEnd();
  };
  const helpers = pick("  var $ = function (id)", "\n  function getCookie(");
  const portal = pick("  // --- Part 2: login/apply portal (teacher account only) ---", "\n  function bindPortal() {");
  const htmlEls = {};
  function el(id) {
    if (!htmlEls[id]) {
      const classes = new Set();
      htmlEls[id] = {
        id,
        hidden: false,
        textContent: "",
        innerHTML: "",
        value: "",
        onclick: null,
        classList: {
          add(c) { classes.add(c); },
          remove(c) { classes.delete(c); },
          toggle(c, on) { if (on) classes.add(c); else classes.delete(c); },
          contains(c) { return classes.has(c); }
        },
        focus() {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
        addEventListener() {},
        appendChild() {}
      };
    }
    return htmlEls[id];
  }
  const tabs = {
    '#tTabs button[data-tab="review"]': el("tabReview"),
    '#tTabs button[data-tab="login"]': el("tabLogin"),
    '#tTabs button[data-tab="apply"]': el("tabApply"),
    '#tTabs button[data-tab="home"]': el("tabHome")
  };
  const sandbox = {
    module: { exports: {} },
    exports: {},
    console,
    document: {
      getElementById: el,
      querySelector: selector => tabs[selector] || null
    },
    window: {}
  };
  const code = `
    ${helpers}
    var state = { me: null };
    var calls = { loadDashboard: 0, loadAllSubjectsOnce: 0, loadRoles: 0 };
    function setErr(msg) { $("tErr").textContent = msg || ""; }
    var api = async function () { return {}; };
    var loadDashboard = async function () { calls.loadDashboard++; };
    var loadAllSubjectsOnce = async function () { calls.loadAllSubjectsOnce++; };
    var loadRoles = async function () { calls.loadRoles++; };
    ${portal}
    module.exports = { state, calls, showPortalTab, showStatus, afterLogin };
  `;
  vm.runInNewContext(code, sandbox, { filename: "teacher-portal.vm.js" });
  return Object.assign(sandbox.module.exports, { el, tab: selector => tabs[selector] });
}

test("teacher.html has no inline scripts and no innerHTML assignment", () => {
  assert.ok(!/<script(?![^>]*\bsrc=)/i.test(html), "no inline script in teacher.html");
  assert.ok(!/innerHTML/i.test(html), "no innerHTML in teacher.html");
});

test("teacher.js escapes all dynamic innerHTML values", () => {
  assert.match(js, /function esc\(/);
  assert.ok(!/\bdocument\.write\b/.test(js));
  assert.ok(!/\binsertAdjacentHTML\b/.test(js));
  assert.match(js, /function list\(a, t\)[^}]*esc\(i\)/);
  assert.match(js, /renderLessonHTML[\s\S]*esc\(topic\.subjectName\)[\s\S]*esc\(topic\.code\)[\s\S]*esc\(topic\.title\)/);
  assert.match(js, /tCounts[\s\S]*esc\(k\)[\s\S]*Number\(c\[k\]/);
  assert.match(js, /tList[\s\S]*esc\(it\.id\)[\s\S]*esc\(it\.title\)[\s\S]*esc\(it\.status\)/);
  assert.match(js, /renderHistory[\s\S]*esc\(r\.version\)[\s\S]*esc\(r\.editedAt\|\|''\)[\s\S]*esc\(r\.editedBy\|\|''\)/);
  assert.match(js, /tSubject[\s\S]*esc\(id\)[\s\S]*esc\(subs\[id\]\)/);
  // no template-literal injection into innerHTML
  assert.ok(!/innerHTML\s*=\s*`/.test(js));
});

test("teacher UI has preview beside editor and all review controls", () => {
  for (const id of ["tPreview", "fIntro", "fPoints", "fExQ", "fExSteps", "fExA", "fMistakes", "fPractice", "fKw", "fNote", "btnSaveDraft", "btnApprove", "btnReject", "btnRevert", "tApproveAll", "tHistory", "tabHome", "tHomeBox", "homeCounts"]) {
    assert.ok(html.includes('id="' + id + '"'), "missing control: " + id);
  }
  assert.match(html, /class="tgrid"/);
  assert.match(html, /Student preview/);
  assert.match(html, /Edit lesson/);
  assert.match(html, /Revision history/);
});

test("teacher.html has an admin panel with role controls for admins", () => {
  for (const id of ["adminPanel", "roleErr", "roleList"]) assert.ok(html.includes('id="' + id + '"'), "missing admin control: " + id);
  assert.match(html, /Teacher applications/);
  assert.match(html, /id="adminPanel" hidden/);
  assert.match(html, /prefers-color-scheme:dark/);
  assert.match(html, /@media\(max-width:768px\)/);
  assert.match(js, /function renderRoles\(items\)/);
  for (const action of ["approve", "reject", "suspend", "reinstate"]) assert.match(js, new RegExp('data-role-action="' + action + '"'));
  assert.match(js, /api\("\/api\/teacher\/roles"\)/);
  assert.match(js, /api\("\/api\/teacher\/role\/decide"/);
  assert.match(js, /A note is required to reject an application/);
});

test("admin panel renders and decides role applications through the real teacher.js helpers", async () => {
  const pick = (start, end) => {
    const a = js.indexOf(start);
    const b = js.indexOf(end, a);
    if (a < 0 || b < 0) throw new Error("missing teacher.js block: " + start);
    return js.slice(a, b).trimEnd();
  };
  const helpers = pick("  var $ = function (id)", "\n  function getCookie(");
  const roles = pick("  function renderRoles(items)", "\n  // --- Part 2: login/apply portal");
  const htmlEls = {};
  function el(id) {
    if (!htmlEls[id]) htmlEls[id] = { id, hidden: false, textContent: "", innerHTML: "", value: "", onclick: null, classList:{ add(){}, remove(){}, toggle(){}, contains(){ return false; } }, focus(){}, querySelector(){ return null; }, querySelectorAll(){ return []; }, addEventListener(){}, appendChild(){} };
    return htmlEls[id];
  }
  const calls = [];
  const sandbox = {
    console, module:{exports:{}}, exports:{}, window:{},
    document:{ getElementById: el, querySelector(){ return null; } },
    api: async (url, opts) => {
      calls.push({ url, opts });
      if (url === "/api/teacher/roles") return { items: [{ userId:"u1", status:"pending", name:"Applicant", school:"School", subjects:["math"], forms:[1,2], message:"<img src=x onerror=alert(1)>" }] };
      return { ok:true };
    },
    esc: s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]))
  };
  const code = `
    ${helpers}
    ${roles}
    module.exports = { renderRoles, loadRoles, decideRole };
  `;
  vm.runInNewContext(code, sandbox, { filename: "teacher-admin.vm.js" });
  const api = sandbox.module.exports;
  await api.loadRoles();
  assert.equal(calls[0].url, "/api/teacher/roles");
  const card = el("roleList").innerHTML;
  assert.match(card, /data-user="u1"/);
  assert.match(card, /Applicant/);
  assert.match(card, /School/);
  assert.match(card, /math/);
  assert.match(card, /Form 1, Form 2/);
  assert.ok(!card.includes("<img"), "role message must be escaped");
  assert.match(card, /&lt;img src=x onerror=alert\(1\)&gt;/);

  el("roleErr").textContent = "";
  await api.decideRole({ getAttribute(){ return "reject"; }, closest(){ return { getAttribute(){ return "u1"; }, querySelector(sel){ return { value: sel === ".roleNote" ? "" : "math" }; } }; } });
  assert.equal(el("roleErr").textContent, "A note is required to reject an application.");
  assert.equal(calls.length, 1);

  await api.decideRole({ getAttribute(){ return "approve"; }, closest(){ return { getAttribute(){ return "u1"; }, querySelector(sel){ return { value: sel === ".roleNote" ? "ok" : "math,eng" }; } }; } });
  assert.equal(calls.length, 3);
  assert.equal(calls[1].url, "/api/teacher/role/decide");
  assert.deepEqual(calls[1].opts.method, "POST");
  assert.equal(calls[1].opts.body.userId, "u1");
  assert.equal(calls[1].opts.body.action, "approve");
  assert.equal(calls[1].opts.body.subjects, "math,eng");
  assert.equal(calls[1].opts.body.note, "ok");
});

test("teacher account menu links to the review screen", () => {
  const app = fs.readFileSync(require.resolve("../public/js/app.js"), "utf8");
  assert.match(app, /me\.teacher[\s\S]*teacherReview/);
  assert.match(app, /teacherReview[\s\S]*location\.href = "\/teacher\.html"/);
});

test("teacher portal showPortalTab handles logged out state", async () => {
  const portal = loadTeacherPortal();
  portal.showPortalTab("login");
  assert.equal(portal.el("tReviewContent").hidden, true);
  assert.equal(portal.el("tTeacherContent").hidden, false);
  assert.equal(portal.el("tpLoginBox").hidden, false);
  assert.equal(portal.el("tpApplyBox").hidden, true);
  assert.equal(portal.el("tpStatusBox").hidden, true);
  assert.equal(portal.el("tpTitle").textContent, "Teacher login");
  assert.equal(portal.tab('#tTabs button[data-tab="apply"]').classList.contains("active"), false);
});

test("teacher portal afterLogin handles pending state", async () => {
  const portal = loadTeacherPortal();
  await portal.afterLogin({ name: "Pending", account_type: "teacher", role: "pending", status: "pending" });
  assert.equal(portal.state.me.role, "pending");
  assert.equal(portal.el("tpLoginBox").hidden, true);
  assert.equal(portal.el("tpApplyBox").hidden, true);
  assert.equal(portal.el("tpStatusBox").hidden, false);
  assert.match(portal.el("tpStatusMsg").textContent, /awaiting approval/i);
  assert.equal(portal.el("tpApprovedLinks").hidden, true);
  assert.equal(portal.calls.loadDashboard, 0);
});

test("teacher portal afterLogin handles rejected state with admin note", async () => {
  const portal = loadTeacherPortal();
  await portal.afterLogin({ name: "Rejected", account_type: "teacher", role: "rejected", status: "rejected", note: "Add proof" });
  assert.equal(portal.el("tpStatusBox").hidden, false);
  assert.match(portal.el("tpStatusMsg").textContent, /not approved/i);
  assert.match(portal.el("tpStatusMsg").textContent, /Add proof/);
  assert.equal(portal.el("tpApprovedLinks").hidden, true);
  assert.equal(portal.calls.loadDashboard, 0);
});

test("teacher portal afterLogin handles suspended state", async () => {
  const portal = loadTeacherPortal();
  await portal.afterLogin({ name: "Suspended", account_type: "teacher", role: "suspended", status: "suspended" });
  assert.equal(portal.el("tpStatusBox").hidden, false);
  assert.match(portal.el("tpStatusMsg").textContent, /suspended/i);
  assert.equal(portal.el("tpApprovedLinks").hidden, true);
  assert.equal(portal.calls.loadDashboard, 0);
});

test("teacher portal afterLogin handles student account state", async () => {
  const portal = loadTeacherPortal();
  await portal.afterLogin({ name: "Student", account_type: "student", teacher: false, role: "student", status: "student" });
  assert.equal(portal.el("tpStatusBox").hidden, false);
  assert.match(portal.el("tpStatusMsg").innerHTML, /student account/i);
  assert.match(portal.el("tpStatusMsg").innerHTML, /href="\/#login"/);
  assert.equal(portal.el("tpApprovedLinks").hidden, true);
  assert.equal(portal.calls.loadDashboard, 0);
});

test("teacher portal afterLogin handles approved teacher state and review tab", async () => {
  const portal = loadTeacherPortal();
  await portal.afterLogin({ name: "Approved", account_type: "teacher", teacher: true, admin: false, role: "teacher", status: "approved" });
  assert.equal(portal.el("tpStatusBox").hidden, false);
  assert.match(portal.el("tpStatusMsg").innerHTML, /teacher portal/i);
  assert.equal(portal.el("tpApprovedLinks").hidden, false);
  for (const id of ["tpGoReview", "tpMySubjects"]) assert.ok(portal.el(id).innerHTML || portal.el(id).onclick);
  assert.equal(portal.el("tabHome").hidden, false);
  assert.equal(portal.el("tabHome").classList.contains("active"), true);
  assert.equal(portal.el("tHomeBox").hidden, false);
  assert.equal(portal.el("adminPanel").hidden, true);
  assert.equal(portal.el("tpLoginBox").hidden, true);
  assert.equal(portal.el("tpApplyBox").hidden, true);
  assert.equal(portal.calls.loadAllSubjectsOnce, 1);
  assert.equal(portal.calls.loadDashboard, 1);
  assert.equal(portal.calls.loadRoles, 0);

  portal.el("tpGoReview").onclick({ preventDefault() {} });
  assert.equal(portal.el("tReviewContent").hidden, false);
  assert.equal(portal.el("tTeacherContent").hidden, true);
  assert.equal(portal.tab('#tTabs button[data-tab="review"]').classList.contains("active"), true);
  assert.equal(portal.tab('#tTabs button[data-tab="login"]').classList.contains("active"), false);
  assert.equal(portal.tab('#tTabs button[data-tab="home"]').classList.contains("active"), false);
  assert.equal(portal.calls.loadDashboard, 2);
});

test("teacher portal afterLogin handles admin state and review tab", async () => {
  const portal = loadTeacherPortal();
  await portal.afterLogin({ name: "Admin", account_type: "student", teacher: true, admin: true, role: "admin", status: "approved" });
  assert.equal(portal.el("tpStatusBox").hidden, false);
  assert.match(portal.el("tpStatusMsg").innerHTML, /teacher portal/i);
  assert.equal(portal.el("tpApprovedLinks").hidden, false);
  assert.equal(portal.el("adminPanel").hidden, false);
  assert.equal(portal.calls.loadAllSubjectsOnce, 1);
  assert.equal(portal.calls.loadDashboard, 1);
  assert.equal(portal.calls.loadRoles, 1);

  portal.el("tpGoReview").onclick({ preventDefault() {} });
  assert.equal(portal.el("tReviewContent").hidden, false);
  assert.equal(portal.el("tTeacherContent").hidden, true);
  assert.equal(portal.tab('#tTabs button[data-tab="review"]').classList.contains("active"), true);
});
