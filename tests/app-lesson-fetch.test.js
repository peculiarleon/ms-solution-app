"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const APP_SRC = fs.readFileSync(require.resolve("../public/js/app.js"), "utf8");

function loadApp({ fetchImpl }) {
  const ids = new Map();
  function el(id) {
    if (!ids.has(id)) {
      ids.set(id, {
        id, hidden: false, textContent: "", innerHTML: "", value: "", className: "", dataset: {},
        style: {}, children: [], disabled: false, _listeners:{},
        classList: { add(){}, remove(){}, toggle(){}, contains(){ return false; } },
        focus(){ this._focused = true; },
        addEventListener(ev,fn){ (this._listeners[ev]||(this._listeners[ev]=[])).push(fn); },
        removeEventListener() {},
        appendChild(c){ this.children.push(c); return c; },
        querySelector(sel){
          if (sel === "#aiout") return el("aiout");
          if (sel === ".airow") return { hidden: true, style:{} };
          if (sel === 'button[type="submit"]') return { disabled:false };
          return null;
        },
        querySelectorAll(sel){
          if (sel === "[data-answer]") return [];
          if (sel === ".canswer") return [];
          return [];
        },
        scrollIntoView() {},
        getBoundingClientRect(){ return { top: 0, height: 0, left: 0, width: 0, bottom: 0, right: 0 }; },
        setAttribute() {},
        getAttribute() { return null; },
        closest() { return null; },
        onclick: null,
        onsubmit: null,
      });
    }
    return ids.get(id);
  }
  ["lbody","lesson","results","rgrid","bk","aiout","askt","askd","lessonLoadMsg","relatedList","relatedMsg","savebtn","aToggle","statSubjects","statTopics","year","subGrid","aNo","aLogin","aForgot","aBack","aSubmit","aName","aEmail","aPass","aForm","aTitle","aMsg","aErr","aExtra","aSwitch","aTeacherLink","totop","cList","pList","adlg","sdlg","search","q","clear","sug","form","askai","sCount","sMeta","p0","p1","p2","p3","subjects","topic","cmty","auth","fmtoggle","contactEmail","qtitle","cSub","cPoints","cNote","cQuestion","cList","pList","leaderBox","prizeBox","allCount","nForm","nSaved","nSub","nTitle","nBody","nFrom","nRecip","nAll","nErr","qForm","qSub","qTitle","qBody","qErr","cSubjectFilter","nav","navT","heroQuick","subjMenu","formMenu","sform","sform2","ssub","sq"].forEach(el);
  el("rgrid").children = [];
  el("subjMenu").innerHTML = ""; el("formMenu").innerHTML = "";
  el("ssub").add = function(){}; el("sform2").add = function(){};
  const listeners = {};
  const store = {};
  const sandbox = {
    console,
    window: {
      MS_DATA: { subjects: [{ id:"math", name:"Mathematics", icon:"M", topics:[{id:"math:f1:algebra", f:1, c:"1.1", t:"Algebra basics", g:"Algebra", s:["define variable"]}] }] },
      MS_LESSONS: { "math:f1:algebra": { intro:"Local intro", points:["P1"], ex:{q:"Q",steps:["S1"],a:"A"}, mistakes:["M1"], practice:[{q:"PQ",a:"PA"}] } },
      MS_SITE: { brand:"Favour", tag:"T", forms:[1,2,3,4], prize:{amount:50,currency:"ZMW",label:"kwacha"}, points:{question:1,answer:2,accepted:5,note:3}, levels:[{id:"rising",name:"Rising",min:0}] },
      renderMathInElement(){},
      matchMedia(){ return { matches:false, addEventListener(){}, addListener(){} }; },
      addEventListener(ev,fn){ (listeners[ev]||(listeners[ev]=[])).push(fn); },
      location: { hash:"", href:"", pathname:"/" },
      scrollTo(){},
      scrollY:0,
      innerWidth:1200,
      setTimeout(fn){ if (typeof fn === "function") fn(); return 1; },
      clearTimeout(){},
    },
    document: {
      documentElement: { setAttribute(){}, getAttribute(){}, classList:{toggle(){}}, style:{ setProperty(){} }, dataset: {}, scrollHeight: 1000 },
      getElementById: id => el(id),
      querySelector: (sel) => {
        if (sel === "header") return { classList:{toggle(){}}, getBoundingClientRect(){ return {height:60}; } };
        if (sel === "#topic .bar .sub") return { textContent:"" };
        if (sel === "main") return el("main");
        if (sel === "#nav a.on") return null;
        return null;
      },
      querySelectorAll: (sel) => {
        if (sel === ".logo span") return [];
        if (sel === "[data-prize]") return [];
        if (sel === "[data-prize-label]") return [];
        if (sel === "#subGrid .card") return [];
        if (sel === ".card[data-id]") return [];
        if (sel === ".tcard") return [];
        if (sel === ".ex-btn") return [];
        if (sel === ".pbtns button") return [];
        if (sel === "#nav a") return [];
        if (sel === "section[id]") return [];
        if (sel === ".dd") return [];
        if (sel === "button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])") return [];
        return [];
      },
      createElement(tag){
        const n = el("_"+tag+"_"+Math.random().toString(36).slice(2));
        n.tagName = tag.toUpperCase();
        return n;
      },
      body: { appendChild(){}, classList:{toggle(){}} },
      addEventListener() {},
      cookie: "fs_csrf=testtoken",
      title: ""
    },
    fetch: fetchImpl,
    AbortController: class { constructor(){ this.signal={aborted:false}; } abort(){ this.signal.aborted=true; } },
    URL, URLSearchParams,
    setTimeout(fn, ms){ if(typeof fn==='function' && (!ms || ms <= 1000)) fn(); return 1; },
    clearTimeout(){},
    performance:{ now(){ return 0; } },
    localStorage: { _ :store, getItem(k){ return Object.prototype.hasOwnProperty.call(this._,k)?this._[k]:null; }, setItem(k,v){ this._[k]=String(v); }, removeItem(k){ delete this._[k]; } },
    navigator: { clipboard:null },
    alert(){},
    confirm(){ return true; },
    FormData: class { append(){} },
    Blob: class {},
    Option: class { constructor(text, value){ this.text=text; this.value=value; } },
    matchMedia(){ return { matches:false, addEventListener(){}, addListener(){} }; },
    addEventListener(ev,fn){ (listeners[ev]||(listeners[ev]=[])).push(fn); },
    scrollTo(){},
    scrollY:0,
    innerWidth:1200,
    innerHeight:800,
    outerWidth:1200,
    location: { hash:"", href:"", pathname:"/" },
  };
  sandbox.self = sandbox.window;
  sandbox.globalThis = sandbox.window;
  // Expose internals for test by appending a hook (executes real app code).
  const src = APP_SRC.replace(/\n\}\)\(\);?\s*$/, '\n  window.__test = { openLesson: openLesson, fetchApprovedLesson: fetchApprovedLesson, readData: readData, findTopicByKey: findTopicByKey };\n})();\n');
  vm.runInNewContext(src, sandbox, { filename: "app.vm.js" });
  return { el, sandbox, window: sandbox.window, testApi: sandbox.window.__test };
}

