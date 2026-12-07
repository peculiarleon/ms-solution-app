/* Drafts a detailed lesson for every syllabus topic that does not have one yet.
   Usage:  GEMINI_API_KEY=your_key node tools/generate-lessons.js [subjectId] [--form 1-4] [--limit N]
   Windows (PowerShell):  $env:GEMINI_API_KEY="your_key"; node tools/generate-lessons.js bio
   Optional: GEMINI_MODEL (default gemini-3.8-flash), GEMINI_THINKING (low|medium|high)
   Subject ids: math math2 eng lit bio chem phys civic comm cs ict pe re
   Results go to tools/generated.json and public/data/lessons.generated.js, marked as DRAFT for teacher review.
   Safe to stop and re-run: finished topics are skipped. */
const fs=require("fs"),vm=require("vm"),path=require("path");
const root=path.join(__dirname,".."),{generate}=require("../gemini.js");
if(!process.env.GEMINI_API_KEY){console.error("Put GEMINI_API_KEY in the .env file (or set it in the terminal) first. Linux/Mac: GEMINI_API_KEY=your_key node tools/generate-lessons.js bio\nWindows PowerShell: $env:GEMINI_API_KEY=\"your_key\"; node tools/generate-lessons.js bio");process.exit(1)}
const args=process.argv.slice(2),flag=n=>{const i=args.indexOf(n);return i>-1?args[i+1]:null};
const only=args.find(a=>!a.startsWith("--")&&!/^\d+$/.test(a)),form=flag("--form"),limit=+flag("--limit")||1e9;
const ctx={window:{}};vm.createContext(ctx);
["public/data/topics.js","public/data/lessons.js"].forEach(f=>vm.runInContext(fs.readFileSync(path.join(root,f),"utf8"),ctx));
const gp=path.join(__dirname,"generated.json"),gen=fs.existsSync(gp)?JSON.parse(fs.readFileSync(gp,"utf8")):{};
const done=k=>ctx.window.MS_LESSONS[k]||gen[k];
const jobs=[];ctx.window.MS_DATA.subjects.forEach(s=>{if(only&&s.id!==only)return;s.topics.forEach(t=>{const k=s.id+":"+t.c;if(!done(k)&&(!form||String(t.f)===form))jobs.push({k,s,t})})});
const SYS="You write thorough lessons for Favour Solutions, a tutor for Zambian secondary school students (ECZ O-Level syllabus, Forms 1-4). Reply with JSON only, in exactly this shape: {\"intro\":string,\"points\":[string,...5 to 8 items],\"ex\":{\"q\":string,\"steps\":[string,...],\"a\":string},\"mistakes\":[string,...3 to 5 items],\"practice\":[{\"q\":string,\"a\":string},{\"q\":string,\"a\":string},{\"q\":string,\"a\":string}],\"kw\":string}. 'intro' starts with a clear definition in plain words and says why the topic matters. 'points' are the key concepts, rules or formulas, each explained in a full sentence. 'ex' is one fully worked example showing every step (Zambian context where natural, e.g. kwacha, Lusaka). 'mistakes' are common errors students make and how to avoid them. 'practice' has three questions of increasing difficulty, each with a complete correct answer. 'kw' is 8-15 lowercase search keywords separated by spaces. Write any mathematics in LaTeX with $...$ (for example $\\frac{3}{4}$, $x^{2}$, $\\sqrt{16}$); do not use LaTeX for ordinary words. Use simple clear English suited to the stated Form and stay within what that Form's syllabus topic covers. Be accurate; if unsure of a fact, leave it out.";
function save(){fs.writeFileSync(gp,JSON.stringify(gen,null,1));fs.writeFileSync(path.join(root,"public/data/lessons.generated.js"),"/* DRAFT lessons made by tools/generate-lessons.js. Review before publishing. */\nwindow.MS_LESSONS=Object.assign(window.MS_LESSONS||{},"+JSON.stringify(gen)+");\n")}
async function one(j){
 for(let a=0;a<3;a++){try{
  const txt=(await generate({system:SYS,user:`Subject: ${j.s.name}. Form ${j.t.f}. Syllabus topic ${j.t.c}: ${j.t.t}. Write the lesson.`,json:true,maxOutputTokens:8192,temperature:0.5})).replace(/^```(?:json)?|```$/gm,"").trim();
  const L=JSON.parse(txt);
  if(!L.intro||!Array.isArray(L.points)||!L.ex||!Array.isArray(L.ex.steps)||!Array.isArray(L.mistakes)||!Array.isArray(L.practice))throw new Error("bad shape");
  L.draft=true;gen[j.k]=L;save();return true}catch(e){if(a===2){console.log("FAILED",j.k,e.message);return false}await new Promise(r=>setTimeout(r,1500*(a+1)))}}}
(async()=>{const q=jobs.slice(0,limit);console.log(q.length+" lessons to write ("+jobs.length+" topics still without one)");let n=0,ok=0;
 await Promise.all([0,1,2].map(async()=>{while(n<q.length){const j=q[n++];const g=await one(j);if(g)ok++;console.log((ok)+"/"+q.length,j.s.name,j.t.c,j.t.t)}}));
 console.log("Done. "+ok+" written. Review public/data/lessons.generated.js before publishing.")})();
