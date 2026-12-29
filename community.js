/* Student community: questions and answers, shared research notes (optionally
   emailed to classmates as a PDF document), activity points, the leaderboard,
   and the teacher-only prize record. */
const crypto=require("crypto"),auth=require("./auth.js"),mail=require("./mail.js"),quiz=require("./quiz.js"),pdf=require("./pdf.js"),SITE=require("./public/data/site.js");
const db=require("./db.js");
const { limitPair } = require("./rate-limit.js");
const { clientIp, originOf } = require("./lib_http.js");
const clean=s=>pdf.plain(s);

const NOTE_LIVE_MS = 7 * 24 * 60 * 60 * 1000;
const NOTE_NOTIFY_MAX = 300;
const NOTE_EMAIL_BATCH = 50;
const WEEKEND_DUEL_POINTS = 5;
const WEEKEND_WIN_BONUS = 5;
const WEEKEND_DRAW_BONUS = 2;
const WEEKEND_COMEBACK_POINTS = 50;
const WEEKEND_DUEL_TARGET = 3;
const WEEKEND_DUEL_QUESTIONS = 5;
const WEEKEND_ROOMS = [
  { id: "science", name: "Science Guild", subject: "Biology", blurb: "Discussing now: Biology, Chemistry and Physics." },
  { id: "math", name: "Math Squad", subject: "Mathematics", blurb: "Compare methods, worked examples and tricky problems." },
  { id: "trivia", name: "General Knowledge Trivia", subject: "Civic Education", blurb: "Low-data facts and quick revision prompts." }
];


const json=(res,s,o)=>{res.writeHead(s,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(JSON.stringify(o))};
async function body(req){const pre=req.body;if(pre&&typeof pre==="object")return pre;if(typeof pre==="string"&&pre.trim()){try{return JSON.parse(pre)}catch{throw Object.assign(new Error("Bad request"),{status:400})}}let b="";for await(const c of req){b+=c;if(b.length>400000)throw Object.assign(new Error("Request too large"),{status:413})}if(!b.trim())return {}; try{return JSON.parse(b)}catch{throw Object.assign(new Error("Bad request"),{status:400})}}
const rid=n=>crypto.randomBytes(n).toString("hex");
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const okEmail=e=>/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)&&e.length<=120;
const POINTS=SITE.points,PRIZE=SITE.prize.amount,CURRENCY=SITE.prize.currency,PRIZE_LABEL=SITE.prize.label,SITE_NAME=SITE.brand+" - "+SITE.tag;
const LEVELS=(SITE.levels||[]).slice().sort((a,b)=>b.min-a.min);
function levelFor(points){const n=Number(points)||0;return LEVELS.find(l=>n>=Number(l.min))||{id:"rising",name:"Rising",min:0};}
function isAdminUser(u){
 if(typeof auth.isAdmin==="function")return auth.isAdmin(u);
 const email=String((u&&u.email)||"").trim().toLowerCase();
 return email===String(process.env.ADMIN_EMAIL||process.env.TEACHER_EMAIL||"peculiarleonard@gmail.com").trim().toLowerCase();
}
function isNonStudent(u){
 if(typeof auth.isStudent==="function")return !auth.isStudent(u);
 return isAdminUser(u)||!!(auth.isTeacher&&auth.isTeacher(u));
}
const WEEK_MS=7*864e5;
const NOTE_EMAIL_MAX_RECIPIENTS=50;
const NOTE_EMAIL_MAX_PER_DAY=5;
const NOTE_EMAIL_DAY_MS=24*60*60*1000;
function canEmailNotes(me){ return !!(auth.isTeacher && auth.isTeacher(me)); }

function lusakaWeekKey(at=Date.now()){
  // Africa/Lusaka is UTC+2, no DST. Week starts Monday.
  const d=new Date(at + 2*60*60*1000);
  const idx=(d.getUTCDay()+6)%7; // Mon=0
  const mon=new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()-idx));
  return mon.toISOString().slice(0,10);
}

async function getPosts(){const d=await auth.read("community.json",{items:[]});return d&&Array.isArray(d.items)?d:{items:[]}}
const savePosts=d=>auth.store("community.json",d);
async function getRewards(){const d=await auth.read("rewards.json",{items:[]});return d&&Array.isArray(d.items)?d:{items:[]}}
const saveRewards=d=>auth.store("rewards.json",d);

function publicPost(x){
 return{id:x.id,type:x.type,subject:x.subject,title:x.title,body:x.body,form:Number(x.form)||0,authorId:x.authorId,authorName:x.authorName,created:x.created,emailed:x.emailed||0,acceptedAnswerId:x.acceptedAnswerId||null,
  answers:(x.answers||[]).map(a=>({id:a.id,authorId:a.authorId,authorName:a.authorName,body:a.body,created:a.created,accepted:!!a.accepted}))};
}

function isNoteExpired(post, now=Date.now()){
 return !!(post && post.type==="note" && (Number(post.created)||0) > 0 && (now - Number(post.created)) > NOTE_LIVE_MS);
}

function canSee(me,post){
 if(auth.isTeacher(me))return true;
 const mine=Number(me&&me.form)||0,theirs=Number(post&&post.form)||0;
 return !mine||!theirs||mine===theirs;
}

async function students(){
  return (await auth.getUsers()).filter(u=>!isNonStudent(u))
  .map(u=>{const points=u.points|0,l=levelFor(points);return{id:u.id,name:u.name,form:Number(u.form)||0,points,level:{id:l.id,name:l.name,min:l.min}};})
  .sort((a,b)=>b.points-a.points||a.name.localeCompare(b.name));
}

function validRecipientEmail(e){
 return okEmail(e);
}

async function resolveRecipients(me,b){
 const requestedAll=b&& (b.emailAll===true||b.emailAll==="true"||b.emailAll==="all");
 const requestedList=String((b&&b.emailRecipients)||"").trim();
 const entered=!!(requestedAll || requestedList);
 if(!canEmailNotes(me)){
  return {recipients:[], invalid:0, skippedUnregistered:0, emailAll:false, entered, blocked:true, requestedCount: requestedAll ? "all" : (requestedList?requestedList.split(/[\s,;]+/).filter(Boolean).length:0)};
 }
 const users=await auth.getUsers(),byEmail={};
 for(const u of users)if(u&&u.email)byEmail[String(u.email).toLowerCase()]=u;
 const mine=String(me&&me.email||"").toLowerCase();
 const emailAll=requestedAll;
 let wanted=[];
 let invalid=0;
 if(emailAll){
  wanted=users.filter(u=>!isNonStudent(u)).map(u=>u&&u.email).filter(Boolean);
 }else if(requestedList){
  const raw=requestedList.split(/[\s,;]+/).map(e=>e.trim().toLowerCase()).filter(Boolean);
  for(const em of raw){
   if(!validRecipientEmail(em)) { invalid++; continue; }
   wanted.push(em);
  }
 }
 const seen={},out=[],skippedUnregistered=0;
 for(const e of wanted){
  const em=String(e||"").toLowerCase();
  if(!em||seen[em]||em===mine)continue;
  if(!validRecipientEmail(em)){ invalid++; continue; }
  seen[em]=1;
  // "Email every registered student" sends only to registered accounts.
  // Manual recipients may be any valid email address.
  if(emailAll && !byEmail[em]) { skippedUnregistered++; continue; }
  out.push(em);
  if(out.length>=NOTE_EMAIL_MAX_RECIPIENTS)break;
 }
 return {recipients:out, invalid, skippedUnregistered, emailAll, entered, blocked:false, requestedCount:out.length+invalid+skippedUnregistered};
}

async function noteAudienceUsers(item){
 const users=await auth.getUsers();
 const form=Number(item&&item.form)||0;
 return users.filter(u=>{
  if(!u || !u.id) return false;
  if(isNonStudent(u)) return false; // notify learners only (students)
  const uf=Number(u.form)||0;
  if(form && uf && uf!==form) return false;
  if(!form || !uf) return true;
  return uf===form;
 });
}

async function noteNotifyRecipients(item, author){
 const users=await noteAudienceUsers(item);
 const authorId=String(author&&author.id||"");
 const out=[];
 for(const u of users){
  const id=String(u.id||"");
  if(!id || id===authorId) continue;
  out.push({id, email:String(u.email||"").toLowerCase()});
  if(out.length>=NOTE_NOTIFY_MAX) break;
 }
 return out;
}

