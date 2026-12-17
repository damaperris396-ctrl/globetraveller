# Globe Traveller — globetraveller.co.ke

Static travel affiliate site hosted on **GitHub Pages**, with a lightweight
**Cloudflare Worker** publisher instead of Firestore.

- **Frontend:** HTML + CSS + vanilla JavaScript (no framework, no bundler)
- **Data:** `data/site.json` in this repo, published straight to GitHub by the Worker
- **Media:** `images/*.webp` in this repo, overwritten in place by the Worker
- **Contact messages:** Cloudflare Workers KV (`GT_KV`) via `POST /contact`
- **Offline:** automatic `localStorage` cache so every screen still works without a network
- **Admin Panel:** `admin.html` (single-entry guard, exclusive tabs, WebP publishing, live analytics)

## Files

| File | Purpose |
|---|---|
| `index.html` | Homepage (hero search, deals, destinations, testimonials, offer banner, footer, Get Started modal) |
| `about.html`, `contact.html`, `privacy.html`, `terms.html` | Public pages |
| `admin.html`, `admin.css`, `admin.js` | Admin Panel |
| `publish.js` | Admin publish key (sessionStorage) + WebP compression + GitHub publish calls |
| `style.css` | Public site styling |
| `config.js` | Public, browser-safe settings (Worker URL, affiliate defaults, local cache keys) |
| `auth.js` | Admin credential verification (Web Crypto SHA-256, scrambled vault, `sessionStorage` guard) |
| `api.js` | Data layer: `data/site.json`, Worker publish/contact, localStorage fallback |
| `store.js` | Thin facade over `api.js` |
| `script.js` | Public site logic |
| `worker.js` | Cloudflare Worker backend (GitHub Contents API publisher + KV contacts) |
| `data/site.json` | Shared site content (single source of truth for every device) |
| `data.json` | Bundled seed content (first paint + offline fallback) |
| `images/` | Compressed WebP images |
| `CNAME` | Custom domain for GitHub Pages |

## Cloudflare Worker setup

1. Cloudflare dash → **Workers & Pages → Create Worker**, paste the contents of `worker.js`.
2. **Settings → Variables and Secrets** — add (all as secrets where possible):

   | Name | Value |
   |---|---|
   | `GITHUB_TOKEN` | Fine-grained PAT with **Contents: Read and write** on the repo |
   | `GITHUB_OWNER` | `damaperris396-ctrl` |
   | `GITHUB_REPO` | `globetraveller` |
   | `GITHUB_BRANCH` | `main` |
   | `ADMIN_KEY` | Your shared Admin publish key |
   | `GT_KV` | (optional) a KV namespace bound for contact messages |

3. Deploy. CORS is enabled for `https://globetraveller.co.ke` and
   `https://www.globetraveller.co.ke` (`GET, POST, DELETE, OPTIONS`; headers
   `Content-Type`, `X-Admin-Key`).
4. Paste the Worker URL into `config.js` → `workerUrl`, or in **Admin → Site & Storage → Cloudflare Worker URL**.

No token, publish key or password is stored in any frontend file or in `localStorage`.
The publish key is held in `sessionStorage` (`gt_publish_key`) for the browser tab only
and is cleared automatically on any 401.

### Worker routes

| Route | Method | Auth | Purpose |
|---|---|---|---|
| `/publish` | `POST` | `X-Admin-Key` | Publish `data/site.json` or `images/[a-z0-9-]+.webp` (max 450000 base64 chars) |
| `/contact` | `POST` | public | Validate and prepend a contact message to `GT_KV` key `contacts` |
| `/contacts` | `GET` | `X-Admin-Key` | List contact messages for the Admin Panel |
| `/contacts?id=…` | `DELETE` | `X-Admin-Key` | Delete one contact message permanently |

## Deploy to GitHub Pages

The repository root _is_ the site. Push to `main`; GitHub Pages publishes it automatically.

- Custom domain: `CNAME` contains `globetraveller.co.ke`. Do not remove it.
- Admin Panel: `https://globetraveller.co.ke/admin.html`

## Admin Panel

- Open the homepage → **Get Started** → **Login** → enter the admin credentials → you land
  on `admin.html`. There is exactly one login screen; the panel never asks again.
- The first Save prompts once per browser tab for the Admin publish key (`gt_publish_key`).
- Tabs are exclusive and never reload the page. Every save button is labelled **Save**.
- Uploaded photos are compressed on canvas to WebP (Hero 1600px, everything else 1200px,
  quality 0.80) and published to `images/<name>.webp`; the returned URL carries a `?v=`
  timestamp so phones skip stale cached images.
- Deals, destinations, reviews, hero/about images and social links are written to
  `data/site.json`, which `index.html` loads as the single source of truth for every device.

## Performance notes

- Google Fonts loaded with `display=swap`, preconnect for both origins.
- Hero LCP image preloaded with `fetchpriority="high"`, explicit width and height.
- Every image is WebP with explicit aspect-ratio, `decoding="async"` and no lazy-hiding.
- All JS is `defer`red; no third-party SDK is loaded.
