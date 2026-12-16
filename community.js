/* Student community: questions and answers, shared research notes (optionally
   emailed to classmates as an HTML document), activity points, the leaderboard,
   and the teacher-only prize record. */
const crypto=require("crypto"),auth=require("./auth.js"),mail=require("./mail.js"),quiz=require("./quiz.js"),pdf=require("./pdf.js"),SITE=require("./public/data/site.js");
const clean=s=>pdf.plain(s);

const json=(res,s,o)=>{res.writeHead(s,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(JSON.stringify(o))};
async function body(req){const pre=req.body;if(pre&&typeof pre==="object")return pre;if(typeof pre==="string"&&pre.trim())return JSON.parse(pre);let b="";for await(const c of req){b+=c;if(b.length>400000)throw 0}return JSON.parse(b||"{}")}
const rid=n=>crypto.randomBytes(n).toString("hex");
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const okEmail=e=>/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)&&e.length<=120;
const POINTS=SITE.points,PRIZE=SITE.prize.amount,CURRENCY=SITE.prize.currency,PRIZE_LABEL=SITE.prize.label,SITE_NAME=SITE.brand+" - "+SITE.tag;
const LEVELS=(SITE.levels||[]).slice().sort((a,b)=>b.min-a.min);
function levelFor(points){const n=Number(points)||0;return LEVELS.find(l=>n>=Number(l.min))||{id:"rising",name:"Rising",min:0};}

const RL=new Map();
function limited(k,max,ms){const n=Date.now(),a=(RL.get(k)||[]).filter(t=>n-t<ms);a.push(n);RL.set(k,a);return a.length>max}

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
 return (await auth.getUsers()).filter(u=>!auth.isTeacher(u))
  .map(u=>{const points=u.points|0,l=levelFor(points);return{id:u.id,name:u.name,form:Number(u.form)||0,points,level:{id:l.id,name:l.name,min:l.min}};})
  .sort((a,b)=>b.points-a.points||a.name.localeCompare(b.name));
}

async function resolveRecipients(me,b){
 const users=await auth.getUsers(),byEmail={};
 for(const u of users)if(u&&u.email)byEmail[String(u.email).toLowerCase()]=u;
 const mine=String(me&&me.email||"").toLowerCase();
 const emailAll=b.emailAll===true||b.emailAll==="true"||b.emailAll==="all";
 let wanted=[];
 let invalid=0;
 if(emailAll){
  wanted=users.filter(u=>!auth.isTeacher(u)).map(u=>u&&u.email).filter(Boolean);
 }else if(b.emailRecipients){
  const raw=String(b.emailRecipients).split(/[\s,;]+/).map(e=>e.trim().toLowerCase()).filter(Boolean);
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
  if(out.length>=60)break;
 }
 return {recipients:out, invalid, skippedUnregistered, emailAll, entered:!!(emailAll || String(b.emailRecipients||"").trim())};
}

function noteDocument(item,me){
 const body=clean(item.body);
 const blocks=body.split(/\n{2,}/).map(function(block){
  const lines=block.split("\n").map(l=>l.trimEnd()).filter(Boolean);
  if(!lines.length) return "";
  const allBullets=lines.length>1 && lines.every(l=>/^[-*]\s+/.test(l));
  if(allBullets){
   return "<ul>"+lines.map(l=>"<li>"+esc(l.replace(/^[-*]\s+/,""))+"</li>").join("")+"</ul>";
  }
  const heading=lines.length===1 && lines[0].length<=90 && !/[.:]$/.test(lines[0]) && !/\$/.test(lines[0]) && /^[A-Z0-9]/.test(lines[0]);
  if(heading) return "<h2 style=\"font-size:18px;margin:1rem 0 .4rem\">"+esc(lines[0])+"</h2>";
  return "<p>"+lines.map(l=>esc(l)).join("<br>")+"</p>";
 }).join("");
 const safeTitle=esc(item.title),safeAuthor=esc(item.authorName),safeSubject=esc(item.subject);
 return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+safeTitle+'</title></head><body style="font-family:Arial,Helvetica,sans-serif;max-width:720px;margin:32px auto;padding:0 16px;line-height:1.7;color:#1d2127">'
  +'<h1 style="margin:0 0 .4rem;line-height:1.25">'+safeTitle+'</h1><p style="color:#586070;margin:.2rem 0">'+safeSubject+' &middot; shared by '+safeAuthor+'</p>'
  +'<hr style="border:0;border-top:1px solid #d0d4da;margin:1.2rem 0">'+(blocks||"<p></p>")
  +'<hr style="border:0;border-top:1px solid #d0d4da;margin:1.2rem 0"><p style="color:#586070;font-size:12px">Shared on '+esc(SITE_NAME)+'. Reply to this email to ask '+safeAuthor+' a question.</p></body></html>';
}

async function sendNoteEmails(me,item,recipients){
 const plainBody=clean(item.body);
 const doc=noteDocument(item,me);
 const filename=(String(item.title).replace(/[^\w\- ]+/g,"").trim().slice(0,60)||"research-note")+".html";
 const preview=plainBody.length>4000?plainBody.slice(0,4000)+"\n\n[Full note is attached as an HTML document.]":plainBody;
 const sharer=String(item.authorName||"A classmate");
 const text="Hello,\n\n"+sharer+" shared a research note with you on "+SITE_NAME+".\n\nShared by: "+sharer+"\nTitle: "+item.title+"\nSubject: "+item.subject+"\n\n"+preview+"\n\n---\nShared on "+SITE_NAME+" by "+sharer+".";
 const sent=await mail.send({
  to:recipients,
  subject:"Research note shared by "+sharer+": "+item.title+" ("+item.subject+")",
  text,
  html:'<p>Hello,</p><p><b>'+esc(sharer)+'</b> shared a research note with you on '+esc(SITE_NAME)+'.</p><p style="color:#586070;margin:.2rem 0">Shared by: <b>'+esc(sharer)+'</b></p><h2 style="margin:.2rem 0">'+esc(item.title)+'</h2><p style="color:#586070">'+esc(item.subject)+'</p><div style="white-space:pre-wrap;line-height:1.6">'+esc(preview)+'</div><p style="margin-top:1rem;color:#586070">The full formatted note is attached as an HTML document. This note was shared by '+esc(sharer)+'.</p>',
  attachments:[{name:filename,content:Buffer.from(doc,"utf8").toString("base64")}]
 });
 if(!sent) throw new Error("Email is not set up on this server yet. Ask the administrator to set BREVO_API_KEY and MAIL_FROM.");
 return sent;
}

