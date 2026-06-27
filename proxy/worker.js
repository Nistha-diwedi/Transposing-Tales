/* Transposing Tales — API proxy (Cloudflare Worker). See README.md for setup. */

const GEMINI_MODEL = "gemini-2.5-flash-lite";

function corsHeaders(origin, allowed) {
  const allow = (!allowed || allowed === "*") ? (origin || "*") : allowed;
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function base64url(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToArrayBuffer(pem) {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

let _tokenCache = { token: null, exp: 0 };

async function getAccessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (_tokenCache.token && _tokenCache.exp - 60 > now) return _tokenCache.token;

  const sa = JSON.parse(env.GCP_SERVICE_ACCOUNT);
  const header = { alg: "RS256", typ: "JWT" };
  const claim = {
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  };
  const enc = new TextEncoder();
  const signingInput =
    base64url(enc.encode(JSON.stringify(header))) + "." +
    base64url(enc.encode(JSON.stringify(claim)));

  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(signingInput));
  const jwt = signingInput + "." + base64url(new Uint8Array(sig));

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=" + encodeURIComponent(jwt),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error("Token exchange failed: " + JSON.stringify(data));

  _tokenCache = { token: data.access_token, exp: now + (data.expires_in || 3600) };
  return _tokenCache.token;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin, env.ALLOWED_ORIGIN);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      if (url.pathname === "/gemini" && request.method === "POST") {
        if (!env.GEMINI_API_KEY) return json({ error: "Server missing GEMINI_API_KEY" }, 500, cors);
        const body = await request.text();
        const upstream = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${env.GEMINI_API_KEY}`,
          { method: "POST", headers: { "Content-Type": "application/json" }, body }
        );
        const text = await upstream.text();
        return new Response(text, {
          status: upstream.status,
          headers: { ...cors, "Content-Type": "application/json" },
        });
      }

      if (url.pathname === "/youtube" && request.method === "GET") {
        if (!env.YOUTUBE_API_KEY) return json({ error: "Server missing YOUTUBE_API_KEY" }, 500, cors);
        const yt = new URL("https://www.googleapis.com/youtube/v3/search");
        yt.searchParams.set("key", env.YOUTUBE_API_KEY);
        yt.searchParams.set("part", "snippet");
        yt.searchParams.set("type", "video");
        yt.searchParams.set("maxResults", "1");
        yt.searchParams.set("q", url.searchParams.get("q") || "");
        const upstream = await fetch(yt.toString());
        const text = await upstream.text();
        return new Response(text, {
          status: upstream.status,
          headers: { ...cors, "Content-Type": "application/json" },
        });
      }

      if (url.pathname.startsWith("/db/")) {
        if (!env.FIREBASE_DB_URL) return json({ error: "Server missing FIREBASE_DB_URL" }, 500, cors);
        const dbBase = env.FIREBASE_DB_URL.replace(/\/$/, "");
        const target = new URL(dbBase + url.pathname.slice(3));
        for (const [k, v] of url.searchParams) target.searchParams.set(k, v);

        if (env.GCP_SERVICE_ACCOUNT) {
          target.searchParams.set("access_token", await getAccessToken(env));
        }

        const init = { method: request.method, headers: {} };
        if (request.method !== "GET" && request.method !== "HEAD") {
          init.headers["Content-Type"] = "application/json";
          init.body = await request.text();
        }
        const upstream = await fetch(target.toString(), init);
        const text = await upstream.text();
        return new Response(text, {
          status: upstream.status,
          headers: { ...cors, "Content-Type": "application/json" },
        });
      }

      return json({ error: "Not found" }, 404, cors);
    } catch (e) {
      return json({ error: "Proxy error", detail: String(e) }, 502, cors);
    }
  },
};
