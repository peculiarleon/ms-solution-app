# Community feed specification

Status: design specification only. No application code, database schema, API routes, or tests are changed by this document. This is the detailed companion to `docs/ui-audit/REPORT.md`.

## 1. Scope and invariants

The community area becomes a Facebook-style feed inside the existing student product. It remains a learning space, not a general social network.

Non-negotiable invariants:

- The daily quiz keeps its current layout, flow, scoring, prize rules, and route shape. It inherits visual tokens only.
- The feed is additive. Existing `create`, `answer`, and `accept` actions and their response fields keep working.
- There is still one Vercel function: `api/index.js` re-exports `server.js`; no new `api/*.js` file is added.
- Social actions award zero points and do not affect quiz marks, streaks, or Friday prize qualification.
- Students never see other forms; teachers see all forms and can filter by form.
- No direct messages, images, geolocation, school names, public profile pages, follower counts, or external links from user text.
- User text is escaped before rendering; raw HTML is never accepted from the client.
- All writes require the existing same-origin and CSRF checks.

## 2. Roles and permissions

| Role | Feed visibility | Can post | Can comment | Can react | Can report | Can moderate |
|---|---|---|---|---|---|---|
| Logged-out visitor | Gate page only | No | No | No | No | No |
| Student | Own form only | Yes | Yes | Yes | Yes | No |
| Approved teacher | All forms; filter by form | Yes | Yes | Yes | Yes | Yes |
| Teacher applicant / suspended teacher | Same as student | Yes | Yes | Yes | Yes | No |
| Admin | All forms | Yes | Yes | Yes | Yes | Yes |

Teacher status is derived from the existing role helpers. A suspended account must lose teacher-only controls immediately. Moderator identity is stored in the audit log, but reporter identity is never shown in the feed.

## 3. Information architecture

Default community tab: feed.

Tabs:

1. Feed
2. Quiz
3. Leaderboard

The feed itself is chronological by default, newest first. There is no popularity ranking. Reactions are counts only, never a sort key.

Feed filters:

- Subject: All, Mathematics, English, Biology, Chemistry, Physics, Civic Education, Commerce & Accounts, Computer Science, ICT, Physical Education.
- Form: students see their own form fixed and labelled; teachers can switch between All and Forms 1-4.
- Type: All, Questions, Notes.
- Scope label: always visible, for example `Form 2 only` or `All forms - teacher view`.

Composer:

- Two primary buttons: `Ask a question` and `Share a note`.
- Question fields: subject, title, body, optional "what you tried" block.
- Note fields: subject, title, body.
- Helper copy under composer: `Visible to Form 2 only. Be kind. Do not share personal contact details.`
- The current unsafe `email every registered student` option must be removed from the student note form. If email is retained at all, it is teacher/admin-only and requires a separate approval step and audit row.

## 4. Feed card

Each card contains:

- Subject pill and form pill.
- Author display name and role badge (`Student`, `Teacher`).
- Relative time.
- Title and escaped body text.
- Two contribution labels only: `Question` or `Note`.
- Accepted-answer marker when applicable.
- Reaction controls: `Helpful` and `Thanks`, each toggleable on/off.
- `Report` control.
- Collapsed comments with count.
- For questions, an accepted answer stays pinned above other replies.

Initials-only avatars may be used. No uploaded profile photos in v1.

## 5. Comments

- Comments are replies to a post. There is no nested comment tree; all replies are flat and chronological.
- A comment can be reported or hidden by moderators. Deleted comments show `Comment removed by a moderator` in place of the body.
- The reply composer always sits above the reply list.
- Accepted answers remain existing `answer` records where possible; new comments are additive and do not change acceptance behaviour.
- Empty state: `No replies yet. Write the first helpful answer.`
- Loading state: three skeleton cards, not a spinner alone.
- Error state: inline retry card with a `Try again` button; toast alone is insufficient.

## 6. Reactions

- Values: `helpful` and `thanks`.
- One reaction per user per post per value; clicking again removes it.
- A user may hold both values on the same post if product chooses, but the UI must show both toggles clearly. Recommendation: allow both because they answer different questions.
- Counts are visible but non-ranking.
- No reaction notifications in v1, to avoid noisy email or pressure loops.
- Rate limit: 60 toggles per user per hour and 300 per IP per hour.

## 7. Reports and moderation

Report reasons:

- Personal information or contact details
- Bullying or harassment
- Spam or repeated posting
- Wrong subject or form
- Other, with free-text details limited to 300 characters

Moderator actions:

- Hide post or comment
- Unhide post or comment
- Lock comments
- Delete spam
- Resolve report
- Add private moderation note

Rules:

- Reports are deduplicated per reporter/target for 24 hours.
- A hidden item remains in storage with `hidden=true`; it is not hard-deleted except for spam.
- Every moderation action writes an audit row with actor, target, decision, reason, and timestamp.
- The reporter never sees moderator identity or private notes.
- The author sees a neutral status: `Under review` or `Removed by a moderator`.
- Three unresolved reports on one item escalate to admin review.
- Self-harm, threats, or credible personal-danger content must follow the school's safeguarding process; v1 hides the item immediately and surfaces it in the moderation queue. This is a product decision that needs owner confirmation.

## 8. Additive API design

All routes remain under the existing single-function dispatch in `server.js` and `community.handle`.

### GET /api/community?view=feed

Query parameters:

