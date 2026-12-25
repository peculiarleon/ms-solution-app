# Cloudflare Reverse Proxy (Vercel stays origin)

## Why

Users in Zambia report the Vercel app domain is unreachable in normal browsers (Tor works). Cloudflare `workers.dev` is reachable. This adds a **pure reverse proxy** Cloudflare Worker so users access the same Vercel backend through a Cloudflare URL.

The backend stays on Vercel: `server.js`, PostgreSQL, auth, rate limiting, Gemini, mail — unchanged. No backend code is ported to Workers.

## How it works

Browser → `https://<name>.workers.dev/*` (Cloudflare Worker) → `https://<app>.vercel.app/*` (Vercel) → Worker → Browser.

The Worker (`cloudflare/proxy-worker.js`):
- forwards every method, path, query and request body (streamed) to `ORIGIN_URL`
- drops inbound spoofable headers: `X-Forwarded-For`, `X-Real-IP`, `X-Client-IP`, `X-Proxy-Secret`
- sets `X-Client-IP = CF-Connecting-IP` and `X-Proxy-Secret = env.PROXY_SECRET` (shared secret)
- rewrites `Origin` and `Referer` to the Vercel origin so existing same-origin/CSRF checks pass
- rewrites `Host` / `X-Forwarded-Host` / `X-Forwarded-Proto` to the Vercel origin
- uses `redirect: "manual"` and rewrites `Location` headers pointing at the Vercel host back to the proxy host
- preserves `Set-Cookie` headers (strips `Domain=`, keeps `Secure`/`HttpOnly`/`SameSite`/`Path`)
- passes status codes and headers through unchanged (no CSP/HSTS/security-header changes)
- forces `Cache-Control: no-store` for `/api/*` and HTML/app-shell responses

The browser only ever talks to the Cloudflare address, so auth remains same-origin (no CORS, no `SameSite=None`, no `COOKIE_DOMAIN`).

## Trusting the real client IP (rate limiting)

`lib_http.js#clientIp()`:
- if `PROXY_SECRET` env var is set on Vercel **and** the request’s `X-Proxy-Secret` matches it (constant-time compare), it uses `X-Client-IP`
- otherwise it ignores `X-Client-IP` and keeps the old logic (`X-Forwarded-For` first entry, then `X-Real-IP`, then socket address)
- with no `PROXY_SECRET` set, behaviour is unchanged
- a spoofed `X-Client-IP` without the correct secret is ignored

## Deploy / config

1. `cd cloudflare && wrangler login`
2. Set `ORIGIN_URL` in `cloudflare/wrangler.toml` to the real Vercel origin.
3. `wrangler secret put PROXY_SECRET` (Cloudflare Worker) — random value.
4. `wrangler deploy` (from `cloudflare/`).
5. Set `PROXY_SECRET` to the **same value** in Vercel env vars (Project Settings > Environment Variables) and redeploy Vercel.

Files:
- `cloudflare/proxy-worker.js` — Worker
- `cloudflare/wrangler.toml` — Wrangler config (`main = "proxy-worker.js"`, no assets)
- `cloudflare/README.md` — exact deploy steps

`cloudflare/` is added to `.vercelignore`.

## Free-plan limit

Cloudflare Workers free plan: ~**100,000 requests/day** (and CPU/time limits per request). For a small school deployment this is usually enough. If you hit limits: upgrade Workers paid plan, or move to the later plan below.

## Verify after deploy

Use the workers.dev URL in a normal (non-Tor) browser:

- [ ] Login (valid + invalid password)
- [ ] Logout
- [ ] Register (new account)
- [ ] Password reset flow (request + reset link/token path as applicable)
- [ ] Quiz: start, submit, resubmit guard
- [ ] Saved work: save/open/delete/download PDF
- [ ] Community: load, post question/note, answer, leaderboard
- [ ] Teacher portal: login gate, dashboard load, review/save/approve flows as permitted
- [ ] Past papers: list/open/download/manage (teacher) flows
- [ ] Version banner endpoint (`/api/version` returns 200 JSON)
- [ ] CSP report endpoint (`POST /api/csp-report` returns 204)
- [ ] Redirects stay on the workers.dev host (no bounce to vercel.app)
- [ ] Cookies set without `Domain=`; login session persists across navigation
- [ ] Rate limiting still works (repeated bad login limited per real client, not per proxy)

## Roll back

- Stop sharing the workers.dev URL (use Vercel/custom domain).
- Remove the Worker: `cd cloudflare && wrangler delete`.
- Remove `PROXY_SECRET` from Vercel env (optional; app behaves as before when unset).

## Later plan (preferred long-term)

Put a **custom domain on Cloudflare DNS in front of Vercel** (CNAME/Cloudflare for SaaS or standard Vercel custom domain via Cloudflare DNS). This removes the Worker request-count limit and the proxy hop while keeping Cloudflare reachability/DNS. Keep this Worker as an interim access path.
