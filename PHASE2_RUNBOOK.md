# Phase 2 lesson runbook (drafts, review, import)

Work from the repository root with Node 20+ installed. Never open, copy, print or paste `.env` or any API key. The scripts below load `.env` themselves and print only counts, reasons and database host names. Generation uses the same Gemini key and quota as the live site, so run small batches first and avoid quiz hours; use low `--rpm` for nightly batches.

Physics (`phys`) stays blocked until its topic list is confirmed. Commerce (`comm`) stays blocked until its strand map is confirmed.

## 1. Small test batches (3 topics each)

```bash
node tools/generate-lessons.js --subject math --limit 3 --dry-run
node tools/generate-lessons.js --subject math --limit 3 --rpm 3
node tools/generate-lessons.js --subject bio --limit 3 --dry-run
node tools/generate-lessons.js --subject bio --limit 3 --rpm 3
```

For a 10-topic math sample:

```bash
node tools/generate-lessons.js --subject math --limit 10 --rpm 3
```

Expect 10 base requests; with one capped field repair per topic, up to 20 requests if every topic needs it. Up to 4 whole-lesson attempts per topic remain for API/JSON errors, so the hard maximum is 50 requests.

Each real run prints `Summary` with `generated`, `rejected` (id and exact reason), and `skipped`. Drafts are only in `tools/generated.json` and, after import, the `lessons` table as drafts; they are never written under `public/` or served to students. Rejection details are in `tools/generation-failures.json`; progress lines include `requests=` and `repairs=`.

Read and review the drafts without printing secrets:

```bash
node -e "const g=require('./tools/generated.json'); for (const [id,l] of Object.entries(g)) console.log(id, '|', l.intro.slice(0,120));"
node -e "let f=[];try{f=require('./tools/generation-failures.json')}catch{};for(const x of f)console.log(x.id, '|', x.reason || x.error);"
```

A rejected topic is not written to `tools/generated.json`. Fix nothing by hand; rerun the same subject command later to retry it. Approved hand-written lessons and generated drafts both pass through the same lesson validator.

## 2. Import drafts into the TEST database

Ask an administrator for the TEST database URL. Type it into the hidden prompt; do not paste it into chat, docs or command arguments.

```bash
read -rs TEST_DATABASE_URL
export DATABASE_URL="$TEST_DATABASE_URL"
unset TEST_DATABASE_URL
node tools/import-lessons.js --dry-run
node tools/import-lessons.js --apply
unset DATABASE_URL
```

Check that the printed `Database host` is TEST before typing `YES`. The import is idempotent: it never overwrites existing rows and never touches approved or edited lessons. `--force` adds a new draft version only; do not use it during normal imports.

## 3. Review drafts in the teacher screen

With the TEST database still selected in the same terminal:

```bash
node server.js
```

Open `http://localhost:3000/teacher.html`, log in with the configured teacher account, then filter by subject, form and status. Use the preview beside the editor. Use `Save draft` to correct content, `Approve` to publish, `Reject` only with a note, and `Revert to draft` to unpublish. A stale save or approval returns `409`; refresh the review screen and try again.

Approved lessons are served to students without any `draft:true` flag. Reverted lessons return to draft with `draft:true` restored.

## 4. Nightly full batches for all allowed subjects

Run at night, away from quiz hours, with a low request rate:

```bash
for s in math math2 eng lit bio chem civic cs ict pe re; do
  node tools/generate-lessons.js --subject "$s" --rpm 3
done
```

This skips hidden and suspect topics and does not generate Physics or Commerce. Each subject prints its own `Summary`.

## 5. Resume after a stop

Do not use `--force` to resume. Rerun the same command; finished topic ids in `tools/generated.json` are skipped and only pending topics are selected.

```bash
node tools/generate-lessons.js --subject math --rpm 3
```

For the full nightly loop, rerun the whole loop from section 4.

## 6. Retry failures

Read the exact validation reason first, then rerun the same subject command. Failed ids were never written to `tools/generated.json`, so they are selected again.

```bash
node -e "let f=[];try{f=require('./tools/generation-failures.json')}catch{};for(const x of f)console.log(x.id, '|', x.reason || x.error);"
node tools/generate-lessons.js --subject math --rpm 3
```

Replace `math` with the failed topic's subject. A reason such as `ex.steps[2]: unbalanced LaTeX delimiters` means that field still failed after one targeted field repair; the lesson was not stored. Check `requests`, `repairs`, `field` and `badText` in `tools/generation-failures.json`.

## 7. Import into production

Back up first. Ask an administrator for the PRODUCTION database URL and type it into the hidden prompt.

```bash
mkdir -p "$HOME/ms-backups"
read -rs PROD_DATABASE_URL
pg_dump "$PROD_DATABASE_URL" -Fc -f "$HOME/ms-backups/lessons-$(date +%Y%m%d-%H%M%S).dump"
export DATABASE_URL="$PROD_DATABASE_URL"
unset PROD_DATABASE_URL
node tools/import-lessons.js --dry-run
node tools/import-lessons.js --apply
unset DATABASE_URL
```

Check that the printed `Database host` is PRODUCTION before typing `YES`. Keep the backup outside the repository. If `pg_dump` is not installed, ask an administrator to take the backup before continuing.

## 8. Revert a bad lesson

In `http://localhost:3000/teacher.html` (or the live teacher page), find the topic, open it and choose `Revert to draft`. The lesson immediately stops being served to students. Then either fix it with `Save draft` and `Approve`, or choose `Reject` with a clear note.

## 9. Clear a wrong AI cache entry

Ask an administrator for the database URL to clear, then type it into the hidden prompt. Replace `photosynthesis` with the phrase to remove.

```bash
read -rs CACHE_DB_URL
export DATABASE_URL="$CACHE_DB_URL"
unset CACHE_DB_URL
node tools/clear-ai-cache.js --match "photosynthesis"
node tools/clear-ai-cache.js --match "photosynthesis" --apply
unset DATABASE_URL
```

Check the printed `Database host` before typing `YES`. Use `--older-than 30 --apply` for old entries or `--all --apply` only when instructed.

## 10. Troubleshooting

- `GEMINI_API_KEY is missing`: the key is not loaded; ask an administrator to fix `.env` or the Vercel environment variable. Never print the key.
- Quota/rate errors in `Summary`: generation shares the live key; stop, wait, and rerun later with a lower `--rpm`.
- `skipped` counts: hidden/suspect topics are intentionally excluded; Physics and Commerce stay blocked by configuration.
- `rejected` with a validation reason: one targeted field repair was attempted, but the lesson was still not stored; check `badText` in the failures file, then rerun that subject to retry.
- `Database host` looks wrong: stop before typing `YES`; re-enter the correct TEST or PRODUCTION URL.
- `409` in teacher review: the lesson changed in another tab or session; refresh and repeat.
- Import says nothing to do: the topic already exists; use the teacher screen to review or revert it, not `--force`.
