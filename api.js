/* ==========================================================================
   Globe Traveller - client data layer (api.js)
   --------------------------------------------------------------------------
   Shared data comes from data/site.json, a file published straight to GitHub
   by the Cloudflare Worker (worker.js). Images are published to images/*.webp
   and the contact form posts to the same Worker (Cloudflare KV).

   Everything degrades cleanly to localStorage when the Worker is not
   configured or the network is offline, so the site and Admin Panel never get
   stuck. No Firebase SDK, no secrets in the frontend.
   ========================================================================== */
(function () {
  "use strict";

  const LSK = () =>
    (window.GT_CONFIG && window.GT_CONFIG.localKeys) || {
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
    };

  const local = {
    read(key, fb) {
      try {
        const v = localStorage.getItem(key);
        return v ? JSON.parse(v) : fb;
      } catch {
        return fb;
      }
    },
    write(key, val) {
      try {
        localStorage.setItem(key, JSON.stringify(val));
      } catch {}
    },
    remove(key) {
      try {
        localStorage.removeItem(key);
      } catch {}
    },
  };

  /* ---------- Worker base URL + admin key (never hardcoded) ---------- */
  function workerUrl() {
    const stored = local.read(LSK().workerUrl, "");
    const cfg = (window.GT_CONFIG && window.GT_CONFIG.workerUrl) || "";
    let url = String(stored || cfg || "").trim();
    if (!url) return "";
    if (!/^https:\/\//i.test(url)) {
      if (/^http:\/\//i.test(url)) url = "https://" + url.slice(7);
      else url = "https://" + url.replace(/^\/+/, "");
    }
    return url.replace(/\/+$/, "");
  }
  function setWorkerUrl(url) {
    const clean = String(url || "").trim();
    if (clean) local.write(LSK().workerUrl, clean);
    else local.remove(LSK().workerUrl);
    return workerUrl();
  }
  function hasWorker() {
    return !!workerUrl();
  }

  /* Publish key lives only in sessionStorage for this browser tab. */
  function publishKey() {
    try {
      return sessionStorage.getItem("gt_publish_key") || "";
    } catch {
      return "";
    }
  }
  function clearPublishKey() {
    try {
      sessionStorage.removeItem("gt_publish_key");
    } catch {}
  }

  let onlineFlag = false;
  function isOnline() {
    return onlineFlag;
  }

  /* ---------- Worker fetch helper ---------- */
  async function workerFetch(path, options) {
    const base = workerUrl();
    if (!base) throw new Error("Worker URL is not configured.");
    const opts = Object.assign({}, options || {});
    opts.headers = Object.assign({}, opts.headers || {});
    const res = await fetch(base + path, opts);
    if (res.status === 401) {
      clearPublishKey();
      const err = new Error("Unauthorized. Enter the Admin publish key again.");
      err.code = "UNAUTHORIZED";
      throw err;
    }
    return res;
  }

  /* ---------- Publish a file to GitHub via the Worker ---------- */
  /* path: "data/site.json" or "images/name.webp"
     content: plain string (site.json) or base64 string (image bytes) */
  async function publishFile(path, content, encoding) {
    if (!workerUrl()) throw new Error("Worker URL is not configured.");
    if (!publishKey()) {
      const err = new Error("Admin publish key is required.");
      err.code = "UNAUTHORIZED";
      throw err;
    }
    let normalizedPath = String(path == null ? "" : path)
      .replace(/[?#][\s\S]*$/, "")
      .trim()
      .replace(/\\/g, "/");
    while (/^\.?\//.test(normalizedPath)) {
      normalizedPath = normalizedPath.replace(/^\.?\/+/, "");
    }
    if (normalizedPath.toLowerCase() === "data/site.json") {
      normalizedPath = "data/site.json";
    } else {
      normalizedPath = normalizedPath.replace(/^images\//i, "");
      normalizedPath = normalizedPath.replace(/\.[^./]*$/, "");
      const slug = normalizedPath
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      normalizedPath = "images/" + (slug || "hero") + ".webp";
    }
    const isPlain = String(encoding || "base64").toLowerCase() === "plain";
    let cleanBase64;
    if (isPlain && normalizedPath === "data/site.json") {
      /* data/site.json is sent as plain JSON text: base64-encode the UTF-8
         bytes so the Worker can commit it unchanged. */
      const bytes = new TextEncoder().encode(String(content == null ? "" : content));
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      cleanBase64 = btoa(bin);
    } else {
      cleanBase64 = String(content == null ? "" : content)
        .trim()
        .replace(/^data:[^,]*;base64,/i, "")
        .replace(/\s+/g, "");
    }
    if (!cleanBase64) {
      throw new Error("Nothing to publish: the file content is empty.");
    }
    const res = await workerFetch("/publish", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Key": publishKey(),
      },
      body: JSON.stringify({
        path: normalizedPath,
        contentBase64: cleanBase64,
        message: "Publish " + normalizedPath + " from Admin Panel",
      }),
    });
    let data = null;
    try {
      data = await res.json();
    } catch {}
    if (!res.ok || !data || !data.ok) {
      throw new Error(
        (data && data.error) || "Publish failed (" + res.status + ").",
      );
    }
    onlineFlag = true;
    return data;
  }

  function dataUrlToBase64(dataUrl) {
    const s = String(dataUrl || "");
    const i = s.indexOf("base64,");
    return i === -1 ? "" : s.slice(i + 7);
  }

  /* ---------- Site content: data/site.json (GitHub) + cache ---------- */
  function siteDataPath() {
    return (
      (window.GT_CONFIG && window.GT_CONFIG.siteDataPath) || "./data/site.json"
    );
  }

  /* Synchronous cached snapshot for pre-paint media match on repeat visits. */
  function getCachedSiteSync() {
    return (
      local.read(LSK().siteCache, null) || local.read(LSK().siteData, null)
    );
  }
  function writeSiteCache(site) {
    if (!site || typeof site !== "object") return;
    local.write(LSK().siteCache, site);
    local.write(LSK().siteData, site);
  }
  function clearSiteCache() {
    local.remove(LSK().siteCache);
    local.remove(LSK().siteData);
  }

  async function getSite() {
    /* 1) Shared file published to GitHub. Cache-bust with ?t= so phones see
       new uploads and deletions right after GitHub Pages publishes. */
    try {
      const path = siteDataPath();
      const sep = path.indexOf("?") === -1 ? "?" : "&";
      const res = await fetch(path + sep + "t=" + Date.now(), {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        if (data && typeof data === "object") {
          writeSiteCache(data);
          onlineFlag = true;
          return data;
        }
      }
    } catch {}
    /* 2) Local cache (offline or first run before publish). */
    const cached = local.read(LSK().siteCache, null);
    if (cached) return cached;
    /* 3) Bundled seed so the page always paints. */
    try {
      const r = await fetch("data.json", { cache: "no-store" });
      if (r.ok) return await r.json();
    } catch {}
    return null;
  }

  async function saveSite(site) {
    writeSiteCache(site);
    if (!workerUrl()) return { ok: true, remote: false };
    try {
      const res = await publishFile(
        "data/site.json",
        JSON.stringify(site),
        "plain",
      );
      onlineFlag = true;
      return { ok: true, remote: true, url: res.url };
    } catch (err) {
      if (err && err.code === "UNAUTHORIZED") throw err;
      console.warn("Publish to GitHub failed:", err);
      return { ok: true, remote: false, error: err && err.message };
    }
  }

  /* ---------- Analytics (local browser only) ---------- */
  async function trackEvent(evt) {
    let tz = "";
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch {}
    const rec = Object.assign(
      {
        type: "pageview",
        page: (location.pathname.split("/").pop() || "index.html").split(
          "?",
        )[0],
        ts: Date.now(),
        tz,
        locale: navigator.language || "",
      },
      evt || {},
    );
    const arr = local.read(LSK().visits, []);
    arr.push(rec);
    local.write(LSK().visits, arr.slice(-500));
    return { ok: true };
  }

  function computeStats(visits, subs) {
    const now = Date.now();
    const pageviews = visits.filter((v) => v.type === "pageview");
    const bookClicks = visits.filter((v) => v.type === "book_click");
    const live = visits.filter(
      (v) => v.type === "heartbeat" && now - v.ts < 5 * 60 * 1000,
    );
    const countryCounts = {};
    visits.forEach((v) => {
      if (v.country && v.country !== "Unknown" && v.type !== "book_click")
        countryCounts[v.country] = (countryCounts[v.country] || 0) + 1;
    });
    const hourly = new Array(24).fill(0);
    const todayStr = new Date().toDateString();
    pageviews.forEach((v) => {
      const d = new Date(v.ts);
      if (d.toDateString() === todayStr) hourly[d.getHours()]++;
    });
    const daily = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const ds = d.toDateString();
      daily.push({
        label: d.toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
        }),
        count: pageviews.filter((v) => new Date(v.ts).toDateString() === ds)
          .length,
      });
    }
    return {
      pageViews: pageviews.length,
      bookClicks: bookClicks.length,
      liveVisitors: live.length,
      countriesReached: Object.keys(countryCounts).length,
      subscribers: (subs || []).filter((s) => s.active !== false).length,
      topCountries: Object.entries(countryCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([country, count]) => ({ country, count })),
      hourly,
      daily,
      recentClicks: bookClicks.slice(-6).reverse(),
    };
  }

  async function getStats() {
    const allSubs = await getSubscribers();
    const localVisits = local.read(LSK().visits, []);
    return computeStats(Array.isArray(localVisits) ? localVisits : [], allSubs);
  }

  /* ---------- Subscribers (local browser only) ---------- */
  async function hashPassword(password, salt) {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(
        String(salt || "") + "::" + String(password || ""),
      ),
    );
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  function makeSalt() {
    const a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return Array.from(a)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  async function getSubscribers() {
    return local.read(LSK().subscribers, []) || [];
  }
  async function findSubscriber(email) {
    const clean = String(email || "")
      .trim()
      .toLowerCase();
    if (!clean) return null;
    const list = local.read(LSK().subscribers, []) || [];
    return list.find((s) => s.email === clean) || null;
  }
  async function signupSubscriber(email, name, password) {
    const clean = String(email || "")
      .trim()
      .toLowerCase();
    if (!clean) throw new Error("Email is required.");
    const now = Date.now();
    const existing = await findSubscriber(clean);
    const rec = {
      email: clean,
      name: name || (existing && existing.name) || "",
      ts: (existing && existing.ts) || now,
      lastLogin: now,
      logins: ((existing && existing.logins) || 0) + 1,
      active: true,
    };
    if (password) {
      rec.salt = makeSalt();
      rec.passwordHash = await hashPassword(password, rec.salt);
    } else if (existing) {
      rec.salt = existing.salt;
      rec.passwordHash = existing.passwordHash;
    }
    local.write(
      LSK().subscribers,
      (local.read(LSK().subscribers, []) || [])
        .filter((s) => s.email !== clean)
        .concat([rec]),
    );
    return rec;
  }
  async function verifySubscriber(email, password) {
    try {
      const clean = String(email || "")
        .trim()
        .toLowerCase();
      const rec = await findSubscriber(clean);
      if (!rec || !rec.passwordHash || !rec.salt) return null;
      const hex = await hashPassword(password, rec.salt);
      return hex === rec.passwordHash ? rec : null;
    } catch {
      return null;
    }
  }
  async function logoutSubscriber(email) {
    const clean = String(email || "")
      .trim()
      .toLowerCase();
    const list = local.read(LSK().subscribers, []) || [];
    const next = list.map((s) => {
      if (s.email !== clean) return s;
      return Object.assign({}, s, { active: false, lastLogout: Date.now() });
    });
    local.write(LSK().subscribers, next);
    return { ok: true };
  }
  async function deleteSubscriber(email) {
    const clean = String(email || "")
      .trim()
      .toLowerCase();
    local.write(
      LSK().subscribers,
      (local.read(LSK().subscribers, []) || []).filter(
        (s) => s.email !== clean,
      ),
    );
    return { ok: true };
  }

  /* ---------- Notifications (local browser only) ---------- */
  async function getNotifications() {
    const list = local.read(LSK().notifications, []) || [];
    return list.slice().reverse();
  }
  async function logNotification(entry) {
    const rec = Object.assign(
      {
        id: "n" + Date.now() + Math.random().toString(36).slice(2, 6),
        ts: Date.now(),
      },
      entry || {},
    );
    const list = local.read(LSK().notifications, []) || [];
    list.push(rec);
    local.write(LSK().notifications, list.slice(-200));
    return { ok: true };
  }
  async function deleteNotification(id) {
    local.write(
      LSK().notifications,
      (local.read(LSK().notifications, []) || []).filter((n) => n.id !== id),
    );
    return { ok: true };
  }

  /* ---------- Contact messages: Worker + Cloudflare KV ---------- */
  async function submitContact(entry) {
    const rec = {
      id: "c" + Date.now() + Math.random().toString(36).slice(2, 6),
      ts: Date.now(),
      name: String((entry && entry.name) || "").trim(),
      email: String((entry && entry.email) || "").trim(),
      subject: String((entry && entry.subject) || "").trim(),
      message: String((entry && entry.message) || "").trim(),
    };
    const list = local.read(LSK().contact, []) || [];
    list.push(rec);
    local.write(LSK().contact, list.slice(-500));

    if (workerUrl()) {
      try {
        const res = await workerFetch("/contact", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: rec.name,
            email: rec.email,
            subject: rec.subject,
            message: rec.message,
          }),
        });
        if (res.ok) onlineFlag = true;
      } catch (err) {
        console.warn("Contact message saved locally only:", err);
      }
    }
    return rec;
  }

  async function getContactMessages() {
    if (workerUrl() && publishKey()) {
      try {
        const res = await workerFetch("/contacts", {
          method: "GET",
          headers: { "X-Admin-Key": publishKey() },
        });
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.contacts)) {
            onlineFlag = true;
            return data.contacts.slice().sort((a, b) => b.ts - a.ts);
          }
        }
      } catch (err) {
        console.warn("Could not read Worker contacts:", err);
      }
    }
    const list = local.read(LSK().contact, []) || [];
    return list.slice().reverse();
  }

  async function deleteContactMessage(id) {
    local.write(
      LSK().contact,
      (local.read(LSK().contact, []) || []).filter((m) => m.id !== id),
    );
    if (workerUrl() && publishKey()) {
      try {
        const res = await workerFetch(
          "/contacts?id=" + encodeURIComponent(String(id)),
          {
            method: "DELETE",
            headers: { "X-Admin-Key": publishKey() },
          },
        );
        if (res.ok) onlineFlag = true;
      } catch (err) {
        console.warn("Could not delete Worker contact:", err);
      }
    }
    return { ok: true };
  }

  /* ---------- Social links ---------- */
  const TRACKING_PARAMS =
    /^(utm_|fbclid$|gclid$|igshid$|mc_cid$|mc_eid$|ref$|ref_src$|ref_url$|_ga$|_gl$|yclid$|msclkid$|_t$|_r$|_d$|is_from_webapp$|sender_device$|xtref$)/i;
  function cleanSocialUrl(raw) {
    let url = String(raw == null ? "" : raw).trim();
    if (!url) return "";
    if (!/^https:\/\//i.test(url)) {
      if (/^http:\/\//i.test(url)) url = "https://" + url.slice(7);
      else url = "https://" + url.replace(/^\/+/, "");
    }
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return "";
    }
    if (parsed.protocol !== "https:") return "";
    if (!parsed.hostname || !parsed.hostname.includes(".")) return "";
    const keep = [];
    parsed.searchParams.forEach((value, key) => {
      if (!TRACKING_PARAMS.test(key)) keep.push([key, value]);
    });
    parsed.search = "";
    keep.forEach(([key, value]) => parsed.searchParams.append(key, value));
    parsed.hash = "";
    let out = parsed.toString();
    out = out.replace(/\/$/, "");
    return out;
  }
  async function getSocialLinks() {
    const cached = getCachedSiteSync();
    if (cached && cached.social) return cached.social;
    return local.read(LSK().social, {}) || {};
  }
  async function saveSocialLinks(links) {
    const next = {};
    Object.keys(links || {}).forEach((k) => {
      const cleaned = cleanSocialUrl(links[k]);
      if (cleaned) next[k] = cleaned;
    });
    local.write(LSK().social, next);
    const cached = getCachedSiteSync();
    if (cached && typeof cached === "object") {
      cached.social = next;
      writeSiteCache(cached);
    }
    return { ok: true, links: next, remote: false };
  }

  /* ---------- Sender / client emails ---------- */
  async function getEmails() {
    const cached = getCachedSiteSync();
    if (cached && cached.emails) {
      return {
        sender: cached.emails.sender || "",
        clients: cached.emails.clients || [],
      };
    }
    return (
      local.read(LSK().emails, { sender: "", clients: [] }) || {
        sender: "",
        clients: [],
      }
    );
  }
  async function saveEmails(patch) {
    const cur = await getEmails();
    const next = {
      sender: typeof patch.sender === "string" ? patch.sender : cur.sender,
      clients: (cur.clients || []).slice(),
    };
    if (patch.clientEmail) {
      const ce = String(patch.clientEmail).trim().toLowerCase();
      if (ce && !next.clients.includes(ce)) next.clients.push(ce);
    }
    if (patch.removeClient)
      next.clients = next.clients.filter(
        (c) => c !== String(patch.removeClient).trim().toLowerCase(),
      );
    local.write(LSK().emails, next);
    const cached = getCachedSiteSync();
    if (cached && typeof cached === "object") {
      cached.emails = next;
      writeSiteCache(cached);
    }
    return { ok: true, sender: next.sender, clients: next.clients };
  }
  async function deleteEmail(email) {
    const cur = await getEmails();
    const next = {
      sender: cur.sender || "",
      clients: (cur.clients || []).filter(
        (c) => c !== String(email).trim().toLowerCase(),
      ),
    };
    local.write(LSK().emails, next);
    const cached = getCachedSiteSync();
    if (cached && typeof cached === "object") {
      cached.emails = next;
      writeSiteCache(cached);
    }
    return { ok: true, sender: next.sender, clients: next.clients };
  }

  /* ---------- Uploads: publish WebP to GitHub images/ via the Worker ------
     `file` is the compressed WebP File, `dataUrl` its base64 data URL,
     `targetPath` e.g. "images/hero.webp". Falls back to the data URL when the
     Worker is not configured so the Admin Panel still works offline. */
  const IMAGE_PATH_RE = /^images\/[a-z0-9-]+\.webp$/;

  async function uploadFile(file, dataUrl, targetPath) {
    const path = String(targetPath || "")
      .replace(/^\/+/, "")
      .trim();
    if (!IMAGE_PATH_RE.test(path)) {
      throw new Error(
        "Image target must be images/lowercase-name.webp (got: " + path + ").",
      );
    }
    if (!workerUrl()) {
      throw new Error(
        "Worker URL is not configured. Image was not published.",
      );
    }
    if (!publishKey()) {
      const err = new Error("Admin publish key is required.");
      err.code = "UNAUTHORIZED";
      throw err;
    }
    const base64 = dataUrlToBase64(dataUrl);
    if (!base64) throw new Error("Could not encode the image.");
    if (base64.length > 450000) {
      throw new Error(
        "Image is too large to publish. Use a smaller photo (under 330 KB after compression).",
      );
    }
    const out = await publishFile(path, base64, "base64");
    onlineFlag = true;
    return out.url || "https://globetraveller.co.ke/" + path + "?v=" + Date.now();
  }

  /* Publishing replaces the real file in place, so there is no remote object
     to delete. Kept as a harmless no-op for callers. */
  async function deleteUpload() {
    return true;
  }

  /* ---------- Country lookup (timezone + locale) ---------- */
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
    "Africa/Nairobi": "Kenya",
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
    KE: "Kenya",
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
      const country = TZ_COUNTRY[tz] || (cc && LOCALE_COUNTRY[cc]) || "";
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

  window.GT_API = {
    getSite,
    saveSite,
    getCachedSiteSync,
    writeSiteCache,
    clearSiteCache,
    publishFile,
    workerUrl,
    setWorkerUrl,
    hasWorker,
    publishKey,
    clearPublishKey,
    trackEvent,
    getStats,
    getSubscribers,
    signupSubscriber,
    logoutSubscriber,
    deleteSubscriber,
    findSubscriber,
    verifySubscriber,
    getNotifications,
    logNotification,
    deleteNotification,
    submitContact,
    getContactMessages,
    deleteContactMessage,
    getSocialLinks,
    saveSocialLinks,
    cleanSocialUrl,
    getEmails,
    saveEmails,
    deleteEmail,
    uploadFile,
    deleteUpload,
    lookupCountry,
    isOnline,
  };
})();
