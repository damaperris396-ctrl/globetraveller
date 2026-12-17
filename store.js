/* ==========================================================================
   Globe Traveller - data facade (store.js)
   --------------------------------------------------------------------------
   Thin adapter between the pages and api.js. Shared content is the GitHub
   published data/site.json (written by the Cloudflare Worker), with a local
   cache + bundled data.json fallback so the site paints instantly and works
   offline. No Firebase SDK.
   ========================================================================== */
(function () {
  "use strict";

  const API = () => window.GT_API;

  async function loadSiteData() {
    try {
      const site = await API().getSite();
      if (site) return { data: site };
    } catch {}
    try {
      const r = await fetch("data.json", { cache: "no-store" });
      if (r.ok) return { data: await r.json() };
    } catch {}
    return { data: null };
  }

  function getCachedSite() {
    try {
      return API() && API().getCachedSiteSync ? API().getCachedSiteSync() : null;
    } catch {
      return null;
    }
  }

  async function saveSiteData(data) {
    const res = await API().saveSite(data);
    return res && res.remote ? "github" : "local";
  }

  /* ---------- Analytics ---------- */
  function logVisit(evt) {
    return API()
      .trackEvent(evt)
      .catch(() => {});
  }
  function getVisits() {
    return API()
      .getStats()
      .then((stats) => {
        const out = [];
        for (let h = 0; h < 24; h++) {
          for (let i = 0; i < (stats.hourly ? stats.hourly[h] : 0); i++)
            out.push({ type: "pageview", ts: Date.now() });
        }
        (stats.recentClicks || []).forEach((c) =>
          out.push(Object.assign({ type: "book_click" }, c)),
        );
        return out;
      });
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

  /* ---------- Social links / emails ---------- */
  function getSocialLinks() {
    return API().getSocialLinks();
  }
  function saveSocialLinks(links) {
    return API().saveSocialLinks(links);
  }

  /* Rewrite the Organization sameAs array inside #gtBrandSchema so the static
     JSON-LD stays in sync with the footer links saved in the Admin Panel.
     Returns the list of URLs written (empty array removes sameAs). */
  const SOCIAL_KEYS = ["instagram", "facebook", "tiktok", "whatsapp"];
  function syncBrandSameAs(links) {
    const tag = document.getElementById("gtBrandSchema");
    if (!tag) return [];
    let data;
    try {
      data = JSON.parse(tag.textContent);
    } catch {
      return [];
    }
    const graph = data["@graph"];
    if (!Array.isArray(graph)) return [];
    const org = graph.find(
      (n) => n && n["@type"] === "Organization",
    );
    if (!org) return [];
    const clean = (API().cleanSocialUrl ? API().cleanSocialUrl : (v) => String(v || "").trim());
    const urls = [];
    const source = links || {};
    SOCIAL_KEYS.forEach((key) => {
      const url = clean(source[key]);
      if (url && /^https:\/\//i.test(url) && !urls.includes(url)) urls.push(url);
    });
    if (urls.length) org.sameAs = urls;
    else delete org.sameAs;
    tag.textContent = JSON.stringify(data);
    return urls;
  }

  /* Apply the footer social link hrefs from a links object. */
  function applyFooterSocialLinks(links) {
    const source = links || {};
    document.querySelectorAll("[data-social]").forEach((a) => {
      const key = a.getAttribute("data-social");
      const url = String(source[key] || "").trim();
      a.href = url || "#";
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    });
  }
  function getEmails() {
    return API().getEmails();
  }
  function saveEmails(patch) {
    return API().saveEmails(patch);
  }
  function deleteEmail(email) {
    return API().deleteEmail(email);
  }

  /* ---------- Media upload ---------- */
  async function uploadMedia(file, dataUrl) {
    if (!file) throw new Error("No file selected.");
    return API().uploadFile(file, dataUrl);
  }
  async function deleteUpload(url) {
    return API().deleteUpload(url);
  }

  function lookupCountry() {
    return API().lookupCountry();
  }
  function flagEmoji(cc) {
    if (!cc || cc === "XX") return "🌍";
    return cc
      .toUpperCase()
      .replace(/./g, (c) => String.fromCodePoint(127397 + c.charCodeAt(0)));
  }

  window.GT = {
    get provider() {
      return API().isOnline() ? "github" : "local";
    },
    loadSiteData,
    getCachedSite,
    saveSiteData,
    logVisit,
    getVisits,
    readLocalVisits,
    uploadMedia,
    deleteUpload,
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
    syncBrandSameAs,
    applyFooterSocialLinks,
    getEmails,
    saveEmails,
    deleteEmail,
  };
})();
