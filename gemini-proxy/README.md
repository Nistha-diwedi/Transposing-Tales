# Gemini proxy (Vercel)

A one-function [Vercel](https://vercel.com) serverless app that proxies Gemini.

**Why this exists:** Google's free Gemini API is geo-restricted and rejects requests
coming from Cloudflare Workers ("User location is not supported"). A Vercel function
pinned to a US region (`iad1`, set in `vercel.json`) is in a supported location, so it
works. YouTube + the database stay on the Cloudflare Worker (`../proxy`); only Gemini
lives here.

## Deploy (one-time)

From **inside this `gemini-proxy/` folder**:

```bash
# 1. Log in (opens a browser; sign in with your GitHub account)
npx vercel login

# 2. Add your Gemini key as an env var (paste the key when prompted)
npx vercel env add GEMINI_API_KEY production

# 3. Deploy to production
npx vercel --prod
```

`vercel --prod` prints your URL, e.g.:

```
https://gemini-proxy-xxxx.vercel.app
```

## Connect it to the website

1. Copy that Vercel URL.
2. Open `../scripts/config.js` and set it as `GEMINI_BASE` (no trailing slash).
3. Commit & push.

## Lock it to your site (optional)

Add an env var `ALLOWED_ORIGIN` = your GitHub Pages origin
(e.g. `https://nistha-diwedi.github.io`) in the Vercel dashboard, then redeploy.

## Endpoint

| Method | Path          | Purpose                                 |
|--------|---------------|-----------------------------------------|
| POST   | `/api/gemini` | Proxies a Gemini `generateContent` call |
