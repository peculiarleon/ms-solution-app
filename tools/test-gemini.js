/* Checks your Gemini setup and tells you exactly what is wrong.  Run:  node tools/test-gemini.js */
const {generate,listModels,MODEL,info}=require("../gemini.js");
(async()=>{
 const k=process.env.GEMINI_API_KEY;
 console.log("Key found:",k?"yes ("+k.slice(0,6)+"..., "+k.length+" characters)":"NO. Put GEMINI_API_KEY=... in the .env file next to server.js");
 console.log("Model:",MODEL);if(!k)return;
 try{const t=await generate({system:"Reply briefly.",user:"Say: Ms Solution is working.",maxOutputTokens:200});console.log("\nSUCCESS. Gemini replied:",t,"\nModel that answered:",info().lastModel,"\nModels in your fallback list:",info().chain.join(", "))}
 catch(e){console.log("\nFAILED. Status:",e.status===undefined?"none":e.status,"\nMessage:",e.message);
  try{const m=await listModels();console.log("\nModels your key can use (set GEMINI_MODEL to one of these):\n  "+m.join("\n  "))}catch(x){console.log("\nCould not list models either:",x.message)}}
})();
