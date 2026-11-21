(function(){
var $=function(i){return document.getElementById(i)};
var T=[
["Maths","Quadratic equations","Secondary",12,"Equations of the form ax² + bx + c = 0, solved by factorising, completing the square or the quadratic formula.",["Read off a, b and c first","Factorising works when two numbers multiply to c and add to b","The quadratic formula always works for any quadratic equation"],"Solve x² − 5x + 6 = 0","(x − 2)(x − 3) = 0, so x = 2 or x = 3"],
["Maths","Fractions and decimals","Secondary",10,"Add, subtract, multiply and divide fractions, and convert between fractions, decimals and percentages.",["Find a common denominator to add or subtract","Multiply tops and bottoms to multiply fractions","To divide, flip the second fraction and multiply"],"Work out 2/3 + 1/4","8/12 + 3/12 = 11/12"],
["Maths","Simultaneous equations","Secondary",14,"Find values that satisfy two linear equations at once using elimination or substitution methods.",["Make one variable match in both equations","Add or subtract equations to eliminate it","Substitute back to find the remaining variable"],"Solve x + y = 7 and x − y = 1","Add them: 2x = 8, so x = 4 and y = 3"],
["Maths","Trigonometry basics","Secondary",15,"Use sine, cosine and tangent ratios to find unknown sides and angles in right-angled triangles.",["SOH CAH TOA: sin = O/H, cos = A/H, tan = O/A","Label the opposite, adjacent and hypotenuse relative to your angle","Use inverse trigonometric functions to find angles"],"A ladder 5 m long makes 60° with the ground. How high does it reach?","sin 60° = h/5, so h ≈ 4.33 m"],
["Physics","Equations of motion","Secondary",13,"Relate displacement, velocity, acceleration and time for objects moving with constant acceleration.",["v = u + at","s = ut + ½at²","v² = u² + 2as"],"A car goes from rest to 20 m/s in 5 s. Find its acceleration.","a = (20 − 0) ÷ 5 = 4 m/s²"],
["Physics","Newton’s laws","Secondary",12,"How forces change the motion of objects: inertia, F = ma and action-reaction pairs.",["An object maintains its state of motion unless acted on by a net force","Force = mass × acceleration (F = ma)","Every action has an equal and opposite reaction"],"What force gives a 2 kg mass an acceleration of 3 m/s²?","F = 2 × 3 = 6 N"],
["Physics","Electric circuits","Secondary",14,"Current, voltage and resistance, and how they behave in series and parallel electrical circuits.",["V = IR (Ohm’s law)","Series circuits: resistances add up (R = R₁ + R₂)","Parallel circuits: 1/R = 1/R₁ + 1/R₂"],"A 12 V battery drives current through a 4 Ω resistor. Find the current.","I = 12 ÷ 4 = 3 A"],
["Physics","Waves and sound","Secondary",11,"Frequency, wavelength and speed of transverse and longitudinal waves, and how sound travels.",["v = fλ (Wave equation)","Sound waves require a material medium to propagate","Higher frequency results in a higher pitch"],"A wave has f = 50 Hz and λ = 6 m. Find its speed.","v = 50 × 6 = 300 m/s"],
["Chemistry","Balancing equations","Secondary",10,"Ensure the exact same number of each type of atom appears on both sides of a chemical reaction.",["Count individual atoms on reactant and product sides","Change coefficients in front of formulas, never subscripts","Balance metal and non-metal elements systematically"],"Balance H₂ + O₂ → H₂O","2H₂ + O₂ → 2H₂O"],
["Chemistry","The mole concept","University",16,"The mole links the mass of a substance to the number of chemical particles it contains.",["1 mole = 6.02 × 10²³ particles (Avogadro's number)","Number of moles = mass ÷ molar mass","Use stoichiometric mole ratios from balanced equations"],"How many moles are in 36 g of water (M = 18 g/mol)?","36 ÷ 18 = 2 mol"],
["Chemistry","Acids, bases and pH","Secondary",12,"The pH scale measures the concentration of hydrogen ions to determine how acidic or basic a solution is.",["pH below 7 is acidic, exactly 7 is neutral, above 7 is basic","pH = −log[H⁺]","Acid + base yields salt + water (neutralisation)"],"What is the pH of a solution with [H⁺] = 0.001 M?","pH = −log(10⁻³) = 3"],
["Chemistry","Periodic table trends","Secondary",11,"Examine how atomic radius, ionisation energy and chemical reactivity change across periods and down groups.",["Atomic size increases down a group","Ionisation energy increases across a period from left to right","Group 1 alkali metals become more reactive down the group"],"Which is more reactive, sodium or potassium?","Potassium, because its valence electron is further from the nucleus and less tightly held"],
["Biology","Cell structure and function","Secondary",12,"Examine plant and animal cells, organelles like the nucleus, mitochondria, chloroplasts, and cell membranes.",["Plant cells have a rigid cellulose cell wall and large vacuole","Animal cells lack cell walls and chloroplasts","Mitochondria are the site of cellular respiration"],"What is the function of chloroplasts in plant cells?","To absorb light energy for photosynthesis to produce glucose"],
["Biology","Human nutrition and digestion","Secondary",14,"The digestive system, enzymes, balanced diet, and absorption of food nutrients in humans.",["Enzymes are biological catalysts that speed up digestion","Carbohydrates are broken down into simple sugars by amylase","The small intestine is specially adapted for nutrient absorption"],"What enzyme breaks down proteins in the stomach?","Pepsin, operating in an acidic environment"],
["Biology","Respiration and gaseous exchange","Secondary",13,"Aerobic and anaerobic respiration, lung structure, alveoli adaptations, and gas exchange in humans and plants.",["Aerobic respiration requires oxygen to release energy from glucose","Alveoli provide a large surface area with a rich blood supply","Plants exchange gases via stomata in leaves"],"Write the word equation for aerobic respiration.","Glucose + Oxygen → Carbon dioxide + Water + Energy"],
["Biology","Transport systems in plants and animals","Secondary",15,"Xylem and phloem transport in plants; the circulatory system, heart structure, and blood vessels in animals.",["Xylem transports water and dissolved mineral salts upwards","Phloem transports manufactured food (sucrose and amino acids)","The heart pumps oxygenated and deoxygenated blood through separate circuits"],"What is the main pumping chamber of the mammalian heart?","The left ventricle (pumping blood to the systemic circulation)"],
["Science","States of matter and physical changes","Junior",10,"Solid, liquid, and gas states, particle theory of matter, melting, boiling, condensation, and sublimation.",["Particles in solids vibrate in fixed positions","Particles in liquids flow past each other","Particles in gases move rapidly in all directions"],"What happens to water molecules during boiling?","They gain thermal energy, overcome intermolecular forces, and escape into the gas phase as steam."],
["Science","Force, work and energy","Junior",11,"Understanding gravitational force, friction, kinetic energy, potential energy, and conservation of energy.",["Work done = Force × distance moved in the direction of the force","Kinetic energy = ½mv²","Energy cannot be created or destroyed, only transformed"],"Calculate work done when a force of 10 N moves an object 5 m.","Work = 10 N × 5 m = 50 Joules"],
["Science","Simple electrical circuits","Junior",12,"Components of a simple circuit: cells, switches, lamps, resistors, series vs parallel arrangements.",["A complete closed circuit is required for current to flow","In series, if one component breaks, the whole circuit stops","In parallel, components have independent branches"],"What is the purpose of a switch in a circuit?","To open or close the circuit, controlling the flow of electric current."],
["Science","Heat transfer","Junior",10,"Conduction in solids, convection in fluids (liquids and gases), and radiation through electromagnetic waves.",["Conduction occurs via vibration of adjacent atoms and free electrons","Convection involves bulk movement of warm, less dense fluids","Radiation does not require a medium and travels via infrared waves"],"Why are saucepan handles often made of plastic or wood?","Because plastic and wood are poor thermal conductors (good insulators), protecting hands from heat."],
["Civic Education","The Zambian Constitution and governance","Secondary",12,"Structure of the Zambian government: Executive, Legislature, and Judiciary; rule of law and constitutionalism.",["Zambia is a unitary republic operating under a democratic constitution","The Legislature makes laws, the Executive implements them, and the Judiciary interprets them","The rule of law ensures no one is above the law"],"Name the three arms of government in Zambia.","The Executive, the Legislature, and the Judiciary."],
["Civic Education","Human rights and responsibilities","Secondary",11,"Fundamental civil, political, economic, and social human rights, alongside citizen duties and responsibilities.",["Human rights are inalienable entitlements inherent to all human persons","Rights come with corresponding responsibilities to respect others","The Zambian Bill of Rights protects fundamental freedoms"],"Give one fundamental human right guaranteed in a democracy.","The right to freedom of expression or the right to life."],
["Civic Education","Corruption and its prevention","Secondary",13,"Causes, impacts, and prevention of corruption; role of anti-corruption agencies like the ACC in Zambia.",["Corruption undermines economic development and democratic governance","Forms include bribery, embezzlement, fraud, and nepotism","Anti-Corruption Commission (ACC) investigates and prevents corrupt practices"],"What is a major socio-economic effect of corruption?","Misallocation of public funds, poor infrastructure, and reduced public trust."],
["Civic Education","Zambia's international relations","Secondary",10,"Zambia’s membership and role in regional and international bodies such as SADC, COMESA, AU, and the UN.",["Zambia promotes peaceful coexistence and mutual economic cooperation","SADC and COMESA foster regional integration and free trade in Africa","The United Nations maintains international peace and security"],"Which regional economic bloc includes Zambia and promotes East and Southern African trade?","COMESA (Common Market for Eastern and Southern Africa)."],
["Commerce","Production and factors of production","Secondary",11,"Direct and indirect production; land, labour, capital, and entrepreneurship as factors of production.",["Primary production extracts raw materials from nature","Secondary production converts raw materials into finished goods","Entrepreneurship coordinates the other three factors to make profit"],"What is the reward for the factor of production known as capital?","Interest."],
["Commerce","Home and international trade","Secondary",13,"Wholesale and retail trade; import, export, and entrepôt trade; balance of trade and balance of payments.",["Home trade occurs within the borders of a single country","International trade involves exchange of goods and services across national borders","Balance of trade is the difference in value between visible exports and visible imports"],"What is an export?","Goods and services produced domestically and sold to buyers in another country."],
["Commerce","Consumer protection and rights","Secondary",12,"Consumer rights, role of consumer protection agencies, quality control bodies like ZABS in Zambia.",["Consumers have the right to safety, information, choice, and redress","ZABS (Zambia Bureau of Standards) ensures product quality and standardisation","Unfair trade practices include false advertising and defective goods"],"What does ZABS stand for in Zambia?","Zambia Bureau of Standards."],
["Commerce","Advertising and consumer behavior","Secondary",11,"Aims of advertising, informative vs persuasive advertising, media channels, and consumer purchasing habits.",["Informative advertising educates buyers about product features and availability","Persuasive advertising appeals to emotions to build brand loyalty","Media channels include television, radio, print, and digital platforms"],"Give one advantage of informative advertising to consumers.","It helps consumers make informed choices and compare prices."],
["Principles of Accounts","Introduction to bookkeeping and double-entry system","Secondary",13,"The accounting equation (Assets = Capital + Liabilities), books of prime entry, and double-entry bookkeeping rules.",["Every financial transaction has a dual aspect: a debit and a credit","Assets are resources owned by the business","Liabilities are debts owed by the business to outsiders"],"State the basic accounting equation.","Assets = Capital + Liabilities (or Capital = Assets − Liabilities)"],
["Principles of Accounts","Ledger accounts and trial balance","Secondary",14,"Posting transactions to the ledger, balancing accounts, and preparing a trial balance to check arithmetical accuracy.",["Debit entries record value received or increases in assets/expenses","Credit entries record value parted with or increases in liabilities/income/capital","A trial balance lists all ledger balances to verify equality of debits and credits"],"What is the main purpose of a trial balance?","To test the arithmetical accuracy of double-entry ledger postings."],
["Principles of Accounts","Trading, profit and loss account","Secondary",15,"Calculating gross profit (Trading Account) and net profit (Profit and Loss Account) for a trading business.",["Gross profit = Net Sales − Cost of Goods Sold","Cost of Goods Sold = Opening Stock + Purchases + Carriage Inwards − Closing Stock","Net profit = Gross profit + Other revenues − Operating expenses"],"How is Gross Profit calculated?","Net Sales minus Cost of Goods Sold."],
["Principles of Accounts","Balance sheet and financial position","Secondary",15,"Statement of Financial Position: classifying non-current assets, current assets, current liabilities, and capital.",["Non-current assets are long-term resources used in the business","Current assets are short-term assets expected to be realized within a year","Total assets must equal total equity plus liabilities"],"How are current assets ordered on a balance sheet?","In order of liquidity (from most liquid like cash, down to inventory)."],
["English","Tenses","Secondary",10,"Use past, present and future tenses correctly to show when actions occur.",["Simple present: habits, routines and general truths","Simple past: completed actions at a specific time in the past","Perfect tenses connect two points in time"],"Fix: “She go to school yesterday.”","She went to school yesterday."],
["English","Subject–verb agreement","Secondary",9,"Ensuring the verb agrees in number (singular or plural) with its subject.",["Singular subject takes a singular verb (e.g., The boy runs)","Plural subject takes a plural verb (e.g., The boys run)","Compound subjects joined by 'and' are typically plural"],"Fix: “Me and him goes to school.”","He and I go to school."],
["English","Essay writing","University",18,"Planning, structuring, drafting, and polishing formal essays, narratives, and letters.",["Always plan your essay structure before writing","Maintain one clear main idea per paragraph","Conclude with a summary that directly answers the essay prompt"],"What should a good introduction contain?","An attention grabber, background context, and a clear thesis statement."],
["English","Comprehension skills","Secondary",12,"Reading passages analytically, extracting key information, inferring meaning, and answering questions.",["Read the questions before reading the passage to guide your focus","Underline key words and phrases in the text","Use your own words unless explicitly instructed to quote directly"],"What does 'inference' mean in reading comprehension?","To draw a logical conclusion based on evidence and clues provided in the text."]];

var S={
  Maths:["➗","Algebra, fractions, geometry and trigonometry."],
  Physics:["⚡","Motion, forces, electricity and waves."],
  Chemistry:["🧪","Reactions, the mole, acids and the periodic table."],
  Biology:["🧬","Cell structure, nutrition, respiration and transport systems."],
  Science:["🔬","Matter, forces, energy, circuits and heat transfer."],
  "Civic Education":["⚖️","Governance, human rights, anti-corruption and international relations."],
  Commerce:["📦","Production, trade, consumer protection and advertising."],
  "Principles of Accounts":["📊","Bookkeeping, ledger accounts, trial balance and financial statements."],
  English:["📖","Grammar, writing and comprehension."]
};

var F=[
  ["📸","Step-by-step solver","Snap a photo or type a problem and get every step explained."],
  ["💡","Concept explainer","Ask a question and get a two-minute breakdown, examples and a quick quiz."],
  ["🔁","Practice mode","Unlimited questions on any topic, with hints and instant feedback."],
  ["🎓","Exam prep","Past questions, mock tests and topic weakness analysis."],
  ["🗓️","Study planner","A schedule built from your exam date and weak areas."],
  ["🎙️","Voice mode","Ask out loud and hear spoken answers on the go."],
  ["📶","Offline pack","Download key topics for when data is low."]
];

function st(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}}
function sv(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true}catch(e){return false}}
function h(s){return s.replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}

