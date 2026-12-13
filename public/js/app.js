/* Favour Solutions v3: syllabus search, detailed lessons, AI fallback */
(function(){
"use strict";
var $=function(i){return document.getElementById(i)},D=window.MS_DATA.subjects,L=window.MS_LESSONS||{},root=document.documentElement;
var rm=matchMedia("(prefers-reduced-motion:reduce)").matches;
var all=[];D.forEach(function(s){s.topics.forEach(function(t){all.push({s:s,t:t,k:s.id+":"+t.c})})});
function esc(x){return String(x).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
function show(id,on){$(id).hidden=!on}
function go(id){var e=$(id);e.scrollIntoView({behavior:rm?"auto":"smooth",block:"start"})}

/* menus + selects */
var ssub=$("ssub");
D.forEach(function(s){ssub.add(new Option(s.name,s.id));
 var b=document.createElement("button");b.type="button";b.dataset.sub=s.id;b.innerHTML=esc(s.name)+"<small>"+s.topics.length+"</small>";$("subjMenu").appendChild(b)});
[1,2,3,4].forEach(function(n){var b=document.createElement("button");b.type="button";b.dataset.form=n;b.textContent="Form "+n;$("formMenu").appendChild(b)});
D.forEach(function(s){var b=document.createElement("button");b.className="card";b.dataset.sub=s.id;b.innerHTML="<strong>"+esc(s.name)+"</strong><span>"+s.topics.length+" topics</span>";$("sg").appendChild(b)});
function closeDD(){[].forEach.call(document.querySelectorAll(".dd.open"),function(d){d.classList.remove("open");d.querySelector(".ddb").setAttribute("aria-expanded","false")})}
[].forEach.call(document.querySelectorAll(".ddb"),function(b){b.onclick=function(e){e.stopPropagation();var d=b.parentNode,o=!d.classList.contains("open");closeDD();if(o){d.classList.add("open");b.setAttribute("aria-expanded","true")}}});
document.addEventListener("click",function(e){if(!e.target.closest(".dd"))closeDD()});
document.addEventListener("keydown",function(e){if(e.key==="Escape"){closeDD();$("links").classList.remove("open");$("menu").setAttribute("aria-expanded","false")}});
$("menu").onclick=function(){var o=$("links").classList.toggle("open");this.setAttribute("aria-expanded",o)};

/* search */
function run(){
 var sub=ssub.value,f=$("sform2").value,q=$("sq").value.trim().toLowerCase(),w=q.split(/\s+/).filter(Boolean);
 var r=all.filter(function(x){return(!sub||x.s.id===sub)&&(!f||String(x.t.f)===f)}).map(function(x){
  var hay=(x.t.t+" "+x.s.name+" "+(x.t.k||"")+" "+((L[x.k]||{}).kw||"")).toLowerCase(),sc=0;
  w.forEach(function(k){if(x.t.t.toLowerCase().indexOf(k)>-1)sc+=3;else if(hay.indexOf(k)>-1)sc+=1});
  return{x:x,sc:w.length?sc:1}}).filter(function(o){return o.sc>0}).sort(function(a,b){return b.sc-a.sc||(L[b.x.k]?1:0)-(L[a.x.k]?1:0)||a.x.t.f-b.x.t.f});
 var g=$("rgrid");g.innerHTML="";
 $("rh").textContent=q?"Results for “"+$("sq").value.trim()+"”":(sub?ssub.options[ssub.selectedIndex].text:"All topics")+(f?" · Form "+f:"");
 $("rp").textContent=r.length+(r.length===1?" topic":" topics")+" from the syllabus";
 var lastG=null,multiF=r.some(function(o){return o.x.t.f!==r[0].x.t.f});
 r.forEach(function(o){var x=o.x;if(!q){var gk=(multiF?"Form "+x.t.f:"")+(x.t.g?(multiF?" · ":"")+x.t.g:"");if(gk&&gk!==lastG){lastG=gk;var hh=document.createElement("h3");hh.className="grp";hh.textContent=gk;g.appendChild(hh)}}var b=document.createElement("button");b.className="card";b.dataset.k=x.k;
  b.innerHTML='<span class="meta">'+esc(x.s.name)+" · Form "+x.t.f+(x.t.g?" · "+esc(x.t.g):"")+"</span><h3>"+esc(x.t.t)+'</h3><span class="badge'+(L[x.k]?"":" ai")+'">'+(L[x.k]?(L[x.k].draft?"Draft lesson":"Full lesson"):"Explained by Favour Solutions")+"</span>";g.appendChild(b)});
 $("askbox").innerHTML=q?'<p class="meta" style="margin-top:1.5rem">'+(r.length?"Not what you were looking for?":"No syllabus topic matched.")+' <button class="back" id="askq">Ask Favour Solutions about “'+esc($("sq").value.trim())+'”</button></p>':"";
 if($("askq"))$("askq").onclick=function(){openAsk($("sq").value.trim(),null)};
 show("lesson",false);show("results",true);go("results")}
$("sform").onsubmit=function(e){e.preventDefault();run()};
[].forEach.call(document.querySelectorAll(".chip"),function(c){c.onclick=function(){$("sq").value=c.dataset.s;run()}});
document.addEventListener("click",function(e){
 var b=e.target.closest("[data-sub],[data-form]");
 if(b&&(b.closest("#subjMenu")||b.closest("#formMenu")||b.closest("#sg"))){if(b.dataset.sub){ssub.value=b.dataset.sub;if(!b.closest("#sg"))$("sform2").value=""}else $("sform2").value=b.dataset.form;if(b.closest("#subjMenu")||b.closest("#formMenu"))$("sq").value="";closeDD();$("links").classList.remove("open");run();return}
 var c=e.target.closest("#rgrid .card");if(c)openLesson(c.dataset.k)});

/* lessons */
function list(a,t){return"<"+t+">"+a.map(function(i){return"<li>"+esc(i)+"</li>"}).join("")+"</"+t+">"}
function openLesson(k,noAuto){
 var x=all.filter(function(o){return o.k===k})[0],ls=L[k];cur={key:k,title:x.t.t,meta:x.s.name+" · Form "+x.t.f,answer:""};var h='<button class="back" id="bk">← Back to results</button><span class="pill">'+esc(x.s.name)+" · Form "+x.t.f+(x.t.g?" · "+esc(x.t.g):"")+" · Topic "+esc(x.t.c)+"</span><h2>"+esc(x.t.t)+"</h2>"+SAVEBAR+(ls&&ls.draft?'<p class="meta">Draft lesson, awaiting teacher review.</p>':"");
 if(ls){h+="<p>"+esc(ls.intro)+"</p><h3>Key ideas</h3>"+list(ls.points,"ul")+'<h3>Worked example</h3><div class="ex"><p><strong>'+esc(ls.ex.q)+"</strong></p>"+list(ls.ex.steps,"ol")+'<p class="ans">Answer: '+esc(ls.ex.a)+"</p></div><h3>Common mistakes</h3>"+list(ls.mistakes,"ul")+"<h3>Try it yourself</h3>"+ls.practice.map(function(p){return"<details><summary>"+esc(p.q)+"</summary><p>"+esc(p.a)+"</p></details>"}).join("")}
 h+='<div class="aibox" id="aibox">'+(ls?"<h3>Still unclear?</h3>":"")+'<button class="btn" id="askt">'+(ls?"Explain it differently":"Explain this topic in detail")+'</button><div class="out" id="aiout" aria-live="polite"></div></div>';
 $("lbody").innerHTML=h;math($("lbody"));show("results",false);show("lesson",true);$("lbody").focus({preventScroll:true});go("lesson");
 $("bk").onclick=backTo;
 $("askt").onclick=function(){ask("Explain the topic “"+x.t.t+"” ("+x.s.name+", Form "+x.t.f+", ECZ O-Level syllabus) in detail"+(ls?" in a different way from a standard textbook, using a new example":""),$("aiout"),x,!!ls)};
 if(!ls&&!noAuto)$("askt").click()}

var cur=null,SAVEBAR='<div class="savebar"><button class="btn ghost sm" id="savebtn" type="button">☆ Save for later</button><span class="meta">Saved work is kept for 7 days.</span></div>';
function backTo(){show("lesson",false);if($("rgrid").children.length){show("results",true);go("results")}else go("top")}
/* AI helper (needs server.js) */
function md(t){var o=[],ul=false,ol=false,M=[];
 t=t.replace(/\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?=\S)[^$\n]+?(?<=\S)\$/g,function(m){M.push(m);return"\u0001"+(M.length-1)+"\u0001"});
 function c(){if(ul){o.push("</ul>");ul=false}if(ol){o.push("</ol>");ol=false}}
 function inl(s){return esc(s).replace(/\*\*(.+?)\*\*/g,"<strong>$1</strong>")}
 t.split("\n").forEach(function(l){var m;if(!l.trim()){c();return}
  if(/^\s*[-*_]{3,}\s*$/.test(l)){c();o.push("<hr>")}
  else if(m=l.match(/^#{1,4}\s+(.*)/)){c();o.push("<h4>"+inl(m[1])+"</h4>")}
  else if(m=l.match(/^\s*[-*]\s+(.*)/)){if(!ul){c();o.push("<ul>");ul=true}o.push("<li>"+inl(m[1])+"</li>")}
  else if(m=l.match(/^\s*\d+[.)]\s+(.*)/)){if(!ol){c();o.push("<ol>");ol=true}o.push("<li>"+inl(m[1])+"</li>")}
  else{c();o.push("<p>"+inl(l)+"</p>")}});c();
 return o.join("").replace(/\u0001(\d+)\u0001/g,function(_,i){return esc(M[+i])})}
function math(el){if(window.renderMathInElement)try{renderMathInElement(el,{delimiters:[{left:"$$",right:"$$",display:true},{left:"\\[",right:"\\]",display:true},{left:"\\(",right:"\\)",display:false},{left:"$",right:"$",display:false}],throwOnError:false})}catch(e){}}
function ask(q,out,x,fresh){out.innerHTML='<p class="load">Favour Solutions is writing your explanation…</p>';
 fetch("/api/ask",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({question:q,subject:x?x.s.name:"",form:x?x.t.f:"",fresh:!!fresh})})
 .then(function(r){return r.text().then(function(t){var j;try{j=JSON.parse(t)}catch(e){throw new Error(t&&t.slice(0,160).replace(/\s+/g," ").trim()||("Server error ("+r.status+")"))}if(!r.ok)throw new Error(j.error||("Server error ("+r.status+")"));return j})})
 .then(function(j){out.innerHTML=md(j.answer);math(out);if(cur)cur.answer=j.answer})
 .catch(function(e){out.innerHTML='<div class="fail"><p><strong>We are sorry, Favour Solutions could not prepare this explanation just now.</strong></p><p>Please refresh the page and try again in a moment. Thank you for your patience. 🙂</p><p><button class="btn" id="retry" type="button">Try again</button></p><details class="tech"><summary>Technical details</summary><p>'+esc(e.message)+'</p></details></div>';$("retry").onclick=function(){ask(q,out,x,fresh)}})}
function openAsk(q){cur={key:"ask:"+q.slice(0,150),title:q.slice(0,120),meta:"Your question",answer:""};$("lbody").innerHTML='<button class="back" id="bk">← Back to results</button><h2>'+esc(q)+'</h2>'+SAVEBAR+'<div class="aibox" style="border:0;padding:0"><div class="out" id="aiout" aria-live="polite"></div></div>';
 show("results",false);show("lesson",true);go("lesson");$("bk").onclick=backTo;
 ask(q+" (ECZ O-Level syllabus, Forms 1-4)",$("aiout"),null)}

/* theme, progress, back to top */
function dark(){return root.dataset.theme?root.dataset.theme==="dark":matchMedia("(prefers-color-scheme:dark)").matches}
function paint(){var d=dark(),b=$("theme"),m=document.querySelector('meta[name="theme-color"]');b.setAttribute("aria-pressed",d);b.setAttribute("aria-label",d?"Switch to light mode":"Switch to dark mode");b.title=b.getAttribute("aria-label");if(m)m.content=d?"#1a1c20":"#e6e8eb"}
$("theme").onclick=function(){root.classList.add("theming");root.dataset.theme=dark()?"light":"dark";try{localStorage.setItem("ms_theme",root.dataset.theme)}catch(e){}paint();setTimeout(function(){root.classList.remove("theming")},450)};paint();
var hdr=document.querySelector("header");
function onS(){var y=scrollY,m=root.scrollHeight-innerHeight;$("prog").style.transform="scaleX("+(m>0?y/m:0)+")";hdr.classList.toggle("scrolled",y>8);$("totop").classList.toggle("show",y>600)}
addEventListener("scroll",onS,{passive:true});onS();$("totop").onclick=function(){scrollTo({top:0,behavior:rm?"auto":"smooth"})};

/* ---- accounts, saved work, moving words ---- */
var me=null,mode="in",resetTok="",pendingSave=false,savedItems=[],adlg=$("adlg"),sdlg=$("sdlg");
function api(m,u,b){return fetch(u,{method:m,headers:b?{"Content-Type":"application/json"}:{},body:b?JSON.stringify(b):undefined,credentials:"same-origin"}).catch(function(){throw new Error("Cannot reach the Favour Solutions server. Please make sure it is running.")}).then(function(r){return r.text().then(function(t){var j={};try{j=JSON.parse(t)}catch(e){}if(!r.ok){var e=new Error(j.error||t&&t.slice(0,160).replace(/\s+/g," ").trim()||("Server error ("+r.status+")"));e.status=r.status;throw e}return j})})}
function toast(t){var e=$("toast");e.textContent=t;e.classList.add("show");clearTimeout(toast.t);toast.t=setTimeout(function(){e.classList.remove("show")},2800)}
function bindDD(b){b.onclick=function(e){e.stopPropagation();var d=b.parentNode,o=!d.classList.contains("open");closeDD();if(o){d.classList.add("open");b.setAttribute("aria-expanded","true")}}}
var CH='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
function renderAuth(){var a=$("authArea");
 if(me){a.innerHTML='<div class="dd"><button class="ddb" type="button" aria-haspopup="true" aria-expanded="false">Hi, '+esc(me.name.split(" ")[0])+" · "+(me.points||0)+" pts "+CH+'</button><div class="ddm right"><button type="button" id="myCommunity">Community</button><button type="button" id="mySaved">My saved work</button><button type="button" id="logout">Log out</button></div></div>';
  bindDD(a.querySelector(".ddb"));$("myCommunity").onclick=function(){closeDD();go("community");if(me)loadCommunity()};$("mySaved").onclick=function(){closeDD();openSaved()};$("logout").onclick=function(){closeDD();api("POST","/api/logout",{}).catch(function(){}).then(function(){me=null;renderAuth();renderCommunity();toast("You have been logged out.")})}}
 else{a.innerHTML='<button class="btn ghost sm" id="liBtn" type="button">Log in</button><button class="btn sm" id="suBtn" type="button">Sign up</button>';$("liBtn").onclick=function(){openAuth("in")};$("suBtn").onclick=function(){openAuth("up")}}}
function openAuth(m,note){mode=m;var C={in:["Log in","Log in"],up:["Create your account","Sign up"],forgot:["Forgot your password?","Send reset link"],reset:["Choose a new password","Save new password"]}[m];
 $("atitle").textContent=C[0];$("aGo").textContent=C[1];$("anote").textContent=note||(m==="forgot"?"Enter the email address you registered with. We will email you a link to choose a new password.":m==="up"?"Create an account to save your work for later reading.":"");$("aErr").textContent="";
 $("lName").hidden=m!=="up";$("lEmail").hidden=m==="reset";$("lPass").hidden=m==="forgot";$("lPass2").hidden=m!=="reset";
 $("lPass").firstChild.nodeValue=m==="reset"?"New password":"Password";$("aPass").value="";$("aPass2").value="";$("aPass").setAttribute("autocomplete",m==="in"?"current-password":"new-password");
 $("aForgot").hidden=m!=="in";$("aSwitch").hidden=m==="reset";$("aSwitch").textContent=m==="in"?"Create an account":m==="up"?"I already have an account":"Back to log in";
 if(!adlg.open)adlg.showModal();setTimeout(function(){var f=m==="up"?$("aName"):m==="reset"?$("aPass"):$("aEmail");f.focus()},50)}
$("aSwitch").onclick=function(){openAuth(mode==="in"?"up":"in")};$("aForgot").onclick=function(){openAuth("forgot")};$("aclose").onclick=function(){adlg.close()};$("sclose").onclick=function(){sdlg.close()};
[adlg,sdlg].forEach(function(d){d.addEventListener("click",function(e){if(e.target===d)d.close()})});
$("aform").onsubmit=function(e){e.preventDefault();var n=$("aName").value,em=$("aEmail").value.trim(),pw=$("aPass").value,go=$("aGo");function bad(t){$("aErr").textContent=t}
 if(mode==="up"&&!n.trim())return bad("Please enter your name.");
 if(mode!=="reset"&&!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em))return bad("Please enter a valid email address.");
 if(mode!=="forgot"&&!pw)return bad("Please enter your password.");
 if((mode==="up"||mode==="reset")&&pw.length<8)return bad("Your password must have at least 8 characters.");
 if(mode==="reset"&&pw!==$("aPass2").value)return bad("The two passwords do not match.");
 go.disabled=true;$("aErr").textContent="";
 var p=mode==="in"?api("POST","/api/login",{email:em,password:pw}):mode==="up"?api("POST","/api/register",{name:n,email:em,password:pw}):mode==="forgot"?api("POST","/api/forgot",{email:em}):api("POST","/api/reset",{token:resetTok,password:pw});
 p.then(function(j){go.disabled=false;
  if(mode==="forgot")return openAuth("in","If that email is registered, we have sent a password reset link to it. Please check your inbox and your spam folder.");
  if(mode==="reset"){resetTok="";history.replaceState(null,"",location.pathname);return openAuth("in","Your password has been changed. Please log in with your new password.")}
  me=j.user;adlg.close();renderAuth();renderCommunity();toast("Welcome, "+me.name.split(" ")[0]+".");if(pendingSave){pendingSave=false;saveCur()}if($("commBody"))loadCommunity()}).catch(function(x){go.disabled=false;bad(x.message)})};
function saveCur(){if(!cur)return;if(!me){pendingSave=true;return openAuth("in","Please log in to save your work. Saved work is kept for 7 days.")}
 api("POST","/api/saved",cur).then(function(){toast("Saved. It will stay in My saved work for 7 days.");var b=$("savebtn");if(b)b.textContent="★ Saved"}).catch(function(x){if(x.status===401){me=null;renderAuth();pendingSave=true;openAuth("in","Your session has ended. Please log in again.")}else toast(x.message)})}
document.addEventListener("click",function(e){if(e.target.closest("#savebtn"))saveCur()});
function openSaved(){if(!me)return openAuth("in","Please log in to see your saved work.");
 api("GET","/api/saved").then(function(j){savedItems=j.items;listSaved();if(!sdlg.open)sdlg.showModal()}).catch(function(x){if(x.status===401){me=null;renderAuth();openAuth("in","Please log in to see your saved work.")}else toast(x.message)})}
function listSaved(){$("slist").innerHTML=savedItems.length?'<ul class="slist">'+savedItems.map(function(i){var d=Math.max(1,Math.ceil((i.expires-Date.now())/864e5));return'<li><div><strong>'+esc(i.title)+'</strong><span class="meta">'+esc(i.meta)+" · disappears in "+d+(d===1?" day":" days")+'</span></div><div class="row"><button class="btn sm" type="button" data-open="'+esc(i.id)+'">Open</button><button class="btn ghost sm" type="button" data-del="'+esc(i.id)+'">Remove</button></div></li>'}).join("")+"</ul>":'<p class="meta" style="margin-top:1rem">Nothing saved yet. Open any topic and press “Save for later”. Saved work is kept for 7 days and then removed automatically.</p>'}
$("slist").onclick=function(e){var o=e.target.closest("[data-open]"),d=e.target.closest("[data-del]");
 if(o){var it=savedItems.filter(function(i){return i.id===o.dataset.open})[0];sdlg.close();if(it)openSavedItem(it)}
 if(d)api("DELETE","/api/saved?id="+encodeURIComponent(d.dataset.del)).then(function(){savedItems=savedItems.filter(function(i){return i.id!==d.dataset.del});listSaved()}).catch(function(x){toast(x.message)})};
function openSavedItem(it){var x=all.filter(function(o){return o.k===it.key})[0];
 if(x){openLesson(it.key,true);if(it.answer){$("aiout").innerHTML=md(it.answer);math($("aiout"));cur.answer=it.answer}return}
 cur={key:it.key,title:it.title,meta:it.meta,answer:it.answer};
 $("lbody").innerHTML='<button class="back" id="bk">← Back</button><span class="pill">'+esc(it.meta)+"</span><h2>"+esc(it.title)+"</h2>"+SAVEBAR+'<div class="aibox" style="border:0;padding:0"><div class="out" id="aiout">'+md(it.answer||"")+"</div></div>";
 math($("lbody"));show("results",false);show("lesson",true);$("bk").onclick=backTo;go("lesson")}
/* ---- community: questions, shared notes, points, leaderboard ---- */
var commTab="questions",commPosts=[],commLoaded=false,lbData=null,rewardData=null;
function subjOpts(){var o='<option value="">Choose a subject</option>';D.forEach(function(s){o+='<option value="'+esc(s.name)+'">'+esc(s.name)+"</option>"});return o}
function ago(t){var m=Math.round((Date.now()-t)/6e4);if(m<1)return"just now";if(m<60)return m+" min ago";var h=Math.round(m/60);if(h<24)return h+(h===1?" hour ago":" hours ago");var d=Math.round(h/24);return d+(d===1?" day ago":" days ago")}
function nlb(s){return esc(s).replace(/\n/g,"<br>")}
function cformQuestion(){return'<form class="card cform" id="qForm"><h3>Ask a question</h3><div class="crow"><label class="fld">Subject<select id="qSub">'+subjOpts()+'</select></label><label class="fld">Title<input id="qTitle" maxlength="160" placeholder="e.g. How do I solve simultaneous equations?"></label></div><label class="fld">Your question<textarea id="qBody" rows="3" maxlength="6000" placeholder="Explain what you have tried and where you are stuck."></textarea></label><p class="err" id="qErr"></p><button class="btn" type="submit">Post question · +1 point</button></form>'}
function cformNote(){return'<form class="card cform" id="nForm"><h3>Share a research note</h3><div class="crow"><label class="fld">Subject<select id="nSub">'+subjOpts()+'</select></label><label class="fld">Title<input id="nTitle" maxlength="160" placeholder="e.g. Photosynthesis summary"></label></div><label class="fld">Your notes<textarea id="nBody" rows="4" maxlength="6000" placeholder="Write the notes you want to share with your classmates."></textarea></label><label class="fld">Email classmates (optional)<input id="nRecip" placeholder="Their registered email addresses, separated by commas"></label><label class="chk2"><input type="checkbox" id="nAll"> Email every registered student</label><p class="meta2">Notes are emailed as a document from your account and also appear here. Only registered students can receive them.</p><p class="err" id="nErr"></p><button class="btn" type="submit">Share note · +3 points</button></form>'}
function postHTML(p){
 var mine=p.authorId===me.id;
 var h='<article class="card cpost"><div class="cphead"><span class="pill">'+esc(p.subject)+'</span><h3>'+esc(p.title)+'</h3><span class="meta2">'+esc(p.authorName)+" · "+ago(p.created)+(p.emailed?' · emailed to '+p.emailed+(p.emailed===1?" classmate":" classmates"):"")+'</span></div><div class="cpbody">'+nlb(p.body)+"</div>";
 if(p.type==="question"){
  h+='<div class="canswers"><h4>'+(p.answers.length?p.answers.length+(p.answers.length===1?" answer":" answers"):"No answers yet")+'</h4>';
  h+=p.answers.map(function(a){return'<div class="canswer'+(a.accepted?" ok":"")+'"><div class="cahead"><strong>'+esc(a.authorName)+'</strong><span class="meta2">'+ago(a.created)+(a.accepted?" · most helpful":"")+'</span></div><div>'+nlb(a.body)+"</div>"+(mine&&!p.acceptedAnswerId?'<button class="back" type="button" data-accept="'+esc(a.id)+'" data-post="'+esc(p.id)+'">Mark most helpful · +5 points</button>':"")+"</div>"}).join("");
  if(!mine)h+='<form class="aform" data-answer="'+esc(p.id)+'"><textarea rows="2" maxlength="4000" placeholder="Write a helpful answer…"></textarea><button class="btn sm" type="submit">Answer · +2 points</button></form>';
  h+="</div>";
 }
 return h+"</article>";
}
function postsHTML(type){var items=commPosts.filter(function(p){return p.type===type});if(!items.length)return'<div class="empty">'+(type==="question"?"No questions yet. Be the first to ask.":"No notes yet. Share what you have researched.")+"</div>";return'<div class="cposts">'+items.map(postHTML).join("")+"</div>"}
function rewardHTML(){
 if(!rewardData)return'<div class="card cboard"><h3>Teacher reward</h3><p class="load">Loading…</p></div>';
 var h='<div class="card cboard"><h3>Teacher reward · 50 kwacha</h3><p class="meta2">Record the prize for the highest-scoring student. This keeps a record; it does not send money automatically.</p>';
 if(rewardData.top&&rewardData.top.points>0)h+='<div class="creward"><div><strong>'+esc(rewardData.top.name)+'</strong><span class="meta2">'+rewardData.top.points+' points · currently leading</span></div><button class="btn" type="button" id="payReward">Mark 50 kwacha paid</button></div>';
 else h+='<p class="meta2">No student has points yet.</p>';
 if(rewardData.history&&rewardData.history.length)h+='<h4>Reward history</h4><ul class="rhist">'+rewardData.history.map(function(r){return"<li><strong>"+esc(r.studentName)+"</strong> · K"+r.amount+" · "+new Date(r.at).toLocaleDateString()+(r.note?" · "+esc(r.note):"")+"</li>"}).join("")+"</ul>";
 return h+"</div>";
}
function leaderboardHTML(){
 if(!lbData)return'<div class="card cboard"><p class="load">Loading leaderboard…</p></div>';
 var h='<div class="card cboard"><h3>Top students</h3><p class="meta2">The highest score receives 50 kwacha from the teacher.</p>';
 h+=lbData.items.length?'<ol class="lb">'+lbData.items.map(function(s,i){return'<li'+(s.id===me.id?" class=\"me\"":"")+'><span class="lbr">'+(i+1)+'</span><span class="lbn">'+esc(s.name)+(s.id===me.id?" (you)":"")+'</span><strong>'+s.points+" pts</strong></li>"}).join("")+"</ol>":'<p class="meta2">No points yet. Ask a question or answer a classmate to start.</p>';
 h+="</div>";
 if(me.teacher)h+=rewardHTML();
 return h;
}
function renderCommunity(){
 var box=$("commBody");if(!box)return;
 if(!me){box.innerHTML='<div class="card cgate"><h3>Join your classmates</h3><p>Log in or create a free account to ask questions, answer classmates, share research notes and earn points.</p><div class="crow"><button class="btn" type="button" id="cLogin">Log in</button><button class="btn ghost" type="button" id="cSignup">Sign up</button></div></div>';$("cLogin").onclick=function(){openAuth("in")};$("cSignup").onclick=function(){openAuth("up")};return}
 var tabs=[["questions","Questions"],["notes","Shared notes"],["leaderboard","Leaderboard"]];
 var h='<div class="ctabs">'+tabs.map(function(t){return'<button type="button" data-ctab="'+t[0]+'" aria-selected="'+(commTab===t[0])+'">'+t[1]+"</button>"}).join("")+'<span class="ctpoints">'+esc(me.name.split(" ")[0])+" · "+(me.points||0)+" pts"+(me.teacher?" · Teacher":"")+"</span></div>";
 if(commTab==="questions")h+=cformQuestion()+postsHTML("question");
 else if(commTab==="notes")h+=cformNote()+postsHTML("note");
 else h+=leaderboardHTML();
 box.innerHTML=h;bindCommunity();
}
function bindCommunity(){
 var box=$("commBody");if(!box)return;
 [].forEach.call(box.querySelectorAll("[data-ctab]"),function(b){b.onclick=function(){commTab=b.getAttribute("data-ctab");if(commTab==="leaderboard"){lbData=null;loadLeaderboard()}else{renderCommunity();loadCommunity();return}renderCommunity()}});
 var qf=$("qForm");if(qf)qf.onsubmit=function(e){e.preventDefault();sendCommunity({type:"question",subject:$("qSub").value,title:$("qTitle").value,body:$("qBody").value},$("qErr"),qf.querySelector('button[type="submit"]'))};
 var nf=$("nForm");if(nf)nf.onsubmit=function(e){e.preventDefault();sendCommunity({type:"note",subject:$("nSub").value,title:$("nTitle").value,body:$("nBody").value,emailRecipients:$("nRecip").value,emailAll:$("nAll").checked},$("nErr"),nf.querySelector('button[type="submit"]'))};
 [].forEach.call(box.querySelectorAll("[data-answer]"),function(f){f.onsubmit=function(e){e.preventDefault();var ta=f.querySelector("textarea"),v=ta.value.trim(),btn=f.querySelector('button[type="submit"]');if(!v)return;btn.disabled=true;api("POST","/api/community",{action:"answer",postId:f.getAttribute("data-answer"),body:v}).then(function(j){if(typeof j.points==="number")me.points=j.points;toast("Answer posted · +2 points");return loadCommunity()}).catch(function(x){btn.disabled=false;toast(x.message)})}});
 [].forEach.call(box.querySelectorAll("[data-accept]"),function(b){b.onclick=function(){b.disabled=true;api("POST","/api/community",{action:"accept",postId:b.getAttribute("data-post"),answerId:b.getAttribute("data-accept")}).then(function(){toast("Marked most helpful · +5 points");return loadCommunity()}).catch(function(x){b.disabled=false;toast(x.message)})}});
 var pr=$("payReward");if(pr)pr.onclick=function(){if(!confirm("Record that 50 kwacha was paid to "+rewardData.top.name+"?"))return;pr.disabled=true;api("POST","/api/community?view=reward",{note:"50 kwacha prize"}).then(function(){toast("50 kwacha reward recorded");return loadLeaderboard()}).catch(function(x){pr.disabled=false;toast(x.message)})};
}
function sendCommunity(p,errEl,btn){
 if(!p.subject)return errEl.textContent="Please choose a subject.";
 if(!p.title.trim())return errEl.textContent="Please add a title.";
 if(!p.body.trim())return errEl.textContent="Please write the details.";
 errEl.textContent="";if(btn)btn.disabled=true;
 api("POST","/api/community",p).then(function(j){
  if(btn)btn.disabled=false;
  var msg=p.type==="note"?(j.emailed?"Note shared and emailed to "+j.emailed+(j.emailed===1?" classmate":" classmates"):"Note shared"):"Question posted";
  if(j.emailError)msg="Note shared, but the email could not be sent";
  toast(msg);if(typeof j.points==="number"){me.points=j.points;renderAuth()}
  commTab=p.type==="note"?"notes":"questions";return loadCommunity();
 }).catch(function(x){if(btn)btn.disabled=false;errEl.textContent=x.message});
}
function loadCommunity(){
 if(!me)return renderCommunity();
 return api("GET","/api/community").then(function(j){
  commPosts=j.items||[];if(typeof j.points==="number")me.points=j.points;if(typeof j.teacher==="boolean")me.teacher=j.teacher;
  commLoaded=true;renderAuth();renderCommunity();
 }).catch(function(x){if(x.status===401){me=null;renderAuth();renderCommunity()}else{toast(x.message);renderCommunity()}});
}
function loadLeaderboard(){
 if(!me)return renderCommunity();
 api("GET","/api/community?view=leaderboard").then(function(j){lbData=j;if(me.teacher)return api("GET","/api/community?view=reward").then(function(r){rewardData=r}).catch(function(){rewardData=null})}).catch(function(x){if(x.status===401){me=null;renderAuth();renderCommunity()}else toast(x.message)}).then(function(){renderCommunity()});
}
api("GET","/api/me").then(function(j){me=j.user;renderAuth();renderCommunity();if(me)loadCommunity()}).catch(function(){renderAuth();renderCommunity()});
var navC=$("navCommunity");if(navC)navC.onclick=function(){$("links").classList.remove("open");$("menu").setAttribute("aria-expanded","false");if(me){if(!commLoaded)loadCommunity()}else renderCommunity()};

var rt=new URLSearchParams(location.search).get("reset");if(rt&&/^[a-f0-9]{20,}$/.test(rt)){resetTok=rt;openAuth("reset")}
/* moving words */
var ty=$("typed"),words=D.map(function(s){return s.name});
if(ty){if(rm){ty.textContent=words.join(", ")}else{var wi=0,ci=0,del=false;(function tick(){var w=words[wi],t=del?35:85;ci+=del?-1:1;ty.textContent=w.slice(0,ci);if(!del&&ci===w.length){del=true;t=1500}else if(del&&ci===0){del=false;wi=(wi+1)%words.length;t=300}setTimeout(tick,t)})()}}
var mt=$("mtrack");if(mt)mt.innerHTML+=mt.innerHTML;
if(!rm){var h1=document.querySelector("h1");h1.innerHTML=h1.textContent.split(" ").map(function(w,i){return'<span class="w" style="--i:'+i+'">'+w+"</span>"}).join(" ")}
$("showpw").onchange=function(){var t=this.checked?"text":"password";$("aPass").type=t;$("aPass2").type=t};
var _oa=openAuth;openAuth=function(m,n){_oa(m,n);$("showpw").checked=false;$("aPass").type="password";$("aPass2").type="password";$("lShow").hidden=m==="forgot"};
})();
