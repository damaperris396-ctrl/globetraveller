/* ==========================================================================
   Globe Traveller - public client configuration
   --------------------------------------------------------------------------
   Only non-secret, browser-safe settings live here. Content, analytics,
   subscribers, contact messages and uploaded media are stored in Firebase
   (Firestore + Storage) when a Firebase project is configured below, and
   mirror to localStorage automatically so the site works offline too.

   GitHub Pages is a static host: there is no server here and no secret of
   any kind is stored in this file or anywhere else in the frontend.
   ========================================================================== */
window.GT_CONFIG = {
  brand: {
    name: "Globe Traveller",
    copyright: "© 2026 Globe Traveller. All rights reserved.",
  },

  /* ------------------------------------------------------------------
     Firebase (optional but recommended - shared data for every visitor).
     Project settings -> Your apps -> Web app -> copy the 6 config values
     into the object below. Leave apiKey empty to run purely on the bundled
     data.json + localStorage fallback (everything still works, offline).
     ------------------------------------------------------------------ */
  firebase: {
    apiKey: "",
    authDomain: "",
    projectId: "",
    storageBucket: "",
    messagingSenderId: "",
    appId: "",
  },

  /* Firebase Storage folder for Admin uploads */
  storageFolder: "uploads",

  /* Affiliate search defaults; editable from the Admin Panel */
  affiliateDefaults: {
    holiday: "https://www.booking.com/searchresults.html?ss={q}&aid=YOUR_AID",
    flight: "https://www.aviasales.com/search/{q}?marker=YOUR_MARKER",
    hotels: "https://www.booking.com/searchresults.html?ss={q}&aid=YOUR_AID",
  },

  /* Local fallback keys (used when Firestore is unreachable or unconfigured) */
  localKeys: {
    siteData: "gt_site_data_v1",
    visits: "gt_site_visits_v1",
    subscribers: "gt_subscribers_v1",
    notifications: "gt_notifications_v1",
    social: "gt_social_links_v1",
    emails: "gt_emails_v1",
    contact: "gt_contact_msgs_v1",
    session: "gt_session_v1",
  },
};
