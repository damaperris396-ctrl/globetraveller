/* ==========================================================================
   Globe Traveller - client data layer (api.js)
   --------------------------------------------------------------------------
   One place that talks to Firebase (Firestore + Firebase Storage) when a
   project is configured in config.js, and to localStorage otherwise. Every
   call falls back cleanly on ANY failure (no Firebase configured, offline,
   rules missing, slow network) so the site and Admin Panel never get stuck
   on "Loading..." and never show an API error.

   There are no serverless functions and no API routes: this site is a static
   build hosted on GitHub Pages.
   ========================================================================== */
(function () {
  "use strict";

  /* ---------- Local storage mirror (works offline, survives every path) ---------- */
  const LSK = () =>
    (window.GT_CONFIG && window.GT_CONFIG.localKeys) || {
      siteData: "gt_site_data_v1",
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

  /* ---------- Firebase lazy loader ------------------------------------------------
     The official SDK is loaded on first use (not at page start) so a Firebase
     outage can never block the page, and the first paint never waits on it.
     Returns null when no project is configured. */
  let fbPromise = null;
  function firebaseConfig() {
    const c = (window.GT_CONFIG && window.GT_CONFIG.firebase) || {};
    return c && c.apiKey && c.projectId ? c : null;
  }
  /* Wait at most `ms` for a promise, resolving to `null` if it is slow. */
  function settle(promise, ms) {
    return Promise.race([
      Promise.resolve(promise).catch(() => null),
      new Promise((resolve) => setTimeout(() => resolve(null), ms || 6000)),
    ]);
  }
  function loadFirebase() {
    if (fbPromise) return fbPromise;
    const cfg = firebaseConfig();
    if (!cfg) {
      fbPromise = Promise.resolve(null);
      return fbPromise;
    }
    const base = "https://www.gstatic.com/firebasejs/11.10.0/";
    const boot = Promise.all([
      import(base + "firebase-app.js"),
      import(base + "firebase-firestore.js"),
      import(base + "firebase-storage.js"),
    ])
      .then((mods) => {
        const app = mods[0].initializeApp(cfg);
        return {
          fs: mods[1],
          st: mods[2],
          db: mods[1].getFirestore(app),
          storage: mods[2].getStorage(app),
        };
      })
      .catch((err) => {
        console.warn("Firebase unavailable, using local storage:", err);
        return null;
      });
    /* Give the SDK a short window. If the network blocks it, every call falls
       back to localStorage immediately and the page never hangs. */
    fbPromise = settle(boot, 6000);
    return fbPromise;
  }
  let onlineFlag = false;
  function isOnline() {
    return onlineFlag;
  }

  /* Doc ids are normalised so every collection uses predictable key names. */
  function docId(raw) {
    return (
      String(raw == null ? "" : raw)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 120) || "item"
    );
  }
  const emailDoc = (e) =>
    docId(
      String(e || "")
        .trim()
        .toLowerCase(),
    );

  /* Firestore helpers that never throw: return data or the fallback. */
  async function fsGet(fb, path, fallback) {
    if (!fb) return fallback;
    try {
      const ref =
        path.length === 1
          ? fb.fs.doc(fb.db, path[0])
          : fb.fs.doc(fb.db, path[0] + "/" + path.slice(1).join("/"));
      const snap = await fb.fs.getDoc(ref);
      if (snap.exists()) {
        onlineFlag = true;
        return snap.data();
      }
    } catch (err) {
      console.warn("Firestore read failed:", err);
    }
    return fallback;
  }
  async function fsSet(fb, path, data) {
    if (!fb) return false;
    try {
      const ref =
        path.length === 1
          ? fb.fs.doc(fb.db, path[0])
          : fb.fs.doc(fb.db, path[0] + "/" + path.slice(1).join("/"));
      await fb.fs.setDoc(ref, data);
      onlineFlag = true;
      return true;
    } catch (err) {
      console.warn("Firestore write failed:", err);
      return false;
    }
  }
  async function fsCollection(fb, name, fallback) {
    if (!fb) return fallback;
    try {
      const snap = await fb.fs.getDocs(fb.fs.collection(fb.db, name));
      onlineFlag = true;
      const out = [];
      snap.forEach((d) => out.push(Object.assign({ _id: d.id }, d.data())));
      return out;
    } catch (err) {
      console.warn("Firestore collection failed:", err);
      return fallback;
    }
  }
  async function fsDel(fb, path) {
    if (!fb) return false;
    try {
      const ref =
        path.length === 1
          ? fb.fs.doc(fb.db, path[0])
          : fb.fs.doc(fb.db, path[0] + "/" + path.slice(1).join("/"));
      await fb.fs.deleteDoc(ref);
      onlineFlag = true;
      return true;
    } catch (err) {
      console.warn("Firestore delete failed:", err);
      return false;
    }
  }

  /* ---------- Site content (one Firestore document: site/live) ---------- */
  async function getSite() {
    const fb = await loadFirebase();
    const remote = await fsGet(fb, ["site", "live"], null);
    if (remote && remote.data) return remote.data;
    const cached = local.read(LSK().siteData, null);
    if (cached) return cached;
    /* last resort: the bundled seed so the page paints even on first run */
    try {
      const r = await fetch("data.json", { cache: "no-store" });
      if (r.ok) return await r.json();
    } catch {}
    return null;
  }
  async function saveSite(site) {
    local.write(LSK().siteData, site);
    const fb = await loadFirebase();
    const ok = await fsSet(fb, ["site", "live"], {
      data: site,
      updatedAt: Date.now(),
    });
    if (ok) local.write(LSK().siteData, site);
    return { ok: true, remote: ok };
  }

  /* ---------- Analytics (one Firestore doc per visit event) ---------- */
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
    /* best-effort remote log; never blocks or throws */
    const fb = await loadFirebase();
    if (fb) {
      try {
        const ref = fb.fs.doc(fb.fs.collection(fb.db, "visits"));
        await fb.fs.setDoc(ref, rec);
        onlineFlag = true;
      } catch (err) {
        console.warn("Visit log failed:", err);
      }
    }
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
    const fb = await loadFirebase();
    const remoteVisits = fb ? await fsCollection(fb, "visits", null) : null;
    const allSubs = await getSubscribers();
    if (remoteVisits && remoteVisits.length) {
      const visits = remoteVisits
        .filter((v) => v && typeof v.ts === "number")
        .sort((a, b) => a.ts - b.ts);
      if (visits.length) return computeStats(visits, allSubs);
    }
    const localVisits = local.read(LSK().visits, []);
    return computeStats(Array.isArray(localVisits) ? localVisits : [], allSubs);
  }

  /* ---------- Subscribers / visitors who created an account ---------- */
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
    const fb = await loadFirebase();
    const remote = fb ? await fsCollection(fb, "subscribers", null) : null;
    if (remote && remote.length) {
      remote.forEach((s) => {
        delete s.passwordHash;
        delete s.salt;
      });
      return remote;
    }
    return local.read(LSK().subscribers, []) || [];
  }

  async function findSubscriber(email) {
    const clean = String(email || "")
      .trim()
      .toLowerCase();
    if (!clean) return null;
    const fb = await loadFirebase();
    const remote = await fsGet(fb, ["subscribers", emailDoc(clean)], null);
    if (remote && remote.email) return remote;
    const list = local.read(LSK().subscribers, []) || [];
    return list.find((s) => s.email === clean) || null;
  }

  /* Create or refresh an account. Keeps the password as a salted hash only. */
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
    const fb = await loadFirebase();
    await fsSet(fb, ["subscribers", emailDoc(clean)], rec);
    return rec;
  }

  /* Check email + password against the salted hash. Returns the record or null. */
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
    const rec = await findSubscriber(clean);
    if (rec) {
      rec.active = false;
      rec.lastLogout = Date.now();
      local.write(
        LSK().subscribers,
        (local.read(LSK().subscribers, []) || []).map((s) =>
          s.email === clean ? Object.assign({}, s, rec) : s,
        ),
      );
      const fb = await loadFirebase();
      await fsSet(fb, ["subscribers", emailDoc(clean)], rec);
    }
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
    const fb = await loadFirebase();
    await fsDel(fb, ["subscribers", emailDoc(clean)]);
    return { ok: true };
  }

  /* ---------- Notifications / activity log ---------- */
  async function getNotifications() {
    const fb = await loadFirebase();
    const remote = fb ? await fsCollection(fb, "notifications", null) : null;
    if (remote && remote.length) return remote.sort((a, b) => b.ts - a.ts);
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
    const fb = await loadFirebase();
    await fsSet(fb, ["notifications", docId(rec.id)], rec);
    return { ok: true };
  }
  async function deleteNotification(id) {
    const key = docId(id);
    local.write(
      LSK().notifications,
      (local.read(LSK().notifications, []) || []).filter((n) => n.id !== id),
    );
    const fb = await loadFirebase();
    await fsDel(fb, ["notifications", key]);
    return { ok: true };
  }

  /* ---------- Contact messages (Contact page -> Admin Notifications) ---------- */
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
    const fb = await loadFirebase();
    await fsSet(fb, ["contact", docId(rec.id)], rec);
    return rec;
  }
  async function getContactMessages() {
    const fb = await loadFirebase();
    const remote = fb ? await fsCollection(fb, "contact", null) : null;
    if (remote && remote.length) return remote.sort((a, b) => b.ts - a.ts);
    const list = local.read(LSK().contact, []) || [];
    return list.slice().reverse();
  }
  async function deleteContactMessage(id) {
    local.write(
      LSK().contact,
      (local.read(LSK().contact, []) || []).filter((m) => m.id !== id),
    );
    const fb = await loadFirebase();
    await fsDel(fb, ["contact", docId(id)]);
    return { ok: true };
  }

  /* ---------- Social links (footer icon hrefs, set in the Admin Panel) ---------- */
  /* Clean a pasted social URL: require https://, drop tracking query params
     and any trailing slash noise. Returns "" for empty input. */
  const TRACKING_PARAMS = /^(utm_|fbclid$|gclid$|igshid$|mc_cid$|mc_eid$|ref$|ref_src$|ref_url$|_ga$|_gl$|yclid$|msclkid$|_t$|_r$|_d$|is_from_webapp$|sender_device$|xtref$)/i;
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
    const fb = await loadFirebase();
    const remote = await fsGet(fb, ["site", "social"], null);
    if (remote && remote.links) return remote.links;
    return local.read(LSK().social, {}) || {};
  }
  async function saveSocialLinks(links) {
    const next = {};
    Object.keys(links || {}).forEach((k) => {
      const cleaned = cleanSocialUrl(links[k]);
      if (cleaned) next[k] = cleaned;
    });
    local.write(LSK().social, next);
    const fb = await loadFirebase();
    const saved = await fsSet(fb, ["site", "social"], {
      links: next,
      updatedAt: Date.now(),
    });
    return { ok: true, links: next, remote: saved };
  }

  /* ---------- Sender / client emails (addresses only; no secrets) ---------- */
  async function getEmails() {
    const fb = await loadFirebase();
    const remote = await fsGet(fb, ["site", "emails"], null);
    if (remote && (remote.sender || remote.clients)) {
      return { sender: remote.sender || "", clients: remote.clients || [] };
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
    const fb = await loadFirebase();
    await fsSet(fb, ["site", "emails"], next);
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
    const fb = await loadFirebase();
    await fsSet(fb, ["site", "emails"], next);
    return { ok: true, sender: next.sender, clients: next.clients };
  }

  /* ---------- Uploads: Firebase Storage with a data-URL local fallback ----
     Images are already resized to WebP by admin.js before they get here. */
  async function uploadFile(file, dataUrl) {
    const fb = await loadFirebase();
    if (fb && file) {
      try {
        const folder = (
          (window.GT_CONFIG && window.GT_CONFIG.storageFolder) ||
          "uploads"
        ).replace(/^\/+|\/+$/g, "");
        const cleanName = String(file.name || "upload").replace(
          /[^\w.\-]+/g,
          "_",
        );
        const key = folder + "/" + Date.now() + "-" + cleanName;
        const ref = fb.st.ref(fb.storage, key);
        await fb.st.uploadBytes(ref, file, {
          contentType: file.type || "application/octet-stream",
        });
        const url = await fb.st.getDownloadURL(ref);
        onlineFlag = true;
        return url;
      } catch (err) {
        console.warn(
          "Firebase Storage upload failed; using local data URL:",
          err,
        );
      }
    }
    return dataUrl || "";
  }
  /* Delete a previously uploaded Storage object (best effort; needs https URL). */
  async function deleteUpload(url) {
    if (!url || !/^https?:\/\//i.test(url)) return false;
    const fb = await loadFirebase();
    if (!fb) return false;
    try {
      const ref = fb.st.ref(fb.storage, url);
      await fb.st.deleteObject(ref);
      onlineFlag = true;
      return true;
    } catch (err) {
      console.warn("Storage delete failed:", err);
      return false;
    }
  }

  /* ---------- Country lookup (timezone + locale; no external IP API) ---- */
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
