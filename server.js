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
const {generateText,generateContent,MODEL,LIGHT,DEEP,IMAGE,IMAGE_FALLBACK}=require("./gemini.js"),auth=require("./auth.js"),community=require("./community.js");
const PUBLIC=path.join(__dirname,"public");
const PORT=process.env.PORT||3000,KEY=()=>process.env.GEMINI_API_KEY;
const TYPES={".html":"text/html",".css":"text/css",".js":"text/javascript",".json":"application/json",".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".ico":"image/x-icon",".txt":"text/plain",".woff2":"font/woff2",".woff":"font/woff"};
const SYSTEM="You are Favour Solutions (ATGSS2026), a patient, kind and thorough tutor for Zambian secondary school students (ECZ O-Level syllabus, Forms 1-4). Write for a teenager in clear, simple English that suits the stated Form. Give a comprehensive, step-by-step explanation using these headings (## style) in this order: Definition (what it is, in plain words); Key Concepts (the main ideas, rules or formulas, each explained and why it matters); Step-by-Step Explanation (build understanding gradually, one idea at a time); Worked Examples (at least two, fully solved, showing every step, with familiar Zambian contexts such as kwacha, Lusaka, local markets or farming where natural); Common Mistakes to Avoid (and how to avoid each); Practice Questions (three questions of increasing difficulty, each followed by a complete worked answer); Quick Summary (3-5 bullet points). Stay within the school syllabus for the subject and form given. Be accurate: if you are unsure of a fact, say so instead of guessing. If the question is off-topic or unsafe, politely steer back to school topics. Write ALL mathematics in LaTeX: use $...$ for inline maths and $$...$$ on its own lines for displayed formulas, with \\frac{a}{b} for fractions, \\times, \\div, \\sqrt{}, x^{2} and so on, so it can be typeset properly. Never write a fraction like 1/2 as plain text inside a formula. Do not use LaTeX for ordinary words or for subjects without maths. Use short paragraphs, **bold** for key terms, and simple lists. Do not use horizontal rules.";
const SYSTEM_DIAGRAM="You are Favour Solutions (ATGSS2026), a patient tutor for Zambian secondary school students (ECZ O-Level syllabus, Forms 1-4). Return ONLY a single valid SVG diagram. No markdown fences, no explanation outside the SVG. Use viewBox='0 0 760 420', width='100%', readable labels, clear shapes/arrows, and high contrast. Keep it simple and educational. Do not include scripts, external images, or foreignObject.";
const hits=new Map(),cache=new Map(),diagramCache=new Map(),diagramHits=new Map();
const DIAGRAM_RE=/\b(diagram|draw|sketch|graph\w*|plot|figure|illustration|illustrate|label(?:led|ed)?\s+(?:diagram|figure|graph|drawing)|flow\s*chart|pie\s*chart|bar\s*chart|number\s*line|coordinate\s*plane|tree\s*diagram|venn\s*diagram|cross[- ]section|schematic|blueprint)\b/i;
const VISUAL_TOPIC_RE=/\b(angle|triangle|quadrilateral|rectangle|square|parallelogram|trapez(?:ium|oid)|rhombus|kite|polygon|circle|radius|diameter|circumference|chord|arc|sector|segment|tangent|cube|cuboid|cylinder|cone|sphere|prism|pyramid|net\s+of|bearing|locus|loci|construction|bisect(?:or|ion)?|symmetry|reflection|rotation|translation|enlargement|transformation|congruent|similar\s+(?:shape|triangle)|coordinate|cartesian|x-?axis|y-?axis|gradient|intercept|linear\s+graph|quadratic\s+graph|simultaneous\s+graph|vector|circuit|series\s+circuit|parallel\s+circuit|resistor|ammeter|voltmeter|battery|cell|switch|magnet(?:ic|ism)?|electromagnet|ray\s+diagram|lens|mirror|refraction|reflection\s+of\s+light|wave|transverse|longitudinal|pendulum|pulley|lever|inclined\s+plane|free[- ]body|force\s+diagram|equilibrium\s+of\s+forces|moment|pressure|hydraulic|heart|lung|digestive\s+system|respiratory\s+system|circulatory\s+system|excretory\s+system|reproductive\s+system|skeleton|eye|ear|brain|neuron|leaf|flower|root|stem|plant\s+cell|animal\s+cell|microscope|photosynthesis|food\s+chain|food\s+web|water\s+cycle|carbon\s+cycle|nitrogen\s+cycle|rock\s+cycle|volcano|earthquake|soil\s+profile|weather|climate\s+graph|map|scale\s+drawing|plan\s+and\s+elevation)\b/i;
const PLAIN_MATH_RE=/^\s*(?:simplify|solve|calculate|evaluate|factoris(?:e|e)|expand|find\s+the\s+value\s+of|what\s+is)\s+[\d\s+\-*/=^().xya-z]+\s*[?.]?\s*$/i;
const DEEP_RE=/\b(explain|explanation|step[- ]by[- ]step|in detail|detailed|why|how|worked example|teach me|break down|compare|derive|show me how)\b/i;
function limited(ip){const n=Date.now(),a=(hits.get(ip)||[]).filter(t=>n-t<60000);a.push(n);hits.set(ip,a);return a.length>15}
function limitedDiagram(ip){const n=Date.now(),k="d:"+ip,a=(diagramHits.get(k)||[]).filter(t=>n-t<60000);a.push(n);diagramHits.set(k,a);return a.length>4}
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
  :e.status===404?"The AI model was not found. Check the GEMINI_*_MODEL settings (run: node tools/test-gemini.js)"
  :(e.status===400||e.status===401||e.status===403)?"The AI request was rejected ("+String(e.message).slice(0,140)+"). Check GEMINI_API_KEY and model settings"
  :e.status===422||e.status===0?e.message
  :"Could not get an answer from Gemini ("+String(e.message).slice(0,160)+")";
}
function safeError(e,fallback){
 if(!e)return fallback;
 if(e.status===429||e.status===422||e.status===0||(e.status>=400&&e.status<500))return geminiError(e);
 return fallback;
}
function aiGuard(req,res){
 if(!KEY()){sendJSON(res,503,{error:"AI is not configured on this server. Set GEMINI_API_KEY in .env or your host settings."});return false}
 if(limited((req.socket&&req.socket.remoteAddress)||"")){sendJSON(res,429,{error:"Too many requests, please wait a minute"});return false}
 return true;
}
function wantsDiagram(j,q,subject){
 const text=String(q||"");
 if(j&&j.diagram===true) return true;
 if(DIAGRAM_RE.test(text)) return true;
 // Auto-detect visual topics, but skip plain arithmetic/algebra-only prompts.
 if(PLAIN_MATH_RE.test(text)) return false;
 if(VISUAL_TOPIC_RE.test(text)) return true;
 // Some subjects are visual when the question asks to describe/label/structure/process.
 const s=String(subject||"").toLowerCase();
 if(/\b(draw|label|structure|parts?\s+of|process\s+of|stages?\s+of|life\s+cycle)\b/i.test(text) && /\b(biology|science|physics|geography|agric|design|technology|computer)\b/.test(s)) return true;
 return false;
}
function pickTextModel(q,forceDeep){
 const text=String(q||"");
 const deep=!!forceDeep||text.length>320||DEEP_RE.test(text);
 const primary=deep?(DEEP||LIGHT||MODEL):(LIGHT||MODEL);
 const alt=deep?(LIGHT||MODEL):(DEEP||MODEL);
 return {tier:deep?"deep":"light",models:[primary,alt]};
}
function trimCache(map,max){if(map.size>max)map.delete(map.keys().next().value)}
function esc(s){return String(s==null?"":s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]))}
function cleanSvg(raw){
 let s=String(raw||"").trim().replace(/^```(?:svg|xml)?\s*/i,"").replace(/\s*```$/,"");
 const m=s.match(/<svg[\s\S]*?<\/svg>/i); if(m)s=m[0];
 if(!/^<svg[\s\S]*<\/svg>$/i.test(s))return "";
 s=s.replace(/<script[\s\S]*?<\/script>/gi,"").replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi,"").replace(/\s(?:xlink:)?href\s*=\s*("\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi,"");
 if(!/viewBox\s*=/.test(s))s=s.replace(/<svg/i,'<svg viewBox="0 0 760 420"');
 if(!/width\s*=/.test(s))s=s.replace(/<svg/i,'<svg width="100%"');
 if(!/height\s*=/.test(s))s=s.replace(/<svg/i,'<svg height="auto"');
 if(s.length>120000)return "";
 return s;
}
function fallbackSvg(q,subject){
 const title=esc(String(q||"Diagram").slice(0,90));
 const sub=esc(String(subject||"Favour Solutions"));
 const lines=String(q||"").replace(/[^\w\s,+\-().:/]/g," ").split(/\s+/).filter(Boolean).slice(0,18);
 const row1=esc(lines.slice(0,6).join(" ")); const row2=esc(lines.slice(6,12).join(" ")); const row3=esc(lines.slice(12,18).join(" "));
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 360" width="100%" height="auto" role="img" aria-label="Diagram placeholder">'
  +'<rect x="10" y="10" width="740" height="340" rx="18" fill="#f7f9fc" stroke="#8aa4d6" stroke-width="2"/>'
  +'<text x="380" y="52" text-anchor="middle" font-family="Arial,sans-serif" font-size="24" fill="#1f3f7a">'+sub+' diagram</text>'
  +'<text x="380" y="86" text-anchor="middle" font-family="Arial,sans-serif" font-size="16" fill="#334">'+title+'</text>'
  +'<rect x="70" y="130" width="180" height="90" rx="12" fill="#eaf1ff" stroke="#4f7bd9" stroke-width="2"/>'
  +'<text x="160" y="182" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" fill="#1f3f7a">Given</text>'
  +'<rect x="290" y="130" width="180" height="90" rx="12" fill="#eefaf0" stroke="#4ca26a" stroke-width="2"/>'
  +'<text x="380" y="182" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" fill="#1f5a2f">Steps</text>'
  +'<rect x="510" y="130" width="180" height="90" rx="12" fill="#fff6e6" stroke="#d9a23a" stroke-width="2"/>'
  +'<text x="600" y="182" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" fill="#7a4a00">Result</text>'
  +'<line x1="250" y1="175" x2="290" y2="175" stroke="#556" stroke-width="2.5"/><polygon points="290,175 282,170 282,180" fill="#556"/>'
  +'<line x1="470" y1="175" x2="510" y2="175" stroke="#556" stroke-width="2.5"/><polygon points="510,175 502,170 502,180" fill="#556"/>'
  +'<text x="380" y="270" text-anchor="middle" font-family="Arial,sans-serif" font-size="15" fill="#445">'+row1+'</text>'
  +'<text x="380" y="295" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" fill="#556">'+row2+'</text>'
  +'<text x="380" y="318" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" fill="#556">'+row3+'</text>'
  +'</svg>';
}
async function maybeDiagram(q,ctx,ip,opts){
 opts=opts||{};
 const ck="diag:"+ctx+String(q||"").toLowerCase().trim().slice(0,300);
 const hit=diagramCache.get(ck); if(hit&&!opts.fresh&&hit.exp>Date.now())return {diagram:hit.d,cached:true,diagramNotice:hit.n||"",diagramSource:hit.s||"cache"};
 if(limitedDiagram(ip||""))return {diagram:fallbackSvg(q,ctx),diagramNotice:"Diagram limit reached for now (to protect quota). Showing a simple fallback diagram.",diagramSource:"fallback-limit"};
 const primary=String(IMAGE||"").trim();
 const secondary=String(IMAGE_FALLBACK||"").trim();
 const models=[];
 [primary,secondary].forEach(function(m){ if(m && models.indexOf(m)===-1) models.push(m); });
 if(!models.length){const fb={kind:"svg",svg:fallbackSvg(q,ctx),alt:String(q).slice(0,120)}; return {diagram:fb,diagramNotice:"Diagram model is not configured (GEMINI_IMAGE_MODEL). Showing a simple fallback diagram instead.",diagramSource:"fallback-config"}}
 const prompt="Create a clear, educational, well-labelled diagram for this tutoring request.\n"
  +"Syllabus/level: ECZ O-Level (Zambia), "+(ctx||"General subject/form not specified")+".\n"
  +"Topic/question: "+String(q||"").slice(0,500)+"\n"
  +"Visual instructions: show the main parts/steps/relationships with short readable labels; use simple layout, high contrast, arrows where helpful; keep text minimal and accurate; no decorative clutter.";
 const errors=[];
 for(let i=0;i<models.length;i++){
  const model=models[i];
  const rem=opts.deadline?(opts.deadline-Date.now()):Infinity;
  const minMs = i===0 ? 8000 : 6000;
  if(rem < minMs){
   errors.push(model+": skipped (insufficient time budget)");
   console.warn("Diagram skipped for "+model+": only "+Math.max(0,Math.round(rem))+"ms left");
   continue;
  }
  try{
   const out=await generateContent({system:SYSTEM_DIAGRAM,user:prompt,maxOutputTokens:2048,temperature:0.2,model:model,models:[model],image:true,responseModalities:["TEXT","IMAGE"],deadline:opts.deadline});
   const image=(out.images||[])[0];
   const notice = i>0 ? "Primary diagram model was unavailable; used fallback image model." : "";
   if(image&&image.data){const d={kind:"image",mimeType:image.mimeType||"image/png",data:image.data,alt:String(q).slice(0,120)}; diagramCache.set(ck,{d,t:Date.now(),exp:Date.now()+864e5,s:"image",n:notice}); trimCache(diagramCache,120); return {diagram:d,diagramSource:"image",model:out.model,diagramNotice:notice,diagramAttempts:errors.concat([model+": success(image)"])}}
   const svg=cleanSvg(out.text||"");
   if(svg){const d={kind:"svg",svg:svg,alt:String(q).slice(0,120)}; diagramCache.set(ck,{d,t:Date.now(),exp:Date.now()+864e5,s:"svg",n:notice}); trimCache(diagramCache,120); return {diagram:d,diagramSource:"model-svg",model:out.model,diagramNotice:notice,diagramAttempts:errors.concat([model+": success(svg)"])}}
   throw Object.assign(new Error("Diagram model returned no usable diagram"),{status:502});
  }catch(e){
   const reason=(e&&e.status===429)?"quota/rate-limit":(e&&e.status===0?"timeout/network":"error");
   errors.push(model+": "+reason+" ("+String(e&&e.status===undefined?"":e.status)+")");
   console.error("Diagram model "+model+" failed:",e&&e.status===undefined?"":e.status,String(e&&e.message||e).slice(0,180));
   const canFallback = i < models.length-1;
   if(canFallback){
    const remAfter=opts.deadline?(opts.deadline-Date.now()):Infinity;
    if(remAfter < 6000){ errors.push((models[i+1]||"fallback")+": skipped (insufficient time budget)"); break; }
    continue; // try secondary on 429/quota/transient/timeout/other failure
   }
  }
 }
 const fb={kind:"svg",svg:fallbackSvg(q,ctx),alt:String(q).slice(0,120)};
 const hadQuota=errors.some(function(x){return /quota|rate-limit/.test(x)});
 const hadTimeout=errors.some(function(x){return /timeout|insufficient time/.test(x)});
 const notice=hadQuota?"Diagram image models were unavailable or quota-limited. Showing a simple fallback diagram instead.":(hadTimeout?"Diagram image generation ran out of time. Showing a simple fallback diagram instead.":"A generated image diagram was not available right now. Showing a simple fallback diagram instead.");
 // Cache fallbacks briefly (not 24h) so quota/model recovery is picked up.
 diagramCache.set(ck,{d:fb,t:Date.now(),exp:Date.now()+((hadQuota||hadTimeout)?5*60000:10*60000),s:"fallback",n:notice}); trimCache(diagramCache,120);
 return {diagram:fb,diagramNotice:notice,diagramSource:"fallback",diagramAttempts:errors};
}
async function ask(req,res){
 if(!aiGuard(req,res))return;
 let j;try{j=await readJson(req,8000)}catch{return sendJSON(res,400,{error:"Bad request"})}
 const q=String(j.question||j.prompt||"").slice(0,700).trim();if(!q)return sendJSON(res,400,{error:"Empty question"});
 const ctx=(j.subject?"Subject: "+String(j.subject).slice(0,60)+". ":"")+(j.form?"Form "+String(j.form).slice(0,1)+". ":"");
 const deepWanted=!!j.deep || /detail|explain|step|why|how|worked/i.test(q) && q.length>120;
 const route=pickTextModel(q,deepWanted);
 const diagramWanted=wantsDiagram(j,q,j.subject||"");
 const ck=(deepWanted?"deep:":"light:")+(diagramWanted?"d:":"")+(j.fresh?"f:":"")+ctx+q;
 const hit=cache.get(ck);if(hit&&!j.fresh&&Date.now()-hit.t<864e5)return sendJSON(res,200,Object.assign({cached:true,model:hit.m||route.models[0],tier:hit.tier||route.tier},hit.v));
 try{
  const deadline=Date.now()+(+process.env.GEMINI_TOTAL_MS||45000);
  const t=await generateContent({system:SYSTEM,user:ctx+q,maxOutputTokens:deepWanted?8192:4096,temperature:0.6,models:route.models,deadline:deadline});
  let out={answer:t.text||"",model:t.model||route.models[0],tier:route.tier};
  if(diagramWanted)out=Object.assign(out,await maybeDiagram(q,ctx,(req.socket&&req.socket.remoteAddress)||"",{fresh:!!j.fresh,deadline:deadline}));
  cache.set(ck,{v:out,t:Date.now(),m:out.model,tier:route.tier});trimCache(cache,300);
  return sendJSON(res,200,out);
 }catch(e){
  console.error("Gemini error:",e.status===undefined?"":e.status,e.message);
  return sendJSON(res,e.status===429?429:(e.status===400||e.status===401||e.status===403?502:502),{error:safeError(e,"Could not get an answer from Gemini. Please try again.")});
 }
}
async function explain(req,res){
 if(!aiGuard(req,res))return;
 let j;try{j=await readJson(req,8000)}catch{return sendJSON(res,400,{error:"Bad request"})}
 const p=typeof j.prompt==="string"?j.prompt.trim().slice(0,700):"";if(!p)return sendJSON(res,400,{error:"Empty prompt"});
 const ctx=(j.subject?"Subject: "+String(j.subject).slice(0,60)+". ":"")+(j.form?"Form "+String(j.form).slice(0,1)+". ":"");
 const route=pickTextModel(p,true);
 const diagramWanted=wantsDiagram(j,p,j.subject||"");
 const ck="explain:"+(diagramWanted?"d:":"")+(j.fresh?"f:":"")+ctx+p;
 const hit=cache.get(ck);if(hit&&!j.fresh&&Date.now()-hit.t<864e5)return sendJSON(res,200,Object.assign({cached:true,model:hit.m||route.models[0],tier:hit.tier||"deep"},hit.v));
 try{
  const deadline=Date.now()+(+process.env.GEMINI_TOTAL_MS||45000);
  const t=await generateContent({system:SYSTEM,user:ctx+p,maxOutputTokens:8192,temperature:0.6,models:route.models,deadline:deadline});
  const explanation=t.text||"";
  let out={explanation,answer:explanation,model:t.model||route.models[0],tier:"deep"};
  if(diagramWanted)out=Object.assign(out,await maybeDiagram(p,ctx,(req.socket&&req.socket.remoteAddress)||"",{fresh:!!j.fresh,deadline:deadline}));
  cache.set(ck,{v:out,t:Date.now(),m:out.model,tier:"deep"});trimCache(cache,300);
  return sendJSON(res,200,out);
 }catch(e){
  console.error("Gemini error:",e.status===undefined?"":e.status,e.message);
  return sendJSON(res,e.status===429?429:502,{error:safeError(e,"Could not get an explanation from Gemini. Please try again.")});
 }
}
function sendJSON(res,s,o){res.writeHead(s,{"Content-Type":"application/json"});res.end(JSON.stringify(o))}
function handler(req,res){
 try{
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
 }catch(e){console.error("server error:",e&&e.stack||e);if(!res.headersSent)sendJSON(res,500,{error:"Server error. Please try again."})}
}
module.exports=handler;

if(require.main===module)http.createServer(handler).listen(PORT,()=>{console.log("Favour Solutions running at http://localhost:"+PORT+(KEY()?"  (models: light="+(LIGHT||MODEL)+", deep="+(DEEP||MODEL)+", diagram="+IMAGE+(IMAGE_FALLBACK&&IMAGE_FALLBACK!==IMAGE?" -> "+IMAGE_FALLBACK:"")+")":"  (AI off: add GEMINI_API_KEY to the .env file)"));
 const em=require("./mail.js").status();console.log("Email for password resets: "+(em.ok?em.reason:"NOT set up. "+em.reason+". Reset links will be printed here instead"))});
