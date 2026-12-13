/* Accounts, password reset by email, and saved work (kept 7 days).
   Persists to Supabase REST API when SUPABASE_URL + SUPABASE_SERVICE_KEY are set (survives Render restarts),
   otherwise falls back to the local storage/ folder. */
const fs=require("fs"),os=require("os"),path=require("path"),crypto=require("crypto"),{promisify}=require("util"),mail=require("./mail.js");
const scrypt=promisify(crypto.scrypt);
const DIR=process.env.VERCEL?path.join(os.tmpdir(),"ms-storage"):path.join(__dirname,"storage");try{fs.mkdirSync(DIR,{recursive:true})}catch{}
const load=(n,d)=>{try{return JSON.parse(fs.readFileSync(path.join(DIR,n),"utf8"))}catch{return d}};
const storeLocal=(n,o)=>{try{const f=path.join(DIR,n);fs.writeFileSync(f+".tmp",JSON.stringify(o));fs.renameSync(f+".tmp",f)}catch{}};

let users=load("users.json",{}),resets=load("resets.json",{}),saved=load("saved.json",{});
const DAY=864e5,SAVE_DAYS=7,SESSION_DAYS=30,sha=s=>crypto.createHash("sha256").update(s).digest("hex"),rid=n=>crypto.randomBytes(n).toString("hex");

/* Login sessions are signed, self-contained tokens. Every serverless function can
   verify a login by itself, without reading a sessions file shared between them. */
const SECRET=String(process.env.AUTH_SECRET||process.env.SUPABASE_SERVICE_KEY||process.env.GEMINI_API_KEY||"favour-solutions-local-secret");
const sign=s=>crypto.createHmac("sha256",SECRET).update(s).digest("hex");
function makeToken(u){const data=[u.id,Date.now()+SESSION_DAYS*DAY,u.sv||0].join(".");return data+"."+sign(data)}
function readToken(t){
 const p=String(t||"").split(".");if(p.length!==4)return null;
 const want=sign(p[0]+"."+p[1]+"."+p[2]);
 if(p[3].length!==want.length||!crypto.timingSafeEqual(Buffer.from(p[3]),Buffer.from(want)))return null;
 if(!/^\d+$/.test(p[1])||Number(p[1])<Date.now())return null;
 return{uid:p[0],sv:Number(p[2])};
}

/* Cloud persistence via Supabase REST API (no npm packages required) */
const sbUrl=()=>String(process.env.SUPABASE_URL||"").trim().replace(/\/$/,"");
const sbKey=()=>String(process.env.SUPABASE_SERVICE_KEY||"").trim();
const useCloud=()=>Boolean(sbUrl()&&sbKey());
const sbHeaders=()=>({"apikey":sbKey(),"Authorization":"Bearer "+sbKey(),"Content-Type":"application/json","Prefer":"resolution=merge-duplicates"});

let syncQueue=Promise.resolve(),cloudLoaded=false,cloudLoading=null,lastLoad=0;
function store(name,obj){
 storeLocal(name,obj);
 if(!useCloud()||!cloudLoaded)return Promise.resolve();
 const key=name.replace(/\.json$/,""),payload=JSON.stringify({key,value:obj,updated_at:new Date().toISOString()});
 syncQueue=syncQueue.then(()=>fetch(sbUrl()+"/rest/v1/kv_store?on_conflict=key",{method:"POST",headers:sbHeaders(),body:payload})
  .then(async r=>{if(!r.ok)console.error("Supabase save failed ("+key+"):",r.status,await r.text())})
  .catch(e=>console.error("Supabase network error ("+key+"):",e.message)));
 return syncQueue;
}
async function ensureLoaded(){
 if(!useCloud())return;
 if(cloudLoaded&&Date.now()-lastLoad<10000)return;
 if(cloudLoading){await cloudLoading;return}
 cloudLoading=(async()=>{
  try{
   const r=await fetch(sbUrl()+"/rest/v1/kv_store?select=key,value",{headers:sbHeaders()});
   if(!r.ok)throw new Error("HTTP "+r.status+" "+(await r.text()));
   const rows=await r.json(),map={};
   for(const row of rows)if(row&&row.key)map[row.key]=row.value||{};
   cloudLoaded=true;lastLoad=Date.now();
   if(map.users)users=map.users;else if(Object.keys(users).length)store("users.json",users);
   if(map.resets)resets=map.resets;
   if(map.saved)saved=map.saved;
   console.log("Loaded persistent auth store from Supabase ("+Object.keys(users).length+" users)");
  }catch(e){console.error("Could not load Supabase store:",e.message)}
  finally{cloudLoading=null}
 })();
 await cloudLoading;
}
ensureLoaded();