async function createNoteNotifications(item, recipients){
 if(!db.configured || !recipients.length) return 0;
 const title="New shared note: "+String(item.title||"Note").slice(0,120);
 const body=String(item.authorName||"A classmate")+" shared "+String(item.subject||"a subject")+" notes"+(item.form?" for Form "+item.form:"")+".";
 const link="/#community";
 const meta={postId:item.id,type:"note",form:Number(item.form)||0,subject:String(item.subject||"").slice(0,80)};
 const expires=new Date((Number(item.created)||Date.now()) + NOTE_LIVE_MS);
 let n=0;
 for(const r of recipients){
  const uid=String(r&&r.id||""); if(!uid) continue;
  try{
   await db.query(
    `INSERT INTO notifications (id,user_id,type,title,body,link,meta,created_at,expires_at)
     VALUES ($1,$2,'note_shared',$3,$4,$5,$6::jsonb,now(),$7)`,
    [rid(10), uid, title.slice(0,180), body.slice(0,500), link, JSON.stringify(meta), expires]
   );
   n++;
  }catch(e){ console.error("Note notification insert failed:", e && e.message); }
 }
 return n;
}

async function sendNoteEmailsBatched(item, recipients, req){
 if(!recipients.length) return {sent:0, error:""};
 if(!mail.status().ok) return {sent:0, error:"Email is not set up on this server yet. Ask the administrator to set BREVO_API_KEY and MAIL_FROM."};
 let sent=0; let error="";
 for(let i=0;i<recipients.length;i+=NOTE_EMAIL_BATCH){
  const batch=recipients.slice(i,i+NOTE_EMAIL_BATCH);
  try{
   await sendNoteEmails(item, batch, {req});
   sent += batch.length;
  }catch(e){
   error=String(e&&e.message||e).slice(0,180);
   console.error("Note email batch failed:", error);
   break; // avoid spamming failures
  }
 }
 return {sent, error};
}


async function sendNoteEmails(item, recipients, opts){
 const plainBody=clean(item.body);
 const buffer=pdf.create({title:item.title,subject:item.subject,author:item.authorName,body:item.body,created:item.created});
 const filename=pdf.filename(item.title);
 const preview=plainBody.length>4000?plainBody.slice(0,4000)+"\n\n[Full note is attached as a PDF document.]":plainBody;
 const sharer=String(item.authorName||"A classmate");
 const site = originOf(opts && opts.req) || "";
 const noteLink = site ? (site + "/#community") : "";
 const text="Hello,\n\n"+sharer+" shared a research note with you on "+SITE_NAME+".\n\nShared by: "+sharer+"\nTitle: "+item.title+"\nSubject: "+item.subject+(item.form?"\nForm: "+item.form:"")+"\n\n"+preview+"\n\n---\nOpen the attached PDF ("+filename+") for the full note."+(noteLink?"\nView shared notes: "+noteLink:"")+"\nShared on "+SITE_NAME+" by "+sharer+".";
 const html = '<p>Hello,</p><p><b>'+esc(sharer)+'</b> shared a research note with you on '+esc(SITE_NAME)+'.</p><p style="color:#586070;margin:.2rem 0">Shared by: <b>'+esc(sharer)+'</b>'+(item.form?' · Form '+esc(item.form):'')+'</p><h2 style="margin:.2rem 0">'+esc(item.title)+'</h2><p style="color:#586070">'+esc(item.subject)+'</p><div style="white-space:pre-wrap;line-height:1.6">'+esc(preview)+'</div>'+(noteLink?'<p style="margin-top:1rem"><a href="'+esc(noteLink)+'" style="color:#2b59d9">Open shared notes</a></p>':'')+'<p style="margin-top:1rem;color:#586070">Open the attached PDF (<b>'+esc(filename)+'</b>) for the complete note. This note was shared by '+esc(sharer)+'.</p>';
 const sent=await mail.send({
  to:recipients,
  subject:"Research note shared by "+sharer+": "+item.title+" ("+item.subject+")",
  text,
  html,
  attachments:[{name:filename,content:buffer.toString("base64")}]
 });
 if(!sent) throw new Error("Email is not set up on this server yet.");
 return sent;
}

async function create(req,res,me,b){
 const type=b.type==="note"?"note":"question";
 if (isNonStudent(me) && !(type==="note" && canEmailNotes(me))) return json(res,403,{error:"Teacher and admin accounts cannot post in the student community."});
 const subject=String(b.subject||"").trim().slice(0,80);
 const title=String(b.title||"").trim().slice(0,160);
 const text=String(b.body||"").trim().slice(0,25000);
 if(!subject||!title||!text)return json(res,400,{error:"Please add a subject, a title and the explanation."});
 const lim = await limitPair(req, me.id, "community-post", 20, 36e5, 120, 36e5);
 if(lim.limited)return json(res,429,{error:"You are posting too fast. Please take a short break."});
 const data=await getPosts();
 let form=Number(me.form)||0;
 if(!form){const requested=Number(b.form);if(SITE.forms.includes(requested)){await auth.setForm(me.id,requested);me.form=requested;form=requested;}}
 const item={id:rid(8),type,subject,title,body:text,form,authorId:me.id,authorName:me.name,created:Date.now(),answers:[],acceptedAnswerId:null,emailed:0};
 let emailError="";
 let notified=0;
 if(type==="note"){
  // Notify learners in the same form (or all forms when unspecified) on-site.
  try{
   const targets = await noteNotifyRecipients(item, me);
   notified = await createNoteNotifications(item, targets);
   // Email learners automatically (best effort). Prefer explicit teacher-selected recipients when provided,
   // otherwise email the notified learner audience (registered emails only).
   const resolved=await resolveRecipients(me,b);
   let recipients = (resolved.recipients||[]).slice();
   if(!recipients.length && !resolved.entered){
    const seen={};
    recipients = targets.map(t=>String(t.email||"").toLowerCase()).filter(e=>{
     if(!e || seen[e] || !okEmail(e)) return false;
     seen[e]=1; return true;
    }).slice(0, NOTE_EMAIL_MAX_RECIPIENTS);
   }
   if(recipients.length){
    const since=Date.now()-NOTE_EMAIL_DAY_MS;
    const emailedToday=(data.items||[]).filter(x=>x&&x.type==="note"&&String(x.authorId||"")===String(me.id||"")&&Number(x.emailed||0)>0&&Number(x.created||0)>=since).length;
    if(emailedToday>=NOTE_EMAIL_MAX_PER_DAY){
     emailError="Email limit reached ("+NOTE_EMAIL_MAX_PER_DAY+" emailed notes per day). Your note was still shared on the site.";
    } else {
     const out = await sendNoteEmailsBatched(item, recipients, req);
     item.emailed = out.sent || 0;
     if(out.error) emailError = out.error;
     else if(resolved.invalid) emailError=resolved.invalid+" email address"+(resolved.invalid===1?" was":"es were")+" invalid and skipped.";
     if(item.emailed>0) console.info("[community] note email sent",{actorId:String(me&&me.id||""),noteId:item.id,recipientCount:item.emailed,notified});
    }
   } else if(resolved.blocked && resolved.entered){
    console.warn("[community] blocked note email request",{actorId:String(me&&me.id||""),actorRole:canEmailNotes(me)?"teacher":"student",requestedCount:resolved.requestedCount});
   } else if(resolved.entered && !resolved.blocked){
    if(resolved.invalid) emailError="No valid email address was found. Check the addresses and try again.";
    else if(resolved.emailAll) emailError="No registered student accounts were found to email.";
    else emailError="No valid email address was found. Check the addresses and try again.";
   } else if(!mail.status().ok){
    // No email configured; notifications still delivered on-site.
    emailError = "";
   }
  }catch(e){ console.error("Note notify/email failed:", e && e.message); emailError=emailError || "Note shared, but some notifications could not be sent."; }
 }
 data.items.unshift(item);if(data.items.length>400)data.items.length=400;
 await savePosts(data);
 const points=await auth.award(me.id,POINTS[type]);
 json(res,200,{item:publicPost(item),points,emailed:item.emailed,notified,emailError});
}

