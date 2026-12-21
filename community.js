/* Student community: questions and answers, shared research notes (optionally
   emailed to classmates as a PDF document), activity points, the leaderboard,
   and the teacher-only prize record. */
const crypto=require("crypto"),auth=require("./auth.js"),mail=require("./mail.js"),quiz=require("./quiz.js"),pdf=require("./pdf.js"),SITE=require("./public/data/site.js");
const db=require("./db.js");
const { limitPair } = require("./rate-limit.js");
const { clientIp, originOf } = require("./lib_http.js");
const clean=s=>pdf.plain(s);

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
   if(!okEmail(em)) { invalid++; continue; }
   wanted.push(em);
  }
 }
 const seen={},out=[],skippedUnregistered=0;
 for(const e of wanted){
  const em=String(e||"").toLowerCase();
  if(!em||seen[em]||em===mine)continue;
  if(!okEmail(em)){ invalid++; continue; }
  seen[em]=1;
  // "Email every registered student" sends only to registered accounts.
  // Manual recipients may be any valid email address.
  if(emailAll && !byEmail[em]) { skippedUnregistered++; continue; }
  out.push(em);
  if(out.length>=NOTE_EMAIL_MAX_RECIPIENTS)break;
 }
 return {recipients:out, invalid, skippedUnregistered, emailAll, entered, blocked:false, requestedCount:out.length+invalid+skippedUnregistered};
}

async function sendNoteEmails(me,item,recipients){
 const plainBody=clean(item.body);
 const buffer=pdf.create({title:item.title,subject:item.subject,author:item.authorName,body:item.body,created:item.created});
 const filename=pdf.filename(item.title);
 const preview=plainBody.length>4000?plainBody.slice(0,4000)+"\n\n[Full note is attached as a PDF document.]":plainBody;
 const sharer=String(item.authorName||"A classmate");
 const text="Hello,\n\n"+sharer+" shared a research note with you on "+SITE_NAME+".\n\nShared by: "+sharer+"\nTitle: "+item.title+"\nSubject: "+item.subject+"\n\n"+preview+"\n\n---\nOpen the attached PDF ("+filename+") for the full note. Shared on "+SITE_NAME+" by "+sharer+".";
 const sent=await mail.send({
  to:recipients,
  subject:"Research note shared by "+sharer+": "+item.title+" ("+item.subject+")",
  text,
  html:'<p>Hello,</p><p><b>'+esc(sharer)+'</b> shared a research note with you on '+esc(SITE_NAME)+'.</p><p style="color:#586070;margin:.2rem 0">Shared by: <b>'+esc(sharer)+'</b></p><h2 style="margin:.2rem 0">'+esc(item.title)+'</h2><p style="color:#586070">'+esc(item.subject)+'</p><div style="white-space:pre-wrap;line-height:1.6">'+esc(preview)+'</div><p style="margin-top:1rem;color:#586070">Open the attached PDF (<b>'+esc(filename)+'</b>) for the complete note. This note was shared by '+esc(sharer)+'.</p>',
  attachments:[{name:filename,content:buffer.toString("base64")}]
 });
 if(!sent) throw new Error("Email is not set up on this server yet. Ask the administrator to set BREVO_API_KEY and MAIL_FROM.");
 console.info("[community] note email sent",{actorId:String(me&&me.id||""),actorRole:canEmailNotes(me)?"teacher":"student",noteId:item.id,recipientCount:recipients.length,emailAll:!!item._emailAll});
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
 if(type==="note"){
  const resolved=await resolveRecipients(me,b);
  const recipients=resolved.recipients||[];
  if(recipients.length){
   const since=Date.now()-NOTE_EMAIL_DAY_MS;
   const emailedToday=(data.items||[]).filter(x=>x&&x.type==="note"&&String(x.authorId||"")===String(me.id||"")&&Number(x.emailed||0)>0&&Number(x.created||0)>=since).length;
   if(emailedToday>=NOTE_EMAIL_MAX_PER_DAY){
    emailError="Email limit reached ("+NOTE_EMAIL_MAX_PER_DAY+" emailed notes per day). Your note was still shared on the site.";
    console.warn("[community] note email cap reached",{actorId:String(me&&me.id||""),actorRole:canEmailNotes(me)?"teacher":"student",recipientCount:recipients.length,emailedToday});
   } else {
    try{
     item._emailAll=!!resolved.emailAll;
     await sendNoteEmails(me,item,recipients);
     item.emailed=recipients.length;
     if(resolved.invalid) emailError=resolved.invalid+" email address"+(resolved.invalid===1?" was":"es were")+" invalid and skipped.";
    }catch(e){emailError=String(e.message||e).slice(0,160);console.error("Note email failed:",emailError)}
    delete item._emailAll;
   }
  } else if(resolved.blocked && resolved.entered){
   console.warn("[community] blocked note email request",{actorId:String(me&&me.id||""),actorRole:canEmailNotes(me)?"teacher":"student",requestedCount:resolved.requestedCount,emailAll:!!(b&& (b.emailAll===true||b.emailAll==="true"||b.emailAll==="all"))});
  } else if(resolved.entered && !resolved.blocked){
   if(resolved.invalid) emailError="No valid email address was found. Check the addresses and try again.";
   else if(resolved.emailAll) emailError="No registered student accounts were found to email.";
   else emailError="No valid email address was found. Check the addresses and try again.";
  }
 }
 data.items.unshift(item);if(data.items.length>400)data.items.length=400;
 await savePosts(data);
 const points=await auth.award(me.id,POINTS[type]);
 json(res,200,{item:publicPost(item),points,emailed:item.emailed,emailError});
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

async function handle(req,res,url){
 const u=new URL(url,"http://x"),p=u.pathname,m=req.method,view=u.searchParams.get("view");
 if(!/^\/api\/(community|leaderboard|reward)$/.test(p))return false;
 await auth.ensureLoaded();
 if(m==="POST"&&!/application\/json/i.test(req.headers["content-type"]||"")){json(res,415,{error:"Bad request"});return true}
 if(m==="POST"){ if(!sameOrigin(req)||!csrfOk(req)){ json(res,403,{error:"Security check failed. Please refresh and try again."}); return true; } }
 let b={};if(m==="POST"){try{b=await body(req)}catch(e){json(res,e&&e.status===413?413:400,{error:e&&e.status===413?"Request too large":"Bad request"});return true}}
 const me=await auth.who(req);
 if(p==="/api/community"&&view==="quiz"){await quiz.handle(req,res,me,url,b,m);return true}
 if(p==="/api/community"&&view==="pdf"){
  if(!me)return json(res,401,{error:"Please log in first"}),true;
  const data=await getPosts(),item=data.items.find(x=>x.id===String(u.searchParams.get("id")||""));
  if(!item||item.type!=="note"||!canSee(me,item))return json(res,404,{error:"Note not found."}),true;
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
  let visible=data.items.filter(x=>canSee(me,x));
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
