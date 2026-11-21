/* Sends a test email so you can check the password-reset setup.  Run:  node tools/test-email.js [your@email]  */
require("../gemini.js");  // loads .env
const mail=require("../mail.js");
(async()=>{
 const s=mail.status();console.log("Email setup:",s.ok?"OK, "+s.reason:"NOT READY. "+s.reason);if(!s.ok)process.exit(1);
 const to=process.argv[2]||process.env.SMTP_USER;console.log("Sending a test email to",to,"...");
 try{await mail.send({to,subject:"Favour Solutions - test email",text:"It works.",html:"<p>This is a test email from <b>Favour Solutions - ATGSS2026</b>. Password-reset emails will arrive the same way.</p>"});console.log("\nSUCCESS. Check the inbox (and spam folder) of "+to+".")}
 catch(e){console.log("\nFAILED:",e.message)}})();
