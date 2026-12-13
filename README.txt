FAVOUR SOLUTIONS - ATGSS2026
Easiest: put your key in the .env file (GEMINI_API_KEY=...), then run:  node server.js
Keep .env private. Do not share it or the zip that contains it. Share .env.example instead.
Or set it in the terminal (Node 18+):
    Linux/Mac:           GEMINI_API_KEY=your_key node server.js
    Windows PowerShell:  $env:GEMINI_API_KEY="your_key"; node server.js
    Windows CMD:         set GEMINI_API_KEY=your_key && node server.js
then open http://localhost:3000
Optional settings: GEMINI_MODEL (default gemini-3.8-flash; e.g. gemini-4-argon or gemini-4-carbon), GEMINI_THINKING (low, medium or high).
Get a free key at https://aistudio.google.com/apikey
Without a key the site still works (search, browse, written lessons). Only the AI explanations need the key.

public/                     the website files served to visitors (index.html, css, js, data, vendor)
public/data/topics.js      612 topics from the 13 ECZ O-Level syllabi (Biology, Chemistry, Physics use sub-topics)
public/data/lessons.js     hand-written lessons (Maths Form 1 plus samples in Biology, Chemistry, Physics). Key = subjectId:topicCode
public/data/lessons.generated.js  draft lessons made by the generator (empty until you run it)
tools/generate-lessons.js  writes a draft lesson for every topic that has none:
    GEMINI_API_KEY=your_key node tools/generate-lessons.js bio          (one subject)
    GEMINI_API_KEY=your_key node tools/generate-lessons.js math --form 2
    GEMINI_API_KEY=your_key node tools/generate-lessons.js              (everything, can be stopped and re-run)
Drafts show a "Draft lesson" label until a teacher approves them (remove "draft":true).
Older versions: _previous-version and _original-backup.
gemini.js               the only file that talks to Google Gemini (used by server.js and the generator)
tools/test-gemini.js      checks your key and model and prints the exact problem:  node tools/test-gemini.js
Maths in AI answers and lessons is typeset with KaTeX, bundled in public/vendor/katex so it works offline.
The server (server.js) answers the website and /api routes locally; the api/ folder runs the same logic on Vercel.
GEMINI_THINKING defaults to high (set low, medium or off in .env if needed). If a model rejects it, the server retries without it automatically.

RELIABILITY
If the first Gemini model runs out of its free quota or fails, the server tries the next one automatically and
skips models that are out of quota for a while. Settings (in .env): GEMINI_MODEL=first choice,
GEMINI_FALLBACK_MODELS=comma list (default gemini-4-hydrogen,gemini-3.5-flash-lite,gemini-3.1-flash-lite).
Free keys have small daily limits. For many learners, turn on billing in Google AI Studio, or write lessons ahead of time
with tools/generate-lessons.js so learners rarely need a live AI request.

ACCOUNTS AND SAVED WORK
- People sign up and log in on the site. Accounts, saved work and reset links are kept in the storage/ folder (created automatically; keep it private and back it up).
- Passwords are stored scrambled (scrypt), never as plain text.
- "Save for later" keeps a topic or AI explanation for 7 days, then it is removed automatically.
- Forgot password: the person enters their email and receives a link (valid 1 hour, works once) to choose a new password.
  This needs Brevo email settings in .env (BREVO_API_KEY, MAIL_FROM). See EMAIL SETUP below.
  If email is not set up, the reset link is printed in the terminal instead (good for testing on your own computer).
- Set PUBLIC_URL to the real web address when the site is online (use https), so reset links and secure cookies point to the right place.

