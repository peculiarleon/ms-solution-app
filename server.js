/* Favour Solutions server: serves the site and answers /api/ask with Google Gemini.
   Linux/Mac:  GEMINI_API_KEY=your_key node server.js
   Windows (PowerShell):  $env:GEMINI_API_KEY="your_key"; node server.js
   Optional: GEMINI_MODEL (first choice), GEMINI_FALLBACK_MODELS (tried automatically when it runs out), GEMINI_THINKING, PORT. See gemini.js. Node 20+, run npm install first. */
const http=require("http"),fs=require("fs"),path=require("path");
function loadEnv(file){
 try{
  const text=fs.readFileSync(file,"utf8");
  for(const line of text.split(/\r?\n/)){
   const m=line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
   if(!m||process.env[m[1]]!==undefined)continue;
   let v=m[2]; if((v.startsWith('"')&&v.endsWith('"'))||(v.startsWith("'")&&v.endsWith("'"))) v=v.slice(1,-1);
   process.env[m[1]]=v;
  }
 }catch(e){ if(e&&e.code!=="ENOENT") console.warn("Could not load .env:",e.message); }
}
loadEnv(path.join(__dirname,".env"));
const {generate,MODEL}=require("./gemini.js"),auth=require("./auth.js"),community=require("./community.js");
const PUBLIC=path.join(__dirname,"public");
const PORT=process.env.PORT||3000,KEY=process.env.GEMINI_API_KEY;
const TYPES={".html":"text/html",".css":"text/css",".js":"text/javascript",".json":"application/json",".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".ico":"image/x-icon",".txt":"text/plain",".woff2":"font/woff2",".woff":"font/woff"};
const SYSTEM="You are Favour Solutions (ATGSS2026), a patient, kind and thorough tutor for Zambian secondary school students (ECZ O-Level syllabus, Forms 1-4). Write for a teenager in clear, simple English that suits the stated Form. Give a comprehensive, step-by-step explanation using these headings (## style) in this order: Definition (what it is, in plain words); Key Concepts (the main ideas, rules or formulas, each explained and why it matters); Step-by-Step Explanation (build understanding gradually, one idea at a time); Worked Examples (at least two, fully solved, showing every step, with familiar Zambian contexts such as kwacha, Lusaka, local markets or farming where natural); Common Mistakes to Avoid (and how to avoid each); Practice Questions (three questions of increasing difficulty, each followed by a complete worked answer); Quick Summary (3-5 bullet points). Stay within the school syllabus for the subject and form given. Be accurate: if you are unsure of a fact, say so instead of guessing. If the question is off-topic or unsafe, politely steer back to school topics. Write ALL mathematics in LaTeX: use $...$ for inline maths and $$...$$ on its own lines for displayed formulas, with \\frac{a}{b} for fractions, \\times, \\div, \\sqrt{}, x^{2} and so on, so it can be typeset properly. Never write a fraction like 1/2 as plain text inside a formula. Do not use LaTeX for ordinary words or for subjects without maths. Use short paragraphs, **bold** for key terms, and simple lists. Do not use horizontal rules.";
const hits=new Map(),cache=new Map();
function limited(ip){const n=Date.now(),a=(hits.get(ip)||[]).filter(t=>n-t<60000);a.push(n);hits.set(ip,a);return a.length>15}
async function readBody(req,limit){
 const pre=req.body;
 if(pre&&typeof pre==="object")return pre;
 if(typeof pre==="string"&&pre)return pre;
 let b="";for await(const c of req){b+=c;if(b.length>limit)break}
 return b;
}
async function readJson(req,limit){const raw=await readBody(req,limit);if(raw&&typeof raw==="object")return raw;return JSON.parse(raw)}
function geminiError(e){
 return e.status===429?"Gemini is busy or the free-tier limit was reached. Please try again in a minute"
  :e.status===404?"Gemini model not found. Check the GEMINI_MODEL setting (run: node tools/test-gemini.js)"
  :(e.status===400||e.status===401||e.status===403)?"Gemini rejected the request ("+String(e.message).slice(0,140)+"). Check GEMINI_API_KEY and GEMINI_MODEL"
  :e.status===422||e.status===0?e.message
  :"Could not get an answer from Gemini ("+String(e.message).slice(0,160)+")";
}
function aiGuard(req,res){
 if(!KEY){sendJSON(res,503,{error:"AI is not configured on this server. Set GEMINI_API_KEY"});return false}
 if(limited((req.socket&&req.socket.remoteAddress)||"")){sendJSON(res,429,{error:"Too many requests, please wait a minute"});return false}
 return true;
}
async function ask(req,res){
 if(!aiGuard(req,res))return;
 let j;try{j=await readJson(req,5000)}catch{return sendJSON(res,400,{error:"Bad request"})}
 const q=String(j.question||"").slice(0,500).trim();if(!q)return sendJSON(res,400,{error:"Empty question"});
 const ctx=(j.subject?"Subject: "+String(j.subject).slice(0,60)+". ":"")+(j.form?"Form "+String(j.form).slice(0,1)+". ":"");
 const ck=ctx+q,hit=cache.get(ck);if(hit&&!j.fresh&&Date.now()-hit.t<864e5)return sendJSON(res,200,{answer:hit.a,cached:true});
 try{const answer=await generate({system:SYSTEM,user:ctx+q,maxOutputTokens:8192,temperature:0.6});cache.set(ck,{a:answer,t:Date.now()});if(cache.size>300)cache.delete(cache.keys().next().value);sendJSON(res,200,{answer})}
 catch(e){console.error("Gemini error:",e.status===undefined?"":e.status,e.message);sendJSON(res,e.status===429?429:502,{error:geminiError(e)})}
}
async function explain(req,res){
 if(!aiGuard(req,res))return;
 let j;try{j=await readJson(req,5000)}catch{return sendJSON(res,400,{error:"Bad request"})}
 const p=typeof j.prompt==="string"?j.prompt.trim().slice(0,500):"";if(!p)return sendJSON(res,400,{error:"Empty prompt"});
 const ctx=(j.subject?"Subject: "+String(j.subject).slice(0,60)+". ":"")+(j.form?"Form "+String(j.form).slice(0,1)+". ":"");
 const ck="explain:"+ctx+p,hit=cache.get(ck);if(hit&&Date.now()-hit.t<864e5)return sendJSON(res,200,{explanation:hit.a,cached:true});
 try{const explanation=await generate({system:SYSTEM,user:ctx+p,maxOutputTokens:8192,temperature:0.6});cache.set(ck,{a:explanation,t:Date.now()});if(cache.size>300)cache.delete(cache.keys().next().value);sendJSON(res,200,{explanation})}
 catch(e){console.error("Gemini error:",e.status===undefined?"":e.status,e.message);sendJSON(res,e.status===429?429:502,{error:geminiError(e)})}
}
function sendJSON(res,s,o){res.writeHead(s,{"Content-Type":"application/json"});res.end(JSON.stringify(o))}
function handler(req,res){
 if(req.method==="POST"&&(req.url||"").split("?")[0]==="/api/ask")return ask(req,res);
 if(req.method==="POST"&&(req.url||"").split("?")[0]==="/api/explain")return explain(req,res);
 if(/^\/api\/(community|leaderboard|reward)(\?|$)/.test(req.url||""))return Promise.resolve(community.handle(req,res,req.url)).then(h=>{if(!h)return sendJSON(res,404,{error:"Not found"})}).catch(e=>{console.error("community api error:",e&&e.stack||e);if(!res.headersSent)sendJSON(res,500,{error:"Server error. Please try again."})});
 if((req.url||"").startsWith("/api/"))return Promise.resolve(auth.handle(req,res,req.url)).then(h=>{if(!h)return sendJSON(res,404,{error:"Not found"})}).catch(e=>{console.error("api error:",e&&e.stack||e);if(!res.headersSent)sendJSON(res,500,{error:"Server error. Please try again."})});
 let p=decodeURIComponent((req.url||"/").split("?")[0]);
 if(p.endsWith("/"))p+="index.html";
 const rel=path.normalize(p).replace(/^[/\\]+/,"");
 let f=path.join(PUBLIC,rel);
 if(rel.startsWith("..")||!f.startsWith(PUBLIC)){res.writeHead(404);return res.end("Not found")}
 const top=rel.split(/[/\\]/)[0];
 if(top.startsWith(".")){res.writeHead(404);return res.end("Not found")}
 const asset=["css","js","data","vendor"].includes(top)||!!path.extname(rel);
 if(!asset)f=path.join(PUBLIC,"index.html");
 fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);return res.end("Not found")}res.writeHead(200,{"Content-Type":TYPES[path.extname(f)]||"application/octet-stream"});res.end(d)})
}
module.exports=handler;

if(require.main===module)http.createServer(handler).listen(PORT,()=>{console.log("Favour Solutions running at http://localhost:"+PORT+(KEY?"  (model: "+MODEL+")":"  (AI off: add GEMINI_API_KEY to the .env file)"));
 const em=require("./mail.js").status();console.log("Email for password resets: "+(em.ok?em.reason:"NOT set up. "+em.reason+". Reset links will be printed here instead"))});