async function answer(req,res,me,b){
 if (isNonStudent(me)) return json(res,403,{error:"Teacher and admin accounts cannot post in the student community."});
 const postId=String(b.postId||""),text=String(b.body||"").trim().slice(0,12000);
 if(!postId||!text)return json(res,400,{error:"Please write your answer."});
 const lim = await limitPair(req, me.id, "community-answer", 30, 36e5, 150, 36e5);
 if(lim.limited)return json(res,429,{error:"You are answering too fast. Please slow down."});
 const data=await getPosts(),post=data.items.find(p=>p.id===postId);
 if(!post||post.type!=="question"||!canSee(me,post))return json(res,404,{error:"Question not found."});
 if(post.authorId===me.id)return json(res,400,{error:"You cannot answer your own question."});
 post.answers=post.answers||[];
 if(post.answers.length>=50)return json(res,400,{error:"This question already has many answers."});
 const ans={id:rid(8),authorId:me.id,authorName:me.name,body:text,created:Date.now(),accepted:false};
 post.answers.push(ans);await savePosts(data);
 const points=await auth.award(me.id,POINTS.answer);
 json(res,200,{answer:ans,points});
}

async function accept(req,res,me,b){
 if (isNonStudent(me)) return json(res,403,{error:"Teacher and admin accounts cannot manage student answers."});
 const postId=String(b.postId||""),answerId=String(b.answerId||"");
 const data=await getPosts(),post=data.items.find(p=>p.id===postId);
 if(!post)return json(res,404,{error:"Question not found."});
 if(post.authorId!==me.id)return json(res,403,{error:"Only the student who asked can mark an answer as helpful."});
 const ans=(post.answers||[]).find(a=>a.id===answerId);
 if(!ans)return json(res,404,{error:"Answer not found."});
 if(post.acceptedAnswerId)return json(res,409,{error:"An answer has already been accepted."});
 post.acceptedAnswerId=answerId;ans.accepted=true;await savePosts(data);
 const points=await auth.award(ans.authorId,POINTS.accepted);
 json(res,200,{ok:true,points});
}

async function leaderboard(me){
 const list=(await students()).slice(0,50),idx=list.findIndex(s=>s.id===me.id);
 return{items:list,me:idx>-1?{rank:idx+1,points:list[idx].points}:null,teacher:auth.isTeacher(me),points:me.points||0,prize:PRIZE,amount:PRIZE,currency:CURRENCY,scoring:POINTS};
}

async function reward(req,res,me,b,m){
  if(!isAdminUser(me))return json(res,403,{error:"Only the admin can award the "+PRIZE+" "+PRIZE_LABEL+" prize."});
 const data=await getRewards();
 if(m==="GET"){
  const list=(await students()).slice(0,20),quizWeek=await quiz.teacherWeek();
  let paidMap={};
  try{
    const rows=await db.query("SELECT week_key, student_id FROM prize_audit WHERE kind='quiz' AND week_key=$1",[quizWeek.weekKey||lusakaWeekKey()]);
    (rows.rows||[]).forEach(r=>{paidMap[r.week_key+"|"+r.student_id]=true;});
  }catch(e){ /* fallback to kv */ }
  const paid=paidMap;
  for(const r of data.items||[])if(r.kind==="quiz"&&r.weekKey&&r.studentId)paid[r.weekKey+"|"+r.studentId]=true;
  quizWeek.qualifiers=quizWeek.qualifiers.map(q=>Object.assign({},q,{paid:!!paid[quizWeek.weekKey+"|"+q.studentId]}));
  const hist = (data.items||[]).slice(0,30);
  json(res,200,{amount:PRIZE,currency:CURRENCY,top:list[0]||null,leaderboard:list,history:hist,quiz:quizWeek});
  return;
 }
 if(b.kind==="quiz"||b.weekKey){
  const q=await quiz.qualifier(String(b.studentId||""),String(b.weekKey||""));
  if(!q)return json(res,400,{error:"That student did not qualify for the weekly quiz prize."});
  const entry={id:rid(8),kind:"quiz",weekKey:q.weekKey,studentId:q.studentId,studentName:q.name,form:q.form,percent:q.percent,points:q.score,amount:PRIZE,currency:CURRENCY,byId:me.id,byName:me.name,note:String(b.note||"").trim().slice(0,200)||"Weekly quiz prize",at:Date.now()};
  try{
    await db.query(
      `INSERT INTO prize_audit (id,kind,week_key,student_id,student_name,amount,currency,percent,marked_by,marked_by_name,note,created_at)
       VALUES ($1,'quiz',$2,$3,$4,$5,$6,$7,$8,$9,$10,now())`,
      [entry.id, q.weekKey, q.studentId, q.name, PRIZE, CURRENCY, q.percent||0, me.id, me.name, entry.note]
    );
  }catch(e){
    if(e && e.code==='23505') return json(res,409,{error:"This weekly quiz prize has already been recorded."});
    // DB unavailable: fail closed (do not record ambiguous prize state)
    console.error("Prize audit insert failed:", e && e.message);
    return json(res,503,{error:"Could not record the prize right now. Please try again."});
  }
  data.items.unshift(entry);if(data.items.length>200)data.items.length=200;
  await saveRewards(data);
  json(res,200,{reward:entry});return;
 }
 const list=await students();
 const student=b.studentId?list.find(s=>s.id===String(b.studentId)):list[0];
 if(!student)return json(res,400,{error:"There is no student to reward yet."});
 if(student.points<=0)return json(res,400,{error:"The top student does not have any points yet."});
 const wk=lusakaWeekKey();
 const entry={id:rid(8),studentId:student.id,studentName:student.name,points:student.points,amount:PRIZE,currency:CURRENCY,byId:me.id,byName:me.name,note:String(b.note||"").trim().slice(0,200),at:Date.now(),weekKey:wk,kind:"leaderboard"};
 try{
   await db.query(
     `INSERT INTO prize_audit (id,kind,week_key,student_id,student_name,amount,currency,percent,marked_by,marked_by_name,note,created_at)
      VALUES ($1,'leaderboard',$2,$3,$4,$5,$6,$7,$8,$9,$10,now())`,
     [entry.id, wk, student.id, student.name, PRIZE, CURRENCY, 0, me.id, me.name, entry.note]
   );
 }catch(e){
   if(e && e.code==='23505') return json(res,409,{error:"This weekly prize has already been recorded for this student."});
   console.error("Prize audit insert failed:", e && e.message);
   return json(res,503,{error:"Could not record the prize right now. Please try again."});
 }
 data.items.unshift(entry);if(data.items.length>200)data.items.length=200;
 await saveRewards(data);
 json(res,200,{reward:entry});
}

function sameOrigin(req){
  const h=req.headers||{};
  const origin=String(h.origin||"").trim();
  const referer=String(h.referer||"").trim();
  const host=String(h["x-forwarded-host"]||h.host||"").split(",")[0].trim();
  const proto=String(h["x-forwarded-proto"]||( (req.socket&&req.socket.encrypted)?"https":"http")).split(",")[0].trim();
  const expected=host ? (proto+"://"+host) : "";
  if(origin){ try{return new URL(origin).origin===expected;}catch{return false;} }
  if(referer){ try{return new URL(referer).origin===expected;}catch{return false;} }
  return !String(h.cookie||"");
}
function parseCookies(req){ const out={}; String((req.headers&&req.headers.cookie)||"").split(/;\s*/).forEach(p=>{const i=p.indexOf("="); if(i<1) return; out[p.slice(0,i)]=decodeURIComponent(p.slice(i+1)||"");}); return out; }
function csrfOk(req){ const c=parseCookies(req); const a=String(c.fs_csrf||""); const b=String((req.headers&& (req.headers["x-csrf-token"]||req.headers["x-xsrf-token"]))||""); if(!a||!b||a.length!==b.length) return false; try{return crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));}catch{return false;} }