/* Shared access for the community/rewards modules. */
async function read(name,dflt){
 const key=String(name).replace(/\.json$/,"");
 if(useCloud()){
  try{
   const r=await fetch(sbUrl()+"/rest/v1/kv_store?select=value&key=eq."+encodeURIComponent(key),{headers:sbHeaders()});
   if(r.ok){const rows=await r.json();if(rows.length&&rows[0].value!=null)return rows[0].value}
  }catch(e){console.error("Supabase read error ("+key+"):",e.message)}
 }
 return load(key+".json",dflt);
}
const teacherEmail=()=>String(process.env.TEACHER_EMAIL||"peculiarleonard@gmail.com").trim().toLowerCase();
function isTeacher(u){return Boolean(u&&u.email&&String(u.email).toLowerCase()===teacherEmail())}
function getUsers(){return users}
function userById(id){return Object.values(users).find(u=>u.id===id)||null}
async function award(id,n){const u=userById(id);if(!u)return null;u.points=Math.max(0,(u.points|0)+n);await store("users.json",users);return u.points}

const hits=new Map();function limit(k,max,ms){const n=Date.now(),a=(hits.get(k)||[]).filter(t=>n-t<ms);a.push(n);hits.set(k,a);return a.length>max}
function purge(){const n=Date.now();let c=false;
 for(const k in resets)if(resets[k].exp<n){delete resets[k];c=true}
 for(const u in saved){const k=saved[u].filter(i=>i.expires>n);if(k.length!==saved[u].length){saved[u]=k;c=true}if(!k.length){delete saved[u];c=true}}
 if(c){store("resets.json",resets);store("saved.json",saved)}}