function jsonResponse(status, obj) {
  const body = JSON.stringify(obj);
  return { status, ok: status >= 200 && status < 300, text: async () => body, json: async () => obj, headers: { get() { return "application/json"; } } };
}

function wait(ms){ return new Promise(r=>setTimeout(r, ms)); }

test("approved lesson renders from /api/lesson and shows no Draft label", async () => {
  let lessonCalls = 0;
  const { el, testApi } = loadApp({
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.startsWith("/api/lesson")) {
        lessonCalls++;
        return jsonResponse(200, { lesson: { status: "approved", content: { intro:"Approved intro", points:["A1"], ex:{q:"Q",steps:["S"],a:"A"}, mistakes:["M"], practice:[{q:"P",a:"R"}] } } });
      }
      if (u.startsWith("/api/past-papers/related")) return jsonResponse(200, { items: [] });
      if (u.startsWith("/api/saved")) return jsonResponse(200, { items: [] });
      if (u.startsWith("/api/me")) return jsonResponse(200, { user: null });
      return jsonResponse(404, { error: "not found" });
    }
  });
  assert.ok(testApi && typeof testApi.openLesson === "function");
  await testApi.openLesson("math:f1:algebra", true);
  await wait(0);
  assert.equal(lessonCalls, 1);
  const html = el("lbody").innerHTML;
  assert.match(html, /Approved intro/);
  assert.doesNotMatch(html, /Draft lesson, awaiting teacher review/);
  assert.doesNotMatch(html, />Draft</);
});