function weekendRoom(id){ return WEEKEND_ROOMS.find(r=>r.id===String(id||""))||null; }
function weekendSubjects(){ return ((SITE.quiz&&SITE.quiz.subjects)||[]).map(s=>({id:s.id,name:s.name})); }
function weekendSubject(id){ return weekendSubjects().find(s=>s.id===String(id||""))||null; }
function weekendWeekKey(now=Date.now()){
 if(quiz&&typeof quiz.weekInfo==="function"){ try{ return quiz.weekInfo(now).key; }catch(e){} }
 return lusakaWeekKey(now);
}
function weekendIsOpen(now=Date.now()){
 const d=new Date(now+2*60*60*1000),day=d.getUTCDay(),mins=d.getUTCHours()*60+d.getUTCMinutes();
 if(day===5)return mins>=16*60;
 if(day===6)return true;
 if(day===0)return mins<=21*60;
 return false;
}
function weekendDayEnd(weekKey){
 const t=Date.parse(String(weekKey||"")+"T00:00:00Z");
 return isFinite(t)?new Date(t+6*864e5).toISOString().slice(0,10):String(weekKey||"");
}
function weekendInWeek(a,weekKey){
 if(!a)return false;
 if(a.weekKey)return String(a.weekKey)===String(weekKey);
 const d=String(a.date||"").slice(0,10);
 return d>=String(weekKey)&&d<=weekendDayEnd(weekKey);
}
function weekendStudent(u){ return !!(u&&u.id&&!isNonStudent(u)); }
function weekendPublicUser(u){ return {id:String(u.id),name:String(u.name||"Student"),form:Number(u.form)||0}; }
function weekendSameForm(me,u){
 const a=Number(me&&me.form)||0,b=Number(u&&u.form)||0;
 return !a||!b||a===b;
}
async function weekendReadState(weekKey){
 const raw=await auth.read("weekend.json",{weekKey:"",duels:[],users:{},rooms:{}});
 if(!raw||String(raw.weekKey||"")!==String(weekKey))return {weekKey,duels:[],users:{},rooms:{}};
 return {
  weekKey,
  duels:Array.isArray(raw.duels)?raw.duels.filter(d=>d&&d.id&&Array.isArray(d.questions)&&d.challenger&&d.opponent):[],
  users:raw.users&&typeof raw.users==="object"&&!Array.isArray(raw.users)?raw.users:{},
  rooms:raw.rooms&&typeof raw.rooms==="object"&&!Array.isArray(raw.rooms)?raw.rooms:{}
 };
}
const weekendSaveState=state=>auth.store("weekend.json",state);
function weekendUser(state,id){
 const key=String(id||""); if(!key)return {points:0,duels:0,wins:0,reviewed:[],bonusClaimed:false};
 let u=state.users[key];
 if(!u||typeof u!=="object"||Array.isArray(u)){ u={points:0,duels:0,wins:0,reviewed:[],bonusClaimed:false}; state.users[key]=u; }
 u.points=Math.max(0,Number(u.points)||0); u.duels=Math.max(0,Number(u.duels)||0); u.wins=Math.max(0,Number(u.wins)||0);
 if(!Array.isArray(u.reviewed))u.reviewed=[];
 u.reviewed=u.reviewed.map(String).slice(0,200); u.bonusClaimed=!!u.bonusClaimed;
 return u;
}
async function weekendAttempts(){
 if(quiz&&typeof quiz.getData==="function"){
  try{ const d=await quiz.getData(); return d&&Array.isArray(d.items)?d.items:[]; }catch(e){ console.error("Weekend quiz attempts failed:", e && e.message); }
 }
 return [];
}
function weekendAttemptQuestions(a){
 if(Array.isArray(a&&a.questions))return a.questions;
 if(a&&typeof a.questions==="string"){ try{ const q=JSON.parse(a.questions); return Array.isArray(q)?q:[]; }catch(e){ return []; } }
 return [];
}
function weekendSubmission(duel,uid){
 return ((duel&&duel.submissions)||[]).find(s=>s&&String(s.uid)===String(uid))||null;
}
function weekendDuelDone(duel){
 if(!duel)return false;
 if(duel.declined)return true;
 if(duel.finalized)return true;
 const c=weekendSubmission(duel,duel.challenger&&duel.challenger.id);
 if(duel.isBot)return !!c;
 const o=weekendSubmission(duel,duel.opponent&&duel.opponent.id);
 return !!(c&&o);
}
function weekendOutcome(myScore,oppScore){ return myScore>oppScore?"win":myScore<oppScore?"loss":"draw"; }
function weekendQuestionDeck(attempts,me,oppId,subjectId){
 const form=Number(me.form)||0;
 const scoped=(attempts||[]).filter(a=>a&&a.status==="submitted"&&weekendAttemptQuestions(a).length&&(!form||!Number(a.form)||Number(a.form)===form));
 if(!scoped.length)return null;
 let candidates=[];
 if(subjectId){
  const sub=weekendSubject(subjectId);
  candidates=scoped.filter(a=>String(a.subjectId)===String(sub&&sub.id||subjectId));
  if(!candidates.length)return null;
 }else{
  const mine=scoped.filter(a=>String(a.uid)===String(me.id)||String(a.uid)===String(oppId))
   .sort((a,b)=>(Number(b.createdAt)||0)-(Number(a.createdAt)||0));
  const pref=mine[0]||scoped.slice().sort((a,b)=>(Number(b.createdAt)||0)-(Number(a.createdAt)||0))[0];
  candidates=scoped.filter(a=>String(a.subjectId)===String(pref.subjectId));
 }
 candidates=candidates.slice().sort((a,b)=>{
  const ap=String(a.uid)===String(me.id)||String(a.uid)===String(oppId)?1:0;
  const bp=String(b.uid)===String(me.id)||String(b.uid)===String(oppId)?1:0;
  return bp-ap||(Number(b.createdAt)||0)-(Number(a.createdAt)||0);
 });
 const seen={},out=[]; let subject=null;
 for(const a of candidates){
  for(const q of weekendAttemptQuestions(a)){
   if(!q||typeof q.prompt!=="string"||!Array.isArray(q.options)||q.options.length<2)continue;
   const ans=Number(q.answer);
   if(!Number.isInteger(ans)||ans<0||ans>=q.options.length)continue;
   const prompt=q.prompt.trim(); if(!prompt)continue;
   const key=prompt.toLowerCase(); if(seen[key])continue; seen[key]=1;
   const opts=q.options.slice(0,4).map((text,idx)=>({text:String(text),ok:idx===ans}));
   if(opts.length<2)continue;
   for(let i=opts.length-1;i>0;i--){ const j=crypto.randomInt(i+1); const tmp=opts[i]; opts[i]=opts[j]; opts[j]=tmp; }
   const answer=opts.findIndex(o=>o.ok);
   out.push({
    prompt:prompt.slice(0,600),
    options:opts.map(o=>o.text.slice(0,240)),
    answer,
    explanation:String(q.explanation||"").slice(0,1400),
    topic:String(q.topic||"").slice(0,120)
   });
   if(!subject)subject={id:String(a.subjectId||""),name:String(a.subjectName||(weekendSubject(a.subjectId)||{}).name||"Revision")};
   if(out.length>=WEEKEND_DUEL_QUESTIONS)break;
  }
  if(out.length>=WEEKEND_DUEL_QUESTIONS)break;
 }
 if(!out.length)return null;
 return {subject,questions:out};
}
function weekendLatestSubjectId(attempts,me,oppId){
 const form=Number(me.form)||0;
 const scoped=(attempts||[]).filter(a=>a&&a.status==="submitted"&&weekendAttemptQuestions(a).length&&(!form||!Number(a.form)||Number(a.form)===form));
 const mine=scoped.filter(a=>String(a.uid)===String(me.id)||String(a.uid)===String(oppId))
  .sort((a,b)=>(Number(b.createdAt)||0)-(Number(a.createdAt)||0));
 const pref=mine[0]||scoped.slice().sort((a,b)=>(Number(b.createdAt)||0)-(Number(a.createdAt)||0))[0];
 return pref?String(pref.subjectId||""):"";
}
async function weekendAiDeck(me,subjectId,count){
 if(!quiz||typeof quiz.weekendQuestions!=="function")return null;
 let id=String(subjectId||"");
 if(!id||!weekendSubject(id)){
  const ids=weekendSubjects().map(s=>s.id);
  if(!ids.length)return null;
  id=ids[crypto.randomInt(ids.length)];
 }
 try{
  const deck=await quiz.weekendQuestions(id,Number(me.form)||0,count||WEEKEND_DUEL_QUESTIONS);
  if(!deck||!Array.isArray(deck.questions)||!deck.questions.length)return null;
  const questions=[];
  for(const q of deck.questions){
   if(!q||typeof q.prompt!=="string"||!Array.isArray(q.options)||q.options.length<2)continue;
   const answer=Number(q.answer);
   if(!Number.isInteger(answer)||answer<0||answer>=Math.min(4,q.options.length))continue;
   const opts=q.options.slice(0,4).map((text,idx)=>({text:String(text),ok:idx===answer}));
   for(let i=opts.length-1;i>0;i--){ const j=crypto.randomInt(i+1); const t=opts[i]; opts[i]=opts[j]; opts[j]=t; }
   questions.push({
    prompt:q.prompt.trim().slice(0,600),
    options:opts.map(o=>o.text.slice(0,240)),
    answer:opts.findIndex(o=>o.ok),
    explanation:String(q.explanation||"").slice(0,1400),
    topic:String(q.topic||"").slice(0,120)
   });
   if(questions.length>=WEEKEND_DUEL_QUESTIONS)break;
  }
  if(questions.length<2)return null;
  return {subject:deck.subject||weekendSubject(id),questions};
 }catch(e){ console.error("Weekend AI questions failed:", e&&e.message); return null; }
}
async function weekendDeckFor(attempts,me,oppId,subjectId){
 const ai=await weekendAiDeck(me,subjectId||weekendLatestSubjectId(attempts,me,oppId),WEEKEND_DUEL_QUESTIONS);
 if(ai)return ai;
 return weekendQuestionDeck(attempts,me,oppId,subjectId);
}
function weekendBotScore(total){
 const n=Math.max(1,Number(total)||1);
 if(n===1)return crypto.randomInt(2);
 const min=Math.max(0,Math.floor(n*0.4));
 const max=Math.max(min,Math.min(n,n-1));
 return crypto.randomInt(min,max+1);
}
function weekendNewDuel(state,me,opponent,deck,isBot,pending){
 const duel={
  id:rid(12),weekKey:state.weekKey,createdAt:Date.now(),
  challenger:weekendPublicUser(me),opponent,
  isBot:!!isBot,subject:deck.subject,questions:deck.questions,
  pending:!!pending&&!isBot,accepted:!(!!pending&&!isBot),acceptedAt:null,
  declined:false,declinedAt:null,
  submissions:[],botScore:isBot?weekendBotScore(deck.questions.length):null,
  finalized:false,completedAt:null,winnerId:null
 };
 state.duels.push(duel);
 if(state.duels.length>120)state.duels=state.duels.slice(-120);
 return duel;
}
function weekendPublicDuelSummary(duel){
 const done=weekendDuelDone(duel),cs=weekendSubmission(duel,duel.challenger&&duel.challenger.id),os=weekendSubmission(duel,duel.opponent&&duel.opponent.id);
 const cScore=cs?Number(cs.score)||0:null;
 const oScore=duel.isBot?(done?Number(duel.botScore)||0:null):(os?Number(os.score)||0:null);
 return {
  id:duel.id,challenger:weekendPublicUser(duel.challenger),opponent:weekendPublicUser(duel.opponent),
  subject:duel.subject||null,isBot:!!duel.isBot,createdAt:duel.createdAt||0,done,
  status:done?"Completed":((cs||os)?"Live":"Open"),
  scores:done?{challenger:cScore,opponent:oScore}:null
 };
}
function weekendDuelForMe(duel,meId){
 const isChallenger=String(duel.challenger&&duel.challenger.id)===String(meId);
 const opponent=isChallenger?duel.opponent:duel.challenger;
 const mine=weekendSubmission(duel,meId);
 const done=weekendDuelDone(duel);
 const awaiting=!!(duel.pending&&!duel.accepted&&!done);
 const other=isChallenger
  ?(duel.isBot?null:weekendSubmission(duel,duel.opponent&&duel.opponent.id))
  :weekendSubmission(duel,duel.challenger&&duel.challenger.id);
 const total=(duel.questions||[]).length;
 const myScore=mine?Number(mine.score)||0:null;
 const otherScore=duel.isBot?(Number(duel.botScore)||0):(other?Number(other.score)||0:null);
 let result=null;
 if(done){
  const opp=Number(otherScore)||0,my=Number(myScore)||0;
  result={myScore:my,opponentScore:opp,total,outcome:weekendOutcome(my,opp)};
 }
 return {
  id:duel.id,isBot:!!duel.isBot,opponent:weekendPublicUser(opponent),
  subject:duel.subject||null,total,createdAt:duel.createdAt||0,
  submitted:!!mine,pending:awaiting,waiting:!!((mine&&!done)||awaiting),
  status:done?"done":(awaiting?"pending":(mine?"waiting":"ready")),
  myScore,questions:(mine||awaiting)?[]:(duel.questions||[]).map((q,i)=>({n:i+1,prompt:q.prompt,options:q.options})),
  result
 };
}
function weekendActiveDuel(duels,meId){
 const isMe=String(meId);
 const mine=(duels||[]).filter(d=>{
  if(!d||d.declined)return false;
  const c=String(d.challenger&&d.challenger.id)===isMe;
  const o=String(d.opponent&&d.opponent.id)===isMe;
  if(!c&&!o)return false;
  if(o&&d.pending&&!d.accepted)return false;
  return true;
 });
 if(!mine.length)return null;
 const rank=d=>{ const s=weekendSubmission(d,meId); if(!s)return 0; return weekendDuelDone(d)?2:1; };
 mine.sort((a,b)=>rank(a)-rank(b)||(Number(b.createdAt)||0)-(Number(a.createdAt)||0));
 return weekendDuelForMe(mine[0],meId);
}
function weekendLiveDuels(duels){
 return (duels||[]).filter(d=>d&&!d.declined&&!(d.pending&&!d.accepted))
  .slice().sort((a,b)=>(Number(b.createdAt)||0)-(Number(a.createdAt)||0)).slice(0,5).map(weekendPublicDuelSummary);
}
function weekendDuelPoll(state,meId){
 const isMe=String(meId),incoming=[],accepted=[],declined=[];
 (state.duels||[]).forEach(d=>{
  if(!d||!d.challenger||!d.opponent||d.isBot||!d.pending)return;
  const isOpp=String(d.opponent.id)===isMe,isChal=String(d.challenger.id)===isMe;
  if(!isOpp&&!isChal)return;
  if(isOpp&&!d.accepted&&!d.declined&&!weekendDuelDone(d)&&!weekendSubmission(d,meId)){
   incoming.push({id:d.id,challenger:weekendPublicUser(d.challenger),subject:d.subject||null,createdAt:d.createdAt||0,questions:(d.questions||[]).length});
  }else if(isChal&&d.accepted&&!d.declined&&!weekendDuelDone(d)&&!weekendSubmission(d,meId)){
   accepted.push({id:d.id,opponent:weekendPublicUser(d.opponent),subject:d.subject||null,acceptedAt:d.acceptedAt||d.createdAt||0});
  }else if(isChal&&d.declined&&!d.cancelled){
   declined.push({id:d.id,opponent:weekendPublicUser(d.opponent),subject:d.subject||null,declinedAt:d.declinedAt||0});
  }
 });
 incoming.sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
 accepted.sort((a,b)=>(b.acceptedAt||0)-(a.acceptedAt||0));
 declined.sort((a,b)=>(b.declinedAt||0)-(a.declinedAt||0));
 return {ok:true,incoming:incoming.slice(0,8),accepted:accepted.slice(0,8),declined:declined.slice(0,4)};
}
function weekendGuildView(me,state,posts,attempts,weekKey){
 const form=Number(me.form)||0;
 const start=Date.parse(String(weekKey)+"T00:00:00+02:00");
 const end=start+7*864e5;
 const active={};
 (attempts||[]).forEach(a=>{
  if(!a||a.status!=="submitted"||!weekendInWeek(a,weekKey))return;
  if(form&&Number(a.form)&&Number(a.form)!==form)return;
  active[String(a.uid)]=1;
 });
 const items=Array.isArray(posts&&posts.items)?posts.items:[];
 const rooms=state.rooms||{};
 return WEEKEND_ROOMS.map(room=>{
  const ids=Array.isArray(rooms[room.id])?rooms[room.id].map(String):[];
  let totalPosts=0,replies=0;
  items.forEach(p=>{
   if(!p||p.subject!==room.subject)return;
   if(form&&Number(p.form)&&Number(p.form)!==form)return;
   const c=Number(p.created)||0; if(!(c>=start&&c<end))return;
   totalPosts++; replies+=(Array.isArray(p.answers)?p.answers.length:0);
  });
  return {
   id:room.id,name:room.name,subject:room.subject,blurb:room.blurb,
   joined:ids.indexOf(String(me.id))>-1,members:ids.length,
   posts:totalPosts,replies,activeStudents:Object.keys(active).length
  };
 });
}
function weekendClassmates(me,users,attempts,weekKey){
 const active={};
 (attempts||[]).forEach(a=>{ if(a&&a.status==="submitted"&&weekendInWeek(a,weekKey))active[String(a.uid)]=1; });
 return (users||[]).filter(u=>weekendStudent(u)&&String(u.id)!==String(me.id)&&weekendSameForm(me,u))
  .map(u=>Object.assign(weekendPublicUser(u),{active:!!active[String(u.id)]}))
  .sort((a,b)=>Number(b.active)-Number(a.active)||a.name.localeCompare(b.name))
  .slice(0,80);
}
function weekendMissedItems(me,attempts,weekKey){
 const seen={},out=[];
 (attempts||[]).forEach(a=>{
  if(!a||a.status!=="submitted"||String(a.uid)!==String(me.id)||!weekendInWeek(a,weekKey))return;
  const qs=weekendAttemptQuestions(a),answers=Array.isArray(a.answers)?a.answers:[];
  qs.forEach((q,i)=>{
   if(!q||typeof q.prompt!=="string"||!Array.isArray(q.options)||q.options.length<2)return;
   const answer=Number(q.answer); if(!Number.isInteger(answer)||answer<0||answer>=q.options.length)return;
   const chosenRaw=answers[i],chosen=chosenRaw===null||chosenRaw===undefined?null:Number(chosenRaw);
   const chosenOk=chosen!==null&&Number.isInteger(chosen)&&chosen>=0&&chosen<q.options.length?chosen:null;
   if(chosenOk===answer)return;
   const id=String(a.id||"")+":"+i; if(seen[id])return; seen[id]=1;
   out.push({
    id,date:String(a.date||""),subject:{id:String(a.subjectId||""),name:String(a.subjectName||(weekendSubject(a.subjectId)||{}).name||"Quiz")},
    topic:String(q.topic||"").slice(0,120),prompt:q.prompt.slice(0,600),options:q.options.slice(0,4).map(o=>String(o).slice(0,240)),
    chosen:chosenOk,answer,explanation:String(q.explanation||"").slice(0,1400)
   });
  });
 });
 return out;
}
function weekendComebackView(me,state,attempts,weekKey){
 const user=weekendUser(state,me.id);
 const items=weekendMissedItems(me,attempts,weekKey);
 const set={}; user.reviewed.forEach(id=>{ set[id]=1; });
 const reviewedIds=items.filter(q=>set[q.id]).map(q=>q.id);
 const pending=items.filter(q=>!set[q.id]);
 const total=items.length,reviewed=reviewedIds.length,claimed=!!user.bonusClaimed;
 return {
  items:pending,total,reviewed,reviewedIds,claimed,
  bonusPoints:WEEKEND_COMEBACK_POINTS,
  eligible:total>0&&reviewed>=total&&!claimed,
  wheelPct:total?Math.round(reviewed/total*100):0
 };
}
function weekendQuest(user){
 const completed=Math.max(0,Number(user&&user.duels)||0),target=WEEKEND_DUEL_TARGET;
 return {completed,target,progress:Math.min(100,Math.round(completed/target*100)),complete:completed>=target,badge:"Weekend Warrior"};
}
function weekendLeaderboard(me,state,users){
 const byId={};
 (users||[]).forEach(u=>{ if(u&&u.id)byId[String(u.id)]=u; });
 const all=[];
 Object.keys(state.users||{}).forEach(uid=>{
  const s=state.users[uid],u=byId[String(uid)];
  if(!u||!weekendStudent(u))return;
  const points=Math.max(0,Number(s&&s.points)||0);
  if(points<=0)return;
  all.push(Object.assign(weekendPublicUser(u),{points,duels:Math.max(0,Number(s&&s.duels)||0),wins:Math.max(0,Number(s&&s.wins)||0)}));
 });
 all.sort((a,b)=>b.points-a.points||b.wins-a.wins||b.duels-a.duels||a.name.localeCompare(b.name));
 const roles=["Top Peer Helper","Duel Champ","Streak Master"];
 const items=all.slice(0,3).map((s,i)=>Object.assign({},s,{role:roles[i],me:String(s.id)===String(me.id)}));
 const idx=all.findIndex(s=>String(s.id)===String(me.id));
 return {
  items,
  me:idx>-1?Object.assign({rank:idx+1},all[idx],{role:idx<3?roles[idx]:"Weekend Learner",me:true}):null,
  duelPoints:WEEKEND_DUEL_POINTS,winBonus:WEEKEND_WIN_BONUS,drawBonus:WEEKEND_DRAW_BONUS,comebackBonus:WEEKEND_COMEBACK_POINTS
 };
}
async function weekendViewPayload(me){
 const weekKey=weekendWeekKey(),open=weekendIsOpen();
 const [state,attempts,posts,usersRaw]=await Promise.all([weekendReadState(weekKey),weekendAttempts(),getPosts(),auth.getUsers()]);
 const users=Array.isArray(usersRaw)?usersRaw:[];
 const student=weekendStudent(me);
 const guilds=weekendGuildView(me,state,posts,attempts,weekKey);
 const payload={
  weekKey,weekLabel:"Week of "+weekKey,
  weekend:{open,hours:"Friday 4PM - Sunday 9PM",label:open?"Weekend live":"Practice hours",note:open?"Weekend access is open. Duels and study rooms are live.":"Weekend access runs Friday 4PM - Sunday 9PM. You can still practise now."},
  studentOnly:!student,
  profile:{id:String(me.id),name:String(me.name||"Student"),form:Number(me.form)||0,points:Number(me.points)||0},
  guilds,
  activeStudents:guilds.reduce((n,g)=>Math.max(n,Number(g.activeStudents)||0),0),
  classmates:student?weekendClassmates(me,users,attempts,weekKey):[],
  subjects:weekendSubjects(),
  liveDuels:weekendLiveDuels(state.duels),
  leaderboard:weekendLeaderboard(me,state,users)
 };
 if(student){
  payload.activeDuel=weekendActiveDuel(state.duels,me.id);
  payload.quest=weekendQuest(weekendUser(state,me.id));
  payload.comeback=weekendComebackView(me,state,attempts,weekKey);
 }else{
  payload.activeDuel=null;
  payload.quest=weekendQuest({duels:0});
  payload.comeback={items:[],total:0,reviewed:0,reviewedIds:[],claimed:false,bonusPoints:WEEKEND_COMEBACK_POINTS,eligible:false,wheelPct:0};
 }
 return payload;
}
async function weekendAward(state,uid,amount){
 const user=weekendUser(state,uid);
 const points=await auth.award(uid,amount);
 user.points=Math.max(0,Number(user.points)||0)+Number(amount||0);
 return typeof points==="number"?points:null;
}
async function weekendFinalizeDuel(state,duel){
 if(!duel||duel.finalized)return {};
 const c=weekendSubmission(duel,duel.challenger&&duel.challenger.id);
 if(duel.isBot){ if(!c)return {}; }
 else if(!c||!weekendSubmission(duel,duel.opponent&&duel.opponent.id))return {};
 duel.finalized=true; duel.completedAt=Date.now();
 const cScore=Number(c.score)||0;
 const oScore=duel.isBot?Number(duel.botScore)||0:Number((weekendSubmission(duel,duel.opponent.id)||{}).score)||0;
 duel.winnerId=cScore>oScore?String(duel.challenger.id):(oScore>cScore?String(duel.opponent.id):"draw");
 const parts=[{id:String(duel.challenger.id),score:cScore}];
 if(!duel.isBot)parts.push({id:String(duel.opponent.id),score:Number((weekendSubmission(duel,duel.opponent.id)||{}).score)||0});
 const awarded={};
 for(const p of parts){
  const other=p.id===String(duel.challenger.id)?oScore:cScore;
  if(p.score>other){ const u=weekendUser(state,p.id); u.wins=Math.max(0,Number(u.wins)||0)+1; }
  const bonus=p.score>other?WEEKEND_WIN_BONUS:(p.score===other?WEEKEND_DRAW_BONUS:0);
  if(bonus>0){ const pts=await weekendAward(state,p.id,bonus); if(typeof pts==="number")awarded[p.id]=pts; }
 }
 return awarded;
}
async function weekendQuick(req,res,me){
 const weekKey=weekendWeekKey();
 const [state,attempts,usersRaw]=await Promise.all([weekendReadState(weekKey),weekendAttempts(),auth.getUsers()]);
 const users=Array.isArray(usersRaw)?usersRaw:[];
 const incoming=state.duels.filter(d=>!d.declined&&(!d.pending||d.accepted)&&String(d.opponent&&d.opponent.id)===String(me.id)&&!weekendSubmission(d,me.id)&&!weekendDuelDone(d))
  .sort((a,b)=>(Number(b.createdAt)||0)-(Number(a.createdAt)||0))[0];
 if(incoming)return json(res,200,{ok:true,duelId:incoming.id,existing:true,opponent:incoming.challenger});
 const openCount=state.duels.filter(d=>!weekendDuelDone(d)&&(String(d.challenger.id)===String(me.id)||String(d.opponent.id)===String(me.id))).length;
 if(openCount>=10)return json(res,429,{error:"You have several duels in progress. Finish one before starting another."});
 const classmates=weekendClassmates(me,users,attempts,weekKey);
 const busy={};
 state.duels.forEach(d=>{ if(!weekendDuelDone(d)){ const c=String(d.challenger.id),o=String(d.opponent.id); if(c===String(me.id))busy[o]=1; if(o===String(me.id))busy[c]=1; } });
 const free=classmates.filter(c=>!busy[String(c.id)]);
 let opponent=null,deck=null;
 if(free.length){
  opponent=weekendPublicUser(free[crypto.randomInt(free.length)]);
  deck=await weekendDeckFor(attempts,me,opponent.id,"");
 }
 if(!deck){
  const bot={id:"bot:"+((Number(me.form)||0)||"open"),name:"Practice Partner"};
  deck=await weekendDeckFor(attempts,me,bot.id,"");
  if(!deck)return json(res,400,{error:"Weekend questions are unavailable right now. Please try again."});
  opponent=bot;
 }
 const duel=weekendNewDuel(state,me,opponent,deck,!!(opponent&&/^bot:/.test(String(opponent.id))));
 await weekendSaveState(state);
 json(res,200,{ok:true,duelId:duel.id,existing:false,opponent:duel.opponent});
}
async function weekendChallenge(req,res,me,b){
 const weekKey=weekendWeekKey();
 const [state,attempts,usersRaw]=await Promise.all([weekendReadState(weekKey),weekendAttempts(),auth.getUsers()]);
 const users=Array.isArray(usersRaw)?usersRaw:[];
 const opponentRaw=String(b.opponentId||"").slice(0,80);
 const opponentUser=users.find(u=>u&&String(u.id)===opponentRaw);
 if(!opponentUser||!weekendStudent(opponentUser)||!weekendSameForm(me,opponentUser)||String(opponentUser.id)===String(me.id))return json(res,404,{error:"Classmate not found in your form."});
 const opponent=weekendPublicUser(opponentUser);
 const subjectId=String(b.subjectId||"").slice(0,40);
 if(subjectId&&!weekendSubject(subjectId))return json(res,400,{error:"Choose a valid subject for the duel."});
 const existing=state.duels.find(d=>{
  if(weekendDuelDone(d))return false;
  const c=String(d.challenger.id),o=String(d.opponent.id),meId=String(me.id),oid=String(opponent.id);
  return (c===meId&&o===oid)||(c===oid&&o===meId);
 });
 if(existing)return json(res,200,{ok:true,duelId:existing.id,existing:true,pending:!!(existing.pending&&!existing.accepted),opponent:existing.challenger.id===me.id?existing.opponent:existing.challenger});
 const openCount=state.duels.filter(d=>!weekendDuelDone(d)&&(String(d.challenger.id)===String(me.id)||String(d.opponent.id)===String(me.id))).length;
 if(openCount>=10)return json(res,429,{error:"You have several duels in progress. Finish one before starting another."});
 const deck=await weekendDeckFor(attempts,me,opponent.id,subjectId||"");
 if(!deck)return json(res,400,{error:subjectId?"No questions are available for that subject right now. Try another subject.":"Weekend questions are unavailable right now. Please try again."});
 const duel=weekendNewDuel(state,me,opponent,deck,false,true);
 await weekendSaveState(state);
 json(res,200,{ok:true,duelId:duel.id,existing:false,pending:true,opponent:duel.opponent});
}
async function weekendSubmitDuel(req,res,me,b){
 const weekKey=weekendWeekKey();
 const state=await weekendReadState(weekKey);
 const duel=state.duels.find(d=>d.id===String(b.duelId||""));
 if(!duel)return json(res,404,{error:"That duel was not found. Refresh and try again."});
 const isChallenger=String(duel.challenger&&duel.challenger.id)===String(me.id);
 const isOpponent=!duel.isBot&&String(duel.opponent&&duel.opponent.id)===String(me.id);
 if(!isChallenger&&!isOpponent)return json(res,403,{error:"You are not part of this duel."});
 if(duel.pending&&!duel.accepted)return json(res,409,{error:"Wait for your classmate to accept the challenge first."});
 if(weekendSubmission(duel,me.id))return json(res,409,{error:"You already submitted this duel."});
 const questions=duel.questions||[],answers=Array.isArray(b.answers)?b.answers:[];
 if(answers.length!==questions.length)return json(res,400,{error:"Answer every question before submitting the duel."});
 const normal=[];
 for(let i=0;i<answers.length;i++){
  const n=Number(answers[i]),q=questions[i];
  if(!Number.isInteger(n)||n<0||n>=q.options.length)return json(res,400,{error:"One or more duel answers are invalid. Please try again."});
  normal.push(n);
 }
 const correct=questions.reduce((n,q,i)=>n+(normal[i]===q.answer?1:0),0);
 duel.submissions=Array.isArray(duel.submissions)?duel.submissions:[];
 duel.submissions.push({uid:String(me.id),answers:normal,score:correct,submittedAt:Date.now()});
 const user=weekendUser(state,me.id); user.duels=Math.max(0,Number(user.duels)||0)+1;
 let points=await weekendAward(state,me.id,WEEKEND_DUEL_POINTS);
 const awarded=await weekendFinalizeDuel(state,duel);
 if(typeof awarded[String(me.id)]==="number")points=awarded[String(me.id)];
 await weekendSaveState(state);
 json(res,200,{ok:true,duelId:duel.id,points:typeof points==="number"?points:me.points||0,duel:weekendDuelForMe(duel,me.id),quest:weekendQuest(user)});
}
async function weekendRespondDuel(req,res,me,b,accept){
 const weekKey=weekendWeekKey();
 const state=await weekendReadState(weekKey);
 const duel=state.duels.find(d=>d.id===String(b.duelId||"")&&!d.declined);
 if(!duel)return json(res,404,{error:"That challenge is no longer available."});
 const isOpp=String(duel.opponent&&duel.opponent.id)===String(me.id);
 const isChal=String(duel.challenger&&duel.challenger.id)===String(me.id);
 if(accept&&!isOpp)return json(res,403,{error:"Only the challenged classmate can accept this duel."});
 if(!isOpp&&!isChal)return json(res,403,{error:"You are not part of this duel."});
 if(!duel.pending)return json(res,409,{error:"That duel is already live."});
 if(!accept&&duel.accepted)return json(res,409,{error:"That challenge was already accepted."});
 if(weekendDuelDone(duel)||weekendSubmission(duel,me.id))return json(res,409,{error:"That duel has already been played."});
 if(accept){
  duel.accepted=true; duel.acceptedAt=Date.now();
 }else{
  duel.declined=true; duel.declinedAt=Date.now(); duel.cancelled=isChal&&!isOpp;
 }
 await weekendSaveState(state);
 if(accept){
  json(res,200,{ok:true,duelId:duel.id,accepted:true,duel:weekendDuelForMe(duel,me.id)});
 }else{
  json(res,200,{ok:true,duelId:duel.id,declined:true,cancelled:!!duel.cancelled});
 }
}
async function weekendReview(req,res,me,b){
 const weekKey=weekendWeekKey();
 const [state,attempts]=await Promise.all([weekendReadState(weekKey),weekendAttempts()]);
 const items=weekendMissedItems(me,attempts,weekKey);
 const qid=String(b.questionId||"").slice(0,120);
 if(!items.some(q=>q.id===qid))return json(res,404,{error:"That missed question was not found in this week's quizzes."});
 const user=weekendUser(state,me.id);
 if(user.reviewed.indexOf(qid)===-1)user.reviewed.push(qid);
 await weekendSaveState(state);
 json(res,200,{ok:true,questionId:qid,comeback:weekendComebackView(me,state,attempts,weekKey)});
}
async function weekendClaim(req,res,me){
 const weekKey=weekendWeekKey();
 const [state,attempts]=await Promise.all([weekendReadState(weekKey),weekendAttempts()]);
 const view=weekendComebackView(me,state,attempts,weekKey);
 if(view.claimed)return json(res,409,{error:"You already claimed the comeback bonus this week."});
 if(!view.total)return json(res,400,{error:"There are no missed quiz questions to review yet."});
 if(view.reviewed<view.total)return json(res,400,{error:"Review every missed question before claiming the bonus."});
 const user=weekendUser(state,me.id); user.bonusClaimed=true;
 const points=await weekendAward(state,me.id,WEEKEND_COMEBACK_POINTS);
 await weekendSaveState(state);
 json(res,200,{ok:true,points:typeof points==="number"?points:me.points||0,bonusPoints:WEEKEND_COMEBACK_POINTS});
}
async function weekendHandle(req,res,me,url,b,m){
 try{
  if(!me)return json(res,401,{error:"Please log in first."});
  if(m==="GET"){
   let incomingAction=false;
   try{ incomingAction=new URL(String(url||""),"http://x").searchParams.get("action")==="incoming"; }catch(e){}
   if(incomingAction){
    if(!weekendStudent(me)){ json(res,200,{ok:true,incoming:[],accepted:[],declined:[]}); return true; }
    const state=await weekendReadState(weekendWeekKey());
    json(res,200,weekendDuelPoll(state,me.id));return true;
   }
   json(res,200,await weekendViewPayload(me));return true;
  }
  if(m!=="POST")return json(res,405,{error:"Not allowed"}),true;
  const lim=await limitPair(req,me.id,"weekend-action",60,6e4,300,36e5);
  if(lim.limited)return json(res,429,{error:"You are using Weekend Hub too quickly. Please wait a moment."}),true;
  const action=String(b.action||"");
  if(action==="ask"){
   const room=weekendRoom(b.roomId);
   if(!room)return json(res,400,{error:"Choose a study room first."}),true;
   const text=String(b.body||"").trim().slice(0,1200);
   if(text.length<5)return json(res,400,{error:"Please write a question of at least 5 characters."}),true;
   const line=text.replace(/\s+/g," ").trim();
   const title=(line.length>90?line.slice(0,87)+"...":line)||"Study room question";
   await create(req,res,me,{type:"question",subject:room.subject,title,body:text});
   return true;
  }
  if(isNonStudent(me))return json(res,403,{error:"Weekend Hub challenges are for student accounts."}),true;
  if(action==="room"){
   const room=weekendRoom(b.roomId); if(!room)return json(res,400,{error:"Study room not found."}),true;
   const weekKey=weekendWeekKey(),state=await weekendReadState(weekKey);
   const ids=Array.isArray(state.rooms[room.id])?state.rooms[room.id].map(String):[];
   const idx=ids.indexOf(String(me.id)); let joined=false;
   if(idx>-1)ids.splice(idx,1); else { ids.push(String(me.id)); joined=true; }
   state.rooms[room.id]=ids.slice(-500);
   await weekendSaveState(state);
   json(res,200,{ok:true,roomId:room.id,joined});return true;
  }
  if(action==="quick"){ await weekendQuick(req,res,me); return true; }
  if(action==="challenge"){ await weekendChallenge(req,res,me,b); return true; }
  if(action==="duelAccept"){ await weekendRespondDuel(req,res,me,b,true); return true; }
  if(action==="duelDecline"){ await weekendRespondDuel(req,res,me,b,false); return true; }
  if(action==="duelSubmit"){ await weekendSubmitDuel(req,res,me,b); return true; }
  if(action==="review"){ await weekendReview(req,res,me,b); return true; }
  if(action==="claim"){ await weekendClaim(req,res,me); return true; }
  json(res,400,{error:"Unknown Weekend Hub action"});return true;
 }catch(e){
  console.error("Weekend Hub error:", e && (e.stack||e));
  if(!res.headersSent)json(res,500,{error:"Weekend Hub is unavailable right now. Please try again."});
  return true;
 }
}

