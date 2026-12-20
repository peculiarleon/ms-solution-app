# Favour Solutions UI audit and proposal

Status: audit-and-proposal only. No application source was changed for this step. This report, `COMMUNITY_SPEC.md`, the wireframes, screenshots, and `measurement.json` are the deliverables. Work is on `upgrade/ui`; the notes directory is excluded from deployment by `.vercelignore`.

## Scope and method

The audit covers the current student home/search/lesson/quiz/community flow, auth dialogs, account menu, teacher portal states, and past-papers library/manage pages.

Evidence was captured with headless Chromium at 375 px and 1280 px widths in light and dark schemes. APIs were mocked to make each state reproducible; screenshots therefore show intended UI states with representative data, not live user content. The approved-lesson capture also injected a temporary `readData` shim because `public/js/app.js:283` calls an undefined global `readData`. That production bug means approved DB lessons cannot render in the real app; it was not changed here.

The screenshots are visual artifacts for review. Pixel-level visual judgement was not available in this session, so findings below rely on the captured screens, DOM/computed styles, CSS source, and network measurements. Lighthouse was not run because no Lighthouse binary or dependency is available and adding one was outside this step.

## Deliverables

- 80 PNG files in `docs/ui-audit/screens/`: 20 states x 2 widths x 2 colour schemes.
- States: `home-loggedin`, `home-loggedout`, `search-results`, `login-dialog`, `signup-dialog`, `account-menu`, `account-dialog`, `lesson-handwritten`, `lesson-approved-db`, `quiz-start`, `quiz-question`, `quiz-result`, `community`, `teacher-login`, `teacher-apply`, `teacher-review`, `teacher-admin`, `past-papers-library`, `past-papers-detail`, `past-papers-manage`.
- Naming: `STATE-WIDTH-light.png` and `STATE-WIDTH-dark.png`.
- `measurement.json`: 12 measured page/width/scheme combinations.
- Static HTML/CSS wireframes are in `docs/ui-audit/wireframes/`: `home.html`, `community-feed.html`, `lesson.html`, `teacher.html`, `past-papers.html`.
- The full feed/data/moderation specification is `docs/ui-audit/COMMUNITY_SPEC.md`; the section below is the summary.

## Audit evidence

### Visual hierarchy and consistency

Positive:

- A single token layer defines surfaces, text, brand, state colours, radii, shadows, and layout widths at `public/css/style.css:5-32`.
- Typography is organised: body `16px/1.65`, heading scale at `public/css/style.css:39-45`, eyebrow style at `public/css/style.css:190-194`, card paragraphs at `public/css/style.css:197-198`.
- The card/grid system is reused across subjects, results, lesson, community, teacher, and past papers (`public/css/style.css:196-209`, `public/css/style.css:270-365`, `public/teacher.html:10-19`, `public/past-papers.html:13-34`).
- Quiz hierarchy is intentionally distinct: subject pill, day/date, 25% weight badge, progress bar, one question at a time, review cards (`public/css/style.css:366-433`, `public/js/app.js:855-890`). This supports the decision to preserve quiz layout and flow.
- Loading and empty states exist in code: `public/js/app.js:289-297`, `public/js/app.js:657`, `public/js/app.js:823`, `public/js/app.js:891-916`; teacher gating states are explicit at `public/js/teacher.js:371-402`; past-paper auth/error copy at `public/js/past-papers.js:43-44`.

Problems:

