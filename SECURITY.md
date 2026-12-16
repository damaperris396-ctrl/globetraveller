# Globe Traveller - Security Setup

This document covers the security changes and the one-time steps needed to
activate them. The site itself keeps the same look and layout.

## 1. Admin credentials are no longer in the browser

Previously the admin username and password were stored in `config.js`, which is
public - anyone could read them in DevTools. They have been removed completely.

Admin login is now verified on the server only:

- `auth.js` sends the email and password to a Netlify Function.
- `netlify/functions/admin-login.js` compares them against environment
  variables and returns a short-lived signed token.
- No password, and no admin session, is ever written to `localStorage`,
  `sessionStorage` or a cookie. Reloading the page, reopening the browser or
  opening a new tab always requires logging in again.

### One-time setup (Netlify)

1. Netlify dashboard, Site configuration, Environment variables. Add:
   - `ADMIN_USERNAME` - the username you will type in the login modal
   - `ADMIN_PASSWORD` - your admin password
   - `ADMIN_TOKEN_SECRET` - optional but recommended, a random long string
2. Redeploy. The functions in `netlify/functions/` deploy automatically.

If the variables are missing, the admin login shows a clear message telling you
to set them, instead of failing silently.

### Alternative: Firebase Authentication

If you prefer Firebase, create an admin user in Firebase Console under
Authentication, then set `admin.authMode: "firebase"` in `config.js`. The
Firebase SDK is already loaded and `auth.js` uses in-memory persistence, so the
admin still has to log in every visit.

## 2. Brute-force protection

- Client side: five failed attempts lock the login for 60 seconds. The counters
  are small numbers only, never credentials.
- Server side: the Netlify Function tracks attempts per IP and returns HTTP 429
  after five failures within the window.

Both limits are configurable in `config.js` under `security`.

## 3. Anti-bot protection

Every login form, both the public Get Started modal and the admin login, has an
invisible honeypot field. It is hidden from people and skipped by keyboard
navigation. If it is filled, the submission is discarded.

## 4. Input validation

The Get Started modal is admin only. Only the configured admin account can
sign in. Any other attempt is rejected with:
"Invalid login credentials. Access denied."

- The username field must be filled. An empty value is blocked before any
  request is sent.
- Credentials are checked only by the backend. The browser file never contains
  a username or password, and no session is saved, so every reload or visit
  requires a fresh login.
- Field values are cleared with `form.reset()` right after every submission.

## 5. XSS protection

All user supplied values are escaped for `&`, `<`, `>`, `"` and `'` before they
are inserted into the page or into the admin tables.

## 6. Security headers

`_headers` adds the following on Netlify:

- Content-Security-Policy
- X-Frame-Options: DENY
- X-Content-Type-Options: nosniff
- Referrer-Policy
- Permissions-Policy
- Cross-Origin-Opener-Policy

All external affiliate links use `rel="noopener noreferrer"` together with the
affiliate disclosure.

## 7. Email notifications on new trips

Publishing a new deal or destination writes a notification log entry and posts
to `/.netlify/functions/notify-secure`. Set these environment variables to send
real email:

- `NOTIFY_WEBHOOK` - your provider endpoint (EmailJS, Resend or similar)
- `NOTIFY_WEBHOOK_KEY` - optional bearer token for that provider

Without them, notifications are still logged in the admin panel with recipient
count and status, but no email leaves the site.
