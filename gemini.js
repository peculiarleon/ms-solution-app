/* Google Gemini REST client with automatic model fallback, shared by server.js and tools/*.js.
   Settings (terminal or .env): GEMINI_API_KEY (required)
     GEMINI_MODEL              legacy default text model (default gemini-3.5-flash-lite)
     GEMINI_LIGHT_MODEL        quick/routine answers (default: GEMINI_MODEL)
     GEMINI_DEEP_MODEL         detailed multi-step explanations (default gemini-4-hydrogen)
     GEMINI_IMAGE_MODEL        primary diagram/image model (default gemini-3.1-flash-lite-image)
     GEMINI_IMAGE_FALLBACK_MODEL  secondary diagram/image model if primary fails (default gemini-3.1-flash-image)
     GEMINI_FALLBACK_MODELS    comma list tried when the chosen text model is out of quota/fails
                               (default gemini-3.1-flash-lite,gemini-4-hydrogen,gemini-3.8-flash)
     GEMINI_THINKING           high | medium | low | minimal | off (unset = API default/dynamic)
     GEMINI_TIMEOUT_MS         wait per attempt before giving up on a model (default 20000)
     GEMINI_TOTAL_MS           total time to try all models before giving up (default 45000; keep under your host's limit)
     GEMINI_BASE_URL           for testing only */
