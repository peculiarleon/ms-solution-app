(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var D = (window.MS_DATA && window.MS_DATA.subjects) || [];
  var root = document.documentElement;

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
    var s = "";
    for (var i = 0; i < D.length; i++) if (D[i].id === p.subjectId) { s = D[i].name; break; }
    return esc(s || p.subjectId) + " · Form " + esc(p.form) + " · " + esc(p.year) + (p.paperNumber ? " · Paper " + esc(p.paperNumber) : "") + " · " + esc(p.questionCount) + " question" + (p.questionCount === 1 ? "" : "s");
  }
  function fillFilters() {
    var subj = $("ppSubject"), year = $("ppYear");
    D.forEach(function (s) {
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
  fillFilters();
  var initial = new URLSearchParams(window.location.search).get("paper");
  if (initial) openPaper(initial); else loadList();
})();