purge();setInterval(purge,36e5).unref();
const json=(res,s,o,h)=>{res.writeHead(s,Object.assign({"Content-Type":"application/json","Cache-Control":"no-store"},h||{}));res.end(JSON.stringify(o))};
async function body(req){const pre=req.body;if(pre&&typeof pre==="object")return pre;if(typeof pre==="string"&&pre.trim())return JSON.parse(pre);let b="";for await(const c of req){b+=c;if(b.length>60000)throw 0}return JSON.parse(b||"{}")}
const cookie=req=>((req.headers.cookie||"").match(/(?:^|;\s*)fs_session=([A-Za-z0-9._-]+)/)||[])[1];
const secure=()=>/^https:/.test(process.env.PUBLIC_URL||"")?"; Secure":"";
const setC=t=>({"Set-Cookie":"fs_session="+(t||"")+"; HttpOnly; SameSite=Lax; Path=/; Max-Age="+(t?SESSION_DAYS*86400:0)+secure()});
function who(req){const t=readToken(cookie(req));if(!t)return null;const u=Object.values(users).find(x=>x.id===t.uid);if(!u||(u.sv||0)!==t.sv)return null;return u}
function start(res,u){return setC(makeToken(u))}
const pub=u=>({id:u.id,name:u.name,email:u.email,points:u.points||0,form:u.form||0,teacher:isTeacher(u)}),okEmail=e=>/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)&&e.length<=120;
async function hash(pw,salt){return(await scrypt(pw,salt,64)).toString("hex")}
async function handle(req,res,url){
 const u=new URL(url,"http://x"),p=u.pathname,ip=req.socket.remoteAddress,m=req.method;
 if(!/^\/api\/(register|login|logout|me|forgot|reset|saved)$/.test(p))return false;
 await ensureLoaded();
 if(m==="POST"||m==="DELETE"){if(m==="POST"&&!/application\/json/.test(req.headers["content-type"]||"")){json(res,415,{error:"Bad request"});return true}}
 let b={};if(m==="POST"){try{b=await body(req)}catch{json(res,400,{error:"Bad request"});return true}}
 const me=who(req);
 if(p==="/api/me"){json(res,200,{user:me?pub(me):null});return true}
 if(p==="/api/register"&&m==="POST"){
  const name=String(b.name||"").trim().slice(0,60),email=String(b.email||"").trim().toLowerCase(),pw=String(b.password||"");
  if(!name)return json(res,400,{error:"Please enter your name"}),true;
  if(!okEmail(email))return json(res,400,{error:"Please enter a valid email address"}),true;
  if(pw.length<8)return json(res,400,{error:"Your password must have at least 8 characters"}),true;
  const form=Number(b.form),safeForm=form>=1&&form<=4?form:0;
  if(limit("reg"+ip,10,36e5))return json(res,429,{error:"Too many attempts. Please try again later"}),true;
  if(users[email])return json(res,409,{error:"An account with this email already exists. Please log in"}),true;
  const salt=rid(16),us={id:rid(8),name,email,salt,hash:await hash(pw,salt),created:Date.now(),sv:0,points:0,form:safeForm};users[email]=us;await store("users.json",users);
  json(res,200,{user:pub(us)},start(res,us));return true}
 if(p==="/api/login"&&m==="POST"){
  if(limit("login"+ip,10,6e4))return json(res,429,{error:"Too many attempts. Please wait a minute and try again"}),true;
  const email=String(b.email||"").trim().toLowerCase(),us=users[email],pw=String(b.password||"");
  const good=us&&crypto.timingSafeEqual(Buffer.from(await hash(pw,us.salt),"hex"),Buffer.from(us.hash,"hex"));
  if(!good)return json(res,401,{error:"Incorrect email or password"}),true;
  json(res,200,{user:pub(us)},start(res,us));return true}
 if(p==="/api/logout"&&m==="POST"){json(res,200,{ok:true},setC(""));return true}
 if(p==="/api/forgot"&&m==="POST"){
  const email=String(b.email||"").trim().toLowerCase();
  if(limit("forgot"+ip,5,6e5))return json(res,429,{error:"Too many requests. Please try again in a few minutes"}),true;
  let later=null,us=users[email];
  if(us){
   for(const k in resets)if(resets[k].email===email)delete resets[k];
   const t=rid(32);resets[sha(t)]={email,exp:Date.now()+36e5};await store("resets.json",resets);
   const link=(process.env.PUBLIC_URL||"http://localhost:"+(process.env.PORT||3000)).replace(/\/$/,"")+"/?reset="+t;
   const esc=s=>s.replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
   later=()=>mail.send({to:email,subject:"Reset your Favour Solutions password",text:"Hello "+us.name+",\nOpen this link to choose a new password (valid for 1 hour):\n"+link+"\nIf you did not ask for this, you can ignore this email.",
    html:'<div style="font-family:Arial,sans-serif;max-width:520px"><h2>Favour Solutions - ATGSS2026</h2><p>Hello '+esc(us.name)+',</p><p>We received a request to reset your password. Click the button below to choose a new one. The link works for 1 hour.</p><p><a href="'+link+'" style="background:#2b59d9;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">Reset my password</a></p><p>If the button does not work, copy this link into your browser:<br>'+link+'</p><p>If you did not ask for this, you can safely ignore this email.</p></div>'}).catch(e=>console.error("Could not send reset email:",e.message));
  }
  json(res,200,{ok:true});
  if(later)later();
  return true}
 if(p==="/api/reset"&&m==="POST"){
  if(limit("reset"+ip,10,6e5))return json(res,429,{error:"Too many attempts. Please try again later"}),true;
  const k=sha(String(b.token||"")),r=resets[k],pw=String(b.password||"");
  if(!r||r.exp<Date.now())return json(res,400,{error:"This reset link has expired or was already used. Please request a new one"}),true;
  if(pw.length<8)return json(res,400,{error:"Your password must have at least 8 characters"}),true;
  const us=users[r.email];if(!us)return json(res,400,{error:"Account not found"}),true;
  us.salt=rid(16);us.hash=await hash(pw,us.salt);us.sv=(us.sv||0)+1;delete resets[k];
  await store("users.json",users);await store("resets.json",resets);
  json(res,200,{ok:true});return true}
 if(p==="/api/saved"){
  if(!me)return json(res,401,{error:"Please log in first"}),true;
  purge();const list=saved[me.id]||[];
  if(m==="GET"){json(res,200,{items:list.slice().sort((a,c)=>c.savedAt-a.savedAt),days:SAVE_DAYS});return true}
  if(m==="POST"){
   const key=String(b.key||"").slice(0,200),title=String(b.title||"").slice(0,160),meta=String(b.meta||"").slice(0,160),answer=b.answer?String(b.answer).slice(0,24000):"";
   if(!key||!title)return json(res,400,{error:"Nothing to save"}),true;
   const n=Date.now(),it={id:rid(6),key,title,meta,answer,savedAt:n,expires:n+SAVE_DAYS*DAY},i=list.findIndex(x=>x.key===key);
   if(i>-1)list.splice(i,1);list.push(it);while(list.length>30)list.shift();saved[me.id]=list;await store("saved.json",saved);
   json(res,200,{item:it});return true}
  if(m==="DELETE"){const id=u.searchParams.get("id");saved[me.id]=list.filter(x=>x.id!==id);await store("saved.json",saved);json(res,200,{ok:true});return true}}
 json(res,405,{error:"Not allowed"});return true}
module.exports={handle,ensureLoaded,who,store,read,award,getUsers,userById,isTeacher,teacherEmail};