try{require("fs").readFileSync(require("path").join(__dirname,".env"),"utf8").split(/\r?\n/).forEach(l=>{
 const m=l.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/i);if(!m||l.trim().startsWith("#"))return;
 const v=m[2].replace(/^(["'])(.*)\1$/,"$2");if(process.env[m[1]]===undefined)process.env[m[1]]=v})}catch{}
const BASE=process.env.GEMINI_BASE_URL||"https://generativelanguage.googleapis.com/v1beta";
const clean=m=>String(m||"").trim().replace(/^models\//,"");
const PRIMARY=clean(process.env.GEMINI_MODEL||"gemini-3.5-flash-lite");
const LIGHT=clean(process.env.GEMINI_LIGHT_MODEL||PRIMARY);
const DEEP=clean(process.env.GEMINI_DEEP_MODEL||"gemini-4-hydrogen");
const IMAGE=clean(process.env.GEMINI_IMAGE_MODEL||"gemini-3.1-flash-lite-image");
const IMAGE_FALLBACK=clean(process.env.GEMINI_IMAGE_FALLBACK_MODEL||"gemini-3.1-flash-image");
const FALLBACKS=(process.env.GEMINI_FALLBACK_MODELS||"gemini-3.1-flash-lite,gemini-4-hydrogen,gemini-3.8-flash").split(",").map(clean).filter(Boolean);
let chain=[PRIMARY,...FALLBACKS.filter(m=>m!==PRIMARY)],lastModel="",ready=null,active=0;
const cool=new Map(),noThink=new Set(),waiters=[],sleep=ms=>new Promise(r=>setTimeout(r,ms)),KEY=()=>process.env.GEMINI_API_KEY;
async function acquire(){if(active<3){active++;return}await new Promise(r=>waiters.push(r))}
function release(){const w=waiters.shift();if(w)w();else active--}
function retrySecs(d){try{const x=((d.error||{}).details||[]).find(t=>t&&t.retryDelay);if(x&&x.retryDelay)return parseFloat(x.retryDelay);const m=String((d.error||{}).message||"").match(/retry in ([\d.]+)s/i);return m?parseFloat(m[1]):null}catch{return null}}
async function listModels(){const ac=new AbortController(),tm=setTimeout(()=>ac.abort(),5000);try{const r=await fetch(BASE+"/models?pageSize=200",{signal:ac.signal,headers:{"x-goog-api-key":KEY()}});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error((d.error&&d.error.message)||("status "+r.status));return(d.models||[]).filter(m=>(m.supportedGenerationMethods||[]).includes("generateContent")).map(m=>m.name.replace(/^models\//,""))}finally{clearTimeout(tm)}}
function uniq(a){const out=[];a.forEach(m=>{m=clean(m);if(m&&!out.includes(m))out.push(m)});return out}
function discover(){if(!ready)ready=listModels().then(list=>{const ok=chain.filter(m=>list.includes(m));if(ok.length&&ok.length<chain.length)console.log("Gemini models available to your key:",ok.join(", "));if(ok.length)chain=ok}).catch(()=>{});return ready}
async function callModel(model,o){
 const rawTh=(process.env.GEMINI_THINKING||"").trim().toLowerCase();
 const th=(rawTh==="off"||rawTh==="none"||rawTh==="0")?"off":(["high","medium","low","minimal"].includes(rawTh)?rawTh:"");
 for(let a=0;a<3;a++){
  const gc={maxOutputTokens:o.maxOutputTokens,temperature:o.temperature};
  if(o.json)gc.responseMimeType="application/json";
  if(Array.isArray(o.responseModalities)&&o.responseModalities.length)gc.responseModalities=o.responseModalities;
  if(th&&th!=="off"&&!noThink.has(model)&&!o.image)gc.thinkingConfig={thinkingLevel:th};
  const per=+process.env.GEMINI_TIMEOUT_MS||20000;let ms=per;if(o.deadline){const rem=o.deadline-Date.now();if(rem<=0){const e=new Error("Gemini took too long to answer");e.status=0;throw e}ms=Math.min(per,rem)}
  const ac=new AbortController(),tm=setTimeout(()=>ac.abort(),ms);let r,d;
  try{r=await fetch(BASE+"/models/"+encodeURIComponent(model)+":generateContent",{method:"POST",signal:ac.signal,headers:{"x-goog-api-key":KEY(),"content-type":"application/json"},
   body:JSON.stringify({systemInstruction:{parts:[{text:o.system}]},contents:[{role:"user",parts:[{text:o.user}]}],generationConfig:gc})});d=await r.json().catch(()=>({}))}
  catch(e){clearTimeout(tm);const err=new Error(e.name==="AbortError"?"Gemini took too long to answer":"Cannot reach Google. Check the internet connection, VPN or firewall ("+((e.cause&&(e.cause.code||e.cause.message))||e.message)+")");err.status=0;if(a<1&&e.name!=="AbortError"){await sleep(800);continue}throw err}
  clearTimeout(tm);
  if(r.ok){
   if(d.promptFeedback&&d.promptFeedback.blockReason){const e=new Error("The question was blocked by Gemini's safety filter");e.status=422;throw e}
   const c=(d.candidates||[])[0],parts=(c&&c.content&&c.content.parts)||[];
   const text=parts.filter(p=>p&&p.text&&!p.thought).map(p=>p.text).join("").trim();
   const images=parts.map(p=>p&&p.inlineData).filter(x=>x&&x.data).map(x=>({mimeType:x.mimeType||"image/png",data:x.data}));
   if(!text&&!images.length){const e=new Error("Gemini returned an empty answer"+(c&&c.finishReason?" ("+c.finishReason+")":""));e.status=502;throw e}
   return {text,images,model,finishReason:c&&c.finishReason||""}}
  const err=new Error((d.error&&d.error.message)||("Gemini returned status "+r.status));err.status=r.status;
  if(r.status===400&&gc.thinkingConfig&&/think/i.test(err.message)){noThink.add(model);a--;continue}
  if(r.status===400&&gc.responseModalities){err.noImage=true;throw err}
  if(r.status===429){err.wait=retrySecs(d);const msg=String(err.message||"").toLowerCase();err.quota=/quota|resource.?exhausted|limit: 0|billing|plan/.test(msg)||err.wait===null||err.wait>60; if(!err.quota&&err.wait!==null&&err.wait<=8&&a<2){await sleep(err.wait*1000+500);continue}throw err}
  if([500,502,503,504].includes(r.status)&&a<1){await sleep(800);continue}
  throw err}}
async function generateContent(o){
 o=Object.assign({maxOutputTokens:8192,temperature:0.6},o);
 await discover();await acquire();
 try{
  const deadline=o.deadline|| (Date.now()+(+process.env.GEMINI_TOTAL_MS||45000));o.deadline=deadline;
  const now=Date.now();
  let order=o.models&&o.models.length?uniq(o.models):uniq([o.model||PRIMARY,...chain]);
  let usable=order.filter(m=>(cool.get(m)||0)<=now);if(!usable.length)usable=order.slice();
  let last,quota;
  for(const m of usable){
   if(Date.now()>=deadline){const e=new Error("Gemini did not answer within the time limit. Please try again.");e.status=0;throw e}
   try{const out=await callModel(m,o);lastModel=m;out.model=m;return out}
   catch(e){last=e;if(e.status===422)throw e;
    if(e.status===429){quota=e;cool.set(m,now+(e.quota?10*60000:(e.wait!=null&&e.wait<=60?60000:30*60000)))}
    else if([400,403,404].includes(e.status))cool.set(m,now+(e.noImage?10*60000:60*60000));
    else if(e.status===0||e.status>=500)cool.set(m,now+120000);
    console.error(("Gemini "+m+" failed ("+(e.status===undefined?"":e.status)+"): "+e.message).slice(0,220))}}
  throw quota||last}
 finally{release()}}
async function generateText(o){const out=await generateContent(o);return out.text||""}
async function generate(o){return generateText(o)}
module.exports={generate,generateText,generateContent,listModels,MODEL:PRIMARY,LIGHT,DEEP,IMAGE,IMAGE_FALLBACK,info:()=>({chain,lastModel,cooling:[...cool].filter(([,t])=>t>Date.now()).map(([m])=>m),light:LIGHT,deep:DEEP,image:IMAGE,imageFallback:IMAGE_FALLBACK})};
