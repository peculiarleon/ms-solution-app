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

data/topics.js             611 topics from the 13 ECZ O-Level syllabi (Biology, Chemistry, Physics use sub-topics)
data/lessons.js            hand-written lessons (Maths Form 1 plus samples in Biology, Chemistry, Physics). Key = subjectId:topicCode
data/lessons.generated.js  draft lessons made by the generator (empty until you run it)
tools/generate-lessons.js  writes a draft lesson for every topic that has none:
    GEMINI_API_KEY=your_key node tools/generate-lessons.js bio          (one subject)
    GEMINI_API_KEY=your_key node tools/generate-lessons.js math --form 2
    GEMINI_API_KEY=your_key node tools/generate-lessons.js              (everything, can be stopped and re-run)
Drafts show a "Draft lesson" label until a teacher approves them (remove "draft":true).
Older versions: _previous-version and _original-backup.
gemini.js               the only file that talks to Google Gemini (used by server.js and the generator)
tools/test-gemini.js      checks your key and model and prints the exact problem:  node tools/test-gemini.js
Maths in AI answers and lessons is typeset with KaTeX, bundled in vendor/katex so it works offline.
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

KEEPING LOGINS AFTER A RESTART (important when the site is online)
- On hosts such as Render the storage/ folder is wiped on every restart or deploy, so accounts and saved work would disappear (you log in, then later you are told the account does not exist).
- To fix this, the site can keep its data in Supabase (free) instead. Create a project at https://supabase.com, then in its SQL editor run:
    create table if not exists kv_store (
      key text primary key,
      value jsonb,
      updated_at timestamptz default now()
    );
  Then set SUPABASE_URL and SUPABASE_SERVICE_KEY in .env (Project Settings > API). On a host, add them as environment variables, not in the repo.
- When those two are set the site loads and saves accounts, sessions, resets and saved work in Supabase, so logins survive restarts. Without them it still works but only until the server restarts.

EMAIL SETUP (so the password-reset email arrives)
The site sends reset emails through the Brevo HTTPS API (Gmail SMTP is often blocked on hosts like Render):
 1. Create a free account at https://www.brevo.com
 2. Verify the sender address you want to send from (Senders & IP > Senders), e.g. your Gmail address.
 3. Create an API key at https://app.brevo.com/settings/keys/api
 4. In .env set BREVO_API_KEY=..., MAIL_FROM=Favour Solutions <your-address> and PUBLIC_URL=https://your-site-address
 5. Restart the site (node server.js). The start-up lines say whether email is ready.
 6. Test:  node tools/test-email.js   (it sends a test email and explains any problem)
Reset emails from a new sender can land in Spam at first; marking one "Not spam" fixes that.
