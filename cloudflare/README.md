# Cloudflare reverse proxy (Zambia access)

This Worker is a **pure reverse proxy**. It forwards every browser request to the
existing Vercel deployment (`ORIGIN_URL`) and returns the response unchanged in
meaning. The backend (Node/Express-style handler, PostgreSQL, auth, rate limits)
stays on Vercel. No backend logic is ported to Workers.

## What it does

- Forwards all methods/paths/query/body to `ORIGIN_URL`.
- Rewrites `Origin`/`Referer` to the Vercel origin so existing same-origin/CSRF
  checks pass (browser only sees the Cloudflare address).
- Drops inbound `X-Forwarded-For`, `X-Real-IP`, `X-Client-IP`, `X-Proxy-Secret`.
- Sets `X-Client-IP` (from `CF-Connecting-IP`) and `X-Proxy-Secret` (shared secret)
  so Vercel can rate-limit by real client IP.
- Rewrites `Location` redirects that point at the Vercel host back to the proxy host.
- Preserves `Set-Cookie` (strips `Domain=`, keeps `Secure`/`HttpOnly`/`SameSite`/`Path`).
- Passes status/headers through; does not add/remove CSP/HSTS/security headers.
- Forces no-store for `/api/*` and HTML.

## Deploy (exact steps)

1. Install/login Wrangler (once):
   ```bash
   npm i -g wrangler        # or use npx wrangler
   wrangler login
   ```
2. Set the Vercel origin in `cloudflare/wrangler.toml`:
   - `ORIGIN_URL = "https://<your-real-vercel-app>.vercel.app"`
3. Set the shared secret (must match Vercel `PROXY_SECRET` exactly):
   ```bash
   cd cloudflare
   wrangler secret put PROXY_SECRET
   # paste the same random value you set on Vercel
   ```
4. Deploy:
   ```bash
   cd cloudflare
   wrangler deploy
   ```
5. On Vercel (Project > Settings > Environment Variables), set the same secret:
   - `PROXY_SECRET=<same value>` (and redeploy Vercel if needed)

## Verify

- Open the workers.dev URL in a normal browser (Zambia network).
- Confirm: login/logout/register/password reset, quiz start/submit/resubmit guard,
  saved work, community, teacher portal, past papers, version banner, CSP report
  endpoint (POST /api/csp-report returns 204).
- Confirm redirects stay on the workers.dev host.
- Confirm cookies are set without a `Domain=` attribute.

## Roll back

- Stop using the workers.dev URL (share the Vercel/custom URL instead).
- Or `wrangler delete` in `cloudflare/` to remove the Worker.
- Remove `PROXY_SECRET` from Vercel if no proxy is used (app behaviour unchanged).

## Notes

- Free plan: ~100,000 requests/day. If exceeded, upgrade Workers plan or move to a
  custom domain on Cloudflare DNS in front of Vercel (no Worker needed).
- `cloudflare/` is in `.vercelignore` so it is never deployed to Vercel.