- Small text is widespread: `.eyebrow` is `0.72rem` (11.52 px), `.cmeta` `0.8rem`, `.qzstatus` `0.66rem`, `.qzexp summary` `0.76rem`, `.qzrq` `0.88rem`, and `.qzday span` `0.68rem` (`public/css/style.css:190-194`, `public/css/style.css:276-278`, `public/css/style.css:393-413`, `public/css/style.css:418-422`). This is tight for cheap phones.
- Teacher portal uses hard-coded inline colours and its own style block (`public/teacher.html:9-19`) rather than the shared tokens. In dark mode the measured body was `rgb(14,19,26)` / `rgb(233,238,246)`, while `.ttabs` stayed `rgb(248,250,252)`, `.tcontent` stayed `rgb(255,255,255)`, and the active tab used `#1a237e` with white text. The contrast of white/light text on those light panels is poor. Past papers uses mostly tokens but still has a separate inline block (`public/past-papers.html:13-34`).
- `public/js/teacher.js:262` and `public/js/teacher.js:394` reference `#adminPanel`, but `public/teacher.html` has no such element. The `teacher-admin` screenshot therefore shows the approved teacher status/portal rather than a real admin panel.
- Community currently reads as a set of subject-grouped answer threads rather than a feed: `renderCommunity()` uses fixed tabs and `postsHTML()` groups by subject (`public/js/app.js:948-963`, `public/js/app.js:821-829`). That is functional but does not meet the requested Facebook-style feed behaviour.

### Typography, spacing, and touch targets

- Body text is `16px` with `26.4px` line height; H1 at 375 px measured `33px`, H2 `24.875px`, H3 `17.6px`. Paragraphs are capped at `68ch` (`public/css/style.css:39-46`). This is a readable base.
- `Inter` is loaded from Google Fonts at `public/index.html:22-24`; no local subset is used. The CSS response measured 12,355 bytes. Preconnect reduces latency but does not remove the third-party dependency or data cost.
- Main section spacing uses `--section-y: clamp(3rem,5vw,4.5rem)` and card padding `clamp(1.1rem,2vw,1.35rem)` (`public/css/style.css:16`); mobile wrap width drops from `100% - 2.5rem` to `100% - 2rem` then `100% - 1.5rem` (`public/css/style.css:49`, `public/css/style.css:557`, `public/css/style.css:580`). No horizontal overflow was measured at 375 or 1280 px.
- The touch-target audit counted controls below 44 px:
  - `/index.html` 375 light/dark: 17 small targets; 1280: 15.
  - `/teacher.html`: 3 at both widths; `/past-papers.html`: 2.
  - Examples at 375: `liBtn` 61x40, `theme` 40x40, `menu` 40x40, `sfilterToggle` 333x42, subject chips 40 px high, logo 32x32, nav/footer links 36-37 px high, quiz jump select 40 px, community tabs 40-42 px.
  - Base buttons are 44 px (`public/css/style.css:69`), but small buttons, chips, icons, and mobile overrides reduce them to 40 px (`public/css/style.css:74`, `public/css/style.css:77`, `public/css/style.css:170`, `public/css/style.css:274`, `public/css/style.css:558-565`, `public/css/style.css:582-584`).
  - Existing `tools/responsive-check.mjs` threshold is about 39.5 px, so these pass today but fail a 44 px target.

### Contrast and dark mode

- Light tokens and dark tokens are complete and theme persistence exists (`public/index.html:9`, `public/css/style.css:7-32`). Focus, high-contrast, and reduced-motion handling are present (`public/css/style.css:50`, `public/css/style.css:589-605`).
- Contrast checks on token pairs found the following below WCAG AA 4.5:1 for normal text:
  - Light `--gold` `#b45309` on `--card2` `#edf1f8`: 4.43:1.
  - Light `--gold` on `--soft` `#e8eefc`: 4.32:1.
  - Other audited token pairs passed. Light `--on-brand` white on light `--brand` is 6.15:1; dark `--on-brand` `#0b1220` on dark `--brand` `#7ba0ff` is 7.41:1.
- White text on the dark brand colour is only 2.53:1; do not hard-code white there. The current `--on-brand` token is correct.
- The teacher inline style block is the main dark-mode defect: light panel colours and a navy/white active tab remain fixed in dark mode.

### CSS, JavaScript, and image weight