test("404 approved lesson falls back to local lesson", async () => {
  const { el, testApi } = loadApp({
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.startsWith("/api/lesson")) return jsonResponse(404, { error: "not found" });
      if (u.startsWith("/api/past-papers/related")) return jsonResponse(200, { items: [] });
      if (u.startsWith("/api/me")) return jsonResponse(200, { user: null });
      return jsonResponse(404, { error: "not found" });
    }
  });
  await testApi.openLesson("math:f1:algebra", true);
  await wait(0);
  const html = el("lbody").innerHTML;
  assert.match(html, /Local intro/);
  assert.doesNotMatch(html, /Draft lesson, awaiting teacher review/);
});

test("timeout/error fetching approved lesson falls back to local lesson", async () => {
  const { el, testApi } = loadApp({
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.startsWith("/api/lesson")) throw new Error("aborted/timeout");
      if (u.startsWith("/api/past-papers/related")) return jsonResponse(200, { items: [] });
      if (u.startsWith("/api/me")) return jsonResponse(200, { user: null });
      return jsonResponse(404, { error: "not found" });
    }
  });
  await testApi.openLesson("math:f1:algebra", true);
  await wait(0);
  const html = el("lbody").innerHTML;
  assert.match(html, /Local intro/);
});

test("source check: every bare-called identifier in app.js is defined or a known global", () => {
  // Catches missing helper regressions like readData() by static scan.
  const defined = new Set([
    "window","document","console","fetch","URL","URLSearchParams","AbortController","setTimeout","clearTimeout","setInterval","clearInterval",
    "performance","localStorage","navigator","alert","confirm","FormData","Blob","self","globalThis","matchMedia","Event","CustomEvent",
    "Math","Number","String","Boolean","Array","Object","JSON","Date","Promise","Error","encodeURIComponent","decodeURIComponent",
    "isNaN","isFinite","parseInt","parseFloat","Infinity","Set","Map","RegExp","Option","Image","DOMParser","HTMLElement",
    "requestAnimationFrame","cancelAnimationFrame","getComputedStyle","IntersectionObserver","ResizeObserver","MutationObserver",
    "renderMathInElement","queueMicrotask","addEventListener","removeEventListener","scrollTo","getSelection",
    "if","for","while","switch","catch","return","typeof","new","throw","function","async","void","delete"
  ]);
  // Rough sanitizer: remove comments, quoted strings, regex literals and template content.
  let src = APP_SRC.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
  src = src.replace(/(['"])(?:\\.|(?!\1)[^\\\n])*\1/g, "''");
  src = src.replace(/\/(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n])+\/[gimsuy]*/g, " /re/ ");
  src = src.replace(/`(?:\\.|[^`\\])*`/g, "``");
  for (const m of src.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(/g)) defined.add(m[1]);
  for (const m of src.matchAll(/(?:var|let|const)\s+([A-Za-z_$][\w$]*)/g)) defined.add(m[1]);
  for (const m of src.matchAll(/function(?:\s+[A-Za-z_$][\w$]*)?\s*\(([^)]*)\)/g)) {
    m[1].split(",").forEach(s => { const n=s.trim().replace(/=.*$/,'').replace(/^\.\.\./,'').trim(); if(/^[A-Za-z_$][\w$]*$/.test(n)) defined.add(n); });
  }
  for (const m of src.matchAll(/\(([^()]*?)\)\s*=>/g)) {
    m[1].split(",").forEach(s => { const n=s.trim().replace(/=.*$/,'').replace(/^\.\.\./,'').trim(); if(/^[A-Za-z_$][\w$]*$/.test(n)) defined.add(n); });
  }
  for (const m of src.matchAll(/([A-Za-z_$][\w$]*)\s*=>/g)) defined.add(m[1]);
  for (const m of src.matchAll(/catch\s*\(\s*([A-Za-z_$][\w$]*)\s*\)/g)) defined.add(m[1]);

  const missing = [];
  for (const m of src.matchAll(/(^|[^.\w$])([A-Za-z_$][\w$]*)\s*\(/g)) {
    const name = m[2];
    const before = src.slice(Math.max(0, m.index - 40), m.index);
    if (/(?:function|async\s+function)\s*$/.test(before + m[1])) continue;
    if (!defined.has(name)) missing.push(name+"@"+src.slice(0,m.index).split("\n").length);
  }
  const uniq = [...new Set(missing)];
  assert.deepEqual(uniq, [], "Undefined bare function calls in app.js: " + uniq.join(", "));
});
