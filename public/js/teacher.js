(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[c]; }); }
  function getCookie(name) {
    var m = document.cookie.match(new RegExp("(?:^|; )" + name.replace(/([.$?*|{}()[\]\\/+^])/g, "\\$1") + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : "";
  }
  async function readData(res) { const t = await res.text(); try { return JSON.parse(t); } catch (e) { return { error: t || ("HTTP " + res.status) }; } }
  async function api(url, opts) {
    opts = opts || {};
    const method = (opts.method || "GET").toUpperCase();
    const headers = Object.assign({ "Accept": "application/json" }, opts.headers || {});
    let body = opts.body;
    if (body && typeof body === "object" && !(body instanceof FormData)) { headers["Content-Type"] = "application/json"; body = JSON.stringify(body); }
    if (["POST","PUT","DELETE","PATCH"].includes(method)) {
      let csrf = getCookie("fs_csrf");
      if (!csrf) { try { const m = await fetch("/api/me", { credentials: "same-origin" }); const md = await readData(m); csrf = (md && md.csrf) || getCookie("fs_csrf") || ""; } catch (e) {} }
      if (csrf) headers["X-CSRF-Token"] = csrf;
    }
    const res = await fetch(url, Object.assign({}, opts, { method, headers, body, credentials: "same-origin" }));
    const data = await readData(res);
    if (!res.ok) { const err = new Error((data && data.error) || ("HTTP " + res.status)); err.status = res.status; err.data = data; throw err; }
    return data;
  }

  function list(a, t) { return "<" + t + ">" + (a||[]).map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</" + t + ">"; }
  function renderLessonHTML(topic, ls) {
    var kind = topic.kind === "subtopic" ? "Subtopic" : "Topic";
    var h = '<span class="pill">' + esc(topic.subjectName) + " · Form " + topic.form + " · " + kind + " " + esc(topic.code) + "</span><h2>" + esc(topic.title) + "</h2>";
    if (!ls) return h + '<p class="meta2">No lesson version yet.</p>';
    h += "<p>" + esc(ls.intro || "") + "</p><h3>Key ideas</h3>" + list(ls.points || [], "ul");
    h += '<h3>Worked example</h3><div class="ex"><p><strong>' + esc((ls.ex && ls.ex.q) || "") + "</strong></p>" + list(((ls.ex && ls.ex.steps) || []), "ol") + '<p class="ans">Answer: ' + esc((ls.ex && ls.ex.a) || "") + "</p></div>";
    h += "<h3>Common mistakes</h3>" + list(ls.mistakes || [], "ul");
    h += "<h3>Try it yourself</h3>" + ((ls.practice || []).map(function (p) { return "<details><summary>" + esc(p && p.q || "") + "</summary><p>" + esc(p && p.a || "") + "</p></details>"; }).join(""));
    return h;
  }
  function math(el) {
    if (!window.renderMathInElement || !el) return;
    try { window.renderMathInElement(el, { delimiters: [{left:"$$",right:"$$",display:true},{left:"\\[",right:"\\]",display:true},{left:"\\(",right:"\\)",display:false},{left:"$",right:"$",display:false}], throwOnError:false }); } catch(e) {}
  }

  var state = { me:null, items:[], current:null, lesson:null, topic:null };
  function setErr(msg) { $("tErr").textContent = msg || ""; }
  function setSaveErr(msg) { $("tSaveErr").textContent = msg || ""; $("tSaveOk").textContent = ""; }
  function setSaveOk(msg) { $("tSaveOk").textContent = msg || ""; $("tSaveErr").textContent = ""; }

  function fillSubjects(items) {
    var sel = $("tSubject"); var cur = sel.value;
    var subs = {};
    items.forEach(function(it){ subs[it.subjectId] = it.subjectName; });
    var html = '<option value="">All subjects</option>';
    Object.keys(subs).sort().forEach(function(id){ html += '<option value="'+esc(id)+'"'+(cur===id?' selected':'')+'>'+esc(subs[id])+' ('+esc(id)+')</option>'; });
    if (!sel.options.length || sel.options.length === 1) {
      // initial: load from global list by fetching with no filter
    }
    sel.innerHTML = html || sel.innerHTML;
    if (cur) sel.value = cur;
  }
  function ensureSubjectOptions(allItems) {
    var sel=$("tSubject");
    if (sel.options.length > 1) return;
    var subs={};
    allItems.forEach(function(it){ subs[it.subjectId]=it.subjectName; });
    var html='<option value="">All subjects</option>';
    Object.keys(subs).sort().forEach(function(id){ html += '<option value="'+esc(id)+'">'+esc(subs[id])+' ('+esc(id)+')</option>'; });
    sel.innerHTML=html;
  }

  function renderCounts(c) {
    $("tCounts").innerHTML = ["approved","draft","rejected","missing","hidden","suspect","total"].map(function(k){
      return '<span class="tcount tcount-'+esc(k)+'">'+esc(k)+' <strong>'+Number(c[k]||0)+'</strong></span>';
    }).join("");
  }

  function renderHomeCounts(c) {
    var box = $("homeCounts");
    if (!box) return;
    box.innerHTML = ["approved","draft","rejected","missing"].map(function(k){
      return '<span class="tcount tcount-'+esc(k)+'">'+esc(k)+' <strong>'+Number(c[k]||0)+'</strong></span>';
    }).join("");
  }

  function renderList() {
    var ul = $("tList");
    ul.innerHTML = state.items.map(function(it){
      var excl = it.excluded ? ' <span class="tstatus excluded">'+(it.hidden?'hidden':'suspect')+'</span>' : '';
      var active = state.current === it.id;
      var isSub = it.kind === "subtopic";
      var parent = isSub && it.parentTitle ? ' · in ' + esc(it.parentTitle) : '';
      return '<li><button class="titem'+(isSub?' tsub':'')+(active?' active':'')+'" type="button" data-id="'+esc(it.id)+'" aria-pressed="'+(active?'true':'false')+'"><span class="titemhead"><strong>'+esc(it.title)+'</strong><span class="titemtags">'+excl+'<span class="tstatus '+esc(it.status)+'">'+esc(it.status)+'</span></span></span><span class="tmeta">'+esc(it.subjectName)+' · Form '+esc(it.form)+' · '+(isSub?'Subtopic ':'Topic ')+esc(it.code)+parent+'</span></button></li>';
    }).join("") || '<li class="tlist-empty">No topics match.</li>';
    ul.querySelectorAll("button[data-id]").forEach(function(btn){ btn.onclick = function(){ loadLesson(btn.getAttribute("data-id")); }; });
  }

  function linesToArr(v){ return String(v||"").split(/\n/).map(function(s){return s.trim();}).filter(Boolean); }
  function arrToLines(a){ return (a||[]).join("\n"); }
  function practiceToText(pr){ return (pr||[]).map(function(p){ return String((p&&p.q)||"") + " || " + String((p&&p.a)||""); }).join("\n"); }
  function textToPractice(v){
    return String(v||"").split(/\n/).map(function(line){
      var m = line.split(/\s*\|\|\s*/);
      if (m.length >= 2) return { q: m[0].trim(), a: m.slice(1).join(" || ").trim() };
      return { q: line.trim(), a: "" };
    }).filter(function(p){ return p.q || p.a; });
  }

  function fillEditor(topic, lessonRow) {
    state.topic = topic; state.lesson = lessonRow;
    $("tEmpty").hidden = true; $("tEditor").hidden = false;
    $("tTopicTitle").textContent = topic.title;
    var topicKind = topic.kind === "subtopic" ? "Subtopic" : "Topic";
    $("tTopicMeta").textContent = topic.subjectName + " · Form " + topic.form + " · " + topicKind + " " + topic.code + " · " + topic.id + (topic.kind === "subtopic" && topic.parentTitle ? " · in " + topic.parentTitle : "") + (topic.excluded ? " · EXCLUDED ("+(topic.hidden?"hidden":"suspect")+")" : "");
    var L = lessonRow && lessonRow.content ? lessonRow.content : null;
    $("tLessonMeta").textContent = lessonRow ? ("Status: " + lessonRow.status + " · Version: " + lessonRow.version + (lessonRow.reviewedAt ? " · Reviewed: " + lessonRow.reviewedAt : "")) : "No DB lesson yet (missing).";
    $("fIntro").value = L ? (L.intro||"") : "";
    $("fPoints").value = L ? arrToLines(L.points) : "";
    $("fExQ").value = L && L.ex ? (L.ex.q||"") : "";
    $("fExSteps").value = L && L.ex ? arrToLines(L.ex.steps) : "";
    $("fExA").value = L && L.ex ? (L.ex.a||"") : "";
    $("fMistakes").value = L ? arrToLines(L.mistakes) : "";
    $("fPractice").value = L ? practiceToText(L.practice) : "";
    $("fKw").value = L ? (L.kw||"") : "";
    $("fNote").value = (lessonRow && lessonRow.reviewNote) || "";
    renderPreview();
    renderHistory([]);
  }

  function gatherContent() {
    return {
      intro: $("fIntro").value,
      points: linesToArr($("fPoints").value),
      ex: { q: $("fExQ").value, steps: linesToArr($("fExSteps").value), a: $("fExA").value },
      mistakes: linesToArr($("fMistakes").value),
      practice: textToPractice($("fPractice").value),
      kw: $("fKw").value
    };
  }

  function renderPreview() {
    var topic = state.topic; if (!topic) return;
    var content = gatherContent();
    $("tPreview").innerHTML = renderLessonHTML(topic, content);
    math($("tPreview"));
  }

  function renderHistory(revisions) {
    var el = $("tHistory");
    if (!revisions || !revisions.length) { el.innerHTML = '<p class="tmeta">No revision history.</p>'; return; }
    el.innerHTML = '<ul>' + revisions.map(function(r){
      return '<li>v'+esc(r.version)+' · '+esc(r.editedAt||'')+' · '+esc(r.editedBy||'')+(r.note?(' · '+esc(r.note)):'')+'</li>';
    }).join('') + '</ul>';
  }

  async function loadDashboard() {
    setErr("");
    const subject=$("tSubject").value; const form=$("tForm").value; const status=$("tStatus").value; const q=$("tSearch").value.trim();
    const qs = new URLSearchParams();
    if(subject) qs.set("subject", subject);
    if(form) qs.set("form", form);
    if(status) qs.set("status", status);
    if(q) qs.set("q", q);
    const data = await api("/api/teacher/topics?" + qs.toString());
    state.items = data.items || [];
    ensureSubjectOptions(state.items.length ? state.items : state.allItems || state.items);
    renderCounts(data.counts || {});
    renderHomeCounts(data.counts || {});
    renderList();
  }

  async function loadAllSubjectsOnce() {
    // populate subject dropdown from unfiltered list
    try {
      const data = await api("/api/teacher/topics");
      state.allItems = data.items || [];
      ensureSubjectOptions(state.allItems);
    } catch(e) { /* ignore */ }
  }

  async function loadLesson(id) {
    setErr(""); setSaveErr(""); setSaveOk("");
    const data = await api("/api/teacher/lesson?id=" + encodeURIComponent(id));
    state.current = id;
    [].forEach.call(document.querySelectorAll("#tList .titem"), function (b) {
      var on = b.getAttribute("data-id") === id;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    fillEditor(data.topic, data.lesson);
    renderHistory(data.revisions || []);
  }

  async function saveDraft() {
    if (!state.topic) return;
    setSaveErr("");
    try {
      const body = { topicId: state.topic.id, expectedVersion: state.lesson ? state.lesson.version : null, content: gatherContent(), note: $("fNote").value };
      const data = await api("/api/teacher/lesson/save", { method:"POST", body });
      state.lesson = data.lesson;
      setSaveOk("Draft saved (v" + data.lesson.version + ").");
      $("tLessonMeta").textContent = "Status: " + data.lesson.status + " · Version: " + data.lesson.version + (data.lesson.reviewedAt ? " · Reviewed: " + data.lesson.reviewedAt : "");
      await loadDashboard();
      await loadLesson(state.topic.id);
    } catch (e) { setSaveErr((e && e.message) || "Save failed" + (e && e.data && e.data.detail ? "\n" + e.data.detail : "")); }
  }

  async function approve() {
    if (!state.topic) return;
    setSaveErr("");
    try {
      const body = { topicId: state.topic.id, expectedVersion: state.lesson ? state.lesson.version : null, content: gatherContent(), note: $("fNote").value };
      const data = await api("/api/teacher/lesson/approve", { method:"POST", body });
      state.lesson = data.lesson;
      setSaveOk("Approved (v" + data.lesson.version + "). Students will see this version.");
      await loadDashboard();
      await loadLesson(state.topic.id);
    } catch (e) { setSaveErr(((e && e.message) || "Approve failed") + (e && e.data && e.data.detail ? "\n" + e.data.detail : "")); }
  }

  async function reject() {
    if (!state.topic) return;
    const note = $("fNote").value.trim();
    if (!note) { setSaveErr("A note is required when rejecting a lesson."); return; }
    setSaveErr("");
    try {
      const data = await api("/api/teacher/lesson/reject", { method:"POST", body: { topicId: state.topic.id, expectedVersion: state.lesson ? state.lesson.version : null, note } });
      state.lesson = data.lesson;
      setSaveOk("Rejected.");
      await loadDashboard();
      await loadLesson(state.topic.id);
    } catch (e) { setSaveErr(((e && e.message) || "Reject failed") + (e && e.data && e.data.detail ? "\n" + e.data.detail : "")); }
  }

  async function revert() {
    if (!state.topic) return;
    setSaveErr("");
    try {
      const data = await api("/api/teacher/lesson/revert", { method:"POST", body: { topicId: state.topic.id, expectedVersion: state.lesson ? state.lesson.version : null, note: $("fNote").value || "Reverted to draft" } });
      state.lesson = data.lesson;
      setSaveOk("Reverted to draft. Students will no longer see this as an approved DB lesson.");
      await loadDashboard();
      await loadLesson(state.topic.id);
    } catch (e) { setSaveErr(((e && e.message) || "Revert failed") + (e && e.data && e.data.detail ? "\n" + e.data.detail : "")); }
  }

  async function approveAll() {
    const subject = $("tSubject").value;
    const form = $("tForm").value;
    if (!subject || !form) { setErr("Choose one subject and one form before approve-all."); return; }
    setErr(""); setSaveErr(""); setSaveOk("");
    try {
      const listData = await api("/api/teacher/topics?subject=" + encodeURIComponent(subject) + "&form=" + encodeURIComponent(form) + "&status=draft");
      const draftCount = (listData.items || []).filter(function(it){ return !it.excluded; }).length;
      const msg = "Approve all VALID drafts for " + subject + " Form " + form + "?\n\nDrafts in this subject+form: " + draftCount + ".\nOnly drafts that pass validation will be approved. Each approval is recorded (reviewed_by/reviewed_at) and can be reverted per lesson.\n\nType OK to continue.";
      if (!window.confirm(msg)) return;
      const data = await api("/api/teacher/lessons/approve-all", { method:"POST", body: { subject, form: Number(form), note: "bulk approve" } });
      setSaveOk("Approve-all done. Approved: " + (data.approved||[]).length + ", skipped invalid: " + (data.skippedInvalid||[]).length + ", skipped not-draft: " + (data.skippedNotDraft||[]).length + ", missing: " + (data.missing||[]).length + ".");
      await loadDashboard();
      if (state.current) await loadLesson(state.current);
    } catch (e) { setErr((e && e.message) || "Approve-all failed"); }
  }

  function renderRoles(items) {
    var box = $("roleList");
    if (!box) return;
    if (!items.length) { box.innerHTML = '<p class="meta2">No role applications yet.</p>'; return; }
    box.innerHTML = items.map(function (r) {
      var status = esc(r.status || "pending");
      var who = esc(r.name || r.fullName || "Applicant");
      var meta = esc(r.school || "") + (r.forms && r.forms.length ? " · " + esc(r.forms.map(function (f) { return "Form " + f; }).join(", ")) : "") + (r.subjects && r.subjects.length ? " · requested: " + esc((r.subjects||[]).join(", ")) : "");
      return '<article class="roleapp" data-user="' + esc(r.userId) + '"><h4>' + who + ' <span class="tstatus ' + status + '">' + status + '</span></h4>'
        + '<p class="tmeta">' + meta + '</p><p>' + esc(r.message || r.note || "") + '</p>'
        + '<label class="fld">Approved subjects<input class="roleSubjects" value="' + esc((r.subjects || []).join(",")) + '" placeholder="math,eng"></label>'
        + '<label class="fld">Decision note<input class="roleNote" placeholder="Required to reject"></label>'
        + '<div class="tactions"><button class="btn sm" type="button" data-role-action="approve">Approve</button>'
        + '<button class="btn danger sm" type="button" data-role-action="reject">Reject</button>'
        + '<button class="btn secondary sm" type="button" data-role-action="suspend">Suspend</button>'
        + '<button class="btn secondary sm" type="button" data-role-action="reinstate">Reinstate</button></div></article>';
    }).join("");
  }
  async function loadRoles() {
    var panel = $("adminPanel");
    if (!panel || panel.hidden) return;
    try {
      var data = await api("/api/teacher/roles");
      renderRoles(data.items || []);
    } catch (e) { $("roleErr").textContent = (e && e.message) || "Could not load role applications."; }
  }
  async function decideRole(btn) {
    var article = btn.closest(".roleapp");
    if (!article) return;
    var action = btn.getAttribute("data-role-action");
    var note = article.querySelector(".roleNote").value.trim();
    if (action === "reject" && !note) { $("roleErr").textContent = "A note is required to reject an application."; return; }
    try {
      $("roleErr").textContent = "";
      await api("/api/teacher/role/decide", { method: "POST", body: {
        userId: article.getAttribute("data-user"),
        action: action,
        subjects: article.querySelector(".roleSubjects").value,
        note: note
      } });
      await loadRoles();
    } catch (e) { $("roleErr").textContent = (e && e.message) || "Role decision failed."; }
  }

  // --- Part 2: login/apply portal (teacher account only) ---
  function setAuthMsg(err, ok) {
    var e=$("tAuthErr"), o=$("tAuthOk");
    if(e) e.textContent = err || "";
    if(o) o.textContent = ok || "";
  }
  function showPortalTab(which) {
    var review = $("tReviewContent"), portal = $("tTeacherContent");
    var loginBox=$("tpLoginBox"), applyBox=$("tpApplyBox"), statusBox=$("tpStatusBox");
    var loginTab = document.querySelector('#tTabs button[data-tab="login"]');
    var reviewTab = document.querySelector('#tTabs button[data-tab="review"]');
    var applyTab = document.querySelector('#tTabs button[data-tab="apply"]');
    var homeTab = document.querySelector('#tTabs button[data-tab="home"]');
    if (which === "review") {
      if (review) review.hidden = false;
      if (portal) portal.hidden = true;
      if (loginTab) loginTab.classList.remove("active");
      if (reviewTab) reviewTab.classList.add("active");
      if (applyTab) applyTab.classList.remove("active");
      if (homeTab) homeTab.classList.remove("active");
      return;
    }
    if (which === "home") {
      if (review) review.hidden = true;
      if (portal) portal.hidden = false;
      if (loginBox) loginBox.hidden = true;
      if (applyBox) applyBox.hidden = true;
      if (statusBox) statusBox.hidden = false;
      var homeBox = $("tHomeBox"); if (homeBox) homeBox.hidden = false;
      var homeTitle = $("tpTitle"); if (homeTitle) homeTitle.textContent = "Home";
      if (homeTab) homeTab.classList.add("active");
      if (loginTab) loginTab.classList.remove("active");
      if (reviewTab) reviewTab.classList.remove("active");
      if (applyTab) applyTab.classList.remove("active");
      return;
    }
    if (review) review.hidden = true;
    if (portal) portal.hidden = false;
    if (statusBox) statusBox.hidden = true;
    var homeBox2 = $("tHomeBox"); if (homeBox2) homeBox2.hidden = true;
    if (loginBox) loginBox.hidden = (which !== "login");
    if (applyBox) applyBox.hidden = (which !== "apply");
    var title = $("tpTitle");
    if (title) title.textContent = (which === "apply") ? "Apply as a teacher" : "Teacher login";
    if (homeTab) homeTab.classList.remove("active");
    if (loginTab) loginTab.classList.toggle("active", which === "login");
    if (reviewTab) reviewTab.classList.remove("active");
    if (applyTab) applyTab.classList.toggle("active", which === "apply");
  }
  function showStatus(msg, asHtml) {
    var review=$("tReviewContent"), portal=$("tTeacherContent");
    if (review) review.hidden = true;
    if (portal) portal.hidden = false;
    $("tpLoginBox").hidden = true; $("tpApplyBox").hidden = true; $("tpStatusBox").hidden = false;
    var homeBox = $("tHomeBox"); if (homeBox) homeBox.hidden = true;
    var el=$("tpStatusMsg"); if (!el) return;
    if (asHtml) el.innerHTML = msg; else el.textContent = msg;
    var links=$("tpApprovedLinks"); if (links) links.hidden = !(state.me && (state.me.teacher || state.me.admin));
  }
  async function doTeacherLogin() {
    setAuthMsg("", "");
    var email = (($("tpEmail")||{}).value||"").trim();
    var password = (($("tpPass")||{}).value||"");
    if (!email || !password) { setAuthMsg("Enter your email and password."); return; }
    try {
      var data = await api("/api/login", { method:"POST", body:{ email: email, password: password } });
      var user = data && data.user;
      if (!user) { setAuthMsg("Login failed."); return; }
      state.me = user;
      await afterLogin(user);
    } catch (e) { setAuthMsg((e && e.message) || "Login failed."); }
  }
  async function doApplyCode() {
    setAuthMsg("", "");
    var email = (($("taEmail")||{}).value||"").trim();
    if (!email) { setAuthMsg("Enter your email first."); return; }
    try {
      var data = await api("/api/teacher/signup/code", { method:"POST", body:{ email: email } });
      setAuthMsg("", (data && data.message) || "If that email can be used, a confirmation code has been sent.");
    } catch (e) { setAuthMsg((e && e.message) || "Could not send code."); }
  }
  async function doApply() {
    setAuthMsg("", "");
    var name = (($("taName")||{}).value||"").trim();
    var email = (($("taEmail")||{}).value||"").trim();
    var school = (($("taSchool")||{}).value||"").trim();
    var subjectsRaw = (($("taSubjects")||{}).value||"");
    var password = (($("taPass")||{}).value||"");
    var code = (($("taCode")||{}).value||"").trim();
    var subjects = subjectsRaw.split(",").map(function(s){ return s.trim(); }).filter(Boolean);
    if (!name || !email || !password || !code) { setAuthMsg("Fill in name, email, password and the confirmation code."); return; }
    try {
      var data = await api("/api/teacher/signup/verify", { method:"POST", body:{ name:name, email:email, school:school, subjects:subjects, password:password, code:code } });
      setAuthMsg("", (data && data.message) || "Application submitted. Wait for admin approval.");
      showStatus("Your application is awaiting approval.");
    } catch (e) { setAuthMsg((e && e.message) || "Could not submit application."); }
  }
  async function doLogout() {
    try { await api("/api/logout", { method:"POST", body:{} }); } catch(e) {}
    state.me = null;
    var loginTab = document.querySelector('#tTabs button[data-tab="login"]');
    var applyTab = document.querySelector('#tTabs button[data-tab="apply"]');
    var reviewTab = document.querySelector('#tTabs button[data-tab="review"]');
    var homeTab = document.querySelector('#tTabs button[data-tab="home"]');
    if (loginTab) loginTab.hidden = false;
    if (applyTab) applyTab.hidden = false;
    if (reviewTab) reviewTab.hidden = true;
    if (homeTab) homeTab.hidden = true;
    showPortalTab("login");
    setAuthMsg("", "Logged out.");
  }
  async function afterLogin(user) {
    state.me = user;
    var role = user.role || "";
    var status = user.status || "";
    var accountType = user.account_type || (user.teacher ? "teacher" : "student");
    var blocked = (status === "pending" || status === "rejected" || status === "suspended" || role === "pending" || role === "rejected" || role === "suspended");
    var approvedTeacher = !!(user.admin || user.teacher || role === "teacher" || role === "admin" || status === "approved");
    if (approvedTeacher && !blocked) {
      var reviewTab = document.querySelector('#tTabs button[data-tab="review"]');
      if (reviewTab) reviewTab.hidden = false;
      var homeTab = document.querySelector('#tTabs button[data-tab="home"]');
      if (homeTab) homeTab.hidden = false;
      var tLogin = document.querySelector('#tTabs button[data-tab="login"]');
      var tApply = document.querySelector('#tTabs button[data-tab="apply"]');
      if (tLogin) tLogin.hidden = true;
      if (tApply) tApply.hidden = true;
      showStatus("", false);
      var el=$("tpStatusMsg");
      if (el) el.innerHTML = '<strong>Teacher portal</strong><br>Welcome, ' + esc(user.name||'teacher') + '. Choose where to go.';
      var links=$("tpApprovedLinks");
      if (links) {
        links.hidden = false;
        links.innerHTML = '<a class="btn sm" href="#" id="tpGoReview">Lesson review</a><a class="btn ghost sm" href="/past-papers.html">Past papers</a><a class="btn ghost sm" href="#" id="tpMySubjects">My subjects</a><a class="btn ghost sm" href="/">Main site</a>' + (user.admin ? '<button class="btn ghost sm" type="button" id="tpGoAdmin">Teacher applications</button>' : '');
        var gr=$("tpGoReview"); if(gr) gr.onclick=function(e){ e.preventDefault(); showPortalTab("review"); loadDashboard().catch(function(err){ setErr(err.message); }); };
        var ms=$("tpMySubjects"); if(ms) ms.onclick=function(e){ e.preventDefault(); showPortalTab("review"); var sf=$("tSubject"); if(sf) sf.focus(); };
        var ga=$("tpGoAdmin"); if(ga) ga.onclick=function(e){ e.preventDefault(); var ap=$("adminPanel"); if(ap && ap.scrollIntoView) ap.scrollIntoView({ behavior:"smooth" }); };
      }
      setAuthMsg("", "");
      setErr("");
      if ($("adminPanel")) $("adminPanel").hidden = !user.admin;
      await loadAllSubjectsOnce();
      await loadDashboard();
      if (user.admin) await loadRoles();
      showPortalTab("home");
      return;
    }
    if (accountType === "teacher" && (status === "pending" || role === "pending")) { showStatus("Your application is awaiting approval."); return; }
    if (accountType === "teacher" && (status === "rejected" || role === "rejected")) { showStatus("Your teacher application was not approved." + (user.note ? " Reason: " + user.note : "")); return; }
    if (accountType === "teacher" && (status === "suspended" || role === "suspended")) { showStatus("Your teacher account has been suspended. Please contact the admin."); return; }
    if (accountType !== "teacher" && !user.teacher) {
      showStatus("This is a student account. <a href=\"/#login\">Go to student login</a>.", true);
      return;
    }
    showStatus("Your teacher account is not approved yet.");
  }
  function bindPortal() {
    var loginTab = document.querySelector('#tTabs button[data-tab="login"]');
    var reviewTab = document.querySelector('#tTabs button[data-tab="review"]');
    var applyTab = document.querySelector('#tTabs button[data-tab="apply"]');
    var homeTab = document.querySelector('#tTabs button[data-tab="home"]');
    function goLoginOrReview(){ showPortalTab(state.me && (state.me.teacher || state.me.admin) ? 'review' : 'login'); }
    if (loginTab) loginTab.onclick = goLoginOrReview;
    if (reviewTab) reviewTab.onclick = goLoginOrReview;
    if (applyTab) applyTab.onclick = function(){ showPortalTab('apply'); };
    if (homeTab) homeTab.onclick = function(){ showPortalTab('home'); loadDashboard().catch(function(err){ setErr(err.message); }); };
    var lb=$("tpLoginBtn"); if(lb) lb.onclick = function(){ doTeacherLogin(); };
    var cb=$("taCodeBtn"); if(cb) cb.onclick = function(){ doApplyCode(); };
    var ab=$("taApplyBtn"); if(ab) ab.onclick = function(){ doApply(); };
    var lo=$("tpLogoutBtn"); if(lo) lo.onclick = function(){ doLogout(); };
  }

  async function boot() {
    bindPortal();
    try {
      const me = await api("/api/me");
      state.me = me && me.user;
    } catch (e) { state.me = null; }
    if (!state.me) { showPortalTab("login"); return; }
    await afterLogin(state.me);
  }

  $("tRefresh").onclick = function(){ loadDashboard().catch(e=>setErr(e.message)); };
  $("tSubject").onchange = function(){ loadDashboard().catch(e=>setErr(e.message)); };
  $("tForm").onchange = function(){ loadDashboard().catch(e=>setErr(e.message)); };
  $("tStatus").onchange = function(){ loadDashboard().catch(e=>setErr(e.message)); };
  $("tSearch").oninput = function(){ clearTimeout(window.__tSrch); window.__tSrch = setTimeout(function(){ loadDashboard().catch(e=>setErr(e.message)); }, 250); };
  $("btnSaveDraft").onclick = function(){ saveDraft(); };
  $("btnApprove").onclick = function(){ approve(); };
  $("btnReject").onclick = function(){ reject(); };
  $("btnRevert").onclick = function(){ revert(); };
  $("tApproveAll").onclick = function(){ approveAll(); };
  if ($("roleList")) $("roleList").addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-role-action]");
    if (btn) decideRole(btn);
  });
  ["fIntro","fPoints","fExQ","fExSteps","fExA","fMistakes","fPractice","fKw"].forEach(function(id){ $(id).addEventListener("input", renderPreview); });

  boot();
})();