- `public/css/style.css`: 47,747 bytes raw / 10,655 gzip. `public/vendor/katex/katex.min.css`: 23,335 raw / 3,545 gzip. Measured CSSOM rule counts: 680 on home, 691 teacher, 701 past papers.
- Static scan found 187 class selectors in `style.css`; one class, `.creward` at `public/css/style.css:361-362`, was not found in public HTML/JS/JSON. CDP rule-usage capture was inconclusive (it reported only 87 tracked `style.css` rules), so no unused-rule percentage is claimed.
- `public/index.html:109` loads data, KaTeX, and app scripts synchronously. Measured home JavaScript is 427,503 bytes raw / about 118,776 gzip. KaTeX JS alone is 275,414 raw / 75,999 gzip; `topics.js` is 42,842, `lessons.js` 21,699, and `app.js` 82,740.
- Teacher measured 304,006 bytes of JS; past papers 338,791. KaTeX and topic data are loaded even where math is unused or minimal.
- There are no content images in the audited pages. The only repository image is `public/og-image.png` (29,872 bytes). Do not introduce images into the feed v1.
- Screenshot directory size is about 6.3 MB and is excluded from deployment.

### Empty, loading, and error states

- Home saved-work empty: `public/js/app.js:657`.
- Community gate for logged-out users: `public/js/app.js:948-952`.
- Community post empty and subject-filter empty: `public/js/app.js:823`.
- Quiz loading/start/error: `public/js/app.js:891-893`, `public/js/app.js:1164-1177`.
- Leaderboard and reward loading/error: `public/js/app.js:901-916`.
- Teacher role states: `public/js/teacher.js:371-402`.
- Past-paper 401/403 messages: `public/js/past-papers.js:43-44`.
- Gaps: loading states are plain text rather than skeleton layout; community feed failures use a toast plus re-render (`public/js/app.js:1188-1197`) but there is no persistent inline retry card in the feed body. Moderation and comment states do not exist yet.

### Accessibility summary

Positive evidence:

- No unlabelled controls or bad in-page anchors were found in the measured DOM snapshots.
- Main navigation, theme toggle, menu, search fields, dialogs, quiz jump, progress bar, and community tabs use ARIA labels or roles (`public/index.html:30-59`, `public/index.html:91-108`, `public/js/app.js:855-857`, `public/js/app.js:955-957`).
- Toast is `role="status" aria-live="polite"` (`public/index.html:107`, `public/past-papers.html:90`).
- Quiz questions use `fieldset`/`legend` and labelled radios (`public/js/app.js:859-862`).
- `:focus-visible`, `prefers-contrast`, and `prefers-reduced-motion` are handled (`public/css/style.css:50`, `public/css/style.css:589-605`).

Risks to fix in implementation:

- 40 px controls fall short of a 44 px mobile target.
- Small micro-copy reduces legibility.
- Dark teacher panels fail contrast.
- Approved-lesson rendering is broken by the undefined `readData` call.
- New feed interactions must not use raw HTML; current `md()` escapes before limited markup (`public/js/app.js:315-334`).

### Performance evidence

Local static-server paint timings from `measurement.json` (not Lighthouse, not field data):

| Page | 375 light FCP | 375 dark FCP | 1280 light FCP | 1280 dark FCP |
|---|---:|---:|---:|---:|
| `/index.html` | 1984 ms | 1576 ms | 2216 ms | 2212 ms |
| `/teacher.html` | 720 ms | 484 ms | 624 ms | 572 ms |
| `/past-papers.html` | 740 ms | 556 ms | 552 ms | 556 ms |

Home has 11 network requests and loads 12,329 bytes of HTML plus the external font CSS before first paint. The main opportunities are removing the external font request, deferring KaTeX/data, and reducing initial JavaScript.

## Design directions

### Direction 1: Trusted Study Companion

A calm, low-data, content-first interface. Keep the existing information architecture and quiz flow. Use one blue accent, neutral surfaces, a strong heading scale, larger body/meta text, 44 px targets, and generous but compact spacing. Icons stay decorative; text labels remain visible.

