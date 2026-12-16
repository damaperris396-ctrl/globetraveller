/* ==========================================================================
   Globe Traveller - client API layer (api.js)
   --------------------------------------------------------------------------
   Single place that talks to the backend function /.netlify/functions/api.
   Every call falls back cleanly to localStorage when the API is unreachable
   (for example, opening the files directly offline), so the site and Admin
   Panel always work. No mail provider secrets ever live in this file.
   ========================================================================== */
(function () {
  "use strict";

  const API_BASE =
    (window.GT_CONFIG && window.GT_CONFIG.api) || "/.netlify/functions/api";
  const LSK = () =>
    (window.GT_CONFIG && window.GT_CONFIG.localKeys) || {
      siteData: "gt_site_data_v1",
      visits: "gt_site_visits_v1",
      subscribers: "gt_subscribers_v1",
      notifications: "gt_notifications_v1",
      social: "gt_social_links_v1",
      emails: "gt_emails_v1",
      contact: "gt_contact_msgs_v1",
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

  let apiAvailable = null;

  async function apiFetch(route, opts) {
    const options = opts || {};
    const q = new URLSearchParams({ r: route });
    if (options.query)
      Object.keys(options.query).forEach((k) => q.set(k, options.query[k]));
    const url = API_BASE + "?" + q.toString();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), options.timeout || 6000);
    try {
      const res = await fetch(url, {
        method: options.method || "GET",
        headers: options.body
          ? { "Content-Type": "application/json" }
          : undefined,
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: ctrl.signal,
        keepalive: options.keepalive === true,
      });
      const data = await res.json();
      apiAvailable = true;
      if (!res.ok || data.ok === false) {
        const err = new Error(
          data.error || "Request failed (" + res.status + ")",
        );
        err.status = res.status;
        throw err;
      }
      return data;
    } catch (err) {
      if (err && err.status) throw err;
      apiAvailable = false;
      if (options.fallback) return options.fallback();
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /* ---------- Site content ---------- */
  async function getSite() {
    const d = await apiFetch("site", { fallback: () => null });
    if (d && d.site) return d.site;
    return local.read(LSK().siteData, null);
  }
  async function saveSite(site) {
    local.write(LSK().siteData, site);
    return apiFetch("site", {
      method: "PUT",
      body: { site },
      fallback: () => ({ ok: true }),
    });
  }

  /* ---------- Analytics ---------- */
  async function trackEvent(evt) {
    let tz = "";
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch {}
    const rec = Object.assign(
      {
        type: "pageview",
        page: location.pathname.split("/").pop() || "index.html",
        ts: Date.now(),
        tz,
        locale: navigator.language || "",
      },
      evt || {},
    );
    const arr = local.read(LSK().visits, []);
    arr.push(rec);
    local.write(LSK().visits, arr.slice(-500));
    return apiFetch("event", {
      method: "POST",
      body: rec,
      keepalive: true,
      fallback: () => ({ ok: true }),
    });
  }

  async function getStats() {
    const d = await apiFetch("stats", { fallback: () => null });
    if (d && d.stats) return d.stats;
    /* offline fallback computed from the local visit log */
    const visits = local.read(LSK().visits, []);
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
      subscribers: getSubscribersLocal().filter((s) => s.active !== false).length,
      topCountries: Object.entries(countryCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([country, count]) => ({ country, count })),
      hourly,
      daily,
      recentClicks: bookClicks.slice(-6).reverse(),
    };
  }

  /* ---------- Subscribers ---------- */
  function getSubscribersLocal() {
    const list = local.read(LSK().subscribers, []);
    return Array.isArray(list) ? list : [];
  }
  async function getSubscribers() {
    const d = await apiFetch("subscribers", { fallback: () => null });
    if (d && Array.isArray(d.subscribers)) return d.subscribers;
    return getSubscribersLocal();
  }
  async function signupSubscriber(email, name, password) {
    const d = await apiFetch("subscribers", {
      method: "POST",
      body: { email, name, password },
      fallback: () => null,
    });
    /* keep a local mirror for offline fallback */
    const list = getSubscribersLocal();
    const clean = String(email || "")
      .trim()
      .toLowerCase();
    const existing = list.find((s) => s.email === clean);
    const rec = {
      email: clean,
      name: name || (existing ? existing.name : ""),
      ts: existing ? existing.ts : Date.now(),
      lastLogin: Date.now(),
      logins: existing ? (existing.logins || 1) + 1 : 1,
      active: true,
    };
    local.write(
      LSK().subscribers,
      existing
        ? list.map((s) => (s.email === clean ? Object.assign({}, s, rec) : s))
        : list.concat([rec]),
    );
    return d && d.subscriber ? d.subscriber : rec;
  }
  async function logoutSubscriber(email) {
    const clean = String(email || "")
      .trim()
      .toLowerCase();
    const list = getSubscribersLocal();
    local.write(
      LSK().subscribers,
      list.map((s) =>
        s.email === clean
          ? Object.assign({}, s, { active: false, lastLogout: Date.now() })
          : s,
      ),
    );
    return apiFetch("subscribers", {
      method: "POST",
      query: { action: "logout" },
      body: { email: clean },
      fallback: () => ({ ok: true }),
    });
  }
  async function deleteSubscriber(email) {
    const clean = String(email || "")
      .trim()
      .toLowerCase();
    const list = getSubscribersLocal();
    local.write(
      LSK().subscribers,
      list.filter((s) => s.email !== clean),
    );
    return apiFetch("subscribers", {
      method: "DELETE",
      query: { email: clean },
      fallback: () => ({ ok: true }),
    });
  }
  async function findSubscriber(email) {
    const clean = String(email || "")
      .trim()
      .toLowerCase();
    const list = await getSubscribers();
    return list.find((s) => s.email === clean) || null;
  }
  async function verifySubscriber(email, password) {
    try {
      const subs = await getSubscribers();
      const rec = subs.find(
        (s) =>
          s.email ===
          String(email || "")
            .trim()
            .toLowerCase(),
      );
      if (!rec || !rec.passwordHash) return null;
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(
          String(rec.salt || "") + "::" + String(password || ""),
        ),
      );
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      return hex === rec.passwordHash ? rec : null;
    } catch {
      return null;
    }
  }

  /* ---------- Notifications / email log ---------- */
  async function getNotifications() {
    const d = await apiFetch("notifications", { fallback: () => null });
    if (d && Array.isArray(d.notifications)) return d.notifications;
    const list = local.read(LSK().notifications, []);
    return Array.isArray(list) ? list.slice().reverse() : [];
  }
  async function logNotification(entry) {
    const rec = Object.assign(
      {
        id: "n" + Date.now() + Math.random().toString(36).slice(2, 6),
        ts: new Date().toISOString(),
      },
      entry || {},
    );
    const list = local.read(LSK().notifications, []);
    list.push(rec);
    local.write(LSK().notifications, list.slice(-200));
    return apiFetch("notifications", {
      method: "POST",
      body: rec,
      fallback: () => ({ ok: true }),
    });
  }
  async function deleteNotification(id) {
    const list = local.read(LSK().notifications, []);
    local.write(
      LSK().notifications,
      list.filter((n) => n.id !== id),
    );
    return apiFetch("notifications", {
      method: "DELETE",
      query: { id },
      fallback: () => ({ ok: true }),
    });
  }

  /* ---------- Contact messages (Contact page -> Admin Email section) ---------- */
  function contactLocal() {
    const list = local.read(LSK().contact, []);
    return Array.isArray(list) ? list : [];
  }
  async function submitContact(entry) {
    const rec = {
      id: "c" + Date.now() + Math.random().toString(36).slice(2, 6),
      ts: new Date().toISOString(),
      name: String((entry && entry.name) || "").trim(),
      email: String((entry && entry.email) || "").trim(),
      subject: String((entry && entry.subject) || "").trim(),
      message: String((entry && entry.message) || "").trim(),
    };
    const list = contactLocal();
    list.push(rec);
    local.write(LSK().contact, list.slice(-500));
    try {
      await apiFetch("contact", {
        method: "POST",
        body: rec,
        fallback: () => ({ ok: true }),
      });
    } catch {}
    return rec;
  }
  async function getContactMessages() {
    const d = await apiFetch("contact", { fallback: () => null });
    if (d && Array.isArray(d.messages)) return d.messages;
    return contactLocal().slice().reverse();
  }
  async function deleteContactMessage(id) {
    const key = String(id || "");
    local.write(
      LSK().contact,
      contactLocal().filter((m) => m.id !== key),
    );
    try {
      await apiFetch("contact", {
        method: "DELETE",
        query: { id: key },
        fallback: () => ({ ok: true }),
      });
    } catch {}
  }

  /* ---------- Social links ---------- */
  async function getSocialLinks() {
    const d = await apiFetch("social", { fallback: () => null });
    if (d && d.social) return d.social;
    return local.read(LSK().social, {});
  }
  async function saveSocialLinks(links) {
    local.write(LSK().social, links || {});
    return apiFetch("social", {
      method: "PUT",
      body: links || {},
      fallback: () => ({ ok: true }),
    });
  }

  /* ---------- Sender and client emails (no secrets) ---------- */
  async function getEmails() {
    const d = await apiFetch("emails", { fallback: () => null });
    if (d && Array.isArray(d.clients))
      return { sender: d.sender || "", clients: d.clients };
    return local.read(LSK().emails, { sender: "", clients: [] });
  }
  async function saveEmails(patch) {
    const cur = await getEmails();
    const next = {
      sender: typeof patch.sender === "string" ? patch.sender : cur.sender,
      clients: cur.clients.slice(),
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
    return apiFetch("emails", {
      method: "PUT",
      body: patch,
      fallback: () => ({
        ok: true,
        sender: next.sender,
        clients: next.clients,
      }),
    });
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
    return apiFetch("emails", {
      method: "DELETE",
      query: { email },
      fallback: () => ({
        ok: true,
        sender: next.sender,
        clients: next.clients,
      }),
    });
  }

  /* ---------- Uploads (WebP images and video files) ---------- */
  async function uploadFile(file, dataUrl) {
    const d = await apiFetch("upload", {
      method: "POST",
      body: { name: file.name, type: file.type, dataUrl },
      timeout: 15000,
      fallback: () => null,
    });
    if (d && d.url) return d.url;
    /* offline fallback: keep the data URL so the page still shows the media */
    return dataUrl;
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
    getEmails,
    saveEmails,
    deleteEmail,
    uploadFile,
    isOnline: () => apiAvailable === true,
  };
})();