DAILY QUIZZES, POINTS AND THE WEEKLY PRIZE
- Logged-in students get one AI-generated quiz each Monday to Thursday. Each quiz has 10 curriculum-based multiple-choice questions for the student's form.
- The six quiz subjects are Mathematics, Chemistry, Physics, Biology, Principles of Accounts and English. Four subjects run each week and the schedule rotates so all six are used over the following weeks.
- Each quiz day is worth 25% of the weekly result. Friday is consolidation day: the four daily scores are added and shown as a weekly percentage.
- A student who reaches 80% or more across the four quizzes qualifies for the 50 kwacha weekly prize. The teacher account sees the qualifiers and can mark the prize paid; this only keeps a record and does not move money.
- The student's form is chosen when they sign up, or on their first quiz for an older account. It is saved so the AI keeps the questions at the right level.
- Questions are personalised per student but follow the same subject, form and fairness rules. Correct answers are never sent to the browser before submission; the server marks the quiz and returns explanations afterwards.
- Logged-in students can also ask questions, answer classmates and share research notes. Posts are only visible to logged-in students.
- Sharing a note by email sends it to the registered addresses the student enters (or to every registered student) as an attached HTML document. Replies go to the student's own login email. Only registered students can be recipients.
- The leaderboard shows the top students by points. Points are earned for questions, answers, accepted answers, notes and quiz answers.
- The teacher is the account registered with TEACHER_EMAIL (default peculiarleonard@gmail.com). Set TEACHER_EMAIL in .env or Vercel to use another address.
- Quiz attempts, community posts and prize records are kept in Supabase when configured, otherwise in storage/quiz.json, storage/community.json and storage/rewards.json.
- Site settings live in public/data/site.js: brand, syllabus, forms, prize amount/currency/label, points for asking, answering, accepted answers and notes, and the quiz subjects/questions/weight/pass mark/points per correct answer. The page and the server both read this file, so change the values there once.

KEEPING LOGINS AFTER A RESTART (important when the site is online)
- On hosts such as Render the storage/ folder is wiped on every restart or deploy, so accounts and saved work would disappear (you log in, then later you are told the account does not exist).
- To fix this, the site can keep its data in Supabase (free) instead. Create a project at https://supabase.com, then in its SQL editor run:
    create table if not exists kv_store (
      key text primary key,
      value jsonb,
      updated_at timestamptz default now()
    );
  Then set SUPABASE_URL and SUPABASE_SERVICE_KEY in .env (Project Settings > API). On a host, add them as environment variables, not in the repo.
- When those two are set the site loads and saves accounts, resets and saved work in Supabase, so logins survive restarts. Without them it still works but only until the server restarts.
- Logins use a signed session cookie (not a shared sessions file), so saving work keeps working even when each /api endpoint runs as a separate serverless function on Vercel. Set AUTH_SECRET to any long random string in your environment variables; it must be the same for every function. If it is not set, the Supabase service key (or Gemini key) is used to sign the cookie.

EMAIL SETUP (so the password-reset email arrives)
The site sends reset emails through the Brevo HTTPS API (Gmail SMTP is often blocked on hosts like Render):
 1. Create a free account at https://www.brevo.com
 2. Verify the sender address you want to send from (Senders & IP > Senders). The sender defaults to peculiarleonard@gmail.com, so verify that address (or set MAIL_FROM to another verified address).
 3. Create an API key at https://app.brevo.com/settings/keys/api
 4. In .env set BREVO_API_KEY=... and PUBLIC_URL=https://your-site-address (MAIL_FROM and MAIL_REPLY_TO are optional; both default to peculiarleonard@gmail.com)
 5. Restart the site (node server.js). The start-up lines say whether email is ready.
 6. Test:  node tools/test-email.js   (it sends a test email and explains any problem)
Reset emails from a new sender can land in Spam at first; marking one "Not spam" fixes that.

DEPLOY ON VERCEL (serverless)
- The site is ready for Vercel: public/ holds the website, the api/ folder runs the same server code (one function per /api endpoint).
- Vercel has no permanent disk, so Supabase (see KEEPING LOGINS AFTER A RESTART) is required or logins will vanish. Set these in Vercel: Project > Settings > Environment Variables:
    GEMINI_API_KEY, PUBLIC_URL=https://your-app.vercel.app,
    AUTH_SECRET=any long random string,
    SUPABASE_URL, SUPABASE_SERVICE_KEY,
    TEACHER_EMAIL=peculiarleonard@gmail.com  (the account that can award the prize),
    BREVO_API_KEY  (for reset and note emails; the sender defaults to peculiarleonard@gmail.com)
- Deploy: push this repo to GitHub, then on https://vercel.com import the repo. Framework preset: Other. Leave Build Command empty. Vercel serves public/ and the functions in api/ automatically.
- Do NOT put secrets in the repo or .env on Vercel; use the Environment Variables screen. .env is ignored by Vercel.
- For a clean production start, keep the Supabase kv_store table empty and do not run the app locally against it with an old storage/users.json, so no test accounts are seeded.
- The AI request may take a while; vercel.json sets maxDuration 60s for the function (Hobby plan maximum). If your plan caps lower, lower it to match.
- After deploying, open the site, register an account, redeploy (or wait), then log in again to confirm the account persists.