- Pros: fastest and safest to implement; best fit for cheap phones and weak data; preserves quiz familiarity; easiest to make accessible.
- Cons: less visually expressive; social feed will still feel restrained.

### Direction 2: Classroom Commons

A social-learning feed inside the existing community area: composer at top, chronological cards, subject/form pills, helpful answers, reactions, teacher notices, and a moderation queue. Uses avatars as initials only, no profile pages, no images, no DMs.

- Pros: directly matches the requested Facebook-style feed; encourages questions and notes; supports comments and moderation.
- Cons: highest moderation and safeguarding burden; risk of distraction and popularity pressure; more UI states and API work.

### Direction 3: Exam Operations Console

A denser teacher/past-papers workspace: tabular review lists, status chips, batch actions, keyboard-friendly filters, and a dedicated admin panel. Student pages remain identical.

- Pros: efficient for teacher workflows; clarifies draft/approved/rejected/suspended states.
- Cons: inappropriate for student screens if applied globally; dense tables need careful responsive design; does not solve the feed requirement.

### Recommendation

Use Direction 1 as the global system, add Direction 2 only inside the community feed, and add Direction 3 only in teacher/admin pages. Do not redesign quiz layout or flow; let quiz inherit new tokens only. This gives token-level consistency without risking the quiz tests or learner familiarity.

## Font plan

Preferred: remove the Google Fonts link/preconnect at `public/index.html:22-24` and use the existing system stack first: `system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`. Keep KaTeX fonts local under `public/vendor/katex/fonts`.

If brand consistency requires Inter, self-host a single Latin subset/woff2 under `public/fonts/`, use `@font-face` with `font-display: swap`, preload only the one required weight or a variable file, and set a budget of 30 KB gzipped or less. Do not request Google Fonts at runtime.

## Performance budget

Targets for the next implementation step:

- HTML: <= 15 KB gzipped on initial load.
- Critical CSS: <= 12 KB gzipped; total render-blocking CSS <= 16 KB gzipped.
- Self-hosted UI font: 0 bytes if system stack is chosen; otherwise <= 30 KB gzipped, one request, no third-party connection.
- Initial app JS: <= 40 KB gzipped; defer non-critical data and feed rendering.
- KaTeX: lazy-load only on lesson/quiz math render; <= 80 KB gzipped when needed, not on home/teacher/past-papers initial load.
- Topic/lesson data: load only for search/lesson paths; <= 20 KB gzipped initial for search.
- Images: none in the feed v1; keep OG image outside the critical path.
- Home first-party initial transfer: <= 90 KB gzipped excluding optional font/KaTeX.
- Touch targets: >= 44x44 CSS px for all controls.
- Body text >= 16 px; persistent meta text >= 12 px, preferably 13-14 px.
- Contrast: >= 4.5:1 for normal text, including gold badges and dark teacher panels.

## Community feed specification

### Product rules

- Feed is chronological by default, scoped to the learner's form. Teachers see all forms and may filter by form. Students see their own form only.
- Two contribution types remain: `question` and `note`. The daily quiz remains under `view=quiz` and is not part of the feed ranking.
- Comments are replies to a post. Reactions are limited to "Helpful" and "Thank you"; no popularity ranking, follower counts, or public profile pages.
- Moderation actions: report, hide/unhide, lock comments, delete spam, resolve report, and audit all actions. Only approved teachers/admin can moderate.
- Points stay separate from quiz marks. Existing awards (`question:1`, `answer:2`, `accepted:5`, `note:3` in `public/data/site.js:14`) remain. New comments, reactions, reports, and moderation must award zero points. Quiz points/correct answer and Friday prize qualification remain unchanged (`public/data/site.js:21-36`, `quiz.js:409-433`).
- Minor safety: no direct messages, no images, no geolocation, no school name display, no external links from user text, no "email every registered student" control for students. The current note form exposes that unsafe option (`public/js/app.js:799`, `community.js:121-139`); remove or restrict it to teacher/admin.
- User text must pass through escaping/sanitisation. Keep the existing `esc`/`md` pattern; never render raw HTML. Add length limits and rate limits for comments/reactions/reports.
- Feed writes currently load and save one `community.json` blob (`community.js:37-38`, `community.js:139-140`). High-frequency likes/comments should not be added to that blob; use additive tables instead.