- `cursor`: opaque string; default first page.
- `limit`: 1-30; default 15.
- `subject`: optional subject id.
- `type`: `all|question|note`.
- `form`: teacher-only; ignored for students.

Response:

```json
{
  "items": [],
  "nextCursor": null,
  "stats": { "students": 0, "notes": 0, "points": 0 },
  "viewer": { "name": "", "role": "student", "form": 2 },
  "scoring": { "question": 1, "answer": 2, "accepted": 5, "note": 3 },
  "formScope": 2
}
```

Fields are additive. Existing clients that expect `items` and `stats` continue to work.

### POST /api/community

Existing actions remain unchanged: `create`, `answer`, `accept`, `startQuiz`, `submitQuiz`.

New actions:

```json
{ "action": "comment", "postId": "id", "body": "..." }
```

```json
{ "action": "reaction", "postId": "id", "value": "helpful|thanks", "on": true }
```

```json
{ "action": "report", "targetType": "post|comment", "targetId": "id", "reason": "spam", "details": "..." }
```

```json
{ "action": "moderate", "targetType": "post|comment", "targetId": "id", "decision": "hide|unhide|lock|delete|resolve", "note": "..." }
```

Status codes:

- 200 success with additive fields.
- 400 invalid action or malformed body.
- 401 login required.
- 403 role or CSRF failure.
- 404 target not found or out of form scope.
- 429 rate limit exceeded with `Retry-After`.

Rate limits:

- Comment: 20 per user per hour, 100 per IP per hour.
- Reaction: 60 per user per hour, 300 per IP per hour.
- Report: 10 per user per hour, 40 per IP per hour.
- Moderate: 200 per moderator per hour.
- Keep existing post, note, answer, and quiz limits unchanged.

## 9. Additive data model

Do not rewrite existing `community.json` records. Add tables using the existing `kv_store` pattern or equivalent SQL tables, with idempotent migration.

`community_comments`

- `id`, `post_id`, `author_id`, `author_name`, `body`, `created_at`
- `hidden`, `hidden_by`, `deleted_at`, `source` (`comment` or migrated `answer`)

`community_reactions`

- `post_id`, `user_id`, `value`, `created_at`
- Primary key on `(post_id, user_id, value)`

`community_reports`

- `id`, `target_type`, `target_id`, `reporter_id`, `reason`, `details`
- `created_at`, `status`, `resolved_by`, `resolved_at`

`community_moderation_log`

- `id`, `actor_id`, `actor_name`, `action`, `target_type`, `target_id`
- `reason`, `note`, `created_at`

Indexes needed:

- `community_comments(post_id, created_at)`
- `community_reactions(post_id, value)`
- `community_reports(status, created_at)`
- `community_moderation_log(target_type, target_id, created_at)`

Migration:

1. Read existing `community.json` without modifying it.
2. Copy nested answers into `community_comments` with `source="answer"`.
3. Record a one-time migration marker.
4. Keep reads compatible with both old nested answers and the new table until all clients are deployed.
5. Never rewrite points or quiz attempts during migration.

## 10. Privacy, safeguarding, and abuse prevention

- Scope every read and write by form unless the viewer is an approved teacher/admin.
- Strip or reject phone numbers, email addresses, WhatsApp handles, and external URLs from user text with the same spirit as the existing personal-data guard.
- Never render user HTML. Continue using `esc`/`md` before the limited markup transform.
- No DMs, no image uploads, no location fields, no follower graph, no public profile pages.
- Initial display names should use first name plus initial where possible; owner must confirm the display-name policy.
- Add a short community rule panel to the gate and composer.
- Moderation queue is teacher/admin-only and is not indexed by search engines.
- Audit rows are retained for the school's required period; owner must confirm retention duration.

## 11. Performance constraints for implementation

- Feed rendering must not increase the current home/page initial JavaScript budget.
- Do not load KaTeX on the feed unless a post contains math.
- Paginate to 15 items by default and 30 maximum.
- No images in v1; initials-only avatars are CSS text.
- Defer feed rendering until after first paint where safe.
- Keep the one-function Vercel ceiling green.

## 12. Acceptance criteria

- Default community tab is Feed; quiz remains at its existing route and flow.
- Students only see their own form; teachers can filter all forms.
- Question, note, comment, reaction, report, and moderation states render with empty/loading/error fallbacks.
- Existing `create`, `answer`, `accept`, `startQuiz`, and `submitQuiz` tests still pass.
- New social actions award zero points and do not affect prize qualification.
- CSRF, same-origin, role gates, form scoping, and rate limits are tested.
- `npm test`, `npm run check:responsive`, and `npm run check:function-count` pass.
- Screenshots at 375 and 1280 in light and dark are re-captured after implementation.

## 13. Questions for the owner

1. Should reactions be single-choice or allow both `Helpful` and `Thanks` on one post?
2. What is the approved display-name format for students?
3. Should teacher verification be shown as a public badge on posts and answers?
4. What retention period applies to reports and moderation audit rows?
5. Which safeguarding escalation path should be used for self-harm, threats, or personal-danger content?
6. Should note sharing by email remain at all, and if so, who may use it?
7. Should comments be flat only, or is one level of reply needed later?
8. Should hiding a post also hide its replies immediately?

## 14. Wireframes

Visual wireframes are in `docs/ui-audit/wireframes/`:

- `home.html`
- `community-feed.html`
- `lesson.html`
- `teacher.html`
- `past-papers.html`

They are static HTML/CSS previews and are not application routes.