/* demo solver */
var D={
  Maths:["Solve x² − 5x + 6 = 0",[["Read a, b and c","a = 1, b = −5, c = 6","Reading them tells us which method fits."],["Find two numbers","−2 and −3","They multiply to 6 and add to −5."],["Factorise","(x − 2)(x − 3) = 0","Swap the middle term for those two numbers."]],"x = 2 or x = 3"],
  Physics:["A car goes from rest to 20 m/s in 5 s. Find its acceleration.",[["List what you know","u = 0, v = 20, t = 5","From rest means u is zero."],["Choose the formula","a = (v − u) ÷ t","Acceleration is change in speed per second."],["Substitute","a = (20 − 0) ÷ 5","Put your numbers in with units."]],"a = 4 m/s²"],
  Chemistry:["Balance: H₂ + O₂ → H₂O",[["Count atoms","Left 2 O, right 1 O","Oxygen is out of balance."],["Fix oxygen","H₂ + O₂ → 2H₂O","This gives 2 O but now 4 H."],["Fix hydrogen","2H₂ + O₂ → 2H₂O","Now both sides have 4 H and 2 O."]],"2H₂ + O₂ → 2H₂O"],
  Biology:["What is the function of chloroplasts in plant cells?",[["Identify organelle","Chloroplasts","Found primarily in green plant leaf cells."],["Recall pigment","Contains chlorophyll","Absorbs sunlight for photosynthesis."],["State function","Produce glucose","Converts light energy into chemical energy."]],"To absorb light energy for photosynthesis to produce glucose"],
  Science:["Calculate work done when a force of 10 N moves an object 5 m.",[["Identify formula","Work = Force × distance","W = F × s"],["Substitute values","W = 10 N × 5 m","Multiply force by displacement."],["Calculate result","50 Joules","State correct SI units."]],"Work = 50 Joules"],
  "Civic Education":["Name the three arms of government in Zambia.",[["Identify executive","The Executive","Head of state and cabinet ministers."],["Identify legislature","The Legislature","National Assembly passing laws."],["Identify judiciary","The Judiciary","Courts administering justice."]],"The Executive, the Legislature, and the Judiciary."],
  Commerce:["What is an export?",[["Define term","Goods and services","Produced within home country."],["State destination","Sold to foreign buyers","Crosses international borders."]],"Goods and services produced domestically and sold to buyers in another country."],
  "Principles of Accounts":["State the basic accounting equation.",[["Identify components","Assets, Capital, Liabilities","Core elements of financial position."],["State relation","Assets = Capital + Liabilities","Resources equal claims against them."]],"Assets = Capital + Liabilities"],
  English:["Correct: “Me and him goes to school.”",[["Check the subject","He and I","Subjects use nominative pronouns."],["Match the verb","go, not goes","Plural compound subject takes plural verb."]],"He and I go to school."]
};