### Current backend constraints

- Single Vercel function: `api/index.js:1` re-exports `server.js`; `vercel.json:6-21` routes `/api/(.*)` to it. No new `api/*.js` files.
- Community/leaderboard/reward dispatch is one regex at `server.js:371` into `community.handle` (`community.js:254-296`).
- Quiz is already namespaced as `GET|POST /api/community?view=quiz` (`community.js:262`, `quiz.js:438-460`).
- Current POST actions are `create`, `answer`, `accept` (`community.js:287-292`). New actions should be additive and preserve those defaults.
- Existing auth, CSRF, same-origin checks, form scoping, and role gates are at `community.js:47-51`, `community.js:109`, `community.js:146`, `community.js:163`, `community.js:239-261`, `server.js:327-340`.
- Existing rate limits include post 20/user/hr + 120/IP/hr, note email 5/user/hr + 30/IP/hr, answer 30/user/hr + 150/IP/hr (`community.js:115-116`, `community.js:126-128`, `community.js:149-150`), and quiz start/submit limits (`quiz.js:334-335`, `quiz.js:393-394`).
- Storage today: `kv_store` JSON documents (`db.js:71-75`, `community.js:37-40`). Users have aggregate points (`db.js` users table, `auth.js:260-273`). Quiz attempts are separate (`db.js:110-133`). Prize audit is separate (`db.js:92-108`).

### Additive API design

Keep all current routes and response fields. Add:

- `GET /api/community?view=feed&cursor=...&limit=...`: feed page with `items`, `nextCursor`, `stats`, `viewer`, `scoring`, `formScope`. Fields are additive; old clients continue to work.
- `POST /api/community` actions:
  - `comment`: `{ action:"comment", postId, body }`.
  - `reaction`: `{ action:"reaction", postId, value:"helpful|thanks", on:false }` for add/remove.
  - `report`: `{ action:"report", targetType:"post|comment", targetId, reason, details }`.
  - `moderate`: `{ action:"moderate", targetType, targetId, decision:"hide|unhide|lock|delete|resolve" }`.
- Add per-action rate limits and audit rows. Do not change `startQuiz`, `submitQuiz`, quiz scoring, prize qualification, or the 12-function ceiling.

### Additive data model

Add tables, do not rewrite existing records:

- `community_comments`: `id`, `post_id`, `author_id`, `author_name`, `body`, `created_at`, `hidden`, `hidden_by`, `deleted_at`.
- `community_reactions`: `post_id`, `user_id`, `value`, `created_at`, primary key on `(post_id,user_id,value)`.
- `community_reports`: `id`, `target_type`, `target_id`, `reporter_id`, `reason`, `details`, `created_at`, `status`, `resolved_by`, `resolved_at`.
- `community_moderation_log`: `id`, `actor_id`, `actor_name`, `action`, `target_type`, `target_id`, `reason`, `created_at`.
- Optional migration step: copy existing nested answers into `community_comments` with a `source="answer"` marker, while leaving `community.json` unchanged for compatibility.

### Text-only wireframes

Mobile feed:

```text
+--------------------------------+
| Favour Solutions   [theme][menu]|
+--------------------------------+
| Form 2 | 15 pts | Helpful feed |
+--------------------------------+
| Tabs: Quiz  Qs  Notes  Board   |
+--------------------------------+
| [ + Ask a question          ]  |
| [ + Share a note            ]  |
+--------------------------------+
| Subject [All v]  Scope: Form 2 |
+--------------------------------+
| MATH | Form 2 | 10 min ago     |
| How do I factorise x^2+5x+6?   |
| I tried...                     |
| [Helpful 3] [Thanks 1] [Report]|
| 2 comments                     |
|   A: Look for numbers...       |
|   [Reply] [Report]             |
| [Write a helpful answer...]    |
+--------------------------------+
| ENGLISH | Form 2 | 1 hour ago  |
| ...                            |
+--------------------------------+
```

