/* ==========================================================================
   Globe Traveller - public client configuration
   --------------------------------------------------------------------------
   Only non-secret, browser-safe settings live here. Site content is published
   to GitHub (data/site.json + images/*.webp) by the Cloudflare Worker, and the
   contact form posts to the same Worker. No token, key or password is ever
   stored in this file, in localStorage or in sessionStorage.

   Set your deployed Worker URL below (or paste it in Admin > Site & Storage).
   The Worker keeps GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO, GITHUB_BRANCH and
   ADMIN_KEY strictly in Cloudflare Variables and Secrets.
   ========================================================================== */
window.GT_CONFIG = {
  brand: {
    name: "Globe Traveller",
    copyright: "© 2026 Globe Traveller. All rights reserved.",
  },

  /* Cloudflare Worker base URL, e.g. https://globetraveller-publisher.workers.dev
     Leave empty until the Worker is deployed, or set it in the Admin Panel. */
  workerUrl: "https://gt-publish.damaperris396.workers.dev",

  /* Shared site data file published to GitHub (relative HTTPS-safe path) */
  siteDataPath: "./data/site.json",

  /* Affiliate search defaults; editable from the Admin Panel */
  affiliateDefaults: {
    holiday: "https://www.booking.com/searchresults.html?ss={q}&aid=YOUR_AID",
    flight: "https://www.aviasales.com/search/{q}?marker=YOUR_MARKER",
    hotels: "https://www.booking.com/searchresults.html?ss={q}&aid=YOUR_AID",
  },

  /* Local fallback / cache keys (browser only) */
  localKeys: {
    siteData: "gt_site_data_v1",
    siteCache: "gt_site_cache_v1",
    workerUrl: "gt_worker_url_v1",
    visits: "gt_site_visits_v1",
    subscribers: "gt_subscribers_v1",
    notifications: "gt_notifications_v1",
    social: "gt_social_links_v1",
    emails: "gt_emails_v1",
    contact: "gt_contact_msgs_v1",
    session: "gt_session_v1",
  },
};