async function handle(req,res,url){
 const u=new URL(url,"http://x"),p=u.pathname,m=req.method,view=u.searchParams.get("view");
 if(!/^\/api\/(community|leaderboard|reward)$/.test(p))return false;
 await auth.ensureLoaded();
 if(m==="POST"&&!/application\/json/i.test(req.headers["content-type"]||"")){json(res,415,{error:"Bad request"});return true}
 if(m==="POST"){ if(!sameOrigin(req)||!csrfOk(req)){ json(res,403,{error:"Security check failed. Please refresh and try again."}); return true; } }
 let b={};if(m==="POST"){try{b=await body(req)}catch(e){json(res,e&&e.status===413?413:400,{error:e&&e.status===413?"Request too large":"Bad request"});return true}}
 const me=await auth.who(req);
 if(p==="/api/community"&&view==="weekend"){await weekendHandle(req,res,me,url,b,m);return true}
 if(p==="/api/community"&&view==="quiz"){await quiz.handle(req,res,me,url,b,m);return true}
 if(p==="/api/community"&&view==="pdf"){
  if(!me)return json(res,401,{error:"Please log in first"}),true;
  const data=await getPosts(),item=data.items.find(x=>x.id===String(u.searchParams.get("id")||""));
  if(!item||item.type!=="note"||!canSee(me,item)||isNoteExpired(item))return json(res,404,{error:"Note not found."}),true;
  const buffer=pdf.create({title:item.title,subject:item.subject+(item.form?" - Form "+item.form:""),author:item.authorName,created:item.created,body:item.body});
  res.writeHead(200,{"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="'+pdf.filename(item.title)+'"',"Content-Length":buffer.length,"Cache-Control":"no-store"});
  res.end(buffer);return true;
 }
 if(p==="/api/leaderboard"||(p==="/api/community"&&view==="leaderboard")){if(!me)return json(res,401,{error:"Please log in first"}),true;json(res,200,await leaderboard(me));return true}
 if(p==="/api/reward"||(p==="/api/community"&&view==="reward")){if(!me)return json(res,401,{error:"Please log in first"}),true;await reward(req,res,me,b,m);return true}
 if(!me)return json(res,401,{error:"Please log in first"}),true;
 if(p==="/api/community"&&m==="GET"){
  const data=await getPosts(),type=u.searchParams.get("type"),subject=u.searchParams.get("subject");
  const teacher=auth.isTeacher(me),requested=Number(u.searchParams.get("form"))||0;
  const scopeForm=teacher?(SITE.forms.includes(requested)?requested:0):(Number(me.form)||0);
  const now=Date.now();
  // Hide shared notes older than 7 days from the website (they may still exist in storage).
  let visible=data.items.filter(x=>canSee(me,x) && !(x&&x.type==="note" && isNoteExpired(x, now)));
  if(teacher&&scopeForm)visible=visible.filter(x=>!Number(x.form)||Number(x.form)===scopeForm);
  let items=visible.filter(x=>!type||x.type===type);
  if(subject)items=items.filter(x=>x.subject===subject);
  items=items.slice().sort((a,c)=>c.created-a.created).slice(0,80).map(publicPost);
  const list=(await students()).filter(s=>!scopeForm||!s.form||s.form===scopeForm);
  const stats={students:list.length,points:list.reduce((n,s)=>n+s.points,0),questions:visible.filter(x=>x.type==="question").length,notes:visible.filter(x=>x.type==="note").length};
  json(res,200,{items,stats,points:me.points||0,teacher,form:Number(me.form)||0,scopeForm,prize:PRIZE,scoring:POINTS,levels:LEVELS});return true;
 }
 if(p==="/api/community"&&m==="POST"){
  const action=String(b.action||"create");
  if(action==="create"){await create(req,res,me,b);return true}
  if(action==="answer"){await answer(req,res,me,b);return true}
  if(action==="accept"){await accept(req,res,me,b);return true}
  json(res,400,{error:"Unknown action"});return true;
 }
 json(res,405,{error:"Not allowed"});return true;
}
module.exports={handle};
