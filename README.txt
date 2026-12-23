FAVOUR SOLUTIONS - ATGSS2026
Easiest: put your key in the .env file (GEMINI_API_KEY=...), then run:  node server.js
Keep .env private. Do not share it or the zip that contains it. Share .env.example instead.
Or set it in the terminal (Node 20+):
    Linux/Mac:           GEMINI_API_KEY=your_key node server.js
    Windows PowerShell:  $env:GEMINI_API_KEY="your_key"; node server.js
    Windows CMD:         set GEMINI_API_KEY=your_key && node server.js
then open http://localhost:3000
Optional settings: GEMINI_MODEL (default gemini-3.5-flash-lite), GEMINI_THINKING (low, medium or high).
Get a free key at https://aistudio.google.com/apikey
Without a key the site still works (search, browse, written lessons). Only the AI explanations need the key.

public/                     the website files served to visitors (index.html, css, js, data, vendor)
public/data/topics.js      612 topics from the 13 ECZ O-Level syllabi (Biology, Chemistry, Physics use sub-topics)
public/data/lessons.js     hand-written lessons (Maths Form 1 plus samples in Biology, Chemistry, Physics). Key = subjectId:topicCode
tools/generated.json       draft lessons made by the generator (never served to students)
tools/generate-lessons.js  writes a draft lesson for every topic that has none:
    GEMINI_API_KEY=your_key node tools/generate-lessons.js bio          (one subject)
    GEMINI_API_KEY=your_key node tools/generate-lessons.js math --form 2
    GEMINI_API_KEY=your_key node tools/generate-lessons.js              (everything, can be stopped and re-run)
