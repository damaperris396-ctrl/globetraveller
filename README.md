# Globe Traveller — globetraveller.co.ke

Static travel affiliate site hosted on **GitHub Pages**.

- **Frontend:** HTML + CSS + vanilla JavaScript (no framework, no bundler)
- **Data:** Firebase Cloud Firestore (`site/live`, `subscribers`, `visits`, `contact`, `notifications`)
- **Media:** Firebase Storage (`uploads/…`)
- **Offline:** automatic `localStorage` mirror so every screen still works without Firebase or a network
- **Admin Panel:** `admin.html` (single-entry guard, exclusive tabs, WebP uploads, live analytics)

## Files

| File                                                       | Purpose                                                                                            |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `index.html`                                               | Homepage (hero search, deals, destinations, testimonials, offer banner, footer, Get Started modal) |
| `about.html`, `contact.html`, `privacy.html`, `terms.html` | Public pages                                                                                       |
| `admin.html`, `admin.css`, `admin.js`                      | Admin Panel                                                                                        |
| `style.css`                                                | Public site styling                                                                                |
| `config.js`                                                | Public, browser-safe settings (Firebase config, affiliate defaults, local keys)                    |
| `auth.js`                                                  | Admin credential verification (Web Crypto SHA-256, scrambled vault, `sessionStorage` guard)        |
| `api.js`                                                   | Firestore + Storage data layer with localStorage fallback                                          |
| `store.js`                                                 | Thin facade over `api.js`                                                                          |
| `script.js`                                                | Public site logic                                                                                  |
| `data.json`                                                | Bundled seed content (first paint + offline)                                                       |
| `images/`                                                  | Compressed WebP images                                                                             |
| `CNAME`                                                    | Custom domain for GitHub Pages                                                                     |

## Firebase setup (5 minutes, optional but recommended)

1. Firebase console → **Create project**.
2. **Build → Firestore Database → Create database → Production mode**.
3. **Build → Storage → Get started**.
4. **Project settings → Your apps → Web (`</>`) → Register app** → copy the config.
5. Paste the 6 values into `firebase: { … }` in `config.js`, commit and push.

### Firestore security rules

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /site/{doc}       { allow read, write: if true; }
    match /visits/{doc}     { allow read, create, update: if true; }
    match /contact/{doc}    { allow read, create, delete: if true; }
    match /subscribers/{id} { allow read, create, update, delete: if true; }
    match /notifications/{id} { allow read, create, delete: if true; }
  }
}
```

### Firebase Storage rules

```
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /uploads/{allPaths=**} {
      allow read: if true;
      allow write: if true;
    }
  }
}
```

Without a Firebase project the site and Admin Panel still work — everything is stored
in `localStorage` on the visitor's / admin's own browser.

## Deploy to GitHub Pages

The repository root _is_ the site. Push to `main`; GitHub Pages publishes it automatically.

- Custom domain: `CNAME` contains `globetraveller.co.ke`. Do not remove it.
- Admin Panel: `https://globetraveller.co.ke/admin.html`

## Admin Panel

- Open the homepage → **Get Started** → **Login** → enter the admin credentials → you land
  on `admin.html`. There is exactly one login screen; the panel never asks again.
- Tabs are exclusive (Dashboard, Destinations, Deals, Hero Search Links, Offers & Media,
  Reviews, Subscribers, Notifications, Social Media, Site & Storage) and never reload the page.
- Every save button is labelled **Save**.
- Image uploads are resized and encoded to WebP in the browser before upload; videos are
  uploaded as-is. Uploads go to Firebase Storage when configured, otherwise they are kept
  as data URLs in `localStorage`.

## Performance notes

- Google Fonts loaded with `display=swap`, preconnect for both origins.
- Hero LCP image preloaded with `fetchpriority="high"`.
- All below-the-fold images use `loading="lazy"` and `decoding="async"`.
- All images are WebP, max 1400px wide.
- All JS is `defer`red; the Firebase SDK is imported dynamically on first use only.
