# Transposing Tales — API proxy

A tiny [Cloudflare Worker](https://workers.cloudflare.com/) that hides your Google API
keys. The website (on GitHub Pages) calls this Worker instead of calling Google directly,
so **your Gemini and YouTube keys never appear in the browser**.

```
Browser (GitHub Pages)  ──►  Cloudflare Worker  ──►  Google APIs
   no keys here              keys live here          (Gemini / YouTube)
```

## One-time setup

You need a free [Cloudflare account](https://dash.cloudflare.com/sign-up). Then, from
inside this `proxy/` folder:

```bash
# 1. Log in (opens a browser once)
npx wrangler login

# 2. Store your keys as encrypted secrets (you'll be prompted to paste each one)
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put YOUTUBE_API_KEY

# 3. Deploy
npx wrangler deploy
```

`wrangler deploy` prints your Worker URL, e.g.:

```
https://transposing-tales-proxy.YOUR-SUBDOMAIN.workers.dev
```

## Connect it to the website

1. Copy that Worker URL.
2. Open `../scripts/config.js` and paste it as `PROXY_BASE` (no trailing slash).
3. Commit & push — GitHub Pages will now use the proxy.

## Lock it to your site (recommended)

Edit `wrangler.toml` and set `ALLOWED_ORIGIN` to your GitHub Pages origin, e.g.
`"https://nistha-diwedi.github.io"`, then run `npx wrangler deploy` again. This stops
other websites from using your keys through the proxy.

## Lock down the database (real security)

By default the database rules are wide open (`.read/.write: true`) — anyone who finds
your DB URL can read/write everything. To fix that properly, let the Worker talk to the
database as an **admin** (which bypasses the rules), then lock the rules so the browser
can't touch the DB directly.

**1. Create a service account key**
Firebase Console → ⚙️ Project settings → **Service accounts** → **Generate new private key**.
This downloads a JSON file.

**2. Give it to the Worker as a secret** (paste the entire JSON when prompted):
```bash
npx wrangler secret put GCP_SERVICE_ACCOUNT
```

**3. Lock the database rules.**
Use the committed `../database.rules.json` (it sets `.read`/`.write` to `false`):
- Firebase Console → **Realtime Database → Rules** → paste its contents → **Publish**, or
- with the Firebase CLI: `firebase deploy --only database` from the repo root.

**4. Redeploy the Worker:** `npx wrangler deploy`

Now the browser can't read/write the database at all — only your Worker can, using its
short-lived admin token. If you ever remove the `GCP_SERVICE_ACCOUNT` secret, the Worker
falls back to unauthenticated access (which only works while the rules are open).

## Local testing

```bash
cp .dev.vars.example .dev.vars   # then fill in your keys (this file is git-ignored)
npx wrangler dev                 # serves the proxy at http://localhost:8787
```

## Endpoints

| Method | Path        | Purpose                                   |
|--------|-------------|-------------------------------------------|
| POST   | `/gemini`   | Proxies a Gemini `generateContent` call   |
| GET    | `/youtube?q=…` | Proxies a YouTube video search         |
| GET/PUT/POST/DELETE | `/db/…json` | Proxies the Firebase Realtime Database (login + search history), so the browser needs no Firebase key |

> The database URL is set as `FIREBASE_DB_URL` in `wrangler.toml` (it's just a URL, not
> a secret). It already points at your project — change it there if your DB ever moves.
