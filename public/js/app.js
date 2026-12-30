/* Favour Solutions v4: syllabus search, detailed lessons, accounts and community */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var NEW_DATA = !!(window.MS_CURRICULUM && window.MS_CURRICULUM.subjects && window.MS_CURRICULUM.subjects.length);
  var D = (NEW_DATA ? window.MS_CURRICULUM.subjects : (window.MS_DATA && window.MS_DATA.subjects)) || [];
  var L = window.MS_LESSONS || {};
  var S = window.MS_SITE || { brand: "Favour Solutions", tag: "ATGSS2026", forms: [1, 2, 3, 4], prize: { amount: 50, currency: "ZMW", label: "kwacha" }, points: { question: 1, answer: 2, accepted: 5, note: 3 } };
  var root = document.documentElement;
  var rm = false;
  try { rm = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { rm = false; }
  var store = (function () {
    try {
      var t = "__fs_store__";
      window.localStorage.setItem(t, "1");
      window.localStorage.removeItem(t);
      return window.localStorage;
    } catch (e) {
      var mem = {};
      return { getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; }, setItem: function (k, v) { mem[k] = String(v); }, removeItem: function (k) { delete mem[k]; } };
    }
  })();
  var NAV_BREAK = 1100;
  function topicId(s, t) { return t.id || (s.id + ":" + t.f + ":" + t.c); }
  function legacyTopicKey(s, t) { return s.id + ":" + t.c; }
  function topicForms(t) { return (t && t.forms && t.forms.length) ? t.forms : [t.f]; }
  function topicFormLabel(t) { return (t && t.fl) || ("Form " + t.f); }
  function topicGroup(t) { return (t && (t.g || t.strand)) || ""; }
  function itemNoun(x) { return x && x.t && x.t.sub ? "subtopic" : "topic"; }
  function lessonFor(x) {
    if (!x) return null;
    return L[x.k] || (x.legacy ? L[x.legacy] : null) || (!NEW_DATA && x.s && x.t ? L[legacyTopicKey(x.s, x.t)] : null) || null;
  }
  function findTopicByKey(key) {
    var k = String(key || "");
    var list = all.concat(allSubs);
    var x = list.filter(function (o) { return o.k === k || o.legacy === k; })[0];
    if (x) return x;
    var parts = k.split(":");
    if (parts.length === 2) {
      x = list.filter(function (o) { return o.s.id === parts[0] && String(o.t.c) === parts[1]; })[0];
      if (x) return x;
    }
    return null;
  }
  var all = [], allSubs = [];
  D.forEach(function (s) { (s.topics || []).forEach(function (t) {
    if (!t || t.hidden) return;
    var parent = { s: s, t: t, k: topicId(s, t), legacy: t.legacy || (NEW_DATA ? "" : legacyTopicKey(s, t)), subs: [] };
    all.push(parent);
    (t.subtopics || []).forEach(function (st) {
      if (!st || st.hidden) return;
      var subT = Object.assign({}, st, {
        sub: true,
        f: st.f || t.f,
        forms: st.forms || t.forms || [t.f],
        fl: st.fl || t.fl || ("Form " + t.f),
        g: st.g || st.strand || topicGroup(t),
        parentId: t.id || topicId(s, t),
        parentCode: t.c,
        parentTitle: t.t
      });
      var entry = { s: s, t: subT, k: topicId(s, subT), legacy: st.legacy || "", parent: parent, sub: true };
      parent.subs.push(entry);
      allSubs.push(entry);
    });
  }); });

  var pointsCfg = Object.assign({ question: 1, answer: 2, accepted: 5, note: 3 }, S.points || {});
  var prizeAmount = (S.prize && S.prize.amount) || 50;
  var prizeCurrency = (S.prize && S.prize.currency) || "ZMW";
  var prizeLabel = (S.prize && S.prize.label) || "kwacha";

  function esc(x) { return String(x).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function show(id, on) { var e = $(id); if (e) e.hidden = !on; }
  function scrollOffset() {
    var h = (hdr || document.querySelector("header"));
    var hh = h && h.getBoundingClientRect().height;
    return (hh || 68) + 16;
  }
  var communityView = false, homeScrollY = 0;
  function setCommunityView(on) {
    communityView = !!on;
    document.body.classList.toggle("community-view", communityView);
  }
  function enterCommunity() {
    if (!communityView) { closeMenu(); setCommunityView(true); }
    window.scrollTo(0, 0);
    try { onS(); } catch (e) {}
    try {
      var want = commTab ? ("#community/" + normCommTab(commTab)) : (location.hash || "#community/quiz");
      if (location.hash !== want && window.history && history.pushState) history.pushState(null, "", want);
    } catch (e) {}
  }
  function leaveCommunity(restoreScroll) {
    if (!communityView) return false;
    var y = homeScrollY || 0;
    setCommunityView(false);
    if (restoreScroll) window.scrollTo(0, y);
    try { onS(); } catch (e) {}
    return true;
  }
  function backToHome() {
    var y = homeScrollY || 0;
    var was = leaveCommunity(false);
    try {
      if (/^#community(?:\/|$)/.test(location.hash || "") && window.history && history.replaceState) history.replaceState(null, "", location.pathname + location.search);
    } catch (e) {}
    window.scrollTo(0, was ? y : 0);
    try { onS(); } catch (e) {}
  }
  function go(id) {
    if (id === "community") { enterCommunity(); return; }
    if (communityView) leaveCommunity(false);
    var e = $(id);
    if (!e) return;
    var top = e.getBoundingClientRect().top + window.scrollY - scrollOffset();
    window.scrollTo({ top: Math.max(0, top), behavior: rm ? "auto" : "smooth" });
  }
  function initials(name) { return String(name).split(/\s+/).map(function (w) { return w.charAt(0); }).join("").slice(0, 2).toUpperCase(); }
  function formsLabel(s) {
    var f = [];
    if (s.forms && s.forms.length) { f = s.forms.slice(); } else {
      (s.topics || []).forEach(function (t) { topicForms(t).forEach(function (n) { if (f.indexOf(n) === -1) f.push(n); }); });
    }
    if (!f.length) return "";
    f.sort(function (a, b) { return a - b; });
    var lo = f[0], hi = f[f.length - 1];
    return lo === hi ? "Form " + lo : "Forms " + lo + "–" + hi;
  }
  function pstr(n) { return "+" + n + " point" + (n === 1 ? "" : "s"); }
  function money(n) { return n + " " + (prizeLabel || prizeCurrency); }
  var levelList = (S.levels && S.levels.length ? S.levels : [
    { id: "gold", name: "Gold", min: 50 }, { id: "silver", name: "Silver", min: 25 },
    { id: "bronze", name: "Bronze", min: 10 }, { id: "rising", name: "Rising", min: 0 }
  ]).slice().sort(function (a, b) { return b.min - a.min; });
  function levelFor(points) {
    var n = Number(points) || 0;
    for (var i = 0; i < levelList.length; i++) if (n >= levelList[i].min) return levelList[i];
    return levelList[levelList.length - 1];
  }
  function levelHTML(points) { var l = levelFor(points); return '<span class="lvl ' + esc(l.id) + '">' + esc(l.name) + '</span>'; }
  function nextLevel(points) {
    var n = Number(points) || 0, up = levelList.slice().sort(function (a, b) { return a.min - b.min; });
    for (var i = 0; i < up.length; i++) if (n < up[i].min) return up[i];
    return null;
  }
  function applyPrize() {
    [].forEach.call(document.querySelectorAll("[data-prize]"), function (e) { e.textContent = prizeAmount; });
    [].forEach.call(document.querySelectorAll("[data-prize-label]"), function (e) { e.textContent = prizeLabel; });
  }
  function applySite() {
    var y = $("year"); if (y) y.textContent = new Date().getFullYear();
    var a = $("statSubjects"); if (a) a.textContent = D.length;
    var b = $("statTopics"); if (b) b.textContent = all.length + allSubs.length;
    [].forEach.call(document.querySelectorAll(".logo span"), function (sp) {
      if (sp.firstChild) sp.firstChild.nodeValue = S.brand;
      var sm = sp.querySelector("small"); if (sm) sm.textContent = S.tag;
    });
    document.title = S.brand + " - " + S.tag + " | " + S.syllabus + " Study Companion";
    applyPrize();
  }

  /* ---------- menus, subject grid, search form ---------- */
  var ssub = $("ssub"), sform2 = $("sform2");
  D.forEach(function (s) {
    if (ssub) ssub.add(new Option(s.name, s.id));
    var b = document.createElement("button");
    b.type = "button"; b.dataset.sub = s.id;
    b.innerHTML = esc(s.name) + "<small>" + s.topics.length + "</small>";
    $("subjMenu").appendChild(b);
  });
  if (sform2) {
    sform2.innerHTML = "";
    sform2.add(new Option("All forms", ""));
    S.forms.forEach(function (n) { sform2.add(new Option("Form " + n, String(n))); });
  }
  S.forms.forEach(function (n) {
    var b = document.createElement("button");
    b.type = "button"; b.dataset.form = n; b.textContent = "Form " + n;
    $("formMenu").appendChild(b);
  });
  D.forEach(function (s) {
    var b = document.createElement("button");
    b.className = "card"; b.dataset.sub = s.id;
    b.innerHTML = '<i class="sicon">' + esc(initials(s.name)) + '</i><strong>' + esc(s.name) + '</strong><span class="scount">' + s.topics.length + " topics · " + formsLabel(s) + "</span>";
    $("sg").appendChild(b);
  });
  applySite();

  function closeDD() {
    [].forEach.call(document.querySelectorAll(".dd.open"), function (d) {
      d.classList.remove("open");
      var b = d.querySelector(".ddb"); if (b) b.setAttribute("aria-expanded", "false");
    });
  }
  function setMenu(open) {
    var l = $("links"), m = $("menu"), b = $("navback");
    if (l) l.classList.toggle("open", open);
    if (m) {
      m.setAttribute("aria-expanded", open);
      m.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    }
    if (b) b.hidden = !open;
    document.body.classList.toggle("menu-open", !!open && innerWidth <= NAV_BREAK);
  }
  function closeMenu() { setMenu(false); }
  [].forEach.call(document.querySelectorAll(".ddb"), function (b) {
    b.onclick = function (e) {
      e.stopPropagation();
      var d = b.parentNode, o = !d.classList.contains("open");
      closeDD();
      if (o) { d.classList.add("open"); b.setAttribute("aria-expanded", "true"); }
    };
  });
  document.addEventListener("click", function (e) {
    if (!e.target.closest(".dd")) closeDD();
    if (!e.target.closest("#links") && !e.target.closest("#menu")) closeMenu();
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") { closeDD(); closeMenu(); } });
  if ($("menu")) $("menu").onclick = function (e) {
    e.stopPropagation();
    setMenu(!$("links").classList.contains("open"));
  };
  if ($("navback")) $("navback").onclick = closeMenu;
  [].forEach.call(document.querySelectorAll("#links a"), function (a) { a.addEventListener("click", closeMenu); });
  if ($("navSearch")) $("navSearch").onclick = function () {
    closeMenu();
    if (communityView) leaveCommunity(false);
    var f = $("sform");
    if (f) {
      var top = f.getBoundingClientRect().top + window.scrollY - (scrollOffset() + 12);
      window.scrollTo({ top: Math.max(0, top), behavior: rm ? "auto" : "smooth" });
    }
    setTimeout(function () { if ($("sq")) $("sq").focus({ preventScroll: true }); }, rm ? 0 : 350);
  };
  if ($("sfilterToggle")) $("sfilterToggle").onclick = function () {
    var f = $("sform"), open = f.classList.toggle("filters-open");
    this.setAttribute("aria-expanded", open);
  };
  addEventListener("resize", function () { if (innerWidth > NAV_BREAK) closeMenu(); });

  /* ---------- search ---------- */
  function run() {
    closeMenu();
    var sub = ssub.value, f = sform2.value, q = $("sq").value.trim().toLowerCase();
    var w = q.split(/\s+/).filter(Boolean);
    var source = w.length ? all.concat(allSubs) : all;
    var found = source.filter(function (x) {
      return (!sub || x.s.id === sub) && (!f || topicForms(x.t).indexOf(Number(f)) !== -1);
    }).map(function (x) {
      var ls = lessonFor(x);
      var parent = x.t.sub ? (x.t.parentCode + " " + x.t.parentTitle + " ") : "";
      var hay = (x.t.t + " " + parent + x.s.name + " " + (x.t.k || "") + " " + ((ls || {}).kw || "")).toLowerCase(), sc = 0;
      w.forEach(function (k) { if (x.t.t.toLowerCase().indexOf(k) > -1) sc += 3; else if (hay.indexOf(k) > -1) sc += 1; });
      return { x: x, sc: w.length ? sc : 1, ls: ls };
    }).filter(function (o) { return o.sc > 0; })
      .sort(function (a, b) { return b.sc - a.sc || (b.ls ? 1 : 0) - (a.ls ? 1 : 0) || a.x.t.f - b.x.t.f || a.x.t.c.localeCompare(b.x.t.c); });

    var total = found.length, r = found.slice(0, 120), g = $("rgrid");
    g.innerHTML = "";
    var label = q ? "Results for “" + $("sq").value.trim() + "”" : (ssub.options[ssub.selectedIndex].text) + (f ? " · Form " + f : "");
    $("rh").textContent = label;
    $("rp").textContent = total + (total === 1 ? " item" : " items") + " found from the syllabus" +
      (r.length < total ? " · showing the first " + r.length + ". Search or choose a subject to narrow the list." : "");
    var lastG = null, multiF = r.length > 1 && r.some(function (o) { return o.x.t.f !== r[0].x.t.f; });
    r.forEach(function (o) {
      var x = o.x, grp = topicGroup(x.t);
      if (!q) {
        var gk = (multiF ? topicFormLabel(x.t) : "") + (grp ? (multiF ? " · " : "") + grp : "");
        if (gk && gk !== lastG) { lastG = gk; var hh = document.createElement("h3"); hh.className = "grp"; hh.textContent = gk; g.appendChild(hh); }
      }
      var b = document.createElement("button");
      b.className = "card"; b.dataset.k = x.k;
      var ls = lessonFor(x);
      var meta = esc(x.s.name) + " · " + esc(topicFormLabel(x.t)) + (grp ? " · " + esc(grp) : "") + (x.t.sub ? " · " + esc(x.t.parentCode) + " " + esc(x.t.parentTitle) : "");
      b.innerHTML = '<span class="meta">' + meta + "</span><h3>" + esc(x.t.t) + '</h3><span class="badge' + (ls ? "" : " ai") + '">' + lessonBadge(ls) + "</span>";
      g.appendChild(b);
    });
    $("askbox").innerHTML = q ? '<p class="meta">' + (total ? "Not what you were looking for?" : "No syllabus topic matched.") + ' <button class="back" id="askq" type="button">Ask Favour Solutions about “' + esc($("sq").value.trim()) + '”</button></p>' : "";
    if ($("askq")) $("askq").onclick = function () { openAsk($("sq").value.trim()); };
    show("lesson", false); show("results", true); go("results");
  }
  $("sform").onsubmit = function (e) { e.preventDefault(); run(); };
  [].forEach.call(document.querySelectorAll(".chip"), function (c) { c.onclick = function () { $("sq").value = c.dataset.s; run(); }; });
  if (ssub) ssub.onchange = run;
  if (sform2) sform2.onchange = run;
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-sub],[data-form]");
    if (b && (b.closest("#subjMenu") || b.closest("#formMenu") || b.closest("#sg"))) {
      if (b.dataset.sub) { ssub.value = b.dataset.sub; sform2.value = ""; }
      else sform2.value = b.dataset.form;
      $("sq").value = "";
      closeDD(); run(); return;
    }
    var c = e.target.closest("#rgrid .card");
    if (c) openLesson(c.dataset.k);
  });

  /* ---------- lessons ---------- */
  function list(a, t) { return "<" + t + ">" + a.map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</" + t + ">"; }
  function lessonBadge(ls) { return !ls ? "Explained by Favour Solutions" : (ls.draft ? "Draft lesson" : "Full lesson"); }
  function lessonSourceLabel(src, ls) {
    if (src === "db") return '<p class="meta">Approved lesson.</p>';
    if (ls && ls.draft) return '<p class="meta">Draft lesson, awaiting teacher review.</p>';
    return "";
  }
  function lessonPill(x) {
    var meta = esc(x.s.name) + " · " + esc(topicFormLabel(x.t));
    if (x.t.sub) meta += " · Subtopic " + esc(x.t.c) + " · " + esc(x.t.parentCode) + " " + esc(x.t.parentTitle);
    else meta += (topicGroup(x.t) ? " · " + esc(topicGroup(x.t)) : "") + " · Topic " + esc(x.t.c);
    return '<span class="pill">' + meta + "</span>";
  }
  function renderLessonHTML(x, ls, source) {
    function pill() {
      var meta = esc(x.s.name) + " · " + esc(x.t.fl || ("Form " + x.t.f));
      var grp = x.t.g || x.t.strand || "";
      if (x.t.sub) meta += " · Subtopic " + esc(x.t.c) + " · " + esc(x.t.parentCode) + " " + esc(x.t.parentTitle);
      else meta += (grp ? " · " + esc(grp) : "") + " · Topic " + esc(x.t.c);
      return '<span class="pill">' + meta + "</span>";
    }
    function curriculum() {
      var h = "";
      if (x.t.sub) {
        h += '<p class="meta"><button class="back curriculum-parent" id="parentTopic" type="button">← Topic ' + esc(x.t.parentCode) + " " + esc(x.t.parentTitle) + "</button></p>";
        var ct = x.t.ct || [];
        if (ct.length) h += '<details class="curriculum-box"><summary>Syllabus focus (' + ct.length + " competence" + (ct.length === 1 ? "" : "s") + ")</summary><ul>" + ct.map(function (c) { return "<li>" + esc(c) + "</li>"; }).join("") + "</ul></details>";
        else if (x.t.needsReview) h += '<p class="meta">This subtopic is awaiting syllabus review.</p>';
      } else if (x.subs && x.subs.length) {
        h += '<section class="curriculum-box"><h3>Subtopics in this topic</h3><div class="subgrid">' + x.subs.map(function (sub) {
          return '<button type="button" class="btn ghost sm subtopic-btn" data-sub="' + esc(sub.k) + '"><strong>' + esc(sub.t.c) + "</strong> " + esc(sub.t.t) + "</button>";
        }).join("") + "</div></section>";
      } else if (x.t.needsReview) h += '<p class="meta">This topic is awaiting syllabus review in the source dataset.</p>';
      return h;
    }
    var h = '<button class="back" id="bk" type="button">← Back to results</button>' + pill() + "<h2>" + esc(x.t.t) + "</h2>" + SAVEBAR + lessonSourceLabel(source, ls);
    if (ls) {
      h += "<p>" + esc(ls.intro || "") + "</p><h3>Key ideas</h3>" + list((ls.points||[]), "ul") +
        '<h3>Worked example</h3><div class="ex"><p><strong>' + esc((ls.ex && ls.ex.q) || "") + "</strong></p>" + list(((ls.ex && ls.ex.steps) || []), "ol") +
        '<p class="ans">Answer: ' + esc((ls.ex && ls.ex.a) || "") + "</p></div><h3>Common mistakes</h3>" + list((ls.mistakes||[]), "ul") +
        "<h3>Try it yourself</h3>" + ((ls.practice||[]).map(function (p) { return "<details><summary>" + esc(p && p.q || "") + "</summary><p>" + esc(p && p.a || "") + "</p></details>"; }).join(""));
    }
    h += curriculum();
    h += '<div class="aibox">' + (ls ? "<h3>Still unclear?</h3>" : "") + '<div class="airow"><button class="btn" id="askt" type="button">' + (ls ? "Explain it differently" : "Explain this " + (x.t.sub ? "subtopic" : "topic") + " in detail") + '</button><button class="btn ghost" id="askd" type="button">Explain with diagram</button></div><div class="out" id="aiout" aria-live="polite"></div></div>';
    h += '<section class="related" id="relatedPast"><div class="head"><p class="eyebrow">Past papers</p><h3>Related past questions</h3><p class="meta" id="relatedMsg">Published questions tagged to this topic.</p></div><div class="rlist" id="relatedList"><span class="meta">Loading…</span></div></section>';
    return h;
  }
  function wireLesson(x, ls, noAuto) {
    $("bk").onclick = backTo;
    var noun = itemNoun(x), within = x.t.sub ? " in the topic \"" + x.t.parentTitle + "\"" : "";
    $("askt").onclick = function () {
      ask("Explain the " + noun + " \"" + x.t.t + "\"" + within + " (" + x.s.name + ", " + topicFormLabel(x.t) + ", ECZ O-Level syllabus) in detail" + (ls ? " in a different way from a standard textbook, using a new example" : ""), $("aiout"), x, !!ls);
    };
    if ($("askd")) $("askd").onclick = function () {
      ask("Explain the " + noun + " \"" + x.t.t + "\"" + within + " (" + x.s.name + ", " + topicFormLabel(x.t) + ", ECZ O-Level syllabus) in detail with a clear labelled diagram. " + (ls ? "Use a different example from the lesson." : "Include the key parts of the diagram."), $("aiout"), x, !!ls);
    };
    if ($("parentTopic")) $("parentTopic").onclick = function () { openLesson(x.t.parentId); };
    [].forEach.call($("lbody").querySelectorAll(".subtopic-btn"), function (b) {
      b.onclick = function () { openLesson(b.dataset.sub); };
    });
    if (!ls && !noAuto) $("askt").click();
  }
  async function loadRelatedPast(x) {
    var box = $("relatedList"), msg = $("relatedMsg");
    if (!box) return;
    try {
      var q = new URLSearchParams({ topic: (x.t && x.t.id) || x.k || "", legacy: x.legacy || "" });
      var data = await api("GET", "/api/past-papers/related?" + q.toString());
      var items = (data && data.items) || [];
      if (!items.length) { box.innerHTML = '<p class="meta">No published past questions are tagged to this topic yet.</p>'; return; }
      box.innerHTML = items.map(function (i) {
        var label = esc(i.paperTitle || "Past paper") + " · " + esc(i.year) + " · Form " + esc(i.form) + " · Q" + esc(i.questionNumber) + (i.marks ? " · " + esc(i.marks) + " marks" : "");
        return '<details class="rpq"><summary>' + label + '</summary><p>' + esc(i.text) + '</p><p class="meta"><a class="back" href="/past-papers.html?paper=' + encodeURIComponent(i.paperId) + '">Open paper →</a></p></details>';
      }).join("");
      math(box);
    } catch (e) {
      if (e && e.status === 401) {
        if (msg) msg.textContent = "Log in from the main site to see past questions.";
        box.innerHTML = '<p class="meta">Log in to view published past questions.</p>';
      } else {
        box.innerHTML = '<p class="meta">Past questions could not be loaded right now.</p>';
      }
    }
  }
  async function fetchApprovedLesson(topicId) {
    var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var timer = setTimeout(function(){ try{ if(ctrl) ctrl.abort(); }catch(e){} }, 4000);
    try {
      var r = await fetch("/api/lesson?id=" + encodeURIComponent(topicId), { credentials: "same-origin", signal: ctrl ? ctrl.signal : undefined });
      if (r.status === 404) return null;
      var data = await readData(r).catch(function(){ return null; });
      if (!r.ok || !data || !data.lesson || data.lesson.status !== "approved" || !data.lesson.content) return null;
      return data.lesson.content;
    } catch (e) { return null; }
    finally { clearTimeout(timer); }
  }
  function renderLessonLoading(x) {
    return '<button class="back" id="bk" type="button">← Back to results</button>' + lessonPill(x) + "<h2>" + esc(x.t.t) + "</h2>" + SAVEBAR + '<p class="meta" id="lessonLoadMsg">Loading lesson…</p><div class="aibox"><div class="out" id="aiout" aria-live="polite"></div></div>';
  }
  async function openLesson(k, noAuto) {
    var x = findTopicByKey(k);
    if (!x) return;
    cur = { key: x.k, title: x.t.t, meta: x.s.name + " · " + topicFormLabel(x.t) + (x.t.sub ? " · Subtopic " + x.t.c : ""), answer: "" };
    // Loading state; falls back on timeout/error/offline.
    $("lbody").innerHTML = renderLessonLoading(x);
    show("results", false); show("lesson", true);
    $("lbody").focus({ preventScroll: true }); go("lesson");
    $("bk").onclick = backTo;
    // Serving order: approved DB > lessons.js > live AI.
    var dbLesson = await fetchApprovedLesson(x.t.id || x.k);
    var ls = (dbLesson && typeof dbLesson === "object") ? dbLesson : (lessonFor(x) || L[String(k || "")] || null);
    var source = dbLesson ? "db" : "local";
    $("lbody").innerHTML = renderLessonHTML(x, ls, source);
    math($("lbody"));
    wireLesson(x, ls, noAuto);
    loadRelatedPast(x);
  }
  var cur = null;
  var SAVEBAR = '<div class="savebar"><button class="btn ghost sm" id="savebtn" type="button">☆ Save for later</button><span class="meta">Saved work is kept for 7 days.</span></div>';
  function backTo() { show("lesson", false); if ($("rgrid").children.length) { show("results", true); go("results"); } else go("top"); }

  /* ---------- AI helper ---------- */
  function md(t) {
    var o = [], ul = false, ol = false, M = [];
    t = String(t == null ? "" : t).replace(/\r/g, "");
    t = t.replace(/(^|[^\\])(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\$)(?:\S(?:[^$\\\n]|\\.)*?\S|\S)\$)/g, function (m, pre, tok) { M.push(tok); return pre + "\u0001" + (M.length - 1) + "\u0001"; });
    function c() { if (ul) { o.push("</ul>"); ul = false; } if (ol) { o.push("</ol>"); ol = false; } }
    function inl(s) { return esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>"); }
    t.split("\n").forEach(function (l) {
      var m;
      if (!l.trim()) { c(); return; }
      if (/^\s*[-*_]{3,}\s*$/.test(l)) { c(); o.push("<hr>"); }
      else if (m = l.match(/^#{1,4}\s+(.*)/)) { c(); o.push("<h4>" + inl(m[1]) + "</h4>"); }
      else if (m = l.match(/^\s*[-*]\s+(.*)/)) { if (!ul) { c(); o.push("<ul>"); ul = true; } o.push("<li>" + inl(m[1]) + "</li>"); }
      else if (m = l.match(/^\s*\d+[.)]\s+(.*)/)) { if (!ol) { c(); o.push("<ol>"); ol = true; } o.push("<li>" + inl(m[1]) + "</li>"); }
      else { c(); o.push("<p>" + inl(l) + "</p>"); }
    });
    c();
    return o.join("").replace(/\u0001(\d+)\u0001/g, function (_, i) { return esc(M[+i]); });
  }
  function math(el, ignoredClasses) {
    if (!window.renderMathInElement || !el) return;
    try {
      var opts = {
        delimiters: [{ left: "$$", right: "$$", display: true }, { left: "\\[", right: "\\]", display: true }, { left: "\\(", right: "\\)", display: false }, { left: "$", right: "$", display: false }],
        throwOnError: false
      };
      if (ignoredClasses && ignoredClasses.length) opts.ignoredClasses = ignoredClasses;
      renderMathInElement(el, opts);
    } catch (e) {}
  }
  function wantsDiagram(q, subject) {
    var text = String(q || "");
    if (/\b(diagram|draw|sketch|graph\w*|plot|figure|illustration|illustrate|label(?:led|ed)?\s+(?:diagram|figure|graph|drawing)|flow\s*chart|pie\s*chart|bar\s*chart|number\s*line|coordinate\s*plane|tree\s*diagram|venn\s*diagram|cross[- ]section|schematic|blueprint)\b/i.test(text)) return true;
    if (/^\s*(?:simplify|solve|calculate|evaluate|factoris(?:e|e)|expand|find\s+the\s+value\s+of|what\s+is)\s+[\d\s+\-*/=^().xya-z]+\s*[?.]?\s*$/i.test(text)) return false;
    if (/\b(angle|triangle|quadrilateral|rectangle|square|parallelogram|trapez(?:ium|oid)|rhombus|kite|polygon|circle|radius|diameter|circumference|chord|arc|sector|segment|tangent|cube|cuboid|cylinder|cone|sphere|prism|pyramid|net\s+of|bearing|locus|loci|construction|bisect(?:or|ion)?|symmetry|reflection|rotation|translation|enlargement|transformation|congruent|similar\s+(?:shape|triangle)|coordinate|cartesian|x-?axis|y-?axis|gradient|intercept|linear\s+graph|quadratic\s+graph|simultaneous\s+graph|vector|circuit|series\s+circuit|parallel\s+circuit|resistor|ammeter|voltmeter|battery|cell|switch|magnet(?:ic|ism)?|electromagnet|ray\s+diagram|lens|mirror|refraction|reflection\s+of\s+light|wave|transverse|longitudinal|pendulum|pulley|lever|inclined\s+plane|free[- ]body|force\s+diagram|equilibrium\s+of\s+forces|moment|pressure|hydraulic|heart|lung|digestive\s+system|respiratory\s+system|circulatory\s+system|excretory\s+system|reproductive\s+system|skeleton|eye|ear|brain|neuron|leaf|flower|root|stem|plant\s+cell|animal\s+cell|microscope|photosynthesis|food\s+chain|food\s+web|water\s+cycle|carbon\s+cycle|nitrogen\s+cycle|rock\s+cycle|volcano|earthquake|soil\s+profile|weather|climate\s+graph|map|scale\s+drawing|plan\s+and\s+elevation)\b/i.test(text)) return true;
    var s = String(subject || "").toLowerCase();
    if (/\b(draw|label|structure|parts?\s+of|process\s+of|stages?\s+of|life\s+cycle)\b/i.test(text) && /\b(biology|science|physics|geography|agric|design|technology|computer)\b/.test(s)) return true;
    return false;
  }
  function sanitizeSvg(svg) {
    var s = String(svg || "").trim();
    var m = s.match(/<svg[\s\S]*?<\/svg>/i);
    if (!m) return "";
    s = m[0];
    s = s.replace(/<script[\s\S]*?<\/script>/gi, "");
    s = s.replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "");
    s = s.replace(/<style[\s\S]*?<\/style>/gi, "");
    s = s.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    s = s.replace(/\s(?:xlink:)?href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi, function (_, _q, d, sq, bare) {
      var v = String(d != null ? d : (sq != null ? sq : bare || "")).trim();
      if (/^#[-A-Za-z0-9_]+$/.test(v)) return ' href="' + v + '"';
      return "";
    });
    s = s.replace(/<([A-Za-z0-9:-]+)([^>]*)>/g, function (full, name, attrs) {
      var tag = String(name || "").toLowerCase();
      var allowed = {svg:1,g:1,path:1,rect:1,circle:1,ellipse:1,line:1,polyline:1,polygon:1,text:1,tspan:1,defs:1,marker:1,title:1,desc:1,use:1,symbol:1,lineargradient:1,stop:1,clippath:1};
      if (!allowed[tag]) return "";
      if (full.charAt(1) === "/") return "</" + tag + ">";
      var out = "<" + tag;
      var re = /([A-Za-z_:][A-Za-z0-9:_.-]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
      var a;
      var okAttr = {viewbox:1,width:1,height:1,xmlns:1,fill:1,stroke:1,"stroke-width":1,"stroke-linecap":1,"stroke-linejoin":1,"stroke-dasharray":1,d:1,x:1,y:1,x1:1,y1:1,x2:1,y2:1,cx:1,cy:1,r:1,rx:1,ry:1,points:1,transform:1,opacity:1,"fill-opacity":1,"stroke-opacity":1,"font-size":1,"font-family":1,"text-anchor":1,"dominant-baseline":1,id:1,class:1,offset:1,"stop-color":1,"stop-opacity":1,gradientunits:1,gradienttransform:1,"marker-end":1,"marker-start":1,refx:1,refy:1,markerwidth:1,markerheight:1,orient:1,"clip-path":1,role:1,"aria-label":1};
      while ((a = re.exec(attrs || ""))) {
        var attr = String(a[1] || "").toLowerCase();
        var val = a[3] != null ? a[3] : (a[4] != null ? a[4] : a[5] || "");
        if (attr === "href" || attr === "xlink:href") {
          if (tag === "use" && /^#[-A-Za-z0-9_]+$/.test(val)) out += ' href="' + val + '"';
          continue;
        }
        if (!okAttr[attr]) continue;
        if (/javascript:/i.test(val) || /^data:/i.test(val)) continue;
        out += " " + (attr === "viewbox" ? "viewBox" : attr) + '="' + esc(val) + '"';
      }
      if (tag === "svg") {
        if (!/viewBox\s*=/.test(out)) out += ' viewBox="0 0 760 420"';
        if (!/\swidth\s*=/.test(out)) out += ' width="100%"';
        if (!/\sheight\s*=/.test(out)) out += ' height="auto"';
        if (!/xmlns\s*=/.test(out)) out += ' xmlns="http://www.w3.org/2000/svg"';
        out += ' class="aid-svg"';
      }
      return out + ">";
    });
    if (!/^<svg[\s\S]*<\/svg>$/i.test(s)) return "";
    return s;
  }
  function renderDiagram(d) {
    if (!d) return "";
    if (d.kind === "image" && d.data) {
      var mime = String(d.mimeType || "image/png").toLowerCase();
      if (!/^image\/(png|jpeg|jpg|gif|webp|svg\+xml)$/.test(mime)) mime = "image/png";
      return '<figure class="aidiagram"><img class="aid-img" alt="' + esc(d.alt || "Diagram") + '" loading="lazy" src="data:' + mime + ';base64,' + String(d.data).replace(/[^A-Za-z0-9+/=_\-]/g, "") + '"></figure>';
    }
    if (d.kind === "svg") {
      var svg = sanitizeSvg(d.svg);
      if (svg) return '<figure class="aidiagram">' + svg + '</figure>';
    }
    return "";
  }
  function ask(q, out, x, fresh) {
    var ref = cur;
    var diagram = wantsDiagram(q, x && x.s && x.s.name);
    out.innerHTML = '<p class="load">' + (diagram ? "Favour Solutions is writing your explanation and diagram…" : "Favour Solutions is writing your explanation…") + '</p>';
    var payload = { question: q, subject: x ? x.s.name : "", form: x ? x.t.f : "", fresh: !!fresh, diagram: diagram };
    if (x && x.t) payload.curriculumId = x.t.id || x.k;
    fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken() }, body: JSON.stringify(payload), credentials: "same-origin" })
      .then(function (r) {
        return r.text().then(function (t) {
          var j;
          try { j = JSON.parse(t); } catch (e) { throw new Error(t && t.slice(0, 160).replace(/\s+/g, " ").trim() || ("Server error (" + r.status + ")")); }
          if (!r.ok) throw new Error(j.error || ("Server error (" + r.status + ")"));
          return j;
        });
      })
      .then(function (j) {
        var html = "";
        if (j.diagramNotice) html += '<p class="meta notice">' + esc(String(j.diagramNotice)) + '</p>';
        html += renderDiagram(j.diagram);
        var answer = j.answer || j.explanation || "";
        html += md(answer);
        out.innerHTML = html || '<p class="meta">No answer was returned.</p>';
        math(out);
        if (cur && cur === ref) cur.answer = j.answer || j.explanation || "";
      })
      .catch(function (e) {
        out.innerHTML = '<div class="fail"><p><strong>We are sorry, Favour Solutions could not prepare this explanation just now.</strong></p><p>Please check your connection and try again in a moment.</p><p><button class="btn" id="retry" type="button">Try again</button></p><details class="tech"><summary>Technical details</summary><p>' + esc(e.message) + "</p></details></div>";
        if ($("retry")) $("retry").onclick = function () { ask(q, out, x, fresh); };
      });
  }
  function openAsk(q) {
    cur = { key: "ask:" + q.slice(0, 150), title: q.slice(0, 120), meta: "Your question", answer: "" };
    $("lbody").innerHTML = '<button class="back" id="bk" type="button">← Back to results</button><h2>' + esc(q) + "</h2>" + SAVEBAR + '<div class="aibox plain"><div class="out" id="aiout" aria-live="polite"></div></div>';
    show("results", false); show("lesson", true); go("lesson"); $("bk").onclick = backTo;
    ask(q + " (ECZ O-Level syllabus, Forms 1-4)", $("aiout"), null);
  }

  /* ---------- theme, progress, scroll spy, back to top ---------- */
  function dark() {
    if (root.dataset.theme) return root.dataset.theme === "dark";
    try { return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches); } catch (e) { return false; }
  }
  function paint() {
    var d = dark(), b = $("theme"), m = document.querySelector('meta[name="theme-color"]');
    b.setAttribute("aria-pressed", d);
    b.setAttribute("aria-label", d ? "Switch to light mode" : "Switch to dark mode");
    b.title = b.getAttribute("aria-label");
    if (m) m.content = d ? "#0e131a" : "#f4f6fb";
  }
  $("theme").onclick = function () {
    root.classList.add("theming");
    root.dataset.theme = dark() ? "light" : "dark";
    try { store.setItem("ms_theme", root.dataset.theme); } catch (e) {}
    paint();
    setTimeout(function () { root.classList.remove("theming"); }, 450);
  };
  paint();
  var scheme = null;
  try { scheme = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null; } catch (e) { scheme = null; }
  function onScheme() { if (!root.dataset.theme) paint(); }
  if (scheme && scheme.addEventListener) scheme.addEventListener("change", onScheme);
  else if (scheme && scheme.addListener) scheme.addListener(onScheme);

  var hdr = document.querySelector("header");
  var spy = [["community", "navCommunity"], ["how", "navHow"]];
  function syncHdr() {
    var h = hdr && hdr.getBoundingClientRect().height;
    if (h) root.style.setProperty("--scroll-offset", Math.ceil(h + 16) + "px");
  }
  function onS() {
    var y = scrollY, m = root.scrollHeight - innerHeight;
    if (!communityView) homeScrollY = y;
    $("prog").style.transform = "scaleX(" + (m > 0 ? y / m : 0) + ")";
    hdr.classList.toggle("scrolled", y > 8);
    $("totop").classList.toggle("show", y > 600);
    var mark = (!communityView && y < 240) ? "navHome" : null, line = y + ((hdr && hdr.offsetHeight) || 68) + 16;
    spy.forEach(function (p) {
      var s = $(p[0]);
      if (s && s.offsetTop <= line && s.offsetTop + s.offsetHeight > line) mark = p[1];
    });
    [].forEach.call(document.querySelectorAll(".links > a"), function (a) { a.classList.toggle("active", a.id === mark); });
  }
  addEventListener("scroll", onS, { passive: true });
  addEventListener("resize", syncHdr, { passive: true });
  function jumpHash() {
    var id = location.hash && location.hash.slice(1);
    if (id === "community" || /^community\//.test(id || "")) {
      var tab = communityHashTab();
      applyCommunityHashTab(tab);
      enterCommunity();
      setCommunityHash(tab, true);
      return;
    }
    if (communityView) leaveCommunity(!id);
    if (!id || !$(id)) return;
    var e = $(id), off = scrollOffset(), top = e.getBoundingClientRect().top;
    if (top < off - 2 || top > off + 48) {
      window.scrollTo({ top: Math.max(0, e.getBoundingClientRect().top + window.scrollY - off), behavior: "auto" });
    }
  }
  try {
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) document.fonts.ready.then(function () { syncHdr(); onS(); if (location.hash) jumpHash(); });
  } catch (e) {}
  syncHdr();
  if (/^#community(?:\/|$)/.test(location.hash || "")) enterCommunity();
  onS();
  if (location.hash) setTimeout(jumpHash, 60);
  addEventListener("hashchange", jumpHash);
  $("totop").onclick = function () { scrollTo({ top: 0, behavior: rm ? "auto" : "smooth" }); };
  try {
    var gapProbe = document.createElement("div");
    gapProbe.style.cssText = "display:flex;gap:1px;position:absolute;visibility:hidden;padding:0;border:0";
    var gapA = document.createElement("div"); var gapB = document.createElement("div");
    gapA.style.cssText = "width:1px;height:1px;padding:0;border:0"; gapB.style.cssText = "width:1px;height:1px;padding:0;border:0";
    gapProbe.appendChild(gapA); gapProbe.appendChild(gapB);
    document.documentElement.appendChild(gapProbe);
    var hasFlexGap = gapProbe.getBoundingClientRect().width >= 3;
    gapProbe.parentNode.removeChild(gapProbe);
    if (!hasFlexGap) document.documentElement.className += (document.documentElement.className ? " " : "") + "no-flex-gap";
  } catch (e) {}

  /* ---------- accounts, saved work ---------- */
  var me = null, mode = "in", resetTok = "", pendingSave = false, savedItems = [], savedPickerLoaded = false, savedPickerLoading = false, adlg = $("adlg"), sdlg = $("sdlg"), fdlg = $("fdialog"), qdlg = $("qdlg"), duelDlg = $("duelDlg");
  var qPromptShown = false, pendingQuiz = false, quizAutoStart = false;
  var notifs = [], notifUnread = 0, notifTimer = null, notifOpen = false;
  var duelPollTimer = null, duelPollBusy = false, duelShown = {}, duelQueue = [], duelActive = null, duelRetryTimer = null;
  function anyDialogOpen(){ return [adlg, sdlg, fdlg, qdlg, duelDlg].some(function(x){ return x && (x.open || x.hasAttribute("open")); }); }
  function ensureDialog(d){
    if(!d) return d;
    var proto = window.HTMLDialogElement && window.HTMLDialogElement.prototype;
    var hasNative = !!(proto && typeof proto.showModal === "function" && typeof proto.close === "function" && typeof d.showModal === "function");
    if(!hasNative){
      if (d.__fsFallbackHandlers) return d;
      d.open = false;
      d._lastFocus = null;
      d.showModal = function(){
        d._lastFocus = document.activeElement;
        d.open = true;
        d.setAttribute("open","");
        d.style.display = "flex";
        if (d.className.indexOf("dialog-fallback") === -1) d.className += (d.className ? " " : "") + "dialog-fallback";
        document.body.classList.add("dialog-open");
        var f = d.querySelector("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])");
        if (f && typeof f.focus === "function") { try { f.focus(); } catch (e) {} }
      };
      d.close = function(){
        if (!d.open && !d.hasAttribute("open")) return;
        d.open = false;
        d.removeAttribute("open");
        d.style.display = "none";
        if(!anyDialogOpen()) document.body.classList.remove("dialog-open");
        var f = d._lastFocus;
        d._lastFocus = null;
        if (f && typeof f.focus === "function") {
          try { f.focus(); } catch (e) {}
        }
        try { d.dispatchEvent(new Event("close")); } catch (e) {}
      };
      d.addEventListener("click", function(e){
        if (e.target === d) d.close();
      });
      d.addEventListener("keydown", function(e){
        e = e || window.event;
        if ((e.key === "Escape" || e.key === "Esc" || e.keyCode === 27) && (d.open || d.hasAttribute("open"))) {
          if (e.preventDefault) e.preventDefault();
          d.close();
        }
      });
      d.__fsFallbackHandlers = true;
    } else {
      d.addEventListener("close", function(){ if(!anyDialogOpen()) document.body.classList.remove("dialog-open"); });
      d.addEventListener("cancel", function(){ setTimeout(function(){ if(!anyDialogOpen()) document.body.classList.remove("dialog-open"); },0); });
    }
    return d;
  }
  ensureDialog(adlg); ensureDialog(sdlg); ensureDialog(fdlg); ensureDialog(qdlg); ensureDialog(duelDlg);
  function csrfToken() {
    var m = document.cookie.match(/(?:^|;\s*)fs_csrf=([^;]+)/);
    if (!m) return "";
    try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
  }
  function readData(res) {
    if (res && typeof res.json === "function" && typeof res.text !== "function") {
      return Promise.resolve(res.json()).catch(function () { return null; });
    }
    return Promise.resolve(res && res.text ? res.text() : "").then(function (t) {
      try { return JSON.parse(t); } catch (e) { return null; }
    }).catch(function () { return null; });
  }
  function api(m, u, b) {
    var headers = {};
    if (b) headers["Content-Type"] = "application/json";
    if (m !== "GET" && m !== "HEAD") {
      var t = csrfToken();
      if (t) headers["X-CSRF-Token"] = t;
    }
    return fetch(u, { method: m, headers: headers, body: b ? JSON.stringify(b) : undefined, credentials: "same-origin", cache: "no-store" })
      .catch(function () { throw new Error("Cannot reach the Favour Solutions server. Please check your connection."); })
      .then(function (r) {
        return r.text().then(function (t) {
          var j = {};
          try { j = JSON.parse(t); } catch (e) {}
          if (!r.ok) {
            var e = new Error(j.error || t && t.slice(0, 160).replace(/\s+/g, " ").trim() || ("Server error (" + r.status + ")"));
            e.status = r.status; throw e;
          }
          return j;
        });
      });
  }
  function toast(t) {
    var e = $("toast"); e.textContent = t; e.classList.add("show");
    clearTimeout(toast.t); toast.t = setTimeout(function () { e.classList.remove("show"); }, 2800);
  }
  function bindDD(b) {
    b.onclick = function (e) {
      e.stopPropagation();
      var d = b.parentNode, o = !d.classList.contains("open");
      closeDD(); closeMenu();
      if (o) { d.classList.add("open"); b.setAttribute("aria-expanded", "true"); }
    };
  }
  function syncFooter() {
    var l = $("footLogin"), s = $("footSignup");
    if (!l) return;
    l.textContent = me ? "Log out" : "Log in";
    if (s) s.hidden = !!me;
  }
  function doLogout() {
    api("POST", "/api/logout", {}).catch(function () {}).then(function () {
      me = null; savedItems = []; savedPickerLoaded = false; savedPickerLoading = false; commPosts = []; commStats = null; lbData = null; rewardData = null; lbError = ""; commLoaded = false; commTab = communityHashTab(); commSubject = ""; quizData = null; quizError = ""; quizLoading = false; quizStarting = false; quizDeadline = 0; weekendData = null; weekendError = ""; weekendLoading = false; weekendStep = 0; weekendAnswers = []; weekendDuel = ""; weekendChallengeOpen = false; weekendBusy = false; weekendPanel = "guilds";
      notifs = []; notifUnread = 0; notifOpen = false; if (notifTimer) { clearInterval(notifTimer); notifTimer = null; }
      stopDuelPolling(); if (duelDlg && duelDlg.open) duelDlg.close(); duelQueue = []; duelShown = {}; duelActive = null;
      renderAuth(); renderCommunity(); qPromptShown = false; pendingQuiz = false; quizAutoStart = false; toast("You have been logged out.");
    });
  }
  var CH = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  function notifIcon(){
    return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5"/><path d="M9 17a3 3 0 0 0 6 0"/></svg>';
  }
  function renderNotifPanel(){
    var box=$("notifPanel"); if(!box) return;
    var h='<div class="notifHead"><strong>Notifications</strong>'+(notifUnread?'<button class="btn ghost sm" type="button" id="notifMarkAll">Mark all read</button>':'')+'</div>';
    if(!notifs.length){
      h+='<div class="notifEmpty">No notifications yet. When classmates share notes, they will appear here.</div>';
    } else {
      h+='<div class="notifList">'+notifs.map(function(n){
        var when = n.createdAt ? ago(new Date(n.createdAt).getTime()) : '';
        var href = esc(n.link || '#community');
        return '<a class="notifItem'+(n.readAt?'':' unread')+'" href="'+href+'" data-notif-id="'+esc(n.id)+'" data-notif-link="'+href+'"><strong>'+esc(n.title||'Notification')+'</strong><span>'+esc(n.body||'')+'</span>'+(when?'<time>'+esc(when)+'</time>':'')+'</a>';
      }).join('')+'</div>';
    }
    box.innerHTML=h;
    var markAll=$("notifMarkAll");
    if(markAll) markAll.onclick=function(e){ e.preventDefault(); markAllNotifs(); };
    [].forEach.call(box.querySelectorAll('[data-notif-id]'), function(a){
      a.onclick=function(e){ e.preventDefault(); openNotif(a.getAttribute('data-notif-id'), a.getAttribute('data-notif-link')||'#community'); };
    });
  }
  function renderNotifs(){
    var a=$("notifArea"); if(!a) return;
    if(!me){ a.innerHTML=''; a.style.display='none'; return; }
    a.style.display='';
    var badge = notifUnread>0 ? '<span class="notifBadge">'+(notifUnread>99?'99+':notifUnread)+'</span>' : '';
    a.innerHTML = '<button class="icon notifBtn" id="notifBtn" type="button" aria-label="Notifications" aria-haspopup="true" aria-expanded="'+(notifOpen?'true':'false')+'">'+notifIcon()+badge+'</button>'+(notifOpen?'<div class="notifPanel" id="notifPanel"></div>':'');
    var btn=$("notifBtn");
    if(btn) btn.onclick=function(e){ e.preventDefault(); e.stopPropagation(); notifOpen=!notifOpen; renderNotifs(); if(notifOpen){ renderNotifPanel(); loadNotifications(true); } };
    if(notifOpen) renderNotifPanel();
  }
  function closeNotifs(){ if(!notifOpen) return; notifOpen=false; renderNotifs(); }
  function loadNotifications(silent){
    if(!me) return Promise.resolve();
    return api("GET","/api/notifications").then(function(j){
      notifs = Array.isArray(j.items) ? j.items : [];
      notifUnread = Number(j.unread||0) || 0;
      renderNotifs();
    }).catch(function(x){
      if(!silent && x && x.status===401){ me=null; renderAuth(); renderCommunity(); }
    });
  }
  function markAllNotifs(){
    if(!me) return;
    api("POST","/api/notifications",{markAll:true}).then(function(){
      notifs = notifs.map(function(n){ return Object.assign({},n,{readAt:n.readAt||new Date().toISOString()}); });
      notifUnread = 0; renderNotifs();
    }).catch(function(){});
  }
  function openNotif(id, link){
    var n = notifs.filter(function(x){return x.id===id;})[0];
    if(n && !n.readAt){ n.readAt = new Date().toISOString(); notifUnread = Math.max(0, notifUnread-1); renderNotifs(); }
    api("POST","/api/notifications",{id:id}).catch(function(){});
    notifOpen=false; renderNotifs();
    if(link && link.indexOf('#community')===0){ if(!commLoaded) loadCommunity(); else renderCommunity(); go('community'); }
    else if(link){ location.href = link; }
  }
  function startNotifPolling(){
    if(notifTimer) clearInterval(notifTimer);
    notifTimer = setInterval(function(){ if(me && !notifOpen) loadNotifications(true); }, 60000);
  }
  document.addEventListener('click', function(e){
    var area=$('notifArea');
    if(notifOpen && area && !area.contains(e.target)) closeNotifs();
  });

  /* ---------- live duel challenge popup ---------- */
  var DUEL_SEEN_KEY = "fs_duel_seen_v1";
  function duelSeenList(){
    try { var v = JSON.parse(store.getItem(DUEL_SEEN_KEY) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function markDuelSeen(key){
    var list = duelSeenList();
    if (list.indexOf(key) > -1) return;
    list.push(key);
    if (list.length > 120) list = list.slice(-120);
    try { store.setItem(DUEL_SEEN_KEY, JSON.stringify(list)); } catch (e) {}
  }
  function stopDuelPolling(){
    if (duelPollTimer) { clearInterval(duelPollTimer); duelPollTimer = null; }
    if (duelRetryTimer) { clearTimeout(duelRetryTimer); duelRetryTimer = null; }
  }
  function startDuelPolling(){
    if (duelPollTimer) clearInterval(duelPollTimer);
    checkDuelPoll();
    duelPollTimer = setInterval(function () { if (me && !document.hidden) checkDuelPoll(); }, 6000);
  }
  function checkDuelPoll(){
    if (!me || duelPollBusy) return;
    duelPollBusy = true;
    api("GET", "/api/community?view=weekend&action=incoming").then(function (j) {
      duelPollBusy = false;
      if (!me) return;
      var seen = duelSeenList();
      (j.incoming || []).forEach(function (d) {
        var k = "in:" + d.id;
        if (duelShown[k]) return;
        duelShown[k] = 1;
        duelQueue.push({ type: "incoming", duel: d });
      });
      (j.accepted || []).forEach(function (d) {
        var k = "ac:" + d.id;
        if (duelShown[k] || seen.indexOf(k) > -1) return;
        duelShown[k] = 1;
        duelQueue.push({ type: "accepted", duel: d });
      });
      (j.declined || []).forEach(function (d) {
        var k = "de:" + d.id;
        if (duelShown[k] || seen.indexOf(k) > -1) return;
        duelShown[k] = 1;
        markDuelSeen(k);
        var nm = d.opponent && d.opponent.name ? d.opponent.name : "Your classmate";
        toast(nm + " declined the challenge.");
        if (communityView && commTab === "weekend" && weekendData) loadWeekend();
      });
      showNextDuelPopup();
    }).catch(function () { duelPollBusy = false; });
  }
  function scheduleDuelRetry(){
    if (duelRetryTimer) return;
    duelRetryTimer = setTimeout(function () { duelRetryTimer = null; showNextDuelPopup(); }, 700);
  }
  function showNextDuelPopup(){
    if (duelActive || !duelQueue.length || !duelDlg) return;
    if (anyDialogOpen()) { scheduleDuelRetry(); return; }
    var item = duelQueue.shift();
    duelActive = item;
    renderDuelDialog(item);
    if (!duelDlg.open) duelDlg.showModal();
    setTimeout(function () {
      var focusBtn = $("duelAccept") || $("duelPlay");
      if (focusBtn && duelDlg && duelDlg.open) { try { focusBtn.focus(); } catch (e) {} }
    }, 80);
  }
  function closeDuelPopup(){
    if (duelActive && duelActive.type === "accepted" && duelActive.duel) markDuelSeen("ac:" + duelActive.duel.id);
    if (duelDlg && duelDlg.open) duelDlg.close();
    duelActive = null;
    setTimeout(showNextDuelPopup, 180);
  }
  function renderDuelDialog(item){
    var box = $("duelBox"); if (!box) return;
    var d = item.duel || {}, myName = me && me.name ? me.name : "You";
    var opp = item.type === "incoming" ? (d.challenger || {}) : (d.opponent || {});
    var oppName = opp.name || "Classmate";
    var subject = d.subject && d.subject.name ? d.subject.name : "Quick revision";
    var qCount = Number(d.questions) || 0;
    var chips = '<div class="duel-chips"><span>' + esc(subject) + "</span>" + (qCount ? "<span>" + qCount + " question" + (qCount === 1 ? "" : "s") + "</span>" : "") + "<span>" + (item.type === "incoming" ? "Winner earns bonus" : "Duel is live") + "</span></div>";
    var h = '<div class="duel-sparks" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>';
    h += '<div class="duel-top"><span class="duel-live"><i></i>' + (item.type === "incoming" ? "New challenge" : "Challenge accepted") + '</span><button type="button" class="icon duel-x" id="duelClose" aria-label="Close">✕</button></div>';
    h += '<div class="duel-hero"><div class="duel-side"><span class="duel-avatar said">' + esc(initials(oppName)) + '</span><strong>' + esc(oppName) + '</strong><small>' + (opp.form ? "Form " + esc(opp.form) : "Classmate") + '</small></div>';
    h += '<div class="duel-vs"><span>VS</span></div>';
    h += '<div class="duel-side"><span class="duel-avatar me">' + esc(initials(myName)) + '</span><strong>You</strong><small>' + (me && me.form ? "Form " + esc(me.form) : "Ready") + '</small></div></div>';
    if (item.type === "incoming") {
      h += '<h2 id="duelTitle" class="duel-title">' + esc(oppName) + ' challenged you!</h2>';
      h += '<p id="duelNote" class="duel-note">Accept to start a 1v1 quiz sprint. Answer fast, score high and climb the Weekend board.</p>';
      h += chips;
      h += '<div class="duel-actions"><button type="button" class="btn duel-accept" id="duelAccept">Accept &amp; play</button><button type="button" class="btn ghost duel-decline" id="duelDecline">Decline</button></div>';
    } else {
      h += '<h2 id="duelTitle" class="duel-title">' + esc(oppName) + ' accepted!</h2>';
      h += '<p id="duelNote" class="duel-note">Your duel is live. Jump in now and set the score to beat.</p>';
      h += chips;
      h += '<div class="duel-actions"><button type="button" class="btn duel-accept" id="duelPlay">Play now</button><button type="button" class="btn ghost duel-decline" id="duelLater">Later</button></div>';
    }
    h += '<p class="err duel-err" id="duelErr" role="alert"></p>';
    box.innerHTML = h;
    var closeBtn = $("duelClose");
    if (closeBtn) closeBtn.onclick = function () { closeDuelPopup(); };
    var later = $("duelLater");
    if (later) later.onclick = function () {
      markDuelSeen("ac:" + d.id);
      closeDuelPopup();
      if (communityView && commTab === "weekend" && weekendData) loadWeekend();
    };
    var accept = $("duelAccept");
    if (accept) accept.onclick = function () {
      if (duelPollBusy) return;
      var errEl = $("duelErr"), declineBtn = $("duelDecline");
      accept.disabled = true; if (declineBtn) declineBtn.disabled = true;
      accept.textContent = "Starting duel…"; if (errEl) errEl.textContent = "";
      api("POST", "/api/community?view=weekend", { action: "duelAccept", duelId: d.id }).then(function () {
        markDuelSeen("ac:" + d.id);
        closeDuelPopup();
        weekendData = null; weekendError = ""; weekendLoading = false; weekendStep = 0; weekendAnswers = []; weekendDuel = ""; weekendPanel = "duel";
        openCommunityTab("weekend");
        toast("Duel accepted. You are up!");
      }).catch(function (x) {
        accept.disabled = false; if (declineBtn) declineBtn.disabled = false;
        accept.textContent = "Accept & play"; if (errEl) errEl.textContent = x.message;
      });
    };
    var decline = $("duelDecline");
    if (decline) decline.onclick = function () {
      var errEl = $("duelErr"), acceptBtn = $("duelAccept");
      decline.disabled = true; if (acceptBtn) acceptBtn.disabled = true;
      decline.textContent = "Declining…"; if (errEl) errEl.textContent = "";
      api("POST", "/api/community?view=weekend", { action: "duelDecline", duelId: d.id }).then(function () {
        closeDuelPopup();
        if (communityView && commTab === "weekend" && weekendData) loadWeekend();
        toast("Challenge declined.");
      }).catch(function (x) {
        decline.disabled = false; if (acceptBtn) acceptBtn.disabled = false;
        decline.textContent = "Decline"; if (errEl) errEl.textContent = x.message;
      });
    };
    var play = $("duelPlay");
    if (play) play.onclick = function () {
      markDuelSeen("ac:" + d.id);
      closeDuelPopup();
      weekendData = null; weekendError = ""; weekendLoading = false; weekendStep = 0; weekendAnswers = []; weekendDuel = ""; weekendPanel = "duel";
      openCommunityTab("weekend");
    };
  }

  function formSwitchLimit(){ return Number(me && me.form_switch_limit) || 2; }
  function formSwitchesLeft(){
    if (!me) return 0;
    if (typeof me.form_switches_left === "number") return Math.max(0, me.form_switches_left);
    var used = Number(me.form_switches_used) || 0;
    return Math.max(0, formSwitchLimit() - used);
  }
  function openFormSwitch(){
    if (!me) return openAuth("in", "Please log in to change your form.");
    var current = Number(me.form) || 0;
    var left = formSwitchesLeft();
    var sel = $("fformSelect"), btn = $("fGo");
    if (!fdlg || !sel || !btn) return;
    $("ftitle").textContent = current ? "Switch form" : "Choose your form";
    $("flForm").firstChild.nodeValue = current ? "New form" : "Your form";
    btn.textContent = current ? "Switch form" : "Save form";
    sel.value = "";
    $("fErr").textContent = "";
    if (current) {
      $("fnote").textContent = "You are in Form " + current + ". " + (left > 0
        ? "You can switch forms " + left + " more time" + (left === 1 ? "" : "s") + "."
        : "You have used both form switches, so you cannot switch again.");
    } else {
      $("fnote").textContent = "Choose the form you are in. This sets your quizzes and community content.";
    }
    var blocked = !!current && left <= 0;
    sel.disabled = blocked;
    btn.disabled = blocked;
    if (!fdlg.open) fdlg.showModal();
    setTimeout(function () { if (!blocked) sel.focus(); }, 40);
  }
  function renderAuth() {
    var a = $("authArea");
    var heroLogin = $("heroLogin");
    if (heroLogin) heroLogin.hidden = !!me;
    renderNotifs();
    if (me) {
      var left = formSwitchesLeft();
      var canSwitch = !me.teacher && (!me.role || me.role === "student");
      var formSwitchBtn = canSwitch ? '<button type="button" id="switchForm">' + (me.form ? "Switch form" : "Choose your form") + '<small>' + (left > 0 ? left + " of " + formSwitchLimit() + " switches left" : "Switch limit reached") + '</small></button>' : "";
      a.innerHTML = '<div class="dd"><button class="ddb" type="button" aria-haspopup="true" aria-expanded="false" aria-label="Your account"><span class="avatar">' + esc(initials(me.name)) + '</span><span class="who">Hi, ' + esc(me.name.split(" ")[0]) + '</span><span class="pts">' + levelHTML(me.points || 0) + ' · ' + (me.points || 0) + " pts</span> " + CH + '</button><div class="ddm right">' + (me.teacher ? '<button type="button" id="teacherReview">Review lessons</button>' : "") + formSwitchBtn + '<button type="button" id="myCommunity">Community</button><button type="button" id="mySaved">My saved work</button><button type="button" id="logout">Log out</button></div></div>';
      bindDD(a.querySelector(".ddb"));
      if (me.teacher) $("teacherReview").onclick = function () { closeDD(); location.href = "/teacher.html"; };
      if ($("switchForm")) $("switchForm").onclick = function () { closeDD(); openFormSwitch(); };
      $("myCommunity").onclick = function () { closeDD(); go("community"); if (me) loadCommunity(); };
      $("mySaved").onclick = function () { closeDD(); openSaved(); };
      $("logout").onclick = function () { closeDD(); doLogout(); };
    } else {
      a.innerHTML = '<button class="btn ghost sm" id="liBtn" type="button"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21v-1a7 7 0 0 1 14 0v1"/></svg><span>Log in</span></button><button class="btn sm" id="suBtn" type="button">Sign up</button>';
      $("liBtn").onclick = function () { openAuth("in"); };
      $("suBtn").onclick = function () { openAuth("up"); };
    }
    syncFooter();
  }
  function openAuth(m, note) {
    mode = m;
    var C = { in: ["Log in", "Log in"], up: ["Create your account", "Sign up"], forgot: ["Reset your password", "Save new password"], reset: ["Choose a new password", "Save new password"] }[m];
    $("atitle").textContent = C[0]; $("aGo").textContent = C[1];
    $("anote").textContent = note || (m === "forgot" ? "Enter your registered email address, then choose a new password." : m === "reset" ? "Choose a new password for your account." : m === "up" ? "Create an account to save your work for later reading." : "");
    $("aErr").textContent = "";
    $("lName").hidden = m !== "up"; $("lForm").hidden = m !== "up"; $("lEmail").hidden = m === "reset"; $("lPass").hidden = false; $("lPass2").hidden = !(m === "reset" || m === "forgot");
    $("lPass").firstChild.nodeValue = (m === "reset" || m === "forgot") ? "New password" : "Password";
    $("aPass").value = ""; $("aPass2").value = ""; $("aForm").value = "";
    $("aPass").setAttribute("autocomplete", (m === "in") ? "current-password" : "new-password");
    $("aForgot").hidden = m !== "in"; $("aSwitch").hidden = m === "reset";
    $("aSwitch").textContent = m === "in" ? "Create an account" : m === "up" ? "I already have an account" : "Back to log in";
    var tl = $("aTeacherLink");
    if (!tl) { tl = document.createElement("a"); tl.id="aTeacherLink"; tl.className="back"; tl.href="/teacher.html"; tl.style.marginLeft="auto"; tl.textContent="Teacher login"; $("aSwitch").parentNode.appendChild(tl); }
    tl.hidden = m !== "in";
    if (!adlg.open) adlg.showModal();
    setTimeout(function () {
      var f = m === "up" ? $("aName") : m === "reset" ? $("aPass") : $("aEmail");
      if (f) f.focus();
    }, 50);
  }
  $("aSwitch").onclick = function () { openAuth(mode === "in" ? "up" : "in"); };
  $("aForgot").onclick = function () { openAuth("forgot"); };
  $("aclose").onclick = function () { adlg.close(); };
  $("sclose").onclick = function () { sdlg.close(); };
  if ($("fclose")) $("fclose").onclick = function () { fdlg.close(); };
  function openQuizPrompt() {
    if (!qdlg || qdlg.open || qPromptShown) return;
    if (adlg && adlg.open) return;
    if (duelDlg && duelDlg.open) return;
    if (/[?&]reset=/.test(location.search || "")) return;
    if (/^#community(?:\/|$)/.test(location.hash || "")) return;
    if (me && me.teacher) return;
    qPromptShown = true;
    if (!me) {
      $("qptitle").textContent = "Quiz competition";
      $("qpnote").textContent = "Log in or create a free account to take today's quiz and earn points toward the weekly prize.";
      $("qpYes").textContent = "Log in to participate";
    } else {
      $("qptitle").textContent = "Quiz competition";
      $("qpnote").textContent = "Take today's quiz, test your understanding and earn points toward the weekly prize.";
      $("qpYes").textContent = "Yes, start quiz";
    }
    if (!qdlg.open) qdlg.showModal();
  }
  function armQuizAutoStart() {
    if (!quizAutoStart || !quizData) return;
    quizAutoStart = false;
    var start = $("quizStart");
    if (start && quizData.form && quizData.today && quizData.today.quizDay && !quizData.attempt) start.click();
  }
  function acceptQuizPrompt() {
    if (qdlg) qdlg.close();
    if (!me) {
      pendingQuiz = true;
      openAuth("in", "Log in to participate in the quiz competition.");
      return;
    }
    quizAutoStart = true;
    openCommunityTab("quiz");
    if (!quizData && !quizLoading) loadQuiz();
    else armQuizAutoStart();
  }
  if (qdlg) {
    $("qpclose").onclick = function () { qdlg.close(); };
    $("qpNo").onclick = function () { qdlg.close(); };
    $("qpYes").onclick = acceptQuizPrompt;
  }
  [adlg, sdlg, fdlg, qdlg].forEach(function (d) { if (d) d.addEventListener("click", function (e) { if (e.target === d) d.close(); }); });
  if (duelDlg) duelDlg.addEventListener("click", function (e) { if (e.target === duelDlg) closeDuelPopup(); });
  if ($("fform")) $("fform").onsubmit = function (e) {
    e.preventDefault();
    if (!me) return;
    var form = Number($("fformSelect").value) || 0;
    if (!form) { $("fErr").textContent = "Please choose your form."; return; }
    if (form === Number(me.form)) { $("fErr").textContent = "You are already in Form " + form + "."; return; }
    var btn = $("fGo"); btn.disabled = true; $("fErr").textContent = "";
    api("POST", "/api/form", { form: form }).then(function (j) {
      btn.disabled = false;
      var wasCommunity = communityView;
      me = Object.assign({}, me, j.user || { form: Number(j.form) || form });
      savedItems = []; savedPickerLoaded = false; commLoaded = false; commSubject = ""; commStats = null;
      quizData = null; quizError = ""; quizLoading = false; quizStarting = false; quizDeadline = 0;
      weekendData = null; weekendError = ""; weekendLoading = false; weekendStep = 0; weekendAnswers = []; weekendDuel = ""; weekendChallengeOpen = false; weekendBusy = false; weekendPanel = "guilds";
      lbData = null; rewardData = null;
      fdlg.close();
      renderAuth(); renderCommunity();
      toast("Your form is now Form " + me.form + ".");
      if (wasCommunity) loadCommunity();
    }).catch(function (x) {
      btn.disabled = false;
      $("fErr").textContent = x.message;
    });
  };
  $("aform").onsubmit = function (e) {
    e.preventDefault();
    var n = $("aName").value, em = $("aEmail").value.trim(), pw = $("aPass").value, btn = $("aGo");
    function bad(t) { $("aErr").textContent = t; }
    if (mode === "up" && !n.trim()) return bad("Please enter your name.");
    if (mode === "up" && !$("aForm").value) return bad("Please choose your form.");
    if ((mode !== "reset" || !resetTok) && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) return bad("Please enter a valid email address.");
    if (!pw) return bad("Please enter your password.");
    if ((mode === "up" || mode === "reset" || mode === "forgot") && pw.length < 8) return bad("Your password must have at least 8 characters.");
    if ((mode === "reset" || mode === "forgot") && pw !== $("aPass2").value) return bad("The two passwords do not match.");
    btn.disabled = true; $("aErr").textContent = "";
    var p = mode === "in" ? api("POST", "/api/login", { email: em, password: pw })
      : mode === "up" ? api("POST", "/api/register", { name: n, email: em, password: pw, form: Number($("aForm").value) || 0 })
      : mode === "forgot" ? api("POST", "/api/reset", { email: em, password: pw })
      : api("POST", "/api/reset", { token: resetTok, password: pw, email: em });
    p.then(function (j) {
      btn.disabled = false;
      if (mode === "forgot") {
        return openAuth("in", "Your password has been changed. Please log in with your new password.");
      }
      if (mode === "reset") { resetTok = ""; history.replaceState(null, "", location.pathname); return openAuth("in", "Your password has been changed. Please log in with your new password."); }
      me = j.user; savedItems = []; savedPickerLoaded = false; commTab = communityHashTab(); commLoaded = false; commSubject = ""; quizData = null; quizError = ""; quizLoading = false; quizStarting = false; quizDeadline = 0; weekendData = null; weekendError = ""; weekendLoading = false; weekendStep = 0; weekendAnswers = []; weekendDuel = ""; weekendChallengeOpen = false; weekendBusy = false; weekendPanel = "guilds"; notifs=[]; notifUnread=0; notifOpen=false; adlg.close(); renderAuth(); renderCommunity();
      // Teacher (non-admin) using student login is redirected to teacher portal.
      if (me && me.teacher && !me.admin) { location.href = "/teacher.html"; return; }
      toast("Welcome, " + me.name.split(" ")[0] + ".");
      qPromptShown = false;
      if (pendingQuiz) {
        pendingQuiz = false; quizAutoStart = true;
        openCommunityTab("quiz");
        if (!quizData && !quizLoading) loadQuiz(); else armQuizAutoStart();
      } else openQuizPrompt();
      if (pendingSave) { pendingSave = false; saveCur(); }
      if (!pendingSave && !communityView && !cur && location.hash === "" && window.scrollY < 300) {
        setTimeout(function () { go("search"); }, 80);
      }
      if ($("commBody")) loadCommunity();
      loadNotifications(true); startNotifPolling(); startDuelPolling();
    }).catch(function (x) { btn.disabled = false; bad(x.message); });
  };

  /* ---------- saved work ---------- */
  function saveCur() {
    if (!cur) return;
    if (!me) { pendingSave = true; return openAuth("in", "Please log in to save your work. Saved work is kept for 7 days."); }
    api("POST", "/api/saved", cur).then(function () {
      savedPickerLoaded = false;
      toast("Saved. It will stay in My saved work for 7 days.");
      var b = $("savebtn"); if (b) b.textContent = "★ Saved";
    }).catch(function (x) {
      if (x.status === 401) { me = null; renderAuth(); pendingSave = true; openAuth("in", "Your session has ended. Please log in again."); }
      else toast(x.message);
    });
  }
  document.addEventListener("click", function (e) { if (e.target.closest("#savebtn")) saveCur(); });
  function openSaved() {
    if (!me) return openAuth("in", "Please log in to see your saved work.");
    api("GET", "/api/saved").then(function (j) {
      savedItems = j.items; savedPickerLoaded = true; listSaved();
      if (!sdlg.open) sdlg.showModal();
    }).catch(function (x) {
      if (x.status === 401) { me = null; renderAuth(); openAuth("in", "Please log in to see your saved work."); }
      else toast(x.message);
    });
  }
  function listSaved() {
    $("slist").innerHTML = savedItems.length ? '<ul class="slist">' + savedItems.map(function (i) {
      var d = Math.max(1, Math.ceil((i.expires - Date.now()) / 864e5));
      return '<li><div><strong>' + esc(i.title) + '</strong><span class="meta">' + esc(i.meta) + " · disappears in " + d + (d === 1 ? " day" : " days") + '</span></div><div class="row"><button class="btn sm" type="button" data-open="' + esc(i.id) + '">Open</button><button class="btn ghost sm" type="button" data-share="' + esc(i.id) + '">Share</button><a class="btn ghost sm" href="/api/saved?format=pdf&id=' + encodeURIComponent(i.id) + '">PDF</a><button class="btn ghost sm" type="button" data-del="' + esc(i.id) + '">Remove</button></div></li>';
    }).join("") + "</ul>" : '<p class="empty">Nothing saved yet. Open any topic and press “Save for later”. Saved work is kept for 7 days and then removed automatically.</p>';
  }
  $("slist").onclick = function (e) {
    var o = e.target.closest("[data-open]"), sh = e.target.closest("[data-share]"), d = e.target.closest("[data-del]");
    if (o) {
      var it = savedItems.filter(function (i) { return i.id === o.dataset.open; })[0];
      sdlg.close(); if (it) openSavedItem(it);
    }
    if (sh) {
      var share = savedItems.filter(function (i) { return i.id === sh.dataset.share; })[0];
      if (share) shareSaved(share);
    }
    if (d) api("DELETE", "/api/saved?id=" + encodeURIComponent(d.dataset.del)).then(function () {
      savedItems = savedItems.filter(function (i) { return i.id !== d.dataset.del; }); savedPickerLoaded = false; listSaved();
    }).catch(function (x) { toast(x.message); });
  };
  function openSavedItem(it) {
    var x = findTopicByKey(it.key);
    if (x) {
      openLesson(x.k, true);
      if (it.answer) { $("aiout").innerHTML = md(it.answer); math($("aiout")); cur.answer = it.answer; }
      return;
    }
    cur = { key: it.key, title: it.title, meta: it.meta, answer: it.answer };
    $("lbody").innerHTML = '<button class="back" id="bk" type="button">← Back</button><span class="pill">' + esc(it.meta) + "</span><h2>" + esc(it.title) + "</h2>" + SAVEBAR + '<div class="aibox plain"><div class="out" id="aiout">' + md(it.answer || "") + "</div></div>";
    math($("lbody")); show("results", false); show("lesson", true); $("bk").onclick = backTo; go("lesson");
  }
  function shareSaved(it) {
    sdlg.close();
    commTab = "notes"; commSubject = "";
    if (!savedPickerLoaded && !savedItems.some(function (i) { return i.id === it.id; })) savedItems = [it];
    if (!commLoaded) {
      loadCommunity().then(function () { prefillNote(it); });
    } else {
      renderCommunity(); prefillNote(it);
    }
    go("community");
  }
  function prefillNote(it) {
    if (commTab !== "notes") return;
    var subject = String(it.meta || "").split(" · ")[0], sel = $("nSub");
    if (sel && subject) {
      for (var i = 0; i < sel.options.length; i++) if (sel.options[i].value === subject) { sel.value = subject; break; }
    }
    if ($("nTitle")) $("nTitle").value = it.title || "";
    if ($("nSaved")) $("nSaved").value = it.id;
    var body = trimNote(plainNote(it.answer || ""), 25000);
    if ($("nBody")) $("nBody").value = body;
    if ($("nFrom")) $("nFrom").textContent = body ? "Loaded from My saved work. Review the note before sharing." : "Loaded from My saved work. This item has no written answer yet, so add your notes below.";
    var f = $("nBody");
    var box = f && f.closest("details.ccompose");
    if (box) box.open = true;
    if (f) f.focus({ preventScroll: true });
  }

  /* ---------- community: daily quiz, questions, notes, points ---------- */
  var COMMUNITY_TABS = ["quiz", "questions", "notes", "weekend", "leaderboard"];
  var commTab = communityHashTab(), commSubject = "", commPosts = [], commLoaded = false, commStats = null;
  var lbData = null, rewardData = null, lbError = "";
  var quizData = null, quizLoading = false, quizError = "", quizStarting = false, quizDeadline = 0;
  function syncQuizDeadline(a) {
    quizDeadline = 0;
    if (a && typeof a.remainingSeconds === "number" && a.remainingSeconds !== null) quizDeadline = Date.now() + Math.max(0, a.remainingSeconds) * 1000;
  }
  function fmtQuizTime(secs) {
    secs = Math.max(0, Math.floor(Number(secs) || 0));
    var m = Math.floor(secs / 60), s = secs % 60;
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }
  var weekendData = null, weekendError = "", weekendLoading = false, weekendStep = 0, weekendAnswers = [], weekendDuel = "", weekendChallengeOpen = false, weekendBusy = false, weekendPanel = "guilds";
  function normCommTab(tab) { tab = String(tab || ""); return COMMUNITY_TABS.indexOf(tab) > -1 ? tab : "quiz"; }
  function communityHashTab() {
    var h = String(location.hash || "");
    if (h === "#community") return "quiz";
    var m = h.match(/^#community\/([a-z]+)$/);
    return m && COMMUNITY_TABS.indexOf(m[1]) > -1 ? m[1] : "quiz";
  }
  function setCommunityHash(tab, replace) {
    if (!communityView) return;
    var hash = "#community/" + normCommTab(tab);
    if (location.hash === hash) return;
    try {
      if (window.history) {
        if (replace && history.replaceState) history.replaceState(null, "", hash);
        else if (!replace && history.pushState) history.pushState(null, "", hash);
      }
    } catch (e) {}
  }
  function applyCommunityHashTab(tab) {
    tab = normCommTab(tab);
    if (tab !== commTab) commSubject = "";
    commTab = tab;
    if (!me) { renderCommunity(); return; }
    if (tab === "leaderboard") {
      if (!lbData && !lbError) { renderCommunity(); loadLeaderboard(); }
      else renderCommunity();
    } else if (tab === "quiz") {
      if (!quizData && !quizLoading) { renderCommunity(); loadQuiz(); }
      else renderCommunity();
    } else if (tab === "weekend") {
      if (!weekendData && !weekendLoading) { renderCommunity(); loadWeekend(); }
      else renderCommunity();
    } else if (!commLoaded) {
      loadCommunity();
    } else {
      renderCommunity();
      if (tab === "notes" && !savedPickerLoaded) loadSavedForNotes();
    }
  }
  function openCommunityTab(tab, opts) {
    tab = normCommTab(tab);
    if (tab !== commTab) commSubject = "";
    commTab = tab;
    if (!communityView) enterCommunity();
    setCommunityHash(tab, !!(opts && opts.replace));
    applyCommunityHashTab(tab);
  }
  function subjOpts() {
    var o = '<option value="">Choose a subject</option>';
    D.forEach(function (s) { o += '<option value="' + esc(s.name) + '">' + esc(s.name) + "</option>"; });
    return o;
  }
  function savedOptions() {
    if (!savedItems.length) return '<option value="">No saved work yet</option>';
    var o = '<option value="">Write a new note</option>';
    savedItems.forEach(function (i) {
      o += '<option value="' + esc(i.id) + '">' + esc(i.title) + ' · ' + esc(i.meta) + "</option>";
    });
    return o;
  }
  function loadSavedForNotes() {
    if (!me || savedPickerLoading || savedPickerLoaded) return Promise.resolve();
    savedPickerLoading = true;
    return api("GET", "/api/saved").then(function (j) {
      savedItems = j.items || [];
      savedPickerLoaded = true;
    }).catch(function (x) {
      if (x.status === 401) { me = null; renderAuth(); }
    }).then(function () {
      savedPickerLoading = false;
      if (commTab === "notes") renderCommunity();
    });
  }
  function ago(t) {
    var m = Math.round((Date.now() - t) / 6e4);
    if (m < 1) return "just now";
    if (m < 60) return m + " min ago";
    var h = Math.round(m / 60);
    if (h < 24) return h + (h === 1 ? " hour ago" : " hours ago");
    var d = Math.round(h / 24);
    return d + (d === 1 ? " day ago" : " days ago");
  }
  function nlb(s) { return esc(s).replace(/\n/g, "<br>"); }
  function trimNote(s, max) {
    var t = String(s || "").replace(/\r/g, "");
    if (!max || t.length <= max) return t;
    t = t.slice(0, max).replace(/\s+\S*$/, "");
    // If we cut inside a math delimiter, close it so rendering never breaks.
    var dollars = (t.match(/(^|[^\\])\$\$/g) || []).length;
    if (dollars % 2) t += "\n$$";
    else {
      var inline = t.replace(/(^|[^\\])\$\$[\s\S]*?[^\\]\$\$/g, "$1");
      var singles = (inline.replace(/(^|[^\\])\$\$/g, "$1").match(/(^|[^\\])\$(?!\$)/g) || []).length;
      if (singles % 2) t += "$";
    }
    var opens = (t.match(/\\\[/g) || []).length, closes = (t.match(/\\\]/g) || []).length;
    if (opens > closes) t += "\n\\]";
    var o2 = (t.match(/\\\(/g) || []).length, c2 = (t.match(/\\\)/g) || []).length;
    if (o2 > c2) t += "\\)";
    return t;
  }
  function plainNote(s) {
    var t = String(s || "").replace(/\r/g, "");
    var M = [];
    var keep = function (m) { M.push(m); return "\u0000M" + (M.length - 1) + "\u0000"; };
    // Preserve LaTeX/math so subscripts like x_{1}, y_{2} are not mangled.
    t = t.replace(/\$\$[\s\S]+?\$\$/g, keep);
    t = t.replace(/\\\[[\s\S]+?\\\]/g, keep);
    t = t.replace(/\\\([\s\S]+?\\\)/g, keep);
    t = t.replace(/(^|[^\\])(\$(?!\$)(?:\S(?:[^$\\\n]|\\.)*?\S|\S)\$)/g, function (m, pre, tok) { M.push(tok); return pre + "\u0000M" + (M.length - 1) + "\u0000"; });
    t = t
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\(([^)]*)\)/g, "$1")
      .replace(/^\s*#{1,6}\s+/gm, "")
      .replace(/^\s*>\s?/gm, "")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/__([^_]+)__/g, "$1")
      .replace(/~~([^~]+)~~/g, "$1")
      .replace(/^\s*[-+*]\s+/gm, "- ")
      .replace(/\n{3,}/g, "\n\n").trim();
    return t.replace(/\u0000M(\d+)\u0000/g, function (_, i) { return M[+i] || ""; });
  }
  function cformQuestion() {
    return '<form class="cform" id="qForm"><div class="crow"><label class="fld">Subject<select id="qSub">' + subjOpts() + '</select></label><label class="fld">Title<input id="qTitle" maxlength="160" placeholder="e.g. How do I solve simultaneous equations?"></label></div><label class="fld">Your question<textarea id="qBody" rows="3" maxlength="25000" placeholder="Explain what you have tried and where you are stuck."></textarea></label><p class="err" id="qErr"></p><button class="btn" type="submit">Post question · ' + pstr(pointsCfg.question) + "</button></form>";
  }
  function composeHTML(form, title, hint) {
    return '<details class="ccompose"><summary><span>' + esc(title) + '</span><small>' + esc(hint) + '</small></summary>' + form + '</details>';
  }
  function cformNote() {
    var email = me && me.teacher ? '<label class="fld">Email classmates (optional, teacher/admin only)<input id="nRecip" placeholder="Registered email addresses, separated by commas"></label><label class="chk2"><input type="checkbox" id="nAll"> Email every registered student</label><p class="meta2">Email is limited and logged. Notes are still shared on the site.</p>' : '';
    return '<form class="cform" id="nForm"><label class="fld">Start from My saved work<select id="nSaved">' + savedOptions() + '</select></label><div class="crow"><label class="fld">Subject<select id="nSub">' + subjOpts() + '</select></label><label class="fld">Title<input id="nTitle" maxlength="160" placeholder="e.g. Photosynthesis summary"></label></div><label class="fld">Your notes<textarea id="nBody" rows="8" maxlength="25000" placeholder="Write the notes you want to share with your classmates."></textarea></label>' + email + '<p class="meta2" id="nFrom"></p><p class="meta2">Shared notes appear on the site for 7 days and classmates in your form are notified. Notes can be downloaded as a PDF.</p><p class="err" id="nErr"></p><button class="btn" type="submit">Share note · ' + pstr(pointsCfg.note) + "</button></form>";
  }
  function filterHTML() {
    var o = '<option value="">All subjects</option>';
    D.forEach(function (s) { o += '<option value="' + esc(s.name) + '"' + (commSubject === s.name ? " selected" : "") + '>' + esc(s.name) + "</option>"; });
    return '<div class="cfilter"><label class="fld">Show subject<select id="cSubjectFilter">' + o + '</select></label><span class="meta2">' + (me.teacher ? "You can see every form." : me.form ? "Showing Form " + me.form + " conversations." : "Choose your form to see a smaller conversation group.") + '</span></div>';
  }
  function postHTML(p) {
    var mine = me && p.authorId === me.id;
    var h = '<article class="card cpost"><div class="cphead"><div class="pills"><span class="pill">' + esc(p.subject) + '</span>' + (p.form ? '<span class="pill form">Form ' + p.form + '</span>' : "") + '</div><h3>' + esc(p.title) + '</h3><span class="meta2">' + esc(p.authorName) + " · " + ago(p.created) + (p.emailed ? " · emailed to " + p.emailed + (p.emailed === 1 ? " classmate" : " classmates") : "") + '</span></div><div class="cpbody md">' + md(p.body || "") + "</div>";
    if (p.type === "question") {
      h += '<div class="canswers"><h4>' + (p.answers.length ? p.answers.length + (p.answers.length === 1 ? " answer" : " answers") : "No answers yet") + "</h4>";
      h += p.answers.map(function (a) {
        return '<div class="canswer' + (a.accepted ? " ok" : "") + '"><div class="cahead"><strong>' + esc(a.authorName) + '</strong><span class="meta2">' + ago(a.created) + (a.accepted ? " · most helpful" : "") + '</span></div><div class="md">' + md(a.body || "") + "</div>" + (mine && !p.acceptedAnswerId ? '<button class="back" type="button" data-accept="' + esc(a.id) + '" data-post="' + esc(p.id) + '">Mark most helpful · ' + pstr(pointsCfg.accepted) + "</button>" : "") + "</div>";
      }).join("");
      if (!mine) h += '<form class="aform" data-answer="' + esc(p.id) + '"><textarea rows="2" maxlength="12000" placeholder="Write a helpful answer…"></textarea><button class="btn sm" type="submit">Answer · ' + pstr(pointsCfg.answer) + "</button></form>";
      h += "</div>";
    } else {
      h += '<div class="cpactions"><a class="btn ghost sm" href="/api/community?view=pdf&id=' + encodeURIComponent(p.id) + '">Download PDF</a></div>';
    }
    return h + "</article>";
  }
  function postsHTML(type) {
    var items = commPosts.filter(function (p) { return p.type === type && (!commSubject || p.subject === commSubject); });
    if (!items.length) return '<div class="empty">' + (commSubject ? "No " + (type === "question" ? "questions" : "notes") + " under " + esc(commSubject) + " yet. Clear the subject filter to see everything." : type === "question" ? "No questions yet in your form. Be the first to ask." : "No notes yet in your form. Share what you have researched.") + "</div>";
    if (commSubject) return '<div class="cposts">' + items.map(postHTML).join("") + "</div>";
    var groups = {}, order = [];
    items.forEach(function (p) { if (!groups[p.subject]) { groups[p.subject] = []; order.push(p.subject); } groups[p.subject].push(p); });
    return order.map(function (subject) {
      return '<details class="cgroup" open><summary><span>' + esc(subject) + '</span><small>' + groups[subject].length + (groups[subject].length === 1 ? " post" : " posts") + '</small></summary><div class="cposts">' + groups[subject].map(postHTML).join("") + "</div></details>";
    }).join("");
  }
  function notesHTML() {
    var items = commPosts.filter(function (p) { return p.type === "note"; });
    if (commSubject) {
      var chosen = items.filter(function (p) { return p.subject === commSubject; });
      var head = '<div class="cnotehead"><button class="back" type="button" data-nback>← All subjects</button><div class="cnotetitle"><h3>' + esc(commSubject) + '</h3><span class="meta2">' + chosen.length + (chosen.length === 1 ? " shared note" : " shared notes") + '</span></div></div>';
      if (!chosen.length) return head + '<div class="empty">No notes under ' + esc(commSubject) + ' yet. Choose another subject.</div>';
      return head + '<div class="cposts">' + chosen.map(postHTML).join("") + "</div>";
    }
    var intro = '<div class="cnoteintro"><h3>Shared notes by subject</h3><p class="meta2">Choose a subject to read notes shared by your classmates.</p></div>';
    if (!items.length) return intro + '<div class="empty">No notes yet in your form. Share what you have researched.</div>';
    var counts = {}, icons = {};
    D.forEach(function (s) { icons[s.name] = initials(s.name); });
    items.forEach(function (p) { counts[p.subject] = (counts[p.subject] || 0) + 1; });
    var names = [];
    D.forEach(function (s) { if (counts[s.name]) names.push(s.name); });
    Object.keys(counts).forEach(function (name) { if (names.indexOf(name) === -1) names.push(name); });
    return intro + '<div class="sg csubjectlist">' + names.map(function (name) {
      var n = counts[name];
      return '<button class="card" type="button" data-nsubject="' + esc(name) + '"><i class="sicon">' + esc(icons[name] || initials(name)) + '</i><strong>' + esc(name) + '</strong><span class="scount">' + n + (n === 1 ? " note" : " notes") + '</span></button>';
    }).join("") + "</div>";
  }
  function quizWeekHTML() {
    if (!quizData || !quizData.week) return "";
    var w = quizData.week, h = '<div class="card cboard qzweek"><div class="qzweekhead"><div><h3>Your week</h3><p class="meta2">Four quizzes · 25% each · final result on Friday</p></div><strong class="qzpct">' + (w.final ? w.percent : w.average) + '%</strong></div><div class="qzdays">';
    h += w.days.map(function (d) {
      var label = d.status === "done" ? d.score + "/" + d.total : d.status === "today" ? "Today" : d.status === "missed" ? "Missed" : "Upcoming";
      return '<div class="qzday ' + d.status + '"><span>' + esc(d.day.slice(0, 3)) + '</span><strong>' + esc(d.subject.name) + '</strong><small>' + esc(label) + '</small></div>';
    }).join("") + '</div><p class="qzsum">';
    if (w.final) h += w.qualifies ? "Weekly result: <b>" + w.percent + "%</b>. You qualified for " + esc(money(prizeAmount)) + " this week." : "Weekly result: <b>" + w.percent + "%</b>. You need " + w.pass + "% across the four quizzes to qualify for " + esc(money(prizeAmount)) + ".";
    else h += w.completed + " of 4 quizzes completed · average <b>" + w.average + "%</b>. Your weekly result is consolidated on Friday.";
    return h + "</p></div>";
  }
  function quizLeadersHTML() {
    if (!quizData || !quizData.leaders || !quizData.leaders.length) return "";
    var h = '<div class="card cboard qzleaders"><h3>This week\'s quiz standings</h3><p class="meta2">' + (quizData.week && quizData.week.final ? "Final weekly percentages." : "Average of completed quizzes so far.") + '</p><ol class="lb">';
    h += quizData.leaders.slice(0, 10).map(function (s, i) {
      return '<li' + (s.id === me.id ? ' class="me"' : "") + '><span class="lbr">' + (i + 1) + '</span><span class="lbn">' + esc(s.name) + (s.id === me.id ? " (you)" : "") + (s.form ? ' <small>Form ' + s.form + '</small>' : "") + '</span><strong>' + s.percent + '%</strong></li>';
    }).join("") + "</ol></div>";
    return h;
  }
  function quizSavedHTML() {
    return '<div class="card cboard qzsaved"><h3>Saved notes and shared notes</h3><p class="meta2">Open the lessons you saved for later, or read notes shared by your classmates. Shared notes stay on the site for 7 days.</p><div class="crow"><button class="btn ghost sm" type="button" id="quizSaved">My saved work</button><button class="btn ghost sm" type="button" id="quizNotes">Browse shared notes</button></div></div>';
  }
  function quizDraftHTML(a) {
    var total = a.questions.length;
    var timed = typeof a.remainingSeconds === "number" && a.remainingSeconds !== null;
    var durationMin = Number(a.durationMinutes) || 0;
    var meta = esc(a.date) + ' · Form ' + a.form + ' · ' + total + ' questions' + (durationMin > 0 ? ' · ' + durationMin + ' minutes' : '');
    var h = '<form class="card cquiz" id="quizAttemptForm" data-quiz="' + esc(a.id) + '"><div class="qzhead"><div><span class="pill">' + esc(a.subject.name) + '</span><h3>Today\'s quiz</h3><p class="meta2">' + meta + '</p></div><span class="qzworth">25%</span></div>';
    h += '<div class="qzprogress"><div class="qzbar" id="quizProgress" role="progressbar" aria-label="Quiz progress" aria-valuemin="1" aria-valuemax="' + total + '" aria-valuenow="1"><i></i></div><span id="quizProgressText">Question 1 of ' + total + '</span></div>';
    if (timed) {
      var startPct = a.durationSeconds > 0 ? Math.max(0, Math.min(100, a.remainingSeconds / a.durationSeconds * 100)) : 0;
      h += '<div class="qztimer" id="qzTimer" role="timer" aria-label="Time remaining"><div class="qztimerhead"><span class="qztimerlabel"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8"></circle><path d="M12 9v4l2.5 2"></path><path d="M9 2h6"></path></svg>Time remaining</span><strong id="qzTime">' + fmtQuizTime(a.remainingSeconds) + '</strong></div><div class="qztimertrack"><i id="qzTimeFill" style="width:' + startPct + '%"></i></div></div>';
    }
    var hasShort = a.questions.some(function (q) { return q.type === "short"; });
    h += '<p class="meta2 qzintro">' + (hasShort ? "Work each answer out on paper, then type only the final answer. You can go back and change an answer before you submit." : "Choose one answer for each question. You can go back and change an answer before you submit.") + (timed ? ' The timer keeps running once your quiz starts.' : '') + '</p>';
    h += a.questions.map(function (q, i) {
      var body = q.type === "short"
        ? '<div class="qzshortwrap"><label class="qzshortlabel" for="qz' + i + '">Final answer</label><input class="qzshort" type="text" id="qz' + i + '" name="qz' + i + '" maxlength="80" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type your final answer" aria-label="Final answer for question ' + q.n + '"></div>'
        : '<div class="qzopts">' + q.options.map(function (o, j) {
            var id = "qz" + i + "_" + j;
            return '<label class="qzopt" for="' + id + '"><input type="radio" id="' + id + '" name="qz' + i + '" value="' + j + '"><span>' + esc(o) + '</span></label>';
          }).join("") + '</div>';
      return '<fieldset class="qzq" data-qzstep="' + i + '" data-qtype="' + (q.type === "short" ? "short" : "mcq") + '"' + (i ? " hidden" : "") + '><legend><span class="qzno">' + q.n + '</span>' + esc(q.prompt) + '</legend>' + body + '</fieldset>';
    }).join("");
    h += '<p class="err" id="quizErr"></p><div class="qznav"><button class="btn ghost sm" type="button" id="qzPrev" disabled>← Previous</button><label class="qzjump"><span>Jump to</span><select id="qzJump" aria-label="Jump to question">' + a.questions.map(function (q, i) { return '<option value="' + i + '">Question ' + (i + 1) + '</option>'; }).join("") + '</select></label><button class="btn sm" type="button" id="qzNext">Next question →</button><button class="btn" type="submit" id="qzSubmit" hidden>Submit quiz</button></div></form>';
    return h;
  }
  function quizResultHTML(a) {
    var h = '<div class="card cquiz qzresult"><div class="qzhead"><div><span class="pill">' + esc(a.subject.name) + '</span><h3>Quiz result</h3><p class="meta2">' + esc(a.date) + ' · Form ' + a.form + '</p></div><span class="qzscore">' + a.percent + '%</span></div><div class="qzresultline"><span><strong>' + a.score + ' / ' + a.total + '</strong> correct · ' + pstr(a.points || 0) + (a.percent >= quizData.config.pass ? " · excellent work" : "") + '</span><button class="btn ghost sm" type="button" id="qzExpandAll" aria-controls="qzReview" aria-expanded="false">Expand all</button></div>';
    if (a.canRetake) h += '<div class="qzretake"><p class="meta2">You can attempt this quiz again once. A fresh set of questions will replace this result, and the timer will restart.</p><button class="btn" type="button" id="qzRetake">Attempt again</button></div><p class="err" id="quizErr"></p>';
    h += '<div class="qzreview" id="qzReview">' + a.review.map(function (r) {
      var short = r.type === "short";
      var noAnswer = short
        ? (r.chosen === null || r.chosen === undefined || String(r.chosen).trim() === "")
        : (r.chosen === null || r.chosen === undefined || !r.options[r.chosen]);
      var yours = short ? (noAnswer ? "No answer" : String(r.chosen)) : (noAnswer ? "No answer" : r.options[r.chosen]);
      var correct = short ? String(r.answer || "") : (r.options[r.answer] || "");
      var status = r.correct ? "Correct" : (noAnswer ? "No answer" : "Incorrect");
      var answers = r.correct
        ? '<span class="qzans okans" title="' + esc(yours) + '">You: ' + esc(yours) + '</span>'
        : '<span class="qzans badans" title="' + esc(yours) + '">You: ' + esc(yours) + '</span><span class="qzans okans" title="' + esc(correct) + '">Correct: ' + esc(correct) + '</span>';
      var exp = r.explanation ? '<details class="qzexp"><summary>Explanation</summary><div class="qzexpbody">' + esc(r.explanation) + '</div></details>' : "";
      return '<article class="qzr ' + (r.correct ? "ok" : "bad") + '"><div class="qzrhead"><span class="qzno">' + r.n + '</span><p class="qzrq" title="' + esc(r.prompt) + '">' + esc(r.prompt) + '</p><span class="qzstatus">' + status + '</span></div><div class="qzra">' + answers + '</div>' + exp + '</article>';
    }).join("") + '</div></div>';
    return h;
  }
  function quizStartHTML() {
    var q = quizData, t = q.today, total = (q.config && q.config.questions) || 10;
    var durMin = Number(t.durationMinutes || (q.config && q.config.durationMinutes)) || 0;
    var h = '<div class="card cquiz"><div class="qzhead"><div><span class="pill">' + esc(t.subject ? t.subject.name : "Daily quiz") + '</span><h3>' + esc(t.day) + '\'s quiz</h3><p class="meta2">' + esc(t.date) + ' · ' + total + ' questions' + (durMin > 0 ? ' · ' + durMin + ' minutes' : '') + ' · curriculum-based</p></div><span class="qzworth">25%</span></div>';
    if (!q.form) {
      h += '<label class="fld qzform">Your form<select id="quizForm"><option value="">Choose your form</option>' + q.forms.map(function (f) { return '<option value="' + f + '">Form ' + f + '</option>'; }).join("") + '</select></label><p class="meta2">Your form is saved after your first quiz so the questions stay at the right level.</p>';
    } else h += '<p class="meta2">Questions for Form ' + q.form + '. Your form is saved on your account.</p>';
    h += '<p class="err" id="quizErr"></p><button class="btn" type="button" id="quizStart">' + (quizStarting ? "Preparing your questions…" : "Start today\'s quiz") + '</button><p class="meta2 qzhint">Each day is worth 25%. The quiz is available once per day, Monday to Thursday.' + (durMin > 0 ? ' Once you start, you have ' + durMin + ' minutes to answer all ' + total + ' questions; when time runs out, your quiz submits automatically.' : '') + '</p></div>';
    return h;
  }
  function quizHTML() {
    if (quizLoading && !quizData) return '<div class="card cboard"><p class="load">Preparing today\'s quiz…</p></div>';
    if (quizError && !quizData) return '<div class="card cboard fail"><p>' + esc(quizError) + '</p><p><button class="btn sm" type="button" id="quizRetry">Try again</button></p></div>';
    if (!quizData) return '<div class="card cboard"><p class="load">Loading the quiz…</p></div>';
    var h = "", a = quizData.attempt;
    if (a) h += a.status === "submitted" ? quizResultHTML(a) : quizDraftHTML(a);
    else if (quizData.today.quizDay) h += quizStartHTML();
    else h += '<div class="card cgate qzclosed"><h3>Results day</h3><p>There is no new quiz today. ' + (quizData.today.final ? "This week\'s results are consolidated below." : "The next quiz is on Monday.") + '</p></div>';
    return h + quizWeekHTML() + quizLeadersHTML() + quizSavedHTML();
  }
  function rewardHTML() {
    if (!rewardData) return '<div class="card cboard"><h3>Weekly quiz prize</h3><p class="load">Loading…</p></div>';
    var q = rewardData.quiz || {}, h = '<div class="card cboard"><h3>Weekly quiz prize · ' + esc(money(prizeAmount)) + '</h3><p class="meta2">Students who finish the week with ' + (q.pass || 80) + '% or more qualify. Recording a prize does not send money automatically.</p>';
    if (q.qualifiers && q.qualifiers.length) {
      h += '<ul class="rhist qzqual">' + q.qualifiers.map(function (s) {
        return '<li><div><strong>' + esc(s.name) + '</strong><span class="meta2">Form ' + (s.form || "–") + ' · ' + s.percent + '% · week of ' + esc(q.weekKey) + '</span></div>' + (s.paid ? '<span class="pill">Recorded</span>' : '<button class="btn sm" type="button" data-quizpay="' + esc(s.studentId) + '" data-week="' + esc(q.weekKey) + '">Mark paid</button>') + '</li>';
      }).join("") + '</ul>';
    } else h += '<p class="meta2">No student reached ' + (q.pass || 80) + '% for the latest completed week.</p>';
    if (rewardData.history && rewardData.history.length) {
      h += '<h4>Prize history</h4><ul class="rhist">' + rewardData.history.map(function (r) {
        return "<li><strong>" + esc(r.studentName) + "</strong> · " + esc(r.amount + " " + (r.currency || prizeCurrency)) + " · " + new Date(r.at).toLocaleDateString() + (r.percent ? " · " + r.percent + "%" : "") + (r.note ? " · " + esc(r.note) : "") + "</li>";
      }).join("") + "</ul>";
    }
    return h + "</div>";
  }
  function leaderboardHTML() {
    if (!lbData && !lbError) return '<div class="card cboard"><p class="load">Loading leaderboard…</p></div>';
    var h = '<div class="card cboard"><h3>Top students</h3>';
    if (lbError) {
      h += '<div class="fail"><p>' + esc(lbError) + '</p><p><button class="btn sm" type="button" id="lbRetry">Try again</button></p></div>';
    } else {
      var myPoints = lbData.me && typeof lbData.me.points === "number" ? lbData.me.points : (me.points || 0);
      var next = nextLevel(myPoints);
      h += '<p class="meta2">Points reward participation in questions, answers and shared notes. The weekly quiz prize is separate: score ' + (quizData && quizData.config ? quizData.config.pass : 80) + '% or more across the four quizzes.</p>';
      h += '<div class="levelnow"><div>' + levelHTML(myPoints) + ' <strong>' + myPoints + ' pts</strong></div><span class="meta2">' + (next ? "Next: " + esc(next.name) + " at " + next.min + " pts" : "Top level reached") + '</span></div>';
      h += '<p class="meta2 levelrule">' + levelList.slice().sort(function (a, b) { return a.min - b.min; }).map(function (l) { return esc(l.name) + " " + l.min + "+"; }).join(" · ") + '. Gold is the highest level.</p>';
      h += lbData.items.length ? '<ol class="lb">' + lbData.items.map(function (s, i) {
        return "<li" + (s.id === me.id ? ' class="me"' : "") + '><span class="lbr">' + (i + 1) + '</span><span class="lbn">' + esc(s.name) + (s.id === me.id ? " (you)" : "") + (s.form ? ' <small>Form ' + s.form + '</small>' : "") + "</span>" + levelHTML(s.points) + '<strong>' + s.points + " pts</strong></li>";
      }).join("") + "</ol>" : '<p class="meta2">No points yet. Ask a question or answer a classmate to start.</p>';
    }
    h += "</div>";
    if (!lbError && me.teacher) h += rewardHTML();
    return h;
  }
  function weekendSubnavHTML(d) {
    return '<div class="wksubnav" role="group" aria-label="Weekend Hub controls"><span class="wkbrandlabel">Weekend Hub</span><span class="wksubnote">Peer guilds · duels · comeback quest</span><button class="wkrefresh" type="button" id="wkRefresh"' + (weekendLoading ? " disabled" : "") + ">" + (weekendLoading ? "Refreshing…" : "Refresh") + "</button></div>";
  }
  function weekendHeroHTML(d) {
    var open = !!(d.weekend && d.weekend.open);
    var hours = d.weekend && d.weekend.hours ? d.weekend.hours : "Friday 4PM - Sunday 9PM";
    var profile = d.profile || {};
    var name = profile.name || me.name || "Student";
    var form = profile.form || me.form || 0;
    var pts = typeof profile.points === "number" ? profile.points : (me.points || 0);
    return '<section class="wkhero" aria-labelledby="wkHeroTitle"><div class="wkhero-main"><p class="wkeyebrow">Learn Hub · Weekend Hub</p><h3 id="wkHeroTitle">Peer Guilds &amp; Challenges</h3><p>Friday consolidates the week\'s quiz results. Team up in study rooms, duel a classmate 1v1 and complete your comeback quest.</p><div class="wkherochips"><span class="wkherochip">' + (open ? "Live now" : "Practice mode") + '</span><span class="wkherochip">' + esc(hours) + '</span><span class="wkherochip">Low-data friendly</span></div></div><div class="wkprofile" id="wkProfileCard"><span class="wkavatar me">' + esc(initials(name)) + "</span><div><strong>" + esc(name) + "</strong><span>" + (form ? "Form " + form + " · " : "") + pts + ' pts</span><span class="wkprofilemeta">Student profile</span></div></div></section>';
  }
  function weekendGuildsHTML(d) {
    var guilds = d.guilds || [];
    var active = Number(d.activeStudents) || 0;
    var h = '<section class="wkcard" aria-labelledby="wkGuildTitle"><div class="wkcardhead"><div><h3 id="wkGuildTitle">Peer Guilds &amp; Study Rooms</h3><p class="meta2">' + active + " classmate" + (active === 1 ? "" : "s") + ' active this week.</p></div><span class="wkchip live">' + (d.weekend && d.weekend.open ? "Live Now" : "Practice") + "</span></div>";
    if (!guilds.length) {
      h += '<div class="wkempty">No study rooms are available right now.</div>';
    } else {
      h += '<div class="wkguilds">';
      guilds.forEach(function (g) {
        var joined = !!g.joined;
        var posts = Number(g.posts) || 0;
        var replies = Number(g.replies) || 0;
        h += '<article class="wkguild' + (joined ? " on" : "") + '"><span class="wkavatar">' + esc(initials(g.name)) + '</span><div class="wkguildMain"><strong>' + esc(g.name) + '</strong><span class="meta2">' + esc(g.blurb) + '</span><div class="wkstats"><span>' + (Number(g.members) || 0) + " joined</span><span>" + posts + " post" + (posts === 1 ? "" : "s") + " this week</span><span>" + replies + " repl" + (replies === 1 ? "y" : "ies") + '</span></div></div><button class="btn sm ' + (joined ? "wkjoined" : "ghost") + '" type="button" data-wkroom="' + esc(g.id) + '" aria-pressed="' + (joined ? "true" : "false") + '">' + (joined ? "Joined" : "Join Room") + "</button></article>";
      });
      h += "</div>";
      h += '<form class="wkask" id="wkAskForm"><div class="wkaskrow"><select id="wkAskRoom" aria-label="Study room">' + guilds.map(function (g) {
        return '<option value="' + esc(g.id) + '">' + esc(g.name) + " · " + esc(g.subject) + "</option>";
      }).join("") + '</select><input id="wkAskBody" type="text" maxlength="1200" placeholder="Ask a question or share a resource..." aria-label="Ask a study room" required><button class="btn sm wkprimary" type="submit">Post</button></div><p class="meta2">Posts as a community question in the room subject. You earn ' + pstr(pointsCfg.question) + '.</p><p class="err" id="wkAskErr"></p></form>';
    }
    return h + "</section>";
  }
  function weekendChallengeHTML(d) {
    if (!weekendChallengeOpen) return "";
    var classmates = d.classmates || [];
    var subjects = d.subjects || [];
    var h = '<form class="wkchallenge" id="wkChallengeForm"><label class="fld">Classmate<select id="wkOpp">';
    if (classmates.length) {
      h += classmates.map(function (c) {
        return '<option value="' + esc(c.id) + '">' + esc(c.name) + " · Form " + (c.form || "–") + (c.active ? " · active" : "") + "</option>";
      }).join("");
    } else {
      h += '<option value="">No classmates in your form yet</option>';
    }
    h += '</select></label><label class="fld">Subject<select id="wkSub"><option value="">Best available subject</option>' + subjects.map(function (s) {
      return '<option value="' + esc(s.id) + '">' + esc(s.name) + "</option>";
    }).join("") + "</select></label>";
    h += classmates.length ? '<button class="btn sm wkprimary" type="submit">Send Challenge</button>' : '<p class="meta2">Quick Match will pair you with a practice partner.</p>';
    return h + '<p class="err" id="wkChallengeErr"></p></form>';
  }
  function weekendQuestHTML(d) {
    var q = d.quest || {};
    var completed = Number(q.completed) || 0;
    var target = Number(q.target) || 3;
    var progress = Math.max(0, Math.min(100, Number(q.progress) || 0));
    return '<div class="wkquest"><div class="wkquestTop"><div><strong>Weekend Quest</strong><span class="meta2">Complete ' + target + ' duels to unlock the Weekend Warrior badge.</span></div><span class="wkbadge' + (q.complete ? " on" : "") + '">' + esc(q.badge || "Weekend Warrior") + (q.complete ? " unlocked" : " locked") + '</span></div><div class="wkbar" role="progressbar" aria-label="Weekend Quest progress" aria-valuemin="0" aria-valuemax="' + target + '" aria-valuenow="' + Math.min(completed, target) + '"><i style="width:' + progress + '%"></i></div><span class="wkprogress">' + completed + " / " + target + " duels completed</span></div>";
  }
  function weekendLiveHTML(d) {
    var list = d.liveDuels || [];
    var h = '<div class="wklive"><h4>Current live duels</h4>';
    if (!list.length) h += '<p class="meta2">No duels live right now. Start one and it will appear here.</p>';
    else h += '<ul class="wkduellist">' + list.map(function (x) {
      var score = "";
      if (x.done && x.scores) score = '<span class="meta2">' + Number(x.scores.challenger) + " - " + Number(x.scores.opponent) + "</span>";
      else if (x.status === "Live") score = '<span class="meta2">In progress</span>';
      return "<li><strong>" + esc(x.challenger.name) + " vs " + esc(x.opponent.name) + "</strong>" + score + '<span class="wkchip' + (x.done ? "" : " live") + '">' + esc(x.status) + "</span></li>";
    }).join("") + "</ul>";
    return h + "</div>";
  }
  function weekendActiveDuelHTML(duel) {
    var total = Number(duel.total) || 0;
    var opp = duel.opponent || { name: "Classmate" };
    var oppName = opp.name || "Classmate";
    var subject = duel.subject && duel.subject.name ? duel.subject.name : "Revision";
    var h = '<article class="wkduelcard"><div class="wkduelhead"><div class="wkvs"><span class="wkavatar me">' + esc(initials(me && me.name || "Me")) + '</span><span class="wkvstag">VS</span><span class="wkavatar">' + esc(initials(oppName)) + '</span></div><div><strong>You vs ' + esc(oppName) + '</strong><span class="meta2">' + esc(subject) + " · " + total + " question" + (total === 1 ? "" : "s") + (duel.isBot ? " · practice partner" : "") + "</span></div></div>";
    if (duel.pending) {
      h += '<div class="wkwait pending"><strong>Challenge sent to ' + esc(oppName) + '</strong><p class="meta2">Waiting for ' + esc(oppName) + " to accept. They will get a live pop-up to start the duel.</p></div>";
      return h + "</article>";
    }
    if (duel.result) {
      var res = duel.result;
      var out = res.outcome === "win" ? "win" : res.outcome === "loss" ? "loss" : "draw";
      var label = out === "win" ? "You won the duel" : out === "draw" ? "Duel drawn" : "You lost the duel";
      h += '<div class="wkoutcome ' + out + '"><strong>' + label + '</strong><span class="wkscore">' + res.myScore + " / " + res.total + " vs " + res.opponentScore + " / " + res.total + "</span></div>";
      h += '<p class="meta2">' + (out === "win" ? "Strong finish — win bonus added." : out === "draw" ? "Dead heat — draw bonus added." : "Review the questions and try another round.") + "</p>";
      return h + "</article>";
    }
    if (duel.waiting) {
      h += '<div class="wkwait"><strong>Score submitted: ' + (duel.myScore !== null ? duel.myScore : 0) + " / " + total + '</strong><p class="meta2">Waiting for ' + esc(oppName) + " to finish. You can start another duel while you wait.</p></div>";
      return h + "</article>";
    }
    var qs = duel.questions || [];
    if (!qs.length) {
      h += '<div class="wkempty small">No questions left for this duel.</div>';
      return h + "</article>";
    }
    var step = Number(weekendStep) || 0;
    if (step < 0) step = 0;
    if (step >= qs.length) step = qs.length - 1;
    weekendStep = step;
    var q = qs[step];
    var options = q.options || [];
    var chosen = weekendAnswers[step];
    h += '<form class="wkquiz" id="wkDuelForm"><div class="wkqhead"><span class="wkqcount">Question ' + (step + 1) + " of " + qs.length + '</span><span class="meta2">' + (step + 1) + " / " + qs.length + '</span></div><p class="wkqprompt">' + esc(q.prompt) + '</p><div class="wkopts">';
    options.forEach(function (o, i) {
      var checked = typeof chosen === "number" && chosen === i;
      h += '<label class="wkopt"><input type="radio" name="wkDuelOpt" value="' + i + '"' + (checked ? " checked" : "") + "><span>" + esc(o) + "</span></label>";
    });
    h += '</div><p class="err" id="wkDuelErr"></p><div class="wkqnav">' + (step > 0 ? '<button class="btn sm ghost" type="button" id="wkDPrev">← Previous</button>' : "<span></span>") + (step < qs.length - 1 ? '<button class="btn sm wkprimary" type="button" id="wkDNext">Next question →</button>' : '<button class="btn sm wkprimary" type="submit" id="wkDSubmit">Submit duel</button>') + "</div></form>";
    return h + "</article>";
  }
  function weekendDuelHTML(d) {
    var h = '<section class="wkcard wkarena" aria-labelledby="wkArenaTitle"><div class="wkcardhead"><div><h3 id="wkArenaTitle">Weekend Duel Arena</h3><p class="meta2">1v1 classmates · quick sprint · answers stay hidden until you play.</p></div><span class="wkchip live">1v1</span></div>';
    h += '<div class="wkduelactions"><button class="btn sm wkprimary" type="button" id="wkQuick">Quick Match</button><button class="btn sm ghost" type="button" id="wkChallengeToggle" aria-expanded="' + (weekendChallengeOpen ? "true" : "false") + '" aria-controls="wkChallengeForm">Challenge Classmate</button></div>';
    h += weekendChallengeHTML(d);
    if (d.activeDuel) h += weekendActiveDuelHTML(d.activeDuel);
    else h += '<div class="wkempty"><strong>No duel yet</strong><p class="meta2">Tap Quick Match to face a classmate, or send a challenge to someone in your form. They get a live pop-up to accept.</p></div>';
    return h + weekendQuestHTML(d) + weekendLiveHTML(d) + "</section>";
  }
  function weekendComebackHTML(d) {
    var c = d.comeback || {};
    var items = c.items || [];
    var total = Number(c.total) || 0;
    var reviewed = Number(c.reviewed) || 0;
    var pct = Math.max(0, Math.min(100, Number(c.wheelPct) || 0));
    var reviewedIds = c.reviewedIds || [];
    var bonus = Number(c.bonusPoints) || 50;
    var h = '<section class="wkcard" aria-labelledby="wkComebackTitle"><div class="wkcardhead"><div><h3 id="wkComebackTitle">Comeback Quest</h3><p class="meta2">Review missed Monday–Thursday questions and rescue your week.</p></div><span class="wkchip gold">+' + bonus + ' pts</span></div>';
    h += '<div class="wkcomebacktop"><div class="wkwheel" style="--wkpct:' + pct + '" role="img" aria-label="' + pct + '% of missed questions reviewed"><span>' + pct + '%</span></div><div><strong>' + (total ? total + " missed question" + (total === 1 ? "" : "s") : "No missed questions yet") + '</strong><p class="meta2">' + (total ? reviewed + " of " + total + " reviewed · " + (c.claimed ? "bonus claimed" : c.eligible ? "bonus unlocked" : "finish reviews to unlock the bonus") : "Complete Monday–Thursday quizzes to unlock your comeback quest.") + '</p><span class="wkbonus">+' + bonus + " pts bonus</span></div></div>";
    if (items.length) {
      h += '<div class="wkmisslist">' + items.map(function (m) {
        var rv = reviewedIds.indexOf(m.id) > -1;
        var chosenTxt = m.chosen === null || m.chosen === undefined ? "No answer" : (m.options[m.chosen] || "No answer");
        var correctTxt = m.options[m.answer] || "";
        return '<details class="wkmiss"><summary><span class="wkmissSub">' + esc(m.subject && m.subject.name || "Quiz") + '</span><span class="wkmissQ">' + esc(m.prompt) + '</span><span class="wkrv' + (rv ? " on" : "") + '">' + (rv ? "Reviewed" : "New") + '</span></summary><div class="wkmissBody"><p class="wkmissA bad">Your answer: <b>' + esc(chosenTxt) + '</b></p><p class="wkmissA ok">Correct answer: <b>' + esc(correctTxt) + "</b></p>" + (m.explanation ? '<p class="wkmissExp">' + esc(m.explanation) + "</p>" : "") + '<button class="btn sm ' + (rv ? "ghost" : "wkprimary") + '" type="button" data-wkreview="' + esc(m.id) + '"' + (rv ? " disabled" : "") + ">" + (rv ? "Reviewed" : "Mark reviewed") + "</button></div></details>";
      }).join("") + "</div>";
    }
    if (c.claimed) h += '<div class="wkclaimed">Comeback bonus claimed this week (+' + bonus + " pts).</div>";
    else h += '<button class="btn sm wkprimary" type="button" id="wkClaim"' + (c.eligible ? "" : " disabled") + ">Claim +" + bonus + ' pts</button><p class="wkhint">' + (total && !c.eligible ? "Mark every missed question as reviewed to unlock the 50-point bonus." : total ? "All missed questions reviewed. Claim your bonus." : "Your bonus will unlock after a missed quiz question.") + "</p>";
    return h + "</section>";
  }
  function weekendBoardHTML(d) {
    var b = d.leaderboard || {};
    var items = b.items || [];
    var h = '<section class="wkcard" aria-labelledby="wkBoardTitle"><div class="wkcardhead"><div><h3 id="wkBoardTitle">Weekend Leaderboard</h3><p class="meta2">Weekend points from duels and the comeback bonus.</p></div><span class="wkchip">Top 3</span></div>';
    if (!items.length) h += '<div class="wkempty small"><p class="meta2">No weekend points yet. Complete duels or your comeback quest to appear here.</p></div>';
    else {
      h += '<ol class="wkboard">' + items.map(function (s, i) {
        return "<li" + (s.me ? ' class="me"' : "") + '><span class="wkrank">' + (i + 1) + '</span><span class="wkavatar">' + esc(initials(s.name)) + '</span><span class="wkboardMain"><strong>' + esc(s.name) + (s.me ? " (you)" : "") + "</strong><small>" + esc(s.role || "") + '</small></span><span class="wkboardPts">' + Number(s.points || 0) + " pts</span></li>";
      }).join("") + "</ol>";
      if (b.me && b.me.rank > 3) h += '<p class="wknote">Your weekend rank: #' + b.me.rank + " with " + Number(b.me.points || 0) + " pts.</p>";
    }
    h += '<p class="wknote">Scoring: ' + Number(b.duelPoints || 5) + " pts per duel, +" + Number(b.winBonus || 5) + " win bonus, +" + Number(b.drawBonus || 2) + " draw bonus, and +" + Number(b.comebackBonus || 50) + " for the comeback quest.</p></section>";
    return h;
  }
  function weekendTabsHTML(d) {
    var bonus = Number(d.comeback && d.comeback.bonusPoints) || 50;
    var tabs = [
      { id: "guilds", label: "Peer Guilds & Study Rooms", hint: "Join rooms & post" },
      { id: "duel", label: "Duel Arena", hint: "Quick match 1v1" },
      { id: "comeback", label: "Comeback Quest", hint: "Review & earn +" + bonus },
      { id: "board", label: "Leaderboard", hint: "Top 3 this weekend" }
    ];
    var h = '<div class="wktabs" role="group" aria-label="Weekend Hub sections">';
    tabs.forEach(function(t) {
      var on = weekendPanel === t.id;
      h += '<button class="wktab' + (on ? " on" : "") + '" type="button" data-wktab="' + t.id + '" aria-pressed="' + (on ? "true" : "false") + '"><strong>' + esc(t.label) + '</strong><small>' + esc(t.hint) + '</small></button>';
    });
    return h + '</div>';
  }
  function weekendPanelHTML(id, body) {
    return '<div class="wkpanel' + (weekendPanel === id ? " on" : "") + '" data-wkpanel="' + id + '">' + body + '</div>';
  }
  function weekendHTML() {
    if (weekendLoading && !weekendData) return '<div class="wk"><div class="card cboard"><p class="load">Loading Weekend Hub…</p></div></div>';
    if (weekendError && !weekendData) return '<div class="wk"><div class="card cboard fail"><p>' + esc(weekendError) + '</p><p><button class="btn sm" type="button" id="wkRetry">Try again</button></p></div></div>';
    if (!weekendData) return '<div class="wk"><div class="card cboard"><p class="load">Loading Weekend Hub…</p></div></div>';
    var d = weekendData;
    var h = '<div class="wk">' + weekendSubnavHTML(d) + weekendHeroHTML(d);
    if (weekendError) h += '<div class="card cboard fail"><p>' + esc(weekendError) + "</p></div>";
    if (d.studentOnly) {
      h += '<div class="card cboard"><h3>Student accounts only</h3><p class="meta2">Weekend Hub duels, study rooms and comeback quests are for student accounts. The regular community leaderboard is available from the Leaderboard tab.</p></div>';
      return h + '<div class="wkfoot"><span>Weekend hours: Friday 4PM - Sunday 9PM</span><span>Low-data friendly · no data-heavy videos</span></div></div>';
    }
    h += weekendTabsHTML(d);
    h += '<div class="wklayout"><div class="wkcol">' + weekendPanelHTML("guilds", weekendGuildsHTML(d)) + '</div><div class="wkcol">' + weekendPanelHTML("duel", weekendDuelHTML(d)) + '</div><div class="wkcol wkcol-right">' + weekendPanelHTML("comeback", weekendComebackHTML(d)) + weekendPanelHTML("board", weekendBoardHTML(d)) + "</div></div>";
    h += '<div class="wkfoot"><span>Weekend hours: Friday 4PM - Sunday 9PM</span><span>Friday consolidates weekly results · low-data · no data-heavy videos</span><span>' + esc(d.weekend && d.weekend.note || "") + "</span></div></div>";
    return h;
  }
  function commDraft() {
    var d = {};
    ["qSub", "qTitle", "qBody", "nSaved", "nSub", "nTitle", "nBody", "nRecip"].forEach(function (id) { var el = $(id); if (el) d[id] = el.value; });
    var all = $("nAll"); if (all) d.nAll = all.checked;
    return d;
  }
  function restoreCommDraft(d) {
    Object.keys(d).forEach(function (id) {
      var el = $(id); if (!el) return;
      if (id === "nAll") el.checked = d[id];
      else if (id === "nSaved" && d[id] && !Array.prototype.some.call(el.options, function (o) { return o.value === d[id]; })) return;
      else el.value = d[id];
    });
  }
  function renderCommunity() {
    var box = $("commBody"); if (!box) return;
    if (!me) {
      box.innerHTML = '<div class="card cgate"><h3>Join your classmates</h3><p>Log in or create a free account to take the daily quiz, ask questions, share notes and join the Weekend Hub to duel classmates and earn points. Each quiz day is worth 25%; score <b>80%</b> or more for the week to qualify for <b>' + prizeAmount + "</b> " + esc(prizeLabel) + '.</p><ul class="cbenefits"><li>10 curriculum-based questions each Monday to Thursday</li><li>Weekly consolidation and prize qualification on Friday</li><li>Questions, shared notes and saved work in one place</li></ul><div class="crow"><button class="btn" type="button" id="cLogin">Log in</button><button class="btn ghost" type="button" id="cSignup">Sign up</button></div></div>';
      $("cLogin").onclick = function () { openAuth("in"); };
      $("cSignup").onclick = function () { openAuth("up"); };
      return;
    }
    var tabs = [["quiz", "Quizzes & results"], ["questions", "Questions"], ["notes", "Shared notes"], ["weekend", "Weekend Hub"], ["leaderboard", "Leaderboard"]];
    var scope = me.teacher ? "All forms" : me.form ? "Form " + me.form + " only" : "All forms";
    var draft = commDraft();
    var h = '<div class="ctop"><div class="ctabs">' + tabs.map(function (t) {
      return '<button type="button" data-ctab="' + t[0] + '" aria-selected="' + (commTab === t[0]) + '">' + t[1] + "</button>";
    }).join("") + '</div><span class="ctpoints">' + levelHTML(me.points || 0) + ' <strong>' + (me.points || 0) + ' pts</strong>' + (me.teacher ? " · Teacher" : "") + "</span></div>";
    if (commStats) h += '<div class="cmeta"><span>' + commStats.students + ' students</span><span>' + commStats.notes + ' shared notes</span><span>' + commStats.points + ' pts</span><span>' + esc(scope) + '</span></div>';
    var panel = "";
    if (commTab === "quiz") panel = quizHTML();
    else if (commTab === "questions") panel = composeHTML(cformQuestion(), "Ask a question", pstr(pointsCfg.question) + " · your form only") + filterHTML() + postsHTML("question");
    else if (commTab === "notes") panel = composeHTML(cformNote(), "Share a research note", pstr(pointsCfg.note) + " · PDF ready") + notesHTML();
    else if (commTab === "weekend") panel = weekendHTML();
    else panel = leaderboardHTML();
    h += '<div class="cpanel" data-cpanel="' + esc(commTab) + '">' + panel + '</div>';
    box.innerHTML = h; math(box, ["qzexpbody"]); bindCommunity(); restoreCommDraft(draft);
  }
  function bindCommunity() {
    var box = $("commBody"); if (!box) return;
    [].forEach.call(box.querySelectorAll("[data-ctab]"), function (b) {
      b.onclick = function () { openCommunityTab(b.getAttribute("data-ctab")); };
    });
    var tabsWrap = box.querySelector(".ctabs"), activeTab = box.querySelector('[data-ctab][aria-selected="true"]');
    if (tabsWrap && activeTab && tabsWrap.scrollWidth > tabsWrap.clientWidth + 2) {
      var tabLeft = Math.max(0, activeTab.offsetLeft - (tabsWrap.clientWidth - activeTab.offsetWidth) / 2);
      try { tabsWrap.scrollTo({ left: tabLeft, behavior: rm ? "auto" : "smooth" }); } catch (e2) { tabsWrap.scrollLeft = tabLeft; }
    }
    var cs = $("commSaved");
    if (cs) cs.onclick = function () { openSaved(); };
    var qs = $("quizSaved");
    if (qs) qs.onclick = function () { openSaved(); };
    var qn = $("quizNotes");
    if (qn) qn.onclick = function () { openCommunityTab("notes"); };
    var qr = $("quizRetry");
    if (qr) qr.onclick = function () { quizData = null; quizError = ""; renderCommunity(); loadQuiz(); };
    var qexp = [].slice.call(box.querySelectorAll(".qzexp")), qall = $("qzExpandAll");
    function renderExpMath(d) {
      if (!d || d.dataset.mathDone) return;
      math(d.querySelector(".qzexpbody") || d);
      d.dataset.mathDone = "1";
    }
    function syncExpandAll() {
      if (!qall) return;
      var allOpen = qexp.length > 0 && qexp.every(function (d) { return d.open; });
      qall.hidden = !qexp.length;
      qall.textContent = allOpen ? "Collapse all" : "Expand all";
      qall.setAttribute("aria-expanded", allOpen ? "true" : "false");
      qall.setAttribute("aria-label", allOpen ? "Collapse all explanations" : "Expand all explanations");
    }
    qexp.forEach(function (d) {
      d.addEventListener("toggle", function () { if (d.open) renderExpMath(d); syncExpandAll(); });
      if (d.open) renderExpMath(d);
    });
    if (qall) qall.onclick = function () {
      var open = qexp.some(function (d) { return !d.open; });
      qexp.forEach(function (d) { d.open = open; if (open) renderExpMath(d); });
      syncExpandAll();
    };
    syncExpandAll();
    function beginQuiz(form, btn, label) {
      btn.disabled = true; quizStarting = true; btn.textContent = "Preparing your questions…";
      if ($("quizErr")) $("quizErr").textContent = "";
      api("POST", "/api/community?view=quiz", { action: "startQuiz", form: form }).then(function (j) {
        quizStarting = false; quizData.attempt = j.attempt; quizData.week = j.week; quizData.form = j.form || form;
        syncQuizDeadline(j.attempt);
        if (typeof j.points === "number") me.points = j.points;
        toast("Your quiz is ready."); renderCommunity();
      }).catch(function (x) {
        quizStarting = false; btn.disabled = false; btn.textContent = label;
        if ($("quizErr")) $("quizErr").textContent = x.message;
      });
    }
    var start = $("quizStart");
    if (start) start.onclick = function () {
      var sel = $("quizForm"), form = sel ? Number(sel.value) : Number(quizData.form);
      if (!form) { if ($("quizErr")) $("quizErr").textContent = "Please choose your form first."; return; }
      beginQuiz(form, start, "Start today's quiz");
    };
    var retake = $("qzRetake");
    if (retake) retake.onclick = function () {
      if (!confirm("Attempt this quiz again? A fresh set of questions will replace your current result.")) return;
      var form = Number(quizData.form || (quizData.attempt && quizData.attempt.form) || 0);
      beginQuiz(form, retake, "Attempt again");
    };
    var qf = $("quizAttemptForm");
    if (qf) {
      var steps = [].slice.call(qf.querySelectorAll(".qzq"));
      var bar = $("quizProgress"), prev = $("qzPrev"), next = $("qzNext"), submit = $("qzSubmit"), progressText = $("quizProgressText"), err = $("quizErr"), jump = $("qzJump"), curStep = 0;
      function isShortStep(i) { return steps[i] && steps[i].getAttribute("data-qtype") === "short"; }
      function answerFor(i) {
        if (isShortStep(i)) {
          var inp = qf.querySelector('input[name="qz' + i + '"]');
          return inp ? inp.value.trim() : "";
        }
        var picked = qf.querySelector('input[name="qz' + i + '"]:checked');
        return picked ? Number(picked.value) : null;
      }
      function questionAnswered(i) {
        var v = answerFor(i);
        return v !== null && v !== "";
      }
      function refreshJump() {
        if (!jump) return;
        [].forEach.call(jump.options, function (o, i) {
          o.textContent = "Question " + (i + 1) + (questionAnswered(i) ? " ✓" : "");
        });
        jump.value = String(curStep);
      }
      function stepTo(n, quiet) {
        var count = steps.length || 1;
        curStep = Math.max(0, Math.min(n, steps.length - 1));
        steps.forEach(function (s, i) { s.hidden = i !== curStep; });
        if (bar) {
          bar.setAttribute("aria-valuenow", String(curStep + 1));
          var fill = bar.querySelector("i");
          if (fill) fill.style.width = ((curStep + 1) / count * 100) + "%";
        }
        if (progressText) progressText.textContent = curStep === count - 1 ? "Review & submit · " + count + " of " + count : "Question " + (curStep + 1) + " of " + count;
        if (prev) prev.disabled = curStep === 0;
        if (next) next.hidden = curStep === count - 1;
        if (submit) submit.hidden = curStep !== count - 1;
        refreshJump();
        if (err && !quiet) err.textContent = "";
        if (!quiet) {
          var top = qf.getBoundingClientRect().top + window.scrollY - scrollOffset();
          window.scrollTo({ top: Math.max(0, top), behavior: rm ? "auto" : "smooth" });
        }
      }
      if (prev) prev.onclick = function () { stepTo(curStep - 1); };
      if (jump) jump.onchange = function () { stepTo(Number(jump.value)); };
      function onQuizInput(e) {
        if (e.target && e.target.name && /^qz\d+$/.test(e.target.name)) refreshJump();
      }
      qf.addEventListener("change", onQuizInput);
      qf.addEventListener("input", onQuizInput);
      if (next) next.onclick = function () {
        if (!questionAnswered(curStep)) {
          if (err) err.textContent = isShortStep(curStep) ? "Type your final answer before moving to the next question." : "Choose an answer before moving to the next question.";
          return;
        }
        stepTo(curStep + 1);
      };
      stepTo(0, true);
      var submitting = false, timeoutTries = 0, btn = qf.querySelector('button[type="submit"]');
      function setLocked(locked) {
        [].forEach.call(qf.querySelectorAll("button, input, select"), function (el) { el.disabled = locked; });
        if (!locked && btn) { btn.disabled = curStep !== steps.length - 1; btn.textContent = "Submit quiz"; }
      }
      function finishSubmit(isTimeout) {
        if (submitting) return;
        var answers = [], missing = -1;
        for (var i = 0; i < steps.length; i++) {
          if (questionAnswered(i)) answers.push(answerFor(i));
          else { if (missing < 0) missing = i; answers.push(isShortStep(i) ? "" : -1); }
        }
        if (!isTimeout && missing > -1) {
          stepTo(missing, true);
          if (err) err.textContent = isShortStep(missing) ? "Please type your final answer for question " + (missing + 1) + "." : "Please answer question " + (missing + 1) + ".";
          return;
        }
        submitting = true;
        setLocked(true);
        if (btn) btn.textContent = isTimeout ? "Time up — submitting…" : "Marking…";
        if (err) err.textContent = isTimeout ? "Time is up. Your answers are being submitted." : "";
        api("POST", "/api/community?view=quiz", { action: "submitQuiz", quizId: qf.getAttribute("data-quiz"), answers: answers }).then(function (j) {
          quizData.attempt = j.result; quizData.week = j.week; quizData.leaders = j.weekLeaders || quizData.leaders;
          if (typeof j.points === "number") me.points = j.points;
          renderAuth(); toast((j.timedOut ? "Time is up · quiz submitted · " : "Quiz submitted · ") + pstr(j.result.points || 0)); loadLeaderboard();
        }).catch(function (x) {
          if (isTimeout && timeoutTries < 3) {
            timeoutTries++; submitting = false;
            if (err) err.textContent = "Time is up. Retrying submission…";
            setTimeout(function () { finishSubmit(true); }, 1200 * timeoutTries);
            return;
          }
          submitting = false; setLocked(false); stepTo(curStep, true);
          if (btn) btn.textContent = "Submit quiz";
          if (err) err.textContent = x.message;
        });
      }
      qf.onsubmit = function (e) { e.preventDefault(); finishSubmit(false); };
      var timerBox = $("qzTimer"), timerTxt = $("qzTime"), timerFill = $("qzTimeFill");
      if (timerBox && quizDeadline) {
        var att = quizData.attempt || {}, totalSecs = Number(att.durationSeconds) || 0, timerId = 0;
        var paintTimer = function () {
          if (!document.body.contains(qf)) { if (timerId) { clearInterval(timerId); timerId = 0; } return; }
          var left = Math.max(0, Math.ceil((quizDeadline - Date.now()) / 1000));
          if (timerTxt) timerTxt.textContent = fmtQuizTime(left);
          timerBox.className = "qztimer" + (left <= 60 ? " low" : "") + (left <= 15 ? " urgent" : "");
          if (timerFill) timerFill.style.width = (totalSecs > 0 ? Math.max(0, Math.min(100, left / totalSecs * 100)) : 0) + "%";
          if (left <= 0) {
            if (timerId) { clearInterval(timerId); timerId = 0; }
            finishSubmit(true);
          }
        };
        paintTimer();
        if (!submitting && quizDeadline > Date.now()) timerId = setInterval(paintTimer, 500);
      }
    }
    [].forEach.call(box.querySelectorAll("[data-quizpay]"), function (b) {
      b.onclick = function () {
        var name = b.closest("li").querySelector("strong").textContent;
        if (!confirm("Record that " + money(prizeAmount) + " was paid to " + name + "?")) return;
        b.disabled = true;
        api("POST", "/api/community?view=reward", { kind: "quiz", studentId: b.getAttribute("data-quizpay"), weekKey: b.getAttribute("data-week") }).then(function () {
          toast(money(prizeAmount) + " quiz prize recorded"); return loadLeaderboard();
        }).catch(function (x) { b.disabled = false; toast(x.message); });
      };
    });
    var sf = $("cSubjectFilter");
    if (sf) sf.onchange = function () { commSubject = sf.value; renderCommunity(); };
    [].forEach.call(box.querySelectorAll("[data-nsubject]"), function (b) {
      b.onclick = function () { commSubject = b.getAttribute("data-nsubject"); renderCommunity(); box.scrollIntoView({ block: "start" }); };
    });
    [].forEach.call(box.querySelectorAll("[data-nback]"), function (b) {
      b.onclick = function () { commSubject = ""; renderCommunity(); box.scrollIntoView({ block: "start" }); };
    });
    var nSaved = $("nSaved");
    if (nSaved) nSaved.onchange = function () {
      var picked = savedItems.filter(function (i) { return i.id === nSaved.value; })[0];
      if (picked) prefillNote(picked);
    };
    var qform = $("qForm");
    if (qform) qform.onsubmit = function (e) {
      e.preventDefault();
      sendCommunity({ type: "question", subject: $("qSub").value, title: $("qTitle").value, body: $("qBody").value }, $("qErr"), qform.querySelector('button[type="submit"]'));
    };
    var nform = $("nForm");
    if (nform) nform.onsubmit = function (e) {
      e.preventDefault();
      var p = { type: "note", subject: $("nSub").value, title: $("nTitle").value, body: $("nBody").value };
      if (me && me.teacher && $("nRecip")) p.emailRecipients = $("nRecip").value;
      if (me && me.teacher && $("nAll")) p.emailAll = $("nAll").checked;
      sendCommunity(p, $("nErr"), nform.querySelector('button[type="submit"]'));
    };
    [].forEach.call(box.querySelectorAll("[data-answer]"), function (f) {
      f.onsubmit = function (e) {
        e.preventDefault();
        var ta = f.querySelector("textarea"), v = ta.value.trim(), btn = f.querySelector('button[type="submit"]');
        if (!v) return;
        btn.disabled = true;
        api("POST", "/api/community", { action: "answer", postId: f.getAttribute("data-answer"), body: v }).then(function (j) {
          if (typeof j.points === "number") me.points = j.points;
          toast("Answer posted · " + pstr(pointsCfg.answer));
          return loadCommunity();
        }).catch(function (x) { btn.disabled = false; toast(x.message); });
      };
    });
    [].forEach.call(box.querySelectorAll("[data-accept]"), function (b) {
      b.onclick = function () {
        b.disabled = true;
        api("POST", "/api/community", { action: "accept", postId: b.getAttribute("data-post"), answerId: b.getAttribute("data-accept") }).then(function () {
          toast("Marked most helpful · " + pstr(pointsCfg.accepted));
          return loadCommunity();
        }).catch(function (x) { b.disabled = false; toast(x.message); });
      };
    });
    var wkRefresh = $("wkRefresh");
    if (wkRefresh) wkRefresh.onclick = function () { loadWeekend(); };
    var wkRetry = $("wkRetry");
    if (wkRetry) wkRetry.onclick = function () { weekendData = null; weekendError = ""; renderCommunity(); loadWeekend(); };
    [].forEach.call(box.querySelectorAll("[data-wktab]"), function (b) {
      b.onclick = function () {
        var id = b.getAttribute("data-wktab");
        if (["guilds", "duel", "comeback", "board"].indexOf(id) < 0) return;
        weekendPanel = id;
        [].forEach.call(box.querySelectorAll("[data-wktab]"), function (x) {
          var on = x.getAttribute("data-wktab") === id;
          x.classList.toggle("on", on);
          x.setAttribute("aria-pressed", on ? "true" : "false");
        });
        [].forEach.call(box.querySelectorAll("[data-wkpanel]"), function (p) {
          p.classList.toggle("on", p.getAttribute("data-wkpanel") === id);
        });
        var tabs = box.querySelector(".wktabs");
        if (tabs) {
          var top = tabs.getBoundingClientRect().top + window.scrollY - scrollOffset();
          window.scrollTo({ top: Math.max(0, top), behavior: rm ? "auto" : "smooth" });
        }
      };
    });
    [].forEach.call(box.querySelectorAll("[data-wkroom]"), function (b) {
      b.onclick = function () {
        if (weekendBusy || !weekendData) return;
        var id = b.getAttribute("data-wkroom");
        var g = (weekendData.guilds || []).filter(function (x) { return x.id === id; })[0];
        if (!g) return;
        b.disabled = true; weekendBusy = true;
        api("POST", "/api/community?view=weekend", { action: "room", roomId: id, join: !g.joined }).then(function () {
          weekendBusy = false; toast(g.joined ? "You left " + g.name + "." : "You joined " + g.name + ".");
          return loadWeekend();
        }).catch(function (x) { weekendBusy = false; b.disabled = false; toast(x.message); });
      };
    });
    var wkAskForm = $("wkAskForm");
    if (wkAskForm) wkAskForm.onsubmit = function (e) {
      e.preventDefault();
      var roomEl = $("wkAskRoom"), bodyEl = $("wkAskBody"), errEl = $("wkAskErr"), btn = wkAskForm.querySelector('button[type="submit"]');
      var roomId = roomEl ? roomEl.value : "", text = bodyEl ? bodyEl.value.trim() : "";
      if (!roomId) { if (errEl) errEl.textContent = "Choose a study room first."; return; }
      if (!text) { if (errEl) errEl.textContent = "Write a question or resource first."; return; }
      if (errEl) errEl.textContent = ""; if (btn) btn.disabled = true;
      api("POST", "/api/community?view=weekend", { action: "ask", roomId: roomId, body: text }).then(function (j) {
        toast("Posted to the study room · " + pstr(j.points || pointsCfg.question));
        return loadWeekend();
      }).catch(function (x) { if (btn) btn.disabled = false; if (errEl) errEl.textContent = x.message; });
    };
    var wkQuick = $("wkQuick");
    if (wkQuick) wkQuick.onclick = function () {
      if (weekendBusy) return;
      weekendBusy = true; wkQuick.disabled = true;
      api("POST", "/api/community?view=weekend", { action: "quick" }).then(function (j) {
        weekendBusy = false; weekendStep = 0; weekendAnswers = []; weekendDuel = j.duelId || "";
        toast(j.opponent && /^bot:/.test(String(j.opponent.id)) ? "Practice partner matched." : "Classmate matched. Your duel is live!");
        return loadWeekend();
      }).catch(function (x) { weekendBusy = false; wkQuick.disabled = false; toast(x.message); });
    };
    var wkChallengeToggle = $("wkChallengeToggle");
    if (wkChallengeToggle) wkChallengeToggle.onclick = function () { weekendChallengeOpen = !weekendChallengeOpen; renderCommunity(); };
    var wkChallengeForm = $("wkChallengeForm");
    if (wkChallengeForm) wkChallengeForm.onsubmit = function (e) {
      e.preventDefault(); if (weekendBusy) return;
      var oppEl = $("wkOpp"), subEl = $("wkSub"), errEl = $("wkChallengeErr"), btn = wkChallengeForm.querySelector('button[type="submit"]');
      var opp = oppEl ? oppEl.value : "", subject = subEl ? subEl.value : "";
      if (!opp) { if (errEl) errEl.textContent = "Choose a classmate first."; return; }
      if (errEl) errEl.textContent = ""; if (btn) btn.disabled = true; weekendBusy = true;
      api("POST", "/api/community?view=weekend", { action: "challenge", opponentId: opp, subjectId: subject }).then(function (j) {
        weekendBusy = false; weekendChallengeOpen = false; weekendStep = 0; weekendAnswers = []; weekendDuel = j.duelId || "";
        if (j.pending) toast("Challenge sent. Waiting for " + ((j.opponent && j.opponent.name) || "your classmate") + " to accept.");
        else toast("Duel is live!");
        return loadWeekend();
      }).catch(function (x) { weekendBusy = false; if (btn) btn.disabled = false; if (errEl) errEl.textContent = x.message; });
    };
    var wkDuelForm = $("wkDuelForm");
    if (wkDuelForm) {
      var wkDuel = weekendData && weekendData.activeDuel ? weekendData.activeDuel : null;
      var wkQs = wkDuel && wkDuel.questions ? wkDuel.questions : [];
      var wkErr = $("wkDuelErr"), wkPrev = $("wkDPrev"), wkNext = $("wkDNext");
      function wkDuelSave(k) {
        var picked = wkDuelForm.querySelector('input[name="wkDuelOpt"]:checked');
        weekendAnswers[k] = picked ? Number(picked.value) : null;
      }
      wkDuelForm.addEventListener("change", function (e) {
        if (e.target && e.target.name === "wkDuelOpt") weekendAnswers[weekendStep] = Number(e.target.value);
      });
      if (wkPrev) wkPrev.onclick = function () { wkDuelSave(weekendStep); weekendStep = Math.max(0, weekendStep - 1); renderCommunity(); };
      if (wkNext) wkNext.onclick = function () {
        wkDuelSave(weekendStep);
        if (typeof weekendAnswers[weekendStep] !== "number") { if (wkErr) wkErr.textContent = "Choose an answer before moving to the next question."; return; }
        weekendStep = Math.min(wkQs.length - 1, weekendStep + 1); renderCommunity();
      };
      wkDuelForm.onsubmit = function (e) {
        e.preventDefault(); if (weekendBusy) return;
        wkDuelSave(weekendStep);
        var answers = [], missing = -1, i;
        for (i = 0; i < wkQs.length; i++) {
          if (typeof weekendAnswers[i] !== "number") { missing = i; break; }
          answers.push(weekendAnswers[i]);
        }
        if (missing > -1) {
          weekendStep = missing; renderCommunity();
          if ($("wkDuelErr")) $("wkDuelErr").textContent = "Please answer question " + (missing + 1) + ".";
          return;
        }
        var btn = wkDuelForm.querySelector('button[type="submit"]');
        if (btn) btn.disabled = true; weekendBusy = true; if (wkErr) wkErr.textContent = "";
        api("POST", "/api/community?view=weekend", { action: "duelSubmit", duelId: wkDuel.id, answers: answers }).then(function (j) {
          weekendBusy = false; weekendStep = 0; weekendAnswers = [];
          if (typeof j.points === "number") { me.points = j.points; renderAuth(); }
          if (j.duel && j.duel.result) toast("Duel submitted · " + j.duel.result.outcome + " · " + j.duel.result.myScore + "/" + j.duel.result.total);
          else toast("Duel submitted. Waiting for your opponent.");
          return loadWeekend();
        }).catch(function (x) { weekendBusy = false; if (btn) btn.disabled = false; if (wkErr) wkErr.textContent = x.message; });
      };
    }
    [].forEach.call(box.querySelectorAll("[data-wkreview]"), function (b) {
      b.onclick = function () {
        if (weekendBusy) return;
        var qid = b.getAttribute("data-wkreview");
        b.disabled = true; weekendBusy = true;
        api("POST", "/api/community?view=weekend", { action: "review", questionId: qid }).then(function () {
          weekendBusy = false; toast("Question marked reviewed."); return loadWeekend();
        }).catch(function (x) { weekendBusy = false; b.disabled = false; toast(x.message); });
      };
    });
    var wkClaim = $("wkClaim");
    if (wkClaim) wkClaim.onclick = function () {
      if (weekendBusy) return;
      weekendBusy = true; wkClaim.disabled = true;
      api("POST", "/api/community?view=weekend", { action: "claim" }).then(function (j) {
        weekendBusy = false;
        if (typeof j.points === "number") { me.points = j.points; renderAuth(); }
        toast("Comeback bonus claimed · " + pstr(j.bonusPoints || 50));
        return loadWeekend();
      }).catch(function (x) { weekendBusy = false; wkClaim.disabled = false; toast(x.message); });
    };
    var lr = $("lbRetry");
    if (lr) lr.onclick = function () { lbData = null; lbError = ""; renderCommunity(); loadLeaderboard(); };
  }
  function sendCommunity(p, errEl, btn) {
    if (!p.subject) return errEl.textContent = "Please choose a subject.";
    if (!p.title.trim()) return errEl.textContent = "Please add a title.";
    if (!p.body.trim()) return errEl.textContent = "Please write the details.";
    errEl.textContent = ""; if (btn) btn.disabled = true;
    api("POST", "/api/community", p).then(function (j) {
      if (btn) btn.disabled = false;
      var msg = p.type === "note" ? (j.emailed ? "Note shared and emailed to " + j.emailed + (j.emailed === 1 ? " classmate" : " classmates") : "Note shared on the site") : "Question posted";
      if (j.emailError) msg = "Note shared, but email was not sent: " + j.emailError;
      toast(msg);
      if (typeof j.points === "number") { me.points = j.points; renderAuth(); }
      ["qSub", "qTitle", "qBody", "nSaved", "nSub", "nTitle", "nBody", "nRecip"].forEach(function (id) { var el = $(id); if (el) el.value = ""; });
      if ($("nAll")) $("nAll").checked = false;
      if ($("nFrom")) $("nFrom").textContent = "";
      if (p.type === "note") commSubject = p.subject || "";
      commTab = p.type === "note" ? "notes" : "questions";
      if (communityView) setCommunityHash(commTab, true);
      return loadCommunity();
    }).catch(function (x) { if (btn) btn.disabled = false; errEl.textContent = x.message; });
  }
  function loadQuiz() {
    if (!me) return renderCommunity();
    if (quizLoading) return;
    quizLoading = true; quizError = "";
    if (commTab === "quiz") renderCommunity();
    return api("GET", "/api/community?view=quiz").then(function (j) {
      quizLoading = false; quizData = j;
      syncQuizDeadline(j.attempt);
      if (typeof j.points === "number") me.points = j.points;
      if (j.config && j.config.prize && typeof j.config.prize.amount === "number") { prizeAmount = j.config.prize.amount; applyPrize(); }
      if (j.config && j.config.prize && j.config.prize.currency) prizeCurrency = j.config.prize.currency;
      renderAuth(); renderCommunity(); armQuizAutoStart();
    }).catch(function (x) {
      quizLoading = false; quizError = x.message; quizAutoStart = false;
      if (x.status === 401) { me = null; renderAuth(); renderCommunity(); }
      else renderCommunity();
    });
  }
  function loadWeekend() {
    if (!me) return renderCommunity();
    if (weekendLoading) return;
    weekendLoading = true; weekendError = "";
    renderCommunity();
    return api("GET", "/api/community?view=weekend").then(function (j) {
      weekendLoading = false; weekendData = j;
      if (j.profile && typeof j.profile.points === "number") me.points = j.profile.points;
      var nextId = j.activeDuel ? j.activeDuel.id : "";
      if (nextId !== weekendDuel) { weekendDuel = nextId; weekendStep = 0; weekendAnswers = []; }
      if (!j.activeDuel || !j.activeDuel.questions || !j.activeDuel.questions.length) { weekendStep = 0; weekendAnswers = []; }
      else if (weekendAnswers.length > j.activeDuel.questions.length) weekendAnswers = weekendAnswers.slice(0, j.activeDuel.questions.length);
      renderAuth(); renderCommunity();
    }).catch(function (x) {
      weekendLoading = false; weekendError = x.message || "Could not load Weekend Hub.";
      if (x.status === 401) { me = null; renderAuth(); }
      renderCommunity();
    });
  }
  function loadCommunity() {
    if (!me) return renderCommunity();
    return api("GET", "/api/community").then(function (j) {
      commPosts = j.items || [];
      commStats = j.stats || null;
      if (typeof j.points === "number") me.points = j.points;
      if (typeof j.teacher === "boolean") me.teacher = j.teacher;
      if (typeof j.form === "number" && j.form) me.form = j.form;
      if (typeof j.prize === "number") { prizeAmount = j.prize; applyPrize(); }
      if (j.scoring) pointsCfg = Object.assign({}, pointsCfg, j.scoring);
      commLoaded = true; renderAuth(); renderCommunity();
      if (commTab === "quiz" && !quizData && !quizLoading) loadQuiz();
      if (commTab === "weekend" && !weekendData && !weekendLoading) loadWeekend();
      if (commTab === "leaderboard" && !lbData) loadLeaderboard();
      if (commTab === "notes" && !savedPickerLoaded) return loadSavedForNotes();
    }).catch(function (x) {
      if (x.status === 401) { me = null; renderAuth(); renderCommunity(); }
      else { toast(x.message); renderCommunity(); }
    });
  }
  function loadLeaderboard() {
    if (!me) return renderCommunity();
    api("GET", "/api/community?view=leaderboard").then(function (j) {
      lbData = j;
      if (typeof j.amount === "number") { prizeAmount = j.amount; applyPrize(); }
      if (j.currency) prizeCurrency = j.currency;
      if (me.teacher) {
        return api("GET", "/api/community?view=reward").then(function (r) {
          rewardData = r;
          if (typeof r.amount === "number") { prizeAmount = r.amount; applyPrize(); }
          if (r.currency) prizeCurrency = r.currency;
        }).catch(function () { rewardData = null; });
      }
    }).catch(function (x) {
      if (x.status === 401) { me = null; renderAuth(); renderCommunity(); }
      else { lbError = x.message; toast(x.message); }
    }).then(function () { renderCommunity(); });
  }

  /* ---------- footer links ---------- */
  function openSubjectsMenu() {
    closeDD();
    var dd = document.querySelector("#links .dd");
    if (!dd) return;
    if (innerWidth <= NAV_BREAK) setMenu(true);
    dd.classList.add("open");
    var b = dd.querySelector(".ddb"); if (b) b.setAttribute("aria-expanded", "true");
    var first = dd.querySelector(".ddm button"); if (first) { try { first.focus(); } catch (e) {} }
  }
  if ($("footSaved")) $("footSaved").onclick = function (e) { e.preventDefault(); openSaved(); };
  if ($("footSubjects")) $("footSubjects").onclick = function (e) {
    e.preventDefault();
    if (communityView) leaveCommunity(false);
    openSubjectsMenu();
    window.scrollTo({ top: 0, behavior: rm ? "auto" : "smooth" });
  };
  if ($("heroLogin")) $("heroLogin").onclick = function () { openAuth("in"); };
  if ($("footLogin")) $("footLogin").onclick = function (e) { e.preventDefault(); if (me) doLogout(); else openAuth("in"); };
  if ($("footSignup")) $("footSignup").onclick = function (e) { e.preventDefault(); openAuth("up"); };
  if ($("commBack")) $("commBack").onclick = function () { backToHome(); };

  /* ---------- boot ---------- */
  api("GET", "/api/me").then(function (j) {
    me = j.user; renderAuth(); renderCommunity(); if (me) { loadCommunity(); loadNotifications(true); startNotifPolling(); startDuelPolling(); }
    openQuizPrompt();
  }).catch(function () { renderAuth(); renderCommunity(); openQuizPrompt(); });

  var navC = $("navCommunity");
  if (navC) navC.onclick = function (e) {
    if (e && e.preventDefault) e.preventDefault();
    openCommunityTab("quiz");
  };
  var navW = $("navWeekend");
  if (navW) navW.onclick = function (e) {
    if (e && e.preventDefault) e.preventDefault();
    openCommunityTab("weekend");
  };

  var rt = new URLSearchParams(location.search).get("reset");
  if (rt && /^[a-f0-9]{20,}$/.test(rt)) { resetTok = rt; openAuth("reset"); }

  /* ---------- moving words and marquee ---------- */
  var ty = $("typed"), words = D.map(function (s) { return s.name; });
  if (ty) {
    if (rm) ty.textContent = words.join(", ");
    else {
      var wi = 0, ci = 0, del = false;
      (function tick() {
        var w = words[wi], t = del ? 35 : 85;
        ci += del ? -1 : 1; ty.textContent = w.slice(0, ci);
        if (!del && ci === w.length) { del = true; t = 1500; }
        else if (del && ci === 0) { del = false; wi = (wi + 1) % words.length; t = 300; }
        setTimeout(tick, t);
      })();
    }
  }
  var mt = $("mtrack");
  if (mt) {
    var names = D.map(function (s) { return s.name; });
    names.push(S.brand + " - " + S.tag);
    var one = names.map(function (n) { return "<span>" + esc(n) + "</span>"; }).join("");
    mt.innerHTML = one + one;
  }
  if (!rm) {
    var h1 = document.querySelector("h1");
    if (h1) h1.innerHTML = h1.textContent.split(" ").map(function (w, i) { return '<span class="w" style="--i:' + i + '">' + esc(w) + "</span>"; }).join(" ");
  }
  $("showpw").onchange = function () {
    var t = this.checked ? "text" : "password";
    $("aPass").type = t; $("aPass2").type = t;
  };
  var _oa = openAuth;
  openAuth = function (m, n) {
    _oa(m, n);
    $("showpw").checked = false;
    $("aPass").type = "password"; $("aPass2").type = "password";
    $("lShow").hidden = false;
  };
})();