var cur="Maths",n=0;
Object.keys(D).forEach(function(k){var b=document.createElement("button");b.setAttribute("role","tab");b.textContent=k;b.onclick=function(){cur=k;draw()};$("tabs").appendChild(b)});
function add(){var d=D[cur];if(n<d[1].length){var x=d[1][n++],li=document.createElement("li");li.innerHTML="<div><div class=\"m\"></div><div class=\"w\"></div></div>";li.firstChild.firstChild.textContent=x[0]+": "+x[1];li.firstChild.lastChild.textContent=x[2];$("steps").appendChild(li)}
if(n>=d[1].length){$("next").style.display="none";$("ans").innerHTML="<div class=\"lock\"><input id=\"try\" placeholder=\"Type your answer first\" aria-label=\"Your answer\"><button class=\"btn sm\" id=\"chk\" disabled>Check my try</button></div>";
$("try").oninput=function(){$("chk").disabled=!this.value.trim()};$("chk").onclick=function(){$("ans").innerHTML="<div class=\"done\"></div>";$("ans").firstChild.textContent="✓ Answer: "+d[2]}}}
function draw(){n=0;$("steps").innerHTML="";$("ans").innerHTML="";$("next").style.display="";$("q").textContent=D[cur][0];[].forEach.call($("tabs").children,function(b){b.setAttribute("aria-selected",b.textContent===cur)});add()}
$("next").onclick=add;$("reset").onclick=draw;draw();

