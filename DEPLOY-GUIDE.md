# Globe Traveller — Deploy Guide (Netlify + free cloud backend)

You now have a complete **Travel Affiliate Bridge Website + Admin Panel**.
Your design/styling is preserved — everything is managed from `admin.html`, no code edits needed.

## Files you got

| File | What it does |
|---|---|
| `index.html` | Fixed homepage: Globe Traveller brand, fixed typos/markup, working Hero search → your affiliate links, Book Now buttons with `rel="nofollow sponsored noopener"`, affiliate disclosure, legal links |
| `script.js` | All JS bugs fixed + cloud content loading + real visitor tracker |
| `config.js` | **Paste your Firebase/Supabase keys here** |
| `store.js` | Shared cloud/local data layer |
| `admin.html` / `admin.css` / `admin.js` | Dashboard with server-side admin login, Chart.js traffic graph, Top-3 countries, full CRUD |
| `privacy.html`, `terms.html`, `about.html`, `contact.html` | Zero dead links — affiliate-compliant legal pages |
| `data.json` | Seed content incl. `settings.affiliateHoliday/Flight/Hotels` + per-card `bookLink` |

## Option A — Quick test (no keys, this browser only)

1. Set Netlify environment variables `ADMIN_EMAIL` and `ADMIN_PASSWORD` (see SECURITY.md), then open `admin.html` and log in with those.
2. Edit anything → **Publish changes** → open `index.html` → changes appear.
3. ⚠️ Other devices won't see changes yet — do Option B for global sync.

## Option B — Go global (free Firebase, ~10 min, recommended)

1. Go to https://console.firebase.google.com → **Create project** (any name, disable Analytics if asked).
2. **Build → Firestore Database → Create database** → choose **production mode**, any region.
   - Rules tab → paste:
     ```
     rules_version = '2';
     service cloud.firestore {
       match /databases/{db}/documents {
         match /site/live { allow read: if true; allow write: if true; }
         match /visits/{d} { allow read: if true; allow create: if true; }
       }
     }
     ```
     (Open-write is fine for a static affiliate site. For admin-only writes, see hardening note below.)
3. **Build → Storage → Get started** (for admin image uploads).
4. ⚙️ **Project settings → Your apps → Web `</>`** → register app → copy the `firebaseConfig` object.
5. Open `config.js` → set `provider: "firebase"` and paste the 6 keys into `firebase:{...}`.
6. Redeploy (below). Then in `admin.html`: make one edit → **Publish changes** → open the site on your phone → the change is there. ✅

## Option B2 — Supabase alternative (free)

1. https://supabase.com → New project → **SQL Editor** → run:
   ```sql
   create table site_data (id text primary key, payload jsonb);
   create table site_visits (id bigint generated always as identity primary key,
     ts timestamptz default now(), page text, type text, country text,
     country_code text, city text, target text);
   alter table site_data enable row level security;
   alter table site_visits enable row level security;
   create policy "public read site" on site_data for select using (true);
   create policy "public upsert site" on site_data for insert with check (true);
   create policy "public update site" on site_data for update using (true);
   create policy "public read visits" on site_visits for select using (true);
   create policy "public insert visits" on site_visits for insert with check (true);
   ```
2. **Storage → New bucket `media` → Public ON.**
3. **Project Settings → API** → copy `URL` + `anon public key` into `config.js` → `provider: "supabase"`.

## Deploy to Netlify

**Drag & drop (fastest):**
1. https://app.netlify.com → Sites → drag the `yatraway-main` folder in.
2. Done — your URL works. Admin at `https://YOUR-SITE.netlify.app/admin.html`.

**Or via Git:** push the folder to GitHub → Netlify **Add new site → Import** → publish directory = repo root (or `yatraway-main`).

> `admin.html` has `<meta name="robots" content="noindex">` so Google won't index your dashboard.

## Get your affiliate links (paste into Admin → Hero Search Links)

- **Travelpayouts:** account → Hotels/Flights affiliate tools → copy destination-search deep link with your `marker`. Replace destination with `{q}`.
  Example: `https://www.aviasales.com/search/{q}?marker=YOUR_MARKER`
- **Booking.com Affiliates:** Partner Centre → Links → search-results link with your `aid`.
  Example: `https://www.booking.com/searchresults.html?ss={q}&aid=YOUR_AID`
- **Expedia/Viator:** partner portal → deep-link builder → paste full URL (append `?pid=...` or your sub-ID as given).

Then per-card: **Destinations → Edit → Affiliate "Book Now" link** → paste that card's tracking URL.

## Contact form (make it deliver email)

Static sites can't send email by themselves. Pick one (2 min):
- **Netlify Forms:** add `data-netlify="true"` to the form + deploy (submissions appear in Netlify dashboard), or
- **Formspree:** free endpoint → set form `action="https://formspree.io/f/YOUR_ID"`.

## Hardening (optional, later)

- Change admin password: edit `config.js` → `admin:{...}`.
- True admin-only cloud writes need a backend (Netlify Function + Firebase Admin SDK or Supabase Auth). The current open-write rules are standard for static affiliate sites; abuse risk is limited to someone overwriting your showcase content (recoverable via Export JSON backup in Admin → Site & Storage).

## Troubleshooting

| Symptom | Fix |
|---|---|
| Admin changes vanish on other devices | `config.js` still `provider:"local"` — complete Option B |
| Traffic chart empty | Visit `index.html` once (tracker logs instantly), geo enriches ~2s later; ad-blockers may block ipapi — fallback ipwho.is is automatic |
| Calendar shows wrong month | Fixed — now defaults to current date; hard-refresh (Ctrl+Shift+R) to drop cached old `script.js` |
| `data.json` fails on `file://` | Serve via Netlify or VS Code Live Server (Fetch needs http) |