Desktop feed:

```text
+------------------------------------------------------------------+
| Favour Solutions    Subjects  Form  Community   [theme] [account] |
+------------------------------------------------------------------+
| Learn with your form                      15 pts | Rising        |
+------------------------------------------------------------------+
| Quiz | Questions | Notes | Leaderboard                            |
+------------------------------------------------------------------+
| [Ask a question] [Share a note]         Subject [All v]           |
+---------------+----------------------------------------------------+
| Your week     | MATH | Form 2 | 10 min ago                        |
| 2/4 quizzes   | How do I factorise x^2+5x+6?                      |
| 50% average   | I tried...                                        |
|               | [Helpful 3] [Thanks 1] [Report]                   |
| Saved work    | 2 comments                                        |
| Quiz notes    |   A: Look for numbers... [Reply] [Report]         |
|               | [Write a helpful answer...]                       |
+---------------+----------------------------------------------------+
```

Comment/composer state:

```text
+--------------------------------+
| Ask a question                 |
| Subject [Mathematics v]        |
| Title   [What is...         ]  |
| Body                           |
| [ Explain what you tried... ]  |
| [Post question · 1 pt]         |
| Visible to Form 2 only.        |
+--------------------------------+
```

Moderation state (teacher/admin only):

```text
+--------------------------------+
| Reported content        [resolved]
| Post: How do I...             |
| Reason: personal information  |
| Reporter: student (hidden)    |
| [Hide] [Lock comments] [Delete]
| [Resolve] [Add moderation note]
+--------------------------------+
```

## Safe implementation steps for the next phase

1. Fix foundational defects first: define/remove the `readData` dependency in `public/js/app.js:283`; add `#adminPanel` or remove its references; migrate teacher inline colours to tokens.
2. Remove Google Fonts and choose system fonts or a self-hosted subset; add `defer`/`async` where safe; lazy-load KaTeX and topic/lesson data.
3. Replace 40 px controls with 44 px targets; raise micro-copy sizes; fix light gold contrast and dark teacher panels.
4. Add the additive DB tables and API actions while keeping one Vercel function and all current quiz behaviour/tests unchanged.
5. Build the feed in the community tab only: composer, chronological cards, comments, reactions, reports, empty/loading/error states, then teacher moderation.
6. Add tests for role gates, form scoping, CSRF, rate limits, zero-point social actions, and quiz regression. Run `npm test`, `npm run check:function-count`, and `npm run check:responsive` after each stage.
7. Re-capture screenshots at 375/1280 in both schemes after implementation and compare against these baselines.

Do not start the implementation phase from this report. This step ends with the audit, proposal, wireframes, and evidence only.

## Risks

- Quiz regression: keep its layout, flow, scoring, prize rules, and tests unchanged; only inherit tokens.
- Safeguarding: a social feed for minors needs strict role/form gating, no DMs/images/location, controlled reactions, and an audited moderation queue.
- Data contention: likes/comments on the shared `community.json` blob would overwrite writes; use additive tables.
- Function count: no new `api/*.js` files; all routes must go through `api/index.js` and existing dispatch.
- Accessibility: 40 px targets, tiny meta text, and dark teacher panels must be corrected before visual polish.
- Performance: KaTeX and data scripts are currently loaded too broadly; adding feed JavaScript without deferring them will worsen weak-data performance.
- Evidence limits: screenshots use mocks, approved lesson used a harness-only shim, pixel inspection was unavailable, Lighthouse was unavailable, and CDP CSS-rule coverage was inconclusive. Validate again in a browser after implementation.
- External fonts: remove the Google request or self-host; otherwise every visit pays a third-party connection and CSS download.
