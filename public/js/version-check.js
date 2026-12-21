(function(){
  var CHECK_MS = 10 * 60 * 1000;
  var meta = document.querySelector('meta[name="build"]');
  var banner = document.getElementById("versionBanner");
  var refresh = document.getElementById("versionRefresh");
  var known = meta ? String(meta.getAttribute("content") || "") : "";
  var checking = false;
  var store = (function(){
    try {
      var k = "__fs_test__";
      window.localStorage.setItem(k, "1");
      window.localStorage.removeItem(k);
      return window.localStorage;
    } catch (e) {
      return { getItem: function(){ return null; }, setItem: function(){}, removeItem: function(){} };
    }
  })();

  function hidden(){ return document.hidden || document.visibilityState === "hidden"; }
  function quizInProgress(){
    var form = document.getElementById("quizAttemptForm");
    var start = document.getElementById("quizStart");
    var preparing = start && start.disabled && /Preparing/.test(String(start.textContent || ""));
    return Boolean(form && !form.hidden) || Boolean(preparing);
  }
  function hasUnsavedText(){
    var fields = document.querySelectorAll('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]):not([type="button"]):not([type="submit"]), textarea');
    for(var i = 0; i < fields.length; i++){
      var field = fields[i];
      if(field.disabled || field.readOnly) continue;
      if(String(field.value || "").trim()) return true;
    }
    return false;
  }
  function canReload(){ return !quizInProgress() && !hasUnsavedText(); }
  function syncRefresh(){ if(refresh) refresh.disabled = !canReload(); }
  function showBanner(){ if(banner) banner.hidden = false; syncRefresh(); }
  function check(){
    if(checking || hidden() || !meta) return Promise.resolve();
    checking = true;
    return fetch("/api/version", {cache:"no-store", headers:{Accept:"application/json"}})
      .then(function(response){ if(!response.ok) throw new Error("version check failed"); return response.json(); })
      .then(function(data){
        var next = String((data && data.version) || "dev");
        if(!known){ known = next; meta.setAttribute("content", next); return; }
        if(next !== known) showBanner();
      })
      .catch(function(){})
      .then(function(){ checking = false; }, function(){ checking = false; });
  }
  function onVisible(){ if(!hidden()) check(); }

  if(refresh) refresh.addEventListener("click", function(){ if(canReload()) window.location.reload(); });
  document.addEventListener("input", syncRefresh);
  document.addEventListener("change", syncRefresh);
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("focus", onVisible);
  window.setInterval(onVisible, CHECK_MS);
  syncRefresh();
  check();
})();