Drafts show a "Draft lesson" label until a teacher approves them (remove "draft":true).
Older versions: _previous-version and _original-backup.
gemini.js               the only file that talks to Google Gemini (used by server.js and the generator)
pdf.js                  builds the PDF downloads for saved work and shared notes (no extra dependency)
tools/test-gemini.js      checks your key and model and prints the exact problem:  node tools/test-gemini.js
Maths in AI answers and lessons is typeset with KaTeX, bundled in public/vendor/katex so it works offline.
The server (server.js) answers the website and /api routes locally; api/index.js runs the same logic on Vercel. Vercel Hobby allows 12 serverless functions: keep ONLY api/index.js as a function and route all /api/* requests to it via vercel.json rewrite. New endpoints go through api/index.js/server.js, never as new files in api/.
GEMINI_THINKING defaults to high (set low, medium or off in .env if needed). If a model rejects it, the server retries without it automatically.

BROWSER SUPPORT (front-end)
Supported/tested target: Chrome, Edge, Opera, Samsung Internet and UC Browser on Android 7+ (Chromium 80+), Firefox 90+, Safari on iOS 14+ and macOS.
Older browsers must still show readable content and navigation even if some styling is lost (plain-colour fallbacks before color-mix(), 100vh before 100dvh, inset fallbacks, no :has() dependency for core use, -webkit-backdrop-filter + solid fallback, fixed font/width fallbacks before clamp()/min()/max() where used, and flex-gap margin fallbacks applied when a JavaScript feature check adds .no-flex-gap).
JavaScript is kept compatible with this floor (no optional chaining/nullish coalescing/replaceAll/at/Object.hasOwn/structuredClone/top-level-await dependency in front-end scripts; optional catch binding avoided). Very old/no-JS browsers see a noscript message; full static/SSR subject pages are planned for the SEO phase (not built now).

CROSS-BROWSER SMOKE/RESPONSIVE TESTS
Default (Chromium only, works with system Chromium):
  npm test
  npm run check:responsive

Select engines with BROWSERS (comma-separated: chromium,firefox,webkit). A missing engine is skipped with a clear message.
  BROWSERS=chromium,firefox,webkit node --test --test-concurrency=1 tests/browser-smoke.test.js
  BROWSERS=chromium,firefox,webkit npm run check:responsive

Install Playwright engines (downloads browser builds):
  npx playwright-core install firefox webkit
  # On Debian/Ubuntu also install system deps if needed:
  npx playwright-core install-deps firefox webkit

The responsive check covers 320/375/768/1280 widths plus mobile emulations (small Android phone, iPhone, tablet). The smoke test covers student/teacher/admin flows, CSRF headers, quiz submit, and version banner behaviour.

RELIABILITY
If the first Gemini model runs out of its free quota or fails, the server tries the next one automatically and
skips models that are out of quota for a while. Settings (in .env): GEMINI_MODEL=first choice,
GEMINI_FALLBACK_MODELS=comma list (default gemini-3.1-flash-lite,gemini-4-hydrogen,gemini-3.8-flash).
Free keys have small daily limits. For many learners, turn on billing in Google AI Studio, or write lessons ahead of time
with tools/generate-lessons.js so learners rarely need a live AI request.

ACCOUNTS, SESSIONS AND SAVED WORK
- People sign up and log in on the site. Accounts, password-reset tokens, saved work, quiz data and community data are stored in PostgreSQL.
- Passwords are hashed with bcrypt (12 rounds by default). Existing scrypt hashes are still accepted once and are upgraded to bcrypt on the next successful login.
- Emails are trimmed and lowercased during signup, login and password reset, and the database has a case-insensitive unique email index.
- Login sessions are stateless HS256 JWTs in an HttpOnly, SameSite=Lax cookie. Every /api invocation checks the signed token and the user row, so sessions survive Vercel cold starts and different serverless instances.
- Set JWT_SECRET to a long random value and use the same value in every environment. Without JWT_SECRET the server falls back to AUTH_SECRET; if neither is set, it creates one random session secret in PostgreSQL app_meta and reuses it across instances and deployments.
- Set PUBLIC_URL to the real https web address when the site is online. The cookie becomes Secure automatically on Vercel, HTTPS requests and https PUBLIC_URL.
- "Save for later" keeps a topic or AI explanation for 7 days, then it is removed automatically.
- My saved work can be downloaded as a PDF, or shared: Share opens Shared notes with the saved title, subject and answer already filled in so the student can review and post it.
- Forgot password: the person enters their email and receives a link (valid 1 hour, works once) to choose a new password. This needs Brevo email settings in .env (BREVO_API_KEY, MAIL_FROM). See EMAIL SETUP below. If email is not set up locally, the reset link is printed in the terminal and the app opens the reset screen; in production it shows a clear setup message instead of pretending.

DAILY QUIZZES, POINTS AND THE WEEKLY PRIZE
- Logged-in students get one AI-generated quiz each Monday to Thursday. Each quiz has 10 curriculum-based multiple-choice questions for the student's form.
- The six quiz subjects are Mathematics, Chemistry, Physics, Biology, English and Civic Education. Four subjects run each week and the schedule rotates so all six are used over the following weeks.
- Each quiz day is worth 25% of the weekly result. Friday is consolidation day: the four daily scores are added and shown as a weekly percentage.
- A student who reaches 80% or more across the four quizzes qualifies for the 50 kwacha weekly prize. The teacher account sees the qualifiers and can mark the prize paid; this only keeps a record and does not move money.
- The student's form is chosen when they sign up, or on their first quiz for an older account. It is saved so the AI keeps the questions at the right level.
- Questions are personalised per student but follow the same subject, form and fairness rules. Correct answers are never sent to the browser before submission; the server marks the quiz and returns explanations afterwards.
- Logged-in students can also ask questions, answer classmates and share research notes. Posts are only visible to logged-in students.
- Conversations are separated by form. A student sees posts from their own form plus older posts that have no form; the teacher sees every form. New posts store the author's form, so one form's questions and notes do not appear to another form.
- Questions and notes can be filtered by subject, or left grouped under collapsible subject headings.
- Every shared note has a Download PDF link. Saved work has its own PDF link in My saved work.
- Sharing a note by email sends it to the registered addresses the student enters (or to every registered student) as an attached HTML document. Replies go to the student's own login email. Only registered students can be recipients.
- The leaderboard shows the top students by points. Points are earned for questions, answers, accepted answers, notes and quiz answers.
- Points levels are Gold (50+), Silver (25+), Bronze (10+) and Rising (under 10). The level is shown beside the student's points and on the leaderboard.
- The teacher is the account registered with TEACHER_EMAIL (default peculiarleonard@gmail.com). Set TEACHER_EMAIL in .env or Vercel to use another address.
- Quiz attempts, community posts and prize records are kept in PostgreSQL (kv_store).
- Site settings live in public/data/site.js: brand, syllabus, forms, prize amount/currency/label, points for asking, answering, accepted answers and notes, point levels (Gold/Silver/Bronze/Rising thresholds), and the quiz subjects/questions/weight/pass mark/points per correct answer. The page and the server both read this file, so change the values there once.

DATABASE AND LOGIN PERSISTENCE (required online)
- The site now requires PostgreSQL. Set DATABASE_URL_POOLED (preferred on Vercel) or DATABASE_URL or POSTGRES_URL. The pool uses SSL with rejectUnauthorized: false in production.
- Tables are created automatically on first use: users, password_resets, saved_work, kv_store and app_meta. The unique email index is case-insensitive.
- On a fresh database, the server imports accounts from storage/users.json when that file is present. If SUPABASE_URL and SUPABASE_SERVICE_KEY are still configured, it also imports the legacy Supabase users and saved work once. The import retries while the users table is empty, even if an older deployment wrote the legacy_import_v1 marker. For an existing production site, keep those two Supabase values set for the first PostgreSQL deploy, confirm the accounts appear, then remove them.
- Set JWT_SECRET to any long random string and keep it identical across every Vercel environment/function. If it is omitted, the app generates and stores a stable random secret in PostgreSQL app_meta. Sessions are signed JWTs checked against the users table, so a serverless instance does not need a shared sessions file.
- If the database is unreachable, login returns a 500 server error instead of pretending the password was wrong. Account and session lookups fail closed.
- Existing local storage/ files are no longer used for new data after the PostgreSQL migration.

EMAIL SETUP (password reset + shared-note emails, Brevo API)
The site sends emails through the Brevo HTTPS API (Gmail SMTP is often blocked on hosts like Render):
 1. Create a free account at https://www.brevo.com
 2. Verify the sender address (Senders & IP > Senders). Default sender is peculiarleonard@gmail.com; verify it or set MAIL_FROM to a verified address.
 3. Create an API key at https://app.brevo.com/settings/keys/api
 4. Set env vars (local .env / Vercel Environment Variables):
      BREVO_API_KEY=your-brevo-api-key
      MAIL_FROM=peculiarleonard@gmail.com        (must be verified in Brevo)
      MAIL_FROM_NAME=Favour Solutions
      MAIL_REPLY_TO=peculiarleonard@gmail.com
      PUBLIC_URL=https://ms-solution-app.vercel.app  (real https URL in production)
 5. Restart the site (node server.js). Start-up line shows "Email for password resets: ready...".
 6. Test:  node tools/test-email.js
Notes: without email config, local dev prints the reset link and opens the reset screen; production shows a clear setup error. Shared-note emails also need these settings. New-sender emails can land in Spam at first.

DEPLOY ON VERCEL (serverless)
- The site is ready for Vercel: public/ holds the website and api/index.js runs the same server code as the single serverless function. npm install installs pg and bcryptjs.
- Vercel has no permanent disk, so PostgreSQL is required. Set these in Vercel: Project > Settings > Environment Variables:
    DATABASE_URL_POOLED (or DATABASE_URL / POSTGRES_URL), JWT_SECRET=any long random string,
    GEMINI_API_KEY, GEMINI_MODEL=gemini-3.5-flash-lite, PUBLIC_URL=https://your-app.vercel.app,
    TEACHER_EMAIL=peculiarleonard@gmail.com  (the account that can award the prize),
    BREVO_API_KEY  (for reset and note emails; the sender defaults to peculiarleonard@gmail.com)
- Deploy: push this repo to GitHub, then on https://vercel.com import the repo. Framework preset: Other. Leave Build Command empty. Vercel runs npm install and serves public/ and the functions in api/ automatically.
- Do NOT put secrets in the repo or .env on Vercel; use the Environment Variables screen. .env is ignored by Vercel.
- For a clean production start, use a fresh PostgreSQL database and do not copy old test accounts into it.
- The AI request may take a while; vercel.json sets maxDuration 60s for the function (Hobby plan maximum). If your plan caps lower, lower it to match.
- After deploying, open the site, register an account, redeploy, then log in again to confirm the account persists across serverless instances.

PHASE 2 NOTES (upgrade/phase-2, Parts A/B and B follow-ups done; Part C teacher review done)
- Part A: tools/generate-lessons.js generates draft lessons as structured JSON (current lesson shape), keyed by stable unique topic.id; skips hidden/suspect topics (suspect only when verified). Physics generation blocked until Physics list confirmed; Commerce generation blocked until strand map confirmed. Resume skips legacy subject:code only when it maps to exactly one topic (ambiguous legacy keys use unique id only). Flags: --subject --form --limit --dry-run --force --rpm. Includes request estimate (base attempts plus one capped field repair), RPM cap, retry/backoff, shared backslash-safe JSON parsing before JSON.parse, control-character rejection, sanitizeLessonText(), progress/failure logs. Surplus AI fields/items are stripped or trimmed before the strict contract is checked; missing/malformed content is rejected with a field-specific reason. A LaTeX/control-character field error gets at most one targeted field repair request (temperature 0) before whole-lesson regeneration; logs and failures file record requests, repairs, field and exact bad text. The final Summary prints generated, rejected with reasons and skipped. Loads .env the same way as gemini.js (no values printed); if GEMINI_API_KEY is missing, prints a clear message.
- Part B DB (additive): lessons(topic_id, subject_id, form, content jsonb, status draft/approved/rejected, version, generated_at, reviewed_by, reviewed_at, review_note; unique topic_id+version); lesson_revisions(lesson_id FK, topic_id, version, content snapshot, edited_by, edited_at, note); ai_cache(key hash of normalised question+subject+form+kind, answer jsonb, created_at, expires_at, hit_count).
- tools/import-lessons.js imports tools/generated.json (topic-id keyed) as DRAFT v1. Dry-run default; --apply prints DB host (never credentials) and requires interactive YES confirmation before writing. Idempotent; never overwrites existing rows; never touches approved/edited lessons; --force adds a NEW draft version only.
- Serving order: approved DB lesson via GET /api/lesson?id=<topicId> (approved only, 404 otherwise; id validated; rate-limited; Cache-Control ~5 min) > hand-written public/data/lessons.js (id or legacy key) > live AI fallback. Generated drafts stay in tools/generated.json or the DB as drafts; nothing generated is written under public/ or loaded by the front end. Students never receive draft/rejected lessons; approved API content has draft:false even if an older row stored draft:true. Front end fetches lesson on demand.
- AI answer cache (/api/ask,/api/explain): normalized question+subject+form key, only <=300 chars, no email/phone/personal data, not user-tied, not fresh/diagram, sanitized before store, 7 day expiry by default (AI_CACHE_DAYS), occasional expired/over-cap cleanup (~1 in 50 writes, >5000 rows oldest-first). tools/clear-ai-cache.js is dry-run by default (--apply/--all/--older-than/--match, host printed only, YES required). Cache hit still counts against rate limit. CSRF/origin/rate limits unchanged. /api/lesson errors use Cache-Control: no-store; frontend shows a loading state and falls back after 4s.

- Part C teacher review: /teacher.html (phone responsive) + public/js/teacher.js + teacher.js API. Teacher identity is auth.isTeacher(): the logged-in email must match TEACHER_EMAIL (default peculiarleonard@gmail.com). All /api/teacher routes return 401 logged out, 403 for students; state-changing routes require the Phase 1 CSRF/origin check plus shared per-user/IP rate limiter. Dashboard shows approved/draft/rejected/missing counts and hidden/suspect separately; filter by subject/form/status/search. Review screen shows a student-style preview beside the edit form, revision history, Save draft / Approve / Reject (note required) / Revert to draft. Saving keeps draft:true, approving sets draft:false, reverting restores draft:true. Approve-all is limited to one subject+form, shows a confirmation with the count, approves only valid drafts, and records each approval in lesson_revisions with reviewed_by/reviewed_at. Stale saves/approvals return 409. No student personal data is shown; all rendered values are escaped. Vercel routes /api/teacher/* to api/index.js with the Phase 1 headers unchanged.
- PHASE2_RUNBOOK.md gives non-developer commands for small test batches, draft review, TEST/PROD import, nightly batches, resume/retry, revert, cache clearing and quota safety. Never print keys.

TESTS
- Unit/mock tests (no database needed):  npm test
- Real-Postgres integration tests (separate from npm test): set TEST_DATABASE_URL to a disposable Postgres database whose name contains "test", then run:
    TEST_DATABASE_URL="postgres://USER:PASSWORD@HOST:5432/your_test_db" npm run test:integration
  Safety: the runners refuse to start unless the database name contains "test". They never read DATABASE_URL/.env for the test target, print only host + database name (no credentials), create an isolated schema per run, and drop it afterwards. Use a dedicated empty test database; do not point it at production. Tests are split into small files under tests/integration/ (helpers.js + schema/migration/concurrency/content/roles).

- Part D Past Papers (structure only): /past-papers.html + /js/past-papers.js let logged-in students browse published papers by subject/form/year/search and open a PDF or validated external link. Marking schemes are never returned with paper/question lists; students request them one question at a time. Lesson pages show a "Related past questions" section that uses stable topic.id and also resolves legacy subject:code tags.
- Teacher APIs: /api/teacher/past-papers (list), /api/teacher/past-paper?id= (detail), /api/teacher/past-paper/save, /status, /delete and /file?id= (raw PDF, max 3 MB, %PDF- check). The upload route accepts base64 JSON up to ceil(3 MB * 4 / 3) + 256 KB (~4.25 MB) so a 3 MB PDF fits after encoding; this larger body limit applies only to past-paper upload routes, not the whole site. The /past-papers.html manage section is shown only after /api/me confirms a teacher/admin account; an admin or approved teacher reaches it from the Past Papers page. Teacher auth, CSRF/origin and shared rate limits are unchanged. Drafts stay hidden until status is published; publishing a PDF requires an uploaded file and publishing a link requires a valid http/https address. All paper/API routes send noindex; there is no sitemap entry.
- DB (additive): past_papers(id, subject_id, form, year, paper_number, title, source_note, file_kind none/link/pdf, file_url, file_data bytea, file_size, status draft/published, created_by, created_at) and past_questions(id, paper_id FK ON DELETE CASCADE, question_number, topic_id, text, marks, marking_scheme, status). No content is seeded or scraped: the site owner must add papers and tag questions themselves.
- IMPORTANT: only upload and publish papers you are sure you have the right to share. Check copyright, ECZ/exam-board rules and source permissions before adding any file or external link.

- Part R roles (student / teacher / admin): the admin is the account with the email ADMIN_EMAIL, or TEACHER_EMAIL if ADMIN_EMAIL is unset, or peculiarleonard@gmail.com if neither is set. The admin keeps every existing teacher power. auth.isTeacher() now means approved teacher OR admin; auth.isAdmin(), auth.isStudent() and auth.teacherSubjects() are also exported. /api/me includes role, status, subjects and school as a UI hint only; the server checks roles on every request.
- Teacher applications: /api/role/code emails a 6-digit Brevo code (15 minutes, 5 attempts, rate limited) and /api/role/apply stores the application after that code is checked. Additive tables: teacher_roles, role_audit and role_email_codes. The admin screen is a section of /teacher.html; only the admin can call /api/teacher/roles and /api/teacher/role/decide. Every apply/approve/reject/suspend/reinstate writes role_audit. Pending, rejected and suspended teachers have no teacher powers.
- Permission defaults: prize marking is admin only; lesson review is approved teachers for their own subjects plus admin; past papers remain teacher/admin; leaderboard, prize and points exclusion apply to every non-student role. Community and quiz logic are unchanged for students.
- Fresh-database safety: if no account exists for the admin email yet, /api/register requires a confirmed code for that email first. An existing admin account is unaffected. Never commit .env or print codes.

- Part 2 dedicated teacher sign-up/login: /teacher.html has Teacher login and Apply as a teacher tabs. Public POST /api/teacher/signup/code sends a 6-digit Brevo code with a generic response that never reveals account existence; limits are 3 codes/email/hour and 10 codes/IP/hour. POST /api/teacher/signup/verify checks the code first (15-minute expiry, 5 attempts, hashed storage, constant-time compare; 5/email and 20/IP per 15 minutes), then rejects student-email conflicts, creates account_type='teacher' with pending teacher_roles and a role_audit entry. State-changing calls use the Phase 1 CSRF/origin check; the front end fetches GET /api/me first so visitors have the fs_csrf cookie before their first POST.
- Login state routing: a non-admin teacher using the main student login is redirected to /teacher.html; an admin may use either entrance. /api/me and /api/login include account_type plus role, status and subjects as UI hints; the server rechecks teacher_roles on every protected request. Pending teachers see only the waiting message, rejected teachers see the admin note, suspended teachers see the suspended message, and students using the teacher portal get a clear link to student login. Approved teachers/admin see portal links to Lesson review, Past papers and My subjects.
- Non-student restrictions: teachers/admin cannot start or submit the student quiz, earn quiz/community points, appear on the leaderboard, or enter the prize pool; admin may open the quiz view only. Teachers/admin cannot post in or manage the student community. Every role decision still writes role_audit; admin approval/rejection/suspension emails are sent only when Brevo is configured and fail silently otherwise.
- Part 2 verification: mocked tests cover signup CSRF/rate limits and generic responses, code expiry/attempts, role hints and note delivery, visitor CSRF cookie, student 403 on teacher routes, quiz/admin role restrictions, and the existing admin role screen. tools/responsive-check.mjs checks teacher portal tabs/inputs and the /past-papers.html manage screen at 320/375/768/1280 px. No new Vercel function file was added.

PHASE 1 SECURITY NOTES
- Rotate exposed secrets by following ROTATE_SECRETS.md before redeploying.
- A shared PostgreSQL rate limiter (rate_limits table) protects AI, quiz, community and account routes. Per-user limits are strict; per-IP limits are high backstops because schools share IPs.
- Security headers are shipped as Content-Security-Policy-Report-Only first. CSP is defined once in security-headers.js and reused by server.js and vercel.json. Review browser console/Network CSP reports and /api/csp-report server logs before enforcing by renaming the header to Content-Security-Policy.
- CSP external sources currently required by the page: Google Fonts CSS (https://fonts.googleapis.com) and font files (https://fonts.gstatic.com) loaded by public/index.html; KaTeX is local (/vendor/katex/*). connect-src allows https: for same-origin/API needs and future fetches; tighten after report review.
- CSRF: the site reads the fs_csrf cookie and echoes it in X-CSRF-Token on state-changing POST/DELETE requests. Login/register return a fresh csrf value; GET /api/me also provides csrf. State-changing requests without a valid matching token/origin are rejected with 403. GET requests are unaffected.
- Password reset requests and direct resets return generic responses (no email enumeration) with a minimum response time on the server.
- Quiz attempts are stored in quiz_attempts (unique user+date+subject); regeneration uses a per-student seed and an overlap cap of 3 prompts. Resubmission returns HTTP 200 with already:true and the stored result and never re-scores or re-awards points.
- Prize marking uses prize_audit (unique kind+week+student); week keys use Africa/Lusaka (UTC+2) Monday boundaries.
- storage/users.json was NOT scrubbed during Phase 1 pending confirmation that accounts exist in PostgreSQL. Keep it private; do not commit it.
- Manual verification before enforcing CSP: open the Vercel preview, use DevTools Console/Network for "Content Security Policy" report-only violations, and check server logs for [CSP-REPORT] from /api/csp-report.

CLOUDFLARE REVERSE PROXY (Zambia access, optional)
- Problem: Vercel app domain can be unreachable in normal browsers in Zambia (Tor works). Cloudflare workers.dev is reachable.
- Solution: a pure reverse-proxy Cloudflare Worker forwards all requests to the Vercel origin. Backend stays on Vercel (server.js/pg/auth/rate limits unchanged). No backend code is ported to Workers.
- Files: cloudflare/proxy-worker.js, cloudflare/wrangler.toml, cloudflare/README.md, docs/cloudflare-proxy.md. cloudflare/ is in .vercelignore.
- Vercel env (optional, only when using proxy): PROXY_SECRET = same random value set on the Worker via `wrangler secret put PROXY_SECRET`.
  When PROXY_SECRET is set, lib_http.js clientIp() trusts X-Client-IP only with the matching X-Proxy-Secret (constant-time); wrong/missing secret or unset PROXY_SECRET keeps the old behaviour (x-forwarded-for first entry, x-real-ip, socket).
- No CORS/SameSite/cookie-domain changes; browser stays same-origin on the workers.dev URL.
- Free plan ~100,000 requests/day. Later: custom domain on Cloudflare DNS in front of Vercel.
