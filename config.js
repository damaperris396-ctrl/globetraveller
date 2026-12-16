/* ==========================================================================
   Globe Traveller - public client configuration
   --------------------------------------------------------------------------
   Only non-secret, browser-safe settings live here. All content, analytics,
   subscribers, uploaded media, social links and email settings are stored by
   the backend API (/.netlify/functions/api). Mail provider credentials
   (app password or API key) are backend environment variables only and are
   never present in any browser file or storage.
   ========================================================================== */
window.GT_CONFIG = {
  brand: {
    name: "Globe Traveller",
    copyright: "© 2026 Globe Traveller. All rights reserved.",
  },

  /* Lightweight backend API endpoint (Netlify Function) */
  api: "/.netlify/functions/api",

  /* Affiliate search defaults; editable from the Admin Panel */
  affiliateDefaults: {
    holiday: "https://www.booking.com/searchresults.html?ss={q}&aid=YOUR_AID",
    flight: "https://www.aviasales.com/search/{q}?marker=YOUR_MARKER",
    hotels: "https://www.booking.com/searchresults.html?ss={q}&aid=YOUR_AID",
  },

  /* Local fallback keys (used only when the API is unreachable) */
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
