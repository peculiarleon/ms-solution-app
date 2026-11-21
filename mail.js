/* Tiny SMTP mail sender (no packages). Settings in .env: SMTP_HOST, SMTP_PORT (465 or 587), SMTP_USER, SMTP_PASS, SMTP_FROM.
   If SMTP_HOST is not set, emails are not sent and the message is printed in the terminal instead (for testing). */
const net=require("net"),tls=require("tls");
const b64=s=>Buffer.from(s,"utf8").toString("base64");
function reader(sock){let buf="",cur=[];const out=[],wait=[];let err=null;sock.setEncoding("utf8");
 const flush=()=>{while(out.length&&wait.length)wait.shift().res(out.shift());if(err)while(wait.length)wait.shift().rej(err)};
 sock.on("data",d=>{buf+=d;let i;while((i=buf.indexOf("\r\n"))>-1){const l=buf.slice(0,i);buf=buf.slice(i+2);cur.push(l);if(/^\d{3}( |$)/.test(l)){out.push({code:+l.slice(0,3),text:cur.join("\n")});cur=[]}}flush()});
 sock.on("error",e=>{err=e;flush()});sock.on("close",()=>{err=err||new Error("SMTP connection closed");flush()});
 return{next:()=>new Promise((res,rej)=>{wait.push({res,rej});flush()})}}
async function smtp(m){
 const host=process.env.SMTP_HOST,port=+process.env.SMTP_PORT||465,user=process.env.SMTP_USER,pass=process.env.SMTP_PASS,from=process.env.SMTP_FROM||user;
 let sock=await new Promise((res,rej)=>{const s=port===465?tls.connect({host,port,servername:host},()=>res(s)):net.connect({host,port},()=>res(s));s.setTimeout(20000,()=>s.destroy(new Error("SMTP timeout")));s.on("error",rej)});
 let rd=reader(sock);
 const cmd=async(line,ok)=>{if(line!==null)sock.write(line+"\r\n");const r=await rd.next();if(!ok.includes(r.code))throw new Error("SMTP "+r.text.slice(0,120));return r};
 await cmd(null,[220]);let r=await cmd("EHLO favour-solutions",[250]);
 if(port!==465&&/STARTTLS/i.test(r.text)){await cmd("STARTTLS",[220]);sock=await new Promise((res,rej)=>{const t=tls.connect({socket:sock,servername:host},()=>res(t));t.on("error",rej)});rd=reader(sock);await cmd("EHLO favour-solutions",[250])}
 if(user){await cmd("AUTH LOGIN",[334]);await cmd(b64(user),[334]);await cmd(b64(pass||""),[235])}
 const addr=(from.match(/<([^>]+)>/)||[0,from])[1];
 await cmd("MAIL FROM:<"+addr+">",[250]);await cmd("RCPT TO:<"+m.to+">",[250,251]);await cmd("DATA",[354]);
 const body=b64(m.html).replace(/(.{76})/g,"$1\r\n");
 sock.write(["From: "+from,"To: "+m.to,"Subject: =?UTF-8?B?"+b64(m.subject)+"?=","MIME-Version: 1.0","Content-Type: text/html; charset=utf-8","Content-Transfer-Encoding: base64","",body,".",""].join("\r\n"));
 await cmd(null,[250]);try{await cmd("QUIT",[221])}catch{}sock.end()}
function status(){const h=process.env.SMTP_HOST,u=process.env.SMTP_USER,p=process.env.SMTP_PASS;
 if(!h)return{ok:false,reason:"SMTP_HOST is not set in .env"};
 if(u&&!p)return{ok:false,reason:"SMTP_PASS is empty in .env (paste the Google App password after SMTP_PASS=)"};
 return{ok:true,reason:"ready ("+h+" as "+(u||"no login")+")"}}
function hint(e){const t=String(e&&e.message||e);
 if(/535|534|Username and Password not accepted|Application-specific/i.test(t))return"Gmail rejected the login. Use a Google App password in SMTP_PASS (not your normal password), and make sure 2-Step Verification is on for the account.";
 if(/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|timeout|Cannot|ECONNRESET/i.test(t))return"Could not reach the mail server. Check the internet connection, VPN or firewall, and SMTP_HOST / SMTP_PORT.";
 return t}
async function send(m){
 const s=status();
 if(!s.ok){console.log("\n[EMAIL NOT SENT: "+s.reason+"]\nTo: "+m.to+"\nSubject: "+m.subject+"\n"+(m.text||"")+"\n");return false}
 try{await smtp(m)}catch(e){e.message=hint(e);throw e}
 console.log("Email sent to "+m.to+" ("+m.subject+")");return true}
module.exports={send,status,hint};
