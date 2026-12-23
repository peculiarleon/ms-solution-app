/**
 * Pure reverse-proxy Cloudflare Worker for ms-solution-app.
 *
 * Forwards every request to ORIGIN_URL (Vercel) so browsers in regions where
 * Vercel is blocked can reach the app via the workers.dev (or custom) domain.
 *
 * No backend logic is ported here. No CORS/credentials/cookie policy changes.
 */

const DROP_REQUEST_HEADERS = new Set([
  "x-real-ip",
  "x-client-ip",
  "x-proxy-secret",
  // hop-by-hop / proxy-control headers that must not be forwarded blindly
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "proxy-connection",
]);

function shouldDropRequestHeader(name) {
  const n = String(name || "").toLowerCase();
  if (DROP_REQUEST_HEADERS.has(n)) return true;
  // Drop all X-Forwarded-* (including X-Forwarded-For/Host/Proto) from client.
  if (n.startsWith("x-forwarded-")) return true;
  return false;
}

function originOfUrl(urlString) {
  return new URL(String(urlString)).origin;
}

function buildUpstreamUrl(requestUrl, originUrl) {
  const base = new URL(originUrl);
  const req = new URL(requestUrl);
  const upstream = new URL(base.toString());
  upstream.pathname = req.pathname;
  upstream.search = req.search;
  // Never allow origin/host/protocol escape (SSRF/open-proxy guard).
  if (upstream.origin !== base.origin) return null;
  if (upstream.protocol !== base.protocol || upstream.host !== base.host) return null;
  if (upstream.username || upstream.password) return null;
  return upstream;
}

function rewriteRequestHeaders(request, originUrl, env) {
  const origin = originOfUrl(originUrl);
  const upstreamUrl = new URL(originUrl);
  const headers = new Headers();
  for (const [k, v] of request.headers.entries()) {
    if (!shouldDropRequestHeader(k)) headers.set(k, v);
  }

  // Ensure Host/forwarded host match upstream so backend same-origin checks see Vercel origin.
  headers.set("Host", upstreamUrl.host);
  headers.set("X-Forwarded-Host", upstreamUrl.host);
  headers.set("X-Forwarded-Proto", upstreamUrl.protocol.replace(":", ""));

  // Preserve real client IP for backend rate limiting (trusted via shared secret).
  // CF-Connecting-IP is Cloudflare-provided; only used to set X-Client-IP.
  const cfIp = request.headers.get("CF-Connecting-IP") || "";
  if (cfIp) headers.set("X-Client-IP", cfIp);
  headers.set("X-Proxy-Secret", String((env && env.PROXY_SECRET) || ""));

  // Rewrite Origin to upstream origin so same-origin checks pass.
  if (request.headers.get("Origin")) headers.set("Origin", origin);

  // Rewrite Referer to upstream origin so CSRF/origin checks pass.
  const referer = request.headers.get("Referer");
  if (referer) {
    try {
      const r = new URL(referer);
      headers.set("Referer", origin + r.pathname + r.search + r.hash);
    } catch {
      headers.set("Referer", origin + "/");
    }
  }

  return headers;
}

function rewriteLocation(locationValue, originUrl, requestUrl) {
  if (!locationValue) return locationValue;
  try {
    const origin = new URL(originUrl);
    const proxy = new URL(requestUrl);
    const loc = new URL(locationValue, originUrl);
    if (loc.host === origin.host) {
      loc.protocol = proxy.protocol;
      loc.host = proxy.host;
      return loc.toString();
    }
    return locationValue;
  } catch {
    return locationValue;
  }
}

function stripCookieDomain(cookieValue) {
  if (!cookieValue) return cookieValue;
  // Remove Domain=... attribute; keep other attributes intact.
  return cookieValue.replace(/;\s*Domain=[^;]*/ig, "");
}

function cacheControlFor(pathname) {
  if (!pathname) return "no-store";
  if (pathname === "/api" || pathname.startsWith("/api/")) return "no-store";
  // HTML / app shell navigations: no-cache (revalidate) but not no-store.
  if (pathname === "/" || pathname.endsWith(".html")) return "no-cache";
  if (!/\.[a-zA-Z0-9]+$/.test(pathname)) return "no-cache";
  // Static assets: pass through origin Cache-Control.
  return null;
}

function rewriteResponseHeaders(upstreamResp, originUrl, requestUrl) {
  const headers = new Headers();
  // copy all headers, but handle set-cookie and location specially
  for (const [k, v] of upstreamResp.headers.entries()) {
    const lk = k.toLowerCase();
    if (lk === "set-cookie") continue;
    if (lk === "location") {
      headers.set("Location", rewriteLocation(v, originUrl, requestUrl));
      continue;
    }
    // Do not add/remove security headers (CSP/HSTS/etc.) - pass through unchanged.
    headers.set(k, v);
  }

  // Preserve multiple Set-Cookie headers.
  const getSetCookie = upstreamResp.headers.getSetCookie ? upstreamResp.headers.getSetCookie() : null;
  if (getSetCookie && getSetCookie.length) {
    for (const c of getSetCookie) headers.append("Set-Cookie", stripCookieDomain(c));
  } else {
    const single = upstreamResp.headers.get("Set-Cookie");
    if (single) headers.append("Set-Cookie", stripCookieDomain(single));
  }

  // Cache policy: no-store for /api/*, no-cache for HTML/app shell, passthrough for static assets.
  const path = new URL(requestUrl).pathname;
  const cc = cacheControlFor(path);
  if (cc) headers.set("Cache-Control", cc);

  return headers;
}

async function buildUpstreamRequest(request, env) {
  const originUrl = String(env && env.ORIGIN_URL || "").trim();
  if (!originUrl) throw new Error("Missing ORIGIN_URL");
  const upstream = buildUpstreamUrl(request.url, originUrl);
  if (!upstream) {
    const err = new Error("Bad upstream URL");
    err.status = 400;
    throw err;
  }

  const headers = rewriteRequestHeaders(request, originUrl, env);
  const init = {
    method: request.method,
    headers,
    redirect: "manual",
  };

  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
    // Required by Workers runtime when streaming a request body.
    init.duplex = "half";
  }

  return new Request(upstream.toString(), init);
}

async function proxyFetch(request, env, fetchImpl) {
  const f = fetchImpl || fetch;
  const originUrl = String(env && env.ORIGIN_URL || "").trim();
  if (!originUrl) {
    return new Response("Proxy misconfigured: ORIGIN_URL is not set", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
    });
  }
  let upstreamReq;
  try {
    upstreamReq = await buildUpstreamRequest(request, env);
  } catch (e) {
    if (e && e.status === 400) {
      return new Response("Bad request", {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
      });
    }
    throw e;
  }
  const upstreamResp = await f(upstreamReq);
  const headers = rewriteResponseHeaders(upstreamResp, originUrl, request.url);
  return new Response(upstreamResp.body, {
    status: upstreamResp.status,
    statusText: upstreamResp.statusText,
    headers,
  });
}

export default {
  async fetch(request, env) {
    return proxyFetch(request, env);
  }
};

export {
  DROP_REQUEST_HEADERS,
  shouldDropRequestHeader,
  originOfUrl,
  buildUpstreamUrl,
  rewriteRequestHeaders,
  rewriteLocation,
  stripCookieDomain,
  cacheControlFor,
  rewriteResponseHeaders,
  buildUpstreamRequest,
  proxyFetch,
};
