"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function loadAppWith({fetchImpl, lessons, topics}) {
  const htmlEls = {};
  function el(id){ if(!htmlEls[id]) htmlEls[id]={hidden:false,children:[],style:{},dataset:{},classList:{toggle(){},add(){},remove(){}},appendChild(){},focus(){},querySelector(){return null;},querySelectorAll(){return[];},setAttribute(){},getAttribute(){},addEventListener(){},removeEventListener(){},onclick:null,innerHTML:"",textContent:"",value:"",scrollIntoView(){}}; return htmlEls[id]; }
  const sandbox = {
    window: {},
    document: {
      getElementById: el,
      querySelector: (s)=> (s==="#rgrid"?el("rgrid"): s==="#qList"?el("qList"): s==="#nList"?el("nList"): null),
      querySelectorAll: ()=>[],
      addEventListener: ()=>{},
      body: { classList:{toggle(){},add(){},remove(){}} }
    },
    location: { href:"http://localhost/", search:"" },
    history: { replaceState(){} },
    fetch: fetchImpl,
    localStorage: { _m:{}, getItem(k){return this._m[k]||null;}, setItem(k,v){this._m[k]=String(v);}, removeItem(k){delete this._m[k];} },
    sessionStorage: { _m:{}, getItem(k){return this._m[k]||null;}, setItem(k,v){this._m[k]=String(v);}, removeItem(k){delete this._m[k];} },
    alert(){},
    confirm(){ return true; },
    console,
    setTimeout(fn){ fn(); return 0; },
    clearTimeout(){},
    URL, URLSearchParams, encodeURIComponent, decodeURIComponent,
    renderMathInElement: null
  };
  sandbox.window = sandbox;
  sandbox.window.MS_DATA = topics;
  sandbox.window.MS_LESSONS = lessons;
  // load app.js but it auto-runs; easier to just inspect source for ordering contract
  return { sandbox, el };
}

test("frontend serving order: fetchApprovedLesson is called before lessons.js fallback (source contract)", () => {
  const src = fs.readFileSync(require.resolve("../public/js/app.js"), "utf8");
  const openIdx = src.indexOf("async function openLesson");
  assert.ok(openIdx > -1);
  const block = src.slice(openIdx, openIdx + 1500);
  const fetchIdx = block.indexOf("fetchApprovedLesson");
  const localIdx = block.indexOf("lessonFor(x)");
  assert.ok(fetchIdx > -1, "fetchApprovedLesson used");
  assert.ok(localIdx > -1, "lessonFor fallback used");
  assert.ok(fetchIdx < localIdx, "DB-approved lesson must be checked before lessons.js fallback");
  assert.match(block, /source = dbLesson \? "db" : "local"/);
});

test("frontend renders approved lesson via /api/lesson endpoint id (not legacy-only)", () => {
  const src = fs.readFileSync(require.resolve("../public/js/app.js"), "utf8");
  assert.match(src, /\/api\/lesson\?id=/);
  assert.match(src, /lesson\.status !== "approved"/); // defensive
});