/* subjects, features */
$("subj").innerHTML=Object.keys(S).map(function(k){return "<a href=\"#explore\" class=\"card reveal tcard\" data-sub=\""+k+"\" style=\"animation:none\"><span class=\"em\">"+S[k][0]+"</span><h3>"+k+"</h3><p>"+S[k][1]+"</p><div class=\"meta\"><span>"+T.filter(function(t){return t[0]===k}).length+" topics</span><span>Browse</span></div></a>"}).join("");
$("feat").innerHTML=F.map(function(f){return "<div class=\"card reveal\"><span class=\"em\">"+f[0]+"</span><h3>"+f[1]+"</h3><p>"+f[2]+"</p></div>"}).join("");

/* search */
var sub="",term="";
function match(t){var hay=(t[0]+" "+t[1]+" "+t[4]+" "+t[5].join(" ")).toLowerCase();return(!sub||t[0]===sub)&&term.toLowerCase().split(/\s+/).filter(Boolean).every(function(w){return hay.indexOf(w.replace(/[’']/g,""))>-1||hay.indexOf(w)>-1})}
function card(t,i){return "<a href=\"#\" class=\"card tcard\" data-i=\""+T.indexOf(t)+"\" style=\"animation-delay:"+Math.min(i,12)*40+"ms\"><span class=\"badge\">"+t[0]+"</span><h3>"+h(t[1])+"</h3><p>"+h(t[4])+"</p><div class=\"meta\"><span>"+t[2]+"</span><span>"+t[3]+" min</span></div></a>"}
function render(){var r=T.filter(match);$("tgrid").innerHTML=r.length?r.map(card).join(""):"<div class=\"empty\">No topics match “"+h(term)+"”. Try a shorter word or choose All subjects.</div>";
$("count").textContent=r.length+(r.length===1?" topic":" topics")+(term?" for “"+term+"”":"");
$("filters").innerHTML=["All"].concat(Object.keys(S)).map(function(k){return "<button class=\"chip\" data-f=\""+(k==="All"?"":k)+"\" aria-pressed=\""+((k==="All"?"":k)===sub)+"\">"+k+"</button>"}).join("");
$("ssub").value=sub;$("sq").value=term}
function go(scroll){render();if(scroll)$("explore").scrollIntoView({behavior:"smooth"})}
$("sform").onsubmit=function(e){e.preventDefault();sub=$("ssub").value;term=$("sq").value.trim();go(1)};
$("sbtn").onclick=function(){window.scrollTo({top:0,behavior:"smooth"});setTimeout(function(){$("sq").focus()},350)};
document.addEventListener("click",function(e){var c=e.target.closest("[data-s],[data-f],[data-sub],[data-i],[data-auth],[data-close]");if(!c)return;
if(c.dataset.s!==undefined){term=c.dataset.s;sub="";go(1)}
else if(c.dataset.f!==undefined){sub=c.dataset.f;go(0)}
else if(c.dataset.sub){sub=c.dataset.sub;term="";go(1)}
else if(c.dataset.i!==undefined){openT(+c.dataset.i)}
else if(c.dataset.auth){e.preventDefault();authOpen(c.dataset.auth)}
else if(c.dataset.close){c.closest("dialog").close()}});
["tdlg","adlg"].forEach(function(i){$(i).addEventListener("click",function(e){if(e.target===this)this.close()})});

/* accounts (demo: stored only in this browser) */
var curT=0;
function users(){return st("ms_users")||{}}
function me(){var s=st("ms_session"),u=users();return s&&u[s]?u[s]:null}
function hash(p,s){try{return crypto.subtle.digest("SHA-256",new TextEncoder().encode(s+":"+p)).then(function(b){return [].map.call(new Uint8Array(b),function(x){return("0"+x.toString(16)).slice(-2)}).join("")})}catch(e){return Promise.resolve(btoa(s+p))}}
function head(){var u=me();$("authArea").innerHTML=u?"<span id=\"uname\" class=\"hide-m\"></span> <button class=\"btn ghost sm\" id=\"out\">Log out</button>":"<button class=\"btn ghost sm hide-m\" data-auth=\"in\">Log in</button> <button class=\"btn sm\" data-auth=\"up\">Sign up</button>";
if(u){$("uname").textContent="Hi, "+u.name.split(" ")[0];$("out").onclick=function(){sv("ms_session",null);head();mine()}}
$("me").classList.toggle("on",!!u);$("meLink").hidden=!u}
function mine(){var u=me();head();if(!u)return;$("meH").textContent="Welcome back, "+u.name.split(" ")[0];
var s=(u.saved||[]).map(function(i){return T[i]}).filter(Boolean);$("saved").innerHTML=s.length?s.map(card).join(""):"<div class=\"empty\">You haven’t saved any topics yet. Open a topic in Explore and choose Save topic.</div>"}
var mode="up";
function authOpen(m){mode=m;$("mUp").setAttribute("aria-selected",m==="up");$("mIn").setAttribute("aria-selected",m==="in");
$("at").textContent=m==="up"?"Create your account":"Welcome back";$("aGo").textContent=m==="up"?"Create account":"Log in";$("fName").style.display=$("fLevel").style.display=m==="up"?"":"none";$("aErr").textContent="";
$("aPass").setAttribute("autocomplete",m==="up"?"new-password":"current-password");$("tdlg").close();$("adlg").showModal()}
$("mUp").onclick=function(){authOpen("up")};$("mIn").onclick=function(){authOpen("in")};
$("aform").onsubmit=function(e){e.preventDefault();var em=$("aEmail").value.trim().toLowerCase(),pw=$("aPass").value,nm=$("aName").value.trim(),er=$("aErr");
if(mode==="up"&&nm.length<2){er.textContent="Enter your full name.";return}
if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)){er.textContent="Enter a valid email, like name@example.com.";return}
if(pw.length<8){er.textContent="Your password needs at least 8 characters.";return}
var u=users();hash(pw,em).then(function(hs){
if(mode==="up"){if(u[em]){er.textContent="That email already has an account. Choose Log in.";return}
u[em]={name:nm,level:$("aLevel").value,h:hs,saved:[]}}
else if(!u[em]||u[em].h!==hs){er.textContent="Email or password is incorrect.";return}
if(!sv("ms_users",u)||!sv("ms_session",em)){er.textContent="Your browser blocked saving. Allow site storage and try again.";return}
$("adlg").close();$("aform").reset();mine();if(mode==="up")$("me").scrollIntoView({behavior:"smooth"})})};

/* topic dialog */
function openT(i){curT=i;var t=T[i];$("tb").textContent=t[0]+" · "+t[2]+" · "+t[3]+" min";$("tt").textContent=t[1];$("ts").textContent=t[4];
$("tk").innerHTML=t[5].map(function(p){return "<li>"+h(p)+"</li>"}).join("");$("tq").textContent=t[6];$("ta").textContent=t[7];$("tdlg").querySelector("details").open=false;saveBtn();$("tdlg").showModal()}
function saveBtn(){var u=me(),on=u&&(u.saved||[]).indexOf(curT)>-1;$("save").textContent=on?"✓ Saved. Remove":"Save topic";$("save").className=on?"btn ghost":"btn"}
$("save").onclick=function(){var u=me();if(!u){authOpen("up");return}var all=users(),s=session(),l=all[s].saved,k=l.indexOf(curT);k>-1?l.splice(k,1):l.push(curT);sv("ms_users",all);saveBtn();mine()};
function session(){return st("ms_session")}

/* ui */
var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){var el=e.target;if(el.dataset.n){var n=+el.dataset.n,t0=null;(function f(t){t0=t0||t;var p=Math.min((t-t0)/1100,1);el.textContent=Math.round(n*(1-Math.pow(1-p,3)));if(p<1)requestAnimationFrame(f)})(performance.now())}else el.classList.add("in");io.unobserve(el)}})},{threshold:.2});
document.querySelectorAll(".reveal,[data-n]").forEach(function(el){io.observe(el)});
$("menu").onclick=function(){var o=$("links").classList.toggle("open");this.setAttribute("aria-expanded",o)};
$("links").onclick=function(e){if(e.target.tagName==="A"){this.classList.remove("open");$("menu").setAttribute("aria-expanded",false)}};
$("theme").onclick=function(){var r=document.documentElement,d=r.dataset.theme?r.dataset.theme==="dark":matchMedia("(prefers-color-scheme:dark)").matches;r.dataset.theme=d?"light":"dark"};
render();mine();