async function create(req,res,me,b){
 const type=b.type==="note"?"note":"question";
 const subject=String(b.subject||"").trim().slice(0,80);
 const title=String(b.title||"").trim().slice(0,160);
 const text=String(b.body||"").trim().slice(0,25000);
 if(!subject||!title||!text)return json(res,400,{error:"Please add a subject, a title and the explanation."});
 if(limited("post"+me.id,30,36e5))return json(res,429,{error:"You are posting too fast. Please take a short break."});
 const data=await getPosts();
 let form=Number(me.form)||0;
 if(!form){const requested=Number(b.form);if(SITE.forms.includes(requested)){await auth.setForm(me.id,requested);me.form=requested;form=requested;}}
 const item={id:rid(8),type,subject,title,body:text,form,authorId:me.id,authorName:me.name,created:Date.now(),answers:[],acceptedAnswerId:null,emailed:0};
 let emailError="";
 if(type==="note"){
  const resolved=await resolveRecipients(me,b);
  const recipients=resolved.recipients||[];
  if(recipients.length){
   if(limited("note"+me.id,10,36e5))return json(res,429,{error:"You can email notes to classmates up to 10 times an hour."});
   try{
    await sendNoteEmails(me,item,recipients);
    item.emailed=recipients.length;
    if(resolved.invalid) emailError=resolved.invalid+" email address"+(resolved.invalid===1?" was":"es were")+" invalid and skipped.";
   }catch(e){emailError=String(e.message||e).slice(0,160);console.error("Note email failed:",emailError)}
  } else if(resolved.entered){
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
 const postId=String(b.postId||""),text=String(b.body||"").trim().slice(0,12000);
 if(!postId||!text)return json(res,400,{error:"Please write your answer."});
 if(limited("ans"+me.id,40,36e5))return json(res,429,{error:"You are answering too fast. Please slow down."});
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
 if(!auth.isTeacher(me))return json(res,403,{error:"Only the teacher can award the "+PRIZE+" "+PRIZE_LABEL+" prize."});
 const data=await getRewards();
 if(m==="GET"){
  const list=(await students()).slice(0,20),quizWeek=await quiz.teacherWeek();
  const paid={};for(const r of data.items||[])if(r.kind==="quiz"&&r.weekKey&&r.studentId)paid[r.weekKey+"|"+r.studentId]=true;
  quizWeek.qualifiers=quizWeek.qualifiers.map(q=>Object.assign({},q,{paid:!!paid[quizWeek.weekKey+"|"+q.studentId]}));
  json(res,200,{amount:PRIZE,currency:CURRENCY,top:list[0]||null,leaderboard:list,history:(data.items||[]).slice(0,30),quiz:quizWeek});
  return;
 }
 if(b.kind==="quiz"||b.weekKey){
  const q=await quiz.qualifier(String(b.studentId||""),String(b.weekKey||""));
  if(!q)return json(res,400,{error:"That student did not qualify for the weekly quiz prize."});
  if((data.items||[]).some(r=>r.kind==="quiz"&&r.weekKey===q.weekKey&&r.studentId===q.studentId))return json(res,409,{error:"This weekly quiz prize has already been recorded."});
  const entry={id:rid(8),kind:"quiz",weekKey:q.weekKey,studentId:q.studentId,studentName:q.name,form:q.form,percent:q.percent,points:q.score,amount:PRIZE,currency:CURRENCY,byId:me.id,byName:me.name,note:String(b.note||"").trim().slice(0,200)||"Weekly quiz prize",at:Date.now()};
  data.items.unshift(entry);if(data.items.length>200)data.items.length=200;
  await saveRewards(data);
  json(res,200,{reward:entry});return;
 }
 const list=await students();
 const student=b.studentId?list.find(s=>s.id===String(b.studentId)):list[0];
 if(!student)return json(res,400,{error:"There is no student to reward yet."});
 if(student.points<=0)return json(res,400,{error:"The top student does not have any points yet."});
 const entry={id:rid(8),studentId:student.id,studentName:student.name,points:student.points,amount:PRIZE,currency:CURRENCY,byId:me.id,byName:me.name,note:String(b.note||"").trim().slice(0,200),at:Date.now()};
 data.items.unshift(entry);if(data.items.length>200)data.items.length=200;
 await saveRewards(data);
 json(res,200,{reward:entry});
}

async function handle(req,res,url){
 const u=new URL(url,"http://x"),p=u.pathname,m=req.method,view=u.searchParams.get("view");
 if(!/^\/api\/(community|leaderboard|reward)$/.test(p))return false;
 await auth.ensureLoaded();
 if(m==="POST"&&!/application\/json/.test(req.headers["content-type"]||"")){json(res,415,{error:"Bad request"});return true}
 let b={};if(m==="POST"){try{b=await body(req)}catch{json(res,400,{error:"Bad request"});return true}}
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
