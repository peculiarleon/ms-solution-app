(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var CURR = (window.MS_CURRICULUM && window.MS_CURRICULUM.subjects) || [];
  var LEGACY = (window.MS_DATA && window.MS_DATA.subjects) || [];
  var D = CURR.length ? CURR : LEGACY;
  var root = document.documentElement;

  function subjectList() {
    var out = [], seen = {};
    D.forEach(function (s) { if (!seen[s.id]) { seen[s.id] = true; out.push(s); } });
    LEGACY.forEach(function (s) {
      if (!seen[s.id]) { seen[s.id] = true; out.push({ id: s.id, name: s.name + (CURR.length ? " (legacy)" : "") }); }
    });
    return out;
  }
  function subjectName(id) {
    var list = subjectList();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].name;
    return id || "";
  }
  function fillTopicList() {
    var list = $("ppTopicList");
    if (!list || !CURR.length) return;
    var html = "";
    CURR.forEach(function (s) {
      (s.topics || []).forEach(function (t) {
        html += '<option value="' + esc(t.id) + '">' + esc(s.name + " · " + t.c + " " + t.t) + '</option>';
        (t.subtopics || []).forEach(function (st) {
          html += '<option value="' + esc(st.id) + '">' + esc(s.name + " · " + t.c + " " + t.t + " → " + st.c + " " + st.t) + '</option>';
        });
      });
    });
    list.innerHTML = html;
  }

  function esc(x) { return String(x == null ? "" : x).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function csrfToken() {
    var m = document.cookie.match(/(?:^|;\s*)fs_csrf=([^;]+)/);
    if (!m) return "";
    try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
  }
  function api(method, url, body) {
    var headers = {};
    if (body) headers["Content-Type"] = "application/json";
    if (method !== "GET" && method !== "HEAD") {
      var t = csrfToken();
      if (t) headers["X-CSRF-Token"] = t;
    }
    return fetch(url, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined, credentials: "same-origin", cache: "no-store" })
      .then(function (r) { return r.text().then(function (t) {
        var j = {};
        try { j = JSON.parse(t); } catch (e) {}
        if (!r.ok) { var err = new Error(j.error || "Server error (" + r.status + ")"); err.status = r.status; throw err; }
        return j;
      }); });
  }
  function math(el) {
    if (!window.renderMathInElement || !el) return;
    try {
      window.renderMathInElement(el, {
        delimiters: [{ left: "$$", right: "$$", display: true }, { left: "\\[", right: "\\]", display: true }, { left: "\\(", right: "\\)", display: false }, { left: "$", right: "$", display: false }],
        throwOnError: false
      });
    } catch (e) {}
  }
  function safeHttp(url) {
    try { var u = new URL(String(url || "")); return /^https?:$/.test(u.protocol) && u.hostname ? u.toString() : ""; } catch (e) { return ""; }
  }
  function showError(err) {
    var box = $("ppErr");
    if (!box) return;
    if (err && err.status === 401) box.innerHTML = 'Log in from the <a href="/">main site</a> to view past papers.';
    else if (err && err.status === 403) box.textContent = "Only teachers can change past papers.";
    else box.textContent = (err && err.message) || "Past papers could not be loaded right now.";
    box.hidden = false;
  }
  function clearError() { var e = $("ppErr"); if (e) { e.hidden = true; e.textContent = ""; } }
  function toast(text) {
    var e = $("toast");
    if (!e) return;
    e.textContent = text; e.className = "show";
    clearTimeout(toast.t);
    toast.t = setTimeout(function () { e.className = ""; }, 2600);
  }
  function meta(p) {
    return esc(subjectName(p.subjectId)) + " · Form " + esc(p.form) + " · " + esc(p.year) + (p.paperNumber ? " · Paper " + esc(p.paperNumber) : "") + " · " + esc(p.questionCount) + " question" + (p.questionCount === 1 ? "" : "s");
  }
  function fillFilters() {
    var subj = $("ppSubject"), year = $("ppYear");
    subjectList().forEach(function (s) {
      var o = document.createElement("option"); o.value = s.id; o.textContent = s.name; subj.appendChild(o);
    });
    var now = new Date().getFullYear();
    for (var y = now; y >= now - 25; y--) {
      var o2 = document.createElement("option"); o2.value = String(y); o2.textContent = String(y); year.appendChild(o2);
    }
    var params = new URLSearchParams(window.location.search);
    subj.value = params.get("subject") || "";
    $("ppForm").value = params.get("form") || "";
    year.value = params.get("year") || "";
    $("ppSearch").value = params.get("q") || "";
  }
  function query() {
    var out = new URLSearchParams();
    ["subject", "form", "year", "q"].forEach(function (k) {
      var id = { subject: "ppSubject", form: "ppForm", year: "ppYear", q: "ppSearch" }[k];
      var v = ($(id) && $(id).value || "").trim();
      if (v) out.set(k, v);
    });
    return out;
  }
  var ME = null;
  var MANAGE_ID = null;

  async function loadList() {
    clearError();
    $("ppDetail").hidden = true;
    $("ppBrowse").hidden = false;
    $("ppCount").textContent = "Loading…";
    try {
      var data = await api("GET", "/api/past-papers?" + query().toString());
      var papers = (data && data.papers) || [];
      $("ppCount").textContent = papers.length ? papers.length + " published paper" + (papers.length === 1 ? "" : "s") : "No published papers match these filters.";
      $("ppList").innerHTML = papers.map(function (p) {
        var action = p.fileKind === "link" && p.fileUrl
          ? '<a class="btn" href="' + esc(safeHttp(p.fileUrl)) + '" target="_blank" rel="noopener noreferrer">Open link ↗</a>'
          : '<button class="btn" type="button" data-open="' + esc(p.id) + '">Open paper</button>';
        return '<article class="ppcard"><p class="eyebrow">' + esc(p.year) + (p.paperNumber ? " · Paper " + esc(p.paperNumber) : "") + '</p><h3>' + esc(p.title) + '</h3><p class="ppmeta">' + meta(p) + '</p><div class="pprow">' + action + (p.sourceNote ? '<span class="ppnote">' + esc(p.sourceNote) + '</span>' : "") + '</div></article>';
      }).join("");
    } catch (e) {
      $("ppCount").textContent = "";
      $("ppList").innerHTML = "";
      showError(e);
    }
  }

  function mErr(msg) { var e=$("ppMErr"); if(!e) return; if(msg){e.textContent=msg;e.hidden=false;} else {e.textContent="";e.hidden=true;} var ok=$("ppMOk"); if(ok){ok.hidden=true;ok.textContent="";} }
  function mOk(msg) { var e=$("ppMOk"); if(!e) return; if(msg){e.textContent=msg;e.hidden=false;} else {e.textContent="";e.hidden=true;} var er=$("ppMErr"); if(er){er.hidden=true;er.textContent="";} }
  function mFillSubjects() {
    var sel=$("mSubject"); if(!sel || sel.options.length) return;
    subjectList().forEach(function(s){ var o=document.createElement("option"); o.value=s.id; o.textContent=s.name; sel.appendChild(o); });
  }
  function mQuestionRows(items) {
    var box=$("mQuestions"); if(!box) return;
    box.innerHTML = (items||[]).map(function(q, i){
      return '<div class="ppcard" data-qrow="'+i+'" style="margin-bottom:8px"><div class="ppfilters" style="grid-template-columns:80px 1fr 90px 1fr;margin:0">'
        + '<label class="fld">No.<input data-f="questionNumber" type="number" min="1" max="300" value="'+esc(q.questionNumber||i+1)+'"></label>'
        + '<label class="fld">Curriculum topic/subtopic ID<input data-f="topicId" type="text" maxlength="180" list="ppTopicList" value="'+esc(q.topicId||"")+'" placeholder="math:1:1.1.1"></label>'
        + '<label class="fld">Marks<input data-f="marks" type="number" min="0" max="100" value="'+esc(q.marks||0)+'"></label>'
        + '<label class="fld">Status<select data-f="status"><option value="draft"'+(q.status==="published"?"":" selected")+'>draft</option><option value="published"'+(q.status==="published"?" selected":"")+'>published</option></select></label>'
        + '</div>'
        + '<label class="fld">Question text<textarea data-f="text" rows="2" maxlength="6000">'+esc(q.text||"")+'</textarea></label>'
        + '<label class="fld">Marking scheme<textarea data-f="markingScheme" rows="2" maxlength="6000">'+esc(q.markingScheme||"")+'</textarea></label>'
        + '<div class="ppactions"><button class="btn ghost sm" type="button" data-remove-q="'+i+'">Remove</button></div></div>';
    }).join("") || '<p class="ppnote">No questions yet.</p>';
    box.querySelectorAll("[data-remove-q]").forEach(function(btn){ btn.onclick=function(){ var arr=mCollectQuestions(); arr.splice(Number(btn.getAttribute("data-remove-q")),1); mQuestionRows(arr); }; });
  }
  function mCollectQuestions() {
    var out=[]; var box=$("mQuestions"); if(!box) return out;
    Array.prototype.forEach.call(box.querySelectorAll("[data-qrow]"), function(row){
      function v(name){ var el=row.querySelector('[data-f="'+name+'"]'); return el?el.value:""; }
      out.push({ questionNumber:Number(v("questionNumber"))||0, topicId:v("topicId"), marks:v("marks")===""?0:Number(v("marks")), status:v("status")||"draft", text:v("text"), markingScheme:v("markingScheme") });
    });
    return out;
  }
  function mCurrentPayload() {
    return {
      id: MANAGE_ID || undefined,
      subjectId: ($("mSubject")||{}).value || "",
      form: Number(($("mForm")||{}).value || 1),
      year: Number(($("mYear")||{}).value || 0),
      paperNumber: Number(($("mPaperNo")||{}).value || 0),
      title: ($("mTitle")||{}).value || "",
      sourceNote: ($("mSource")||{}).value || "",
      fileKind: ($("mFileKind")||{}).value || "none",
      fileUrl: ($("mFileUrl")||{}).value || "",
      questions: mCollectQuestions()
    };
  }
  async function mLoadList() {
    if(!ME || !(ME.teacher||ME.admin)) return;
    try {
      var data = await api("GET", "/api/teacher/past-papers");
      var papers = (data && data.papers) || [];
      $("mList").innerHTML = papers.map(function(p){
        return '<article class="ppcard"><p class="eyebrow">'+esc(p.status)+' · '+esc(p.year)+'</p><h3>'+esc(p.title)+'</h3><p class="ppmeta">'+meta(p)+'</p><div class="pprow"><button class="btn ghost sm" type="button" data-edit="'+esc(p.id)+'">Edit</button></div></article>';
      }).join("") || '<p class="ppnote">No papers yet.</p>';
      $("mList").querySelectorAll("[data-edit]").forEach(function(btn){ btn.onclick=function(){ mEdit(Number(btn.getAttribute("data-edit"))); }; });
    } catch(e) { mErr((e && e.message) || "Could not load papers."); }
  }
  async function mEdit(id) {
    mErr("");
    try {
      var data = await api("GET", "/api/teacher/past-paper?id=" + encodeURIComponent(id));
      var p = data.paper || {};
      MANAGE_ID = p.id;
      $("mSubject").value = p.subjectId || "";
      $("mForm").value = String(p.form || 1);
      $("mYear").value = String(p.year || "");
      $("mPaperNo").value = String(p.paperNumber || 1);
      $("mTitle").value = p.title || "";
      $("mSource").value = p.sourceNote || "";
      $("mFileKind").value = p.fileKind || "none";
      $("mFileUrl").value = p.fileUrl || "";
      mQuestionRows(data.questions || []);
      mOk("Editing paper #" + id + ".");
    } catch(e) { mErr((e && e.message) || "Could not load paper."); }
  }
  function mNew() {
    MANAGE_ID = null;
    $("mTitle").value = ""; $("mSource").value = ""; $("mFileUrl").value = ""; $("mFileKind").value = "link"; $("mPaperNo").value = "1";
    mQuestionRows([]);
    mOk("New paper form ready.");
  }
  async function mSave() {
    mErr("");
    try {
      var payload = mCurrentPayload();
      var data = await api("POST", "/api/teacher/past-paper/save", payload);
      MANAGE_ID = data.id || MANAGE_ID;
      mOk("Saved paper #" + MANAGE_ID + ".");
      await mLoadList();
    } catch(e) { mErr((e && e.message) || "Could not save paper."); }
  }
  async function mSetStatus(status) {
    if (!MANAGE_ID) { mErr("Save the paper first."); return; }
    mErr("");
    try { await api("POST", "/api/teacher/past-paper/status", { id: MANAGE_ID, status: status }); mOk(status === "published" ? "Paper published." : "Paper unpublished."); await mLoadList(); }
    catch(e){ mErr((e && e.message) || "Could not update paper."); }
  }
  async function mDelete() {
    if (!MANAGE_ID) { mErr("Select a paper first."); return; }
    if (!confirm("Delete this paper?")) return;
    mErr("");
    try { await api("POST", "/api/teacher/past-paper/delete", { id: MANAGE_ID }); mOk("Paper deleted."); mNew(); await mLoadList(); await loadList(); }
    catch(e){ mErr((e && e.message) || "Could not delete paper."); }
  }
  async function mUpload() {
    if (!MANAGE_ID) { mErr("Save the paper first, then upload the PDF."); return; }
    var inp = $("mPdf"); var file = inp && inp.files && inp.files[0];
    if (!file) { mErr("Choose a PDF file first."); return; }
    mErr("");
    try {
      var buf = await file.arrayBuffer();
      var headers = { "Content-Type": "application/pdf" };
      var t = csrfToken(); if (t) headers["X-CSRF-Token"] = t;
      var res = await fetch("/api/teacher/past-paper/file?id=" + encodeURIComponent(MANAGE_ID), { method:"POST", headers: headers, body: buf, credentials:"same-origin" });
      var txt = await res.text(); var j={}; try{ j=JSON.parse(txt);}catch(e){}
      if (!res.ok) throw new Error(j.error || ("Upload failed ("+res.status+")"));
      mOk("PDF uploaded (" + Math.round((j.fileSize||file.size)/1024) + " KB).");
      await mLoadList();
    } catch(e) { mErr((e && e.message) || "Could not upload PDF."); }
  }
  async function initManage() {
    try { var me = await api("GET", "/api/me"); ME = me && me.user; } catch(e) { ME = null; }
    var sec = $("ppManage"); if (!sec) return;
    if (!(ME && (ME.teacher || ME.admin))) { sec.hidden = true; return; }
    sec.hidden = false;
    mFillSubjects();
    $("mNew").onclick = mNew;
    $("mSave").onclick = mSave;
    $("mPublish").onclick = function(){ mSetStatus("published"); };
    $("mUnpublish").onclick = function(){ mSetStatus("draft"); };
    $("mDelete").onclick = mDelete;
    $("mUpload").onclick = mUpload;
    $("mAddQ").onclick = function(){ var arr=mCollectQuestions(); arr.push({questionNumber:arr.length+1, topicId:"", marks:0, status:"draft", text:"", markingScheme:""}); mQuestionRows(arr); };
    mQuestionRows([]);
    await mLoadList();
  }
  function paperHeader(p) {
    return '<p class="pill">' + esc(p.year) + " · Form " + esc(p.form) + (p.paperNumber ? " · Paper " + esc(p.paperNumber) : "") + '</p><h2>' + esc(p.title) + '</h2><p class="ppmeta">' + meta(p) + '</p>' + (p.sourceNote ? '<p>' + esc(p.sourceNote) + '</p>' : "");
  }
  function renderDetail(data) {
    var p = data.paper || {}, qs = data.questions || [];
    var actions = "";
    if (p.fileKind === "pdf" && p.hasFile) actions += '<a class="btn" href="/api/past-paper/file?id=' + encodeURIComponent(p.id) + '">Download PDF</a> ';
    if (p.fileKind === "link" && safeHttp(p.fileUrl)) actions += '<a class="btn" href="' + esc(safeHttp(p.fileUrl)) + '" target="_blank" rel="noopener noreferrer">Open link ↗</a>';
    var html = paperHeader(p) + '<div class="pprow">' + actions + '</div>';
    html += '<h3>Questions</h3>';
    html += qs.length ? qs.map(function (q) {
      return '<details class="ppq" data-q="' + esc(q.id) + '"><summary>Q' + esc(q.questionNumber) + (q.marks ? " · " + esc(q.marks) + " marks" : "") + ': ' + esc(String(q.text).slice(0, 110)) + '</summary><p>' + esc(q.text) + '</p><button class="btn ghost sm" type="button" data-scheme="' + esc(q.id) + '">Show marking scheme</button><div class="ppscheme" id="scheme-' + esc(q.id) + '" hidden></div></details>';
    }).join("") : '<p class="ppnote">No published questions are attached to this paper yet.</p>';
    var box = $("ppDetailBody");
    box.innerHTML = html;
    math(box);
    $("ppBrowse").hidden = true;
    $("ppDetail").hidden = false;
    $("ppDetail").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function openPaper(id) {
    clearError();
    try {
      var data = await api("GET", "/api/past-paper?id=" + encodeURIComponent(id));
      renderDetail(data);
      history.replaceState(null, "", "/past-papers.html?paper=" + encodeURIComponent(id));
    } catch (e) { showError(e); }
  }
  async function loadScheme(id, button) {
    var box = $("scheme-" + id);
    if (!box) return;
    if (!box.hidden) { box.hidden = true; button.textContent = "Show marking scheme"; return; }
    button.disabled = true;
    try {
      var data = await api("GET", "/api/past-paper/marking-scheme?id=" + encodeURIComponent(id));
      box.textContent = data.markingScheme || "No marking scheme was provided.";
      box.hidden = false;
      button.textContent = "Hide marking scheme";
      math(box);
    } catch (e) { toast(e.message || "Could not load marking scheme"); }
    finally { button.disabled = false; }
  }
  $("theme").onclick = function () {
    var next = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("ms_theme", next); } catch (e) {}
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = next === "dark" ? "#0e131a" : "#f4f6fb";
  };
  $("ppFilters").onsubmit = function (e) { e.preventDefault(); loadList(); };
  $("ppClear").onclick = function () {
    $("ppSubject").value = ""; $("ppForm").value = ""; $("ppYear").value = ""; $("ppSearch").value = "";
    history.replaceState(null, "", "/past-papers.html"); loadList();
  };
  $("ppList").onclick = function (e) {
    var b = e.target.closest("[data-open]");
    if (b) openPaper(b.getAttribute("data-open"));
  };
  $("ppBack").onclick = function () {
    $("ppDetail").hidden = true; $("ppBrowse").hidden = false;
    history.replaceState(null, "", "/past-papers.html");
  };
  $("ppDetailBody").onclick = function (e) {
    var b = e.target.closest("[data-scheme]");
    if (b) loadScheme(b.getAttribute("data-scheme"), b);
  };
  fillTopicList();
  fillFilters();
  var initial = new URLSearchParams(window.location.search).get("paper");
  initManage().catch(function(){});
  if (initial) openPaper(initial); else loadList();
})();
