/* ==========================================================================
   Globe Traveller - data facade (store.js)
   --------------------------------------------------------------------------
   Thin, readable adapter between the pages and api.js. Every piece of data
   comes from the backend API (/.netlify/functions/api), with an automatic
   localStorage fallback when the API is unreachable (offline preview).
   No Firebase or Supabase SDK is needed any more.
   ========================================================================== */
(function () {
  "use strict";

  const API = () => window.GT_API;

  async function loadSiteData() {
    try {
      const site = await API().getSite();
      if (site) return { data: site };
      const r = await fetch("data.json", { cache: "no-store" });
      if (r.ok) return { data: await r.json() };
    } catch {}
    return { data: null };
  }

  async function saveSiteData(data) {
    await API().saveSite(data);
    return "api";
  }

  /* ---------- Visits / analytics ---------- */
  function logVisit(evt) {
    return API()
      .trackEvent(evt)
      .catch(() => {});
  }
  async function getVisits() {
    const stats = await API().getStats();
    /* rebuild a minimal visits array from stats for legacy readers */
    const out = [];
    for (let h = 0; h < 24; h++) {
      for (let i = 0; i < (stats.hourly ? stats.hourly[h] : 0); i++)
        out.push({ type: "pageview", ts: Date.now() });
    }
    (stats.recentClicks || []).forEach((c) =>
      out.push(Object.assign({ type: "book_click" }, c)),
    );
    return out;
  }
  function readLocalVisits() {
    try {
      return JSON.parse(localStorage.getItem("gt_site_visits_v1") || "[]");
    } catch {
      return [];
    }
  }

  /* ---------- Subscribers ---------- */
  function getSubscribers() {
    return API().getSubscribers();
  }
  function addSubscriber(email, name, password) {
    return API().signupSubscriber(email, name, password);
  }
  function logoutSubscriber(email) {
    return API().logoutSubscriber(email);
  }
  function deleteSubscriber(email) {
    return API().deleteSubscriber(email);
  }
  function findSubscriber(email) {
    return API().findSubscriber(email);
  }
  function verifySubscriber(email, password) {
    return API().verifySubscriber(email, password);
  }

  /* ---------- Notifications ---------- */
  function getNotifications() {
    return API().getNotifications();
  }
  function logNotification(rec) {
    return API().logNotification(rec);
  }
  function deleteNotification(id) {
    return API().deleteNotification(id);
  }

  /* ---------- Contact messages ---------- */
  function submitContact(entry) {
    return API().submitContact(entry);
  }
  function getContactMessages() {
    return API().getContactMessages();
  }
  function deleteContactMessage(id) {
    return API().deleteContactMessage(id);
  }

  /* ---------- Social links ---------- */
  function getSocialLinks() {
    return API().getSocialLinks();
  }
  function saveSocialLinks(links) {
    return API().saveSocialLinks(links);
  }

  /* ---------- Media upload ---------- */
  async function uploadMedia(file, dataUrl) {
    if (!file) throw new Error("No file selected.");
    return API().uploadFile(file, dataUrl);
  }

  /* ---------- Geo: timezone/locale fallback (server also reads Netlify geo
     headers first, so production traffic uses real geo data). ---------- */
  const TZ_COUNTRY = {
    "Asia/Kolkata": "India",
    "Asia/Calcutta": "India",
    "Asia/Dubai": "United Arab Emirates",
    "Europe/London": "United Kingdom",
    "Europe/Paris": "France",
    "Europe/Berlin": "Germany",
    "America/New_York": "United States",
    "America/Chicago": "United States",
    "America/Los_Angeles": "United States",
    "Asia/Singapore": "Singapore",
    "Asia/Tokyo": "Japan",
    "Australia/Sydney": "Australia",
  };
  const LOCALE_COUNTRY = {
    IN: "India",
    US: "United States",
    GB: "United Kingdom",
    AE: "United Arab Emirates",
    AU: "Australia",
    SG: "Singapore",
    CA: "Canada",
    DE: "Germany",
    FR: "France",
    JP: "Japan",
    BR: "Brazil",
    ZA: "South Africa",
    NG: "Nigeria",
    PK: "Pakistan",
    BD: "Bangladesh",
    LK: "Sri Lanka",
    NP: "Nepal",
  };
  let geoCache = null;
  async function lookupCountry() {
    if (geoCache) return geoCache;
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      const locale = navigator.language || "";
      const lm = /[-_]([A-Z]{2})$/.exec(locale);
      const cc = lm ? lm[1] : "";
      const country =
        TZ_COUNTRY[tz] || (cc && LOCALE_COUNTRY[cc]) || "";
      if (country) {
        geoCache = {
          country,
          countryCode: cc,
          city: (tz.split("/")[1] || "").replace(/_/g, " "),
          tz,
        };
        return geoCache;
      }
    } catch {}
    geoCache = { country: "Unknown", countryCode: "", city: "" };
    return geoCache;
  }

  function flagEmoji(cc) {
    if (!cc || cc === "XX") return "🌍";
    return cc
      .toUpperCase()
      .replace(/./g, (c) => String.fromCodePoint(127397 + c.charCodeAt(0)));
  }

  window.GT = {
    get provider() {
      return API().isOnline() ? "api" : "local";
    },
    loadSiteData,
    saveSiteData,
    logVisit,
    getVisits,
    readLocalVisits,
    uploadMedia,
    lookupCountry,
    flagEmoji,
    addSubscriber,
    logoutSubscriber,
    deleteSubscriber,
    findSubscriber,
    verifySubscriber,
    getSubscribers,
    logNotification,
    getNotifications,
    deleteNotification,
    submitContact,
    getContactMessages,
    deleteContactMessage,
    getSocialLinks,
    saveSocialLinks,
  };
})();