/* ---- enhancements: theme memory, scroll effects, typing text, polish ---- */
(function(){
var root=document.documentElement,rm=matchMedia("(prefers-reduced-motion:reduce)").matches;
function isDark(){return root.dataset.theme?root.dataset.theme==="dark":matchMedia("(prefers-color-scheme:dark)").matches}
function paint(){var d=isDark(),b=$("theme"),m=document.querySelector('meta[name="theme-color"]');b.setAttribute("aria-pressed",d);b.setAttribute("aria-label",d?"Switch to light mode":"Switch to dark mode");b.title=b.getAttribute("aria-label");if(m)m.content=d?"#1a1c20":"#e6e8eb"}
$("theme").onclick=function(){root.classList.add("theming");root.dataset.theme=isDark()?"light":"dark";try{localStorage.setItem("ms_theme",root.dataset.theme)}catch(e){}paint();setTimeout(function(){root.classList.remove("theming")},450)};
paint();
var prog=$("prog"),hdr=document.querySelector("header"),up=$("totop");
function onS(){var y=window.scrollY,m=root.scrollHeight-innerHeight;prog.style.transform="scaleX("+(m>0?y/m:0)+")";hdr.classList.toggle("scrolled",y>8);up.classList.toggle("show",y>600)}
addEventListener("scroll",onS,{passive:true});onS();
up.onclick=function(){scrollTo({top:0,behavior:rm?"auto":"smooth"})};
var ls=[].slice.call(document.querySelectorAll("#links a[href^='#']"));
var so=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting)ls.forEach(function(a){a.classList.toggle("active",a.getAttribute("href")==="#"+e.target.id)})})},{rootMargin:"-45% 0px -50% 0px"});
ls.forEach(function(a){var s=document.querySelector(a.getAttribute("href"));if(s)so.observe(s)});
var ty=$("typed"),words=Object.keys(S);
if(ty){if(rm){ty.textContent=words.join(", ")}else{var wi=0,ci=0,del=false;(function tick(){var w=words[wi],t=del?35:80;ci+=del?-1:1;ty.textContent=w.slice(0,ci);if(!del&&ci===w.length){del=true;t=1500}else if(del&&ci===0){del=false;wi=(wi+1)%words.length;t=300}setTimeout(tick,t)})()}}
var mt=$("mtrack");if(mt)mt.innerHTML+=mt.innerHTML;
document.addEventListener("click",function(e){if(e.target.closest("a[data-i],a[data-sub]"))e.preventDefault()},true);
document.addEventListener("pointermove",function(e){var c=e.target.closest&&e.target.closest(".card");if(c){var r=c.getBoundingClientRect();c.style.setProperty("--mx",e.clientX-r.left+"px");c.style.setProperty("--my",e.clientY-r.top+"px")}},{passive:true});
[].forEach.call(document.querySelectorAll("dialog"),function(d){d.addEventListener("click",function(e){if(e.target===d)d.close()})});
document.addEventListener("keydown",function(e){if(e.key==="Escape"&&$("links").classList.contains("open")){$("links").classList.remove("open");$("menu").setAttribute("aria-expanded",false)}});
if(!("IntersectionObserver" in window))[].forEach.call(document.querySelectorAll(".reveal"),function(el){el.classList.add("in")});
})();
})();
