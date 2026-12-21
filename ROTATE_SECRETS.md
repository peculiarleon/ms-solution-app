# Rotate Secrets (Phase 1)

The previously shared `.env` contents and any exposed `storage/` user data must be treated as compromised. Do this in order. Do **not** paste secrets into chat, tickets, or git.

## 1. Gemini / Brevo (external API keys) — rotate first
1. **Gemini (Google AI Studio)**
   - Create a new API key in Google AI Studio.
   - In Vercel: Project > Settings > Environment Variables, update `GEMINI_API_KEY` for Production/Preview/Development as used.
   - Redeploy.
   - Delete/restrict the old Gemini key in Google AI Studio.
   - Verify: `/api/ask` works; old key no longer works.
2. **Brevo (email)**
   - Create a new Brevo SMTP/API key (and revoke the old one).
   - Update `BREVO_API_KEY` (and confirm `MAIL_FROM`/`MAIL_FROM_NAME`/`MAIL_REPLY_TO` are correct, verified sender) in Vercel env vars.
   - Redeploy.
   - Verify: password reset email sends; old key fails.

## 2. JWT/session secret — rotate next (logs everyone out)
1. Generate a long random value (at least 32 bytes, e.g. `openssl rand -hex 48`).
2. Set `JWT_SECRET` in Vercel env vars (same value across all environments/functions that serve the site).
3. Redeploy.
4. Effect: all existing login sessions become invalid; users must log in again. This is expected after compromise.
5. Verify: login works, `/api/me` returns user after login, old cookies no longer authenticate.

## 3. Database password / connection string — rotate last
1. In your Postgres provider (Vercel Postgres/Neon/Supabase/etc.), rotate the database password or create new credentials.
2. Update `DATABASE_URL_POOLED` (preferred) and/or `DATABASE_URL` / `POSTGRES_URL` in Vercel env vars.
3. Redeploy.
4. Verify: login, saved work, community, quiz start/submit work.
5. Revoke old DB credentials.
6. If the DB was publicly exposed, review DB logs/access for unknown IPs and consider restoring to a clean database after confirming legitimate accounts.

## Vercel steps (for each change)
- Project > Settings > Environment Variables > edit value > Save.
- Redeploy the latest deployment (or push a commit) so serverless functions pick up the new values.
- Confirm Production, Preview, and Development envs are consistent.

## Local/dev
- Update local `.env` only on trusted machines.
- Never commit `.env`, `storage/`, `_original-backup/`, or `_previous-version/`.
- After rotation, confirm `.env.example` contains names/placeholders only (no real secrets).

## Post-rotation checks
- `git status` shows no secret files staged.
- Old Gemini/Brevo/DB/JWT credentials fail.
- New credentials work.
- Password reset does not reveal whether an email exists.
- A logged-out user cannot access saved work/community/quiz submit endpoints.
