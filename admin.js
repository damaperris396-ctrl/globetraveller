/* ==========================================================================
   Globe Traveller - Admin Panel (admin.js)
   --------------------------------------------------------------------------
   One clean module: view switching in place, live dashboard analytics from
   the backend API, WebP / video uploads, Delete on every record, mailto Send
   for client emails. Zero page reloads, zero self redirects, zero timers
   that reset the active view.
   ========================================================================== */
(function () {
  "use strict";

  if (window.gtAdminBooted) return;
  window.gtAdminBooted = true;

  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s == null ? "" : s).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );

  let SITE = blankSite();
  let editingDestId = null,
    editingDealId = null,
    editingRevId = null;
  let pendingUploads = {};

  function blankSite() {
    return {
      hero: {},
      deals: [],
      destinations: [],
      testimonials: { reviews: [] },
      offerSection: {},
      footer: {},
      settings: {},
    };
  }
  function ensureShape() {
    SITE = SITE || blankSite();
    SITE.settings = SITE.settings || {};
    const d = (window.GT_CONFIG || {}).affiliateDefaults || {};
    SITE.settings.affiliateHoliday =
      SITE.settings.affiliateHoliday || d.holiday || "";
    SITE.settings.affiliateFlight =
      SITE.settings.affiliateFlight || d.flight || "";
    SITE.settings.affiliateHotels =
      SITE.settings.affiliateHotels || d.hotels || "";
    SITE.destinations = Array.isArray(SITE.destinations)
      ? SITE.destinations
      : [];
    SITE.deals = Array.isArray(SITE.deals) ? SITE.deals : [];
    SITE.testimonials = SITE.testimonials || {};
    SITE.testimonials.reviews = Array.isArray(SITE.testimonials.reviews)
      ? SITE.testimonials.reviews
      : [];
    SITE.offerSection = SITE.offerSection || {};
    SITE.footer = SITE.footer || {};
    SITE.hero = SITE.hero || {};
  }

  function note(msg) {
    const el = $("save-note");
    if (el) el.textContent = msg || "";
  }

  /* ---------- Drawer (mobile only) ---------- */
  function setDrawer(open) {
    const app = $("admin-app");
    const toggle = $("sidebar-toggle");
    if (!app) return;
    app.classList.toggle("drawer-open", open);
    document.body.classList.toggle("drawer-lock", open);
    if (toggle) toggle.setAttribute("aria-expanded", open ? "true" : "false");
  }
  function closeDrawer() {
    setDrawer(false);
  }
  function bindDrawer() {
    const app = $("admin-app");
    const toggle = $("sidebar-toggle");
    const close = $("sidebar-close");
    const backdrop = $("admin-backdrop");
    if (!app || !toggle) return;
    toggle.addEventListener(
      "click",
      (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        setDrawer(!app.classList.contains("drawer-open"));
      },
      true,
    );
    if (close) close.addEventListener("click", () => setDrawer(false));
    if (backdrop) backdrop.addEventListener("click", () => setDrawer(false));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") setDrawer(false);
    });
  }

  /* ---------- View switching: strictly in place ---------- */
  const TITLES = {
    dashboard: "Dashboard",
    destinations: "Destinations",
    deals: "Deals",
    search: "Hero Search Links",
    media: "Offers and Media",
    reviews: "Reviews",
    subscribers: "Subscribers",
    notifications: "Notification Log",
    social: "Social Media Links",
    settings: "Site and Storage",
  };

  function showView(view) {
    const section = TITLES[view] ? view : "dashboard";
    document.querySelectorAll(".side-nav button").forEach((x) => {
      x.classList.toggle("active", x.getAttribute("data-view") === section);
    });
    closeDrawer();
    const title = $("view-title");
    if (title) title.textContent = TITLES[section];
    document.querySelectorAll(".view").forEach((s) => {
      const on = s.id === "view-" + section;
      s.hidden = !on;
      s.classList.toggle("active", on);
    });
    const main = document.querySelector(".main");
    if (main) main.scrollTop = 0;
    window.scrollTo(0, 0);
    if (section === "dashboard") loadDashboardAnalytics();
    if (section === "subscribers") paintSubscribers();
    if (section === "notifications") {
      paintEmails();
      paintContactMessages();
      paintNotifications();
    }
    if (section === "social") paintSocial();
  }

  function bindNav() {
    /* Event delegation: one listener switches views for every sidebar button */
    const nav = document.querySelector(".side-nav");
    if (nav)
      nav.addEventListener("click", (e) => {
        const b = e.target.closest("button[data-view]");
        if (!b) return;
        e.preventDefault();
        showView(b.getAttribute("data-view"));
      });
    const ranges = document.querySelector(".range-btns");
    if (ranges)
      ranges.addEventListener("click", (e) => {
        const b = e.target.closest("button[data-range]");
        if (!b) return;
        ranges
          .querySelectorAll("button")
          .forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        range = b.getAttribute("data-range") || "today";
        drawTrafficChart();
      });
  }

  let range = "today";
  let lastStats = null;

  /* ---------- Dashboard analytics (real counts from the backend API) ---------- */
  async function loadDashboardAnalytics() {
    try {
      const stats = await withTimeout(window.GT_API.getStats(), 4000, null);
      if (!stats) {
        note("Could not reach the API. Showing cached numbers.");
        return;
      }
      lastStats = stats;
      $("stat-views").textContent = String(stats.pageViews || 0);
      $("stat-clicks").textContent = String(stats.bookClicks || 0);
      $("stat-live").textContent = String(stats.liveVisitors || 0);
      $("stat-countries").textContent = String(stats.countriesReached || 0);
      $("stat-subs").textContent = String(stats.subscribers || 0);
      drawTrafficChart();
      paintCountries(stats);
      paintClicks(stats);
    } catch {
      note("Could not reach the API. Showing cached numbers.");
    }
    paintSiteCounts();
  }

  function paintSiteCounts() {
    $("stat-trips").textContent = String((SITE.destinations || []).length);
    $("stat-deals").textContent = String((SITE.deals || []).length);
    $("stat-dests").textContent = String((SITE.destinations || []).length);
  }

  /* Lightweight inline SVG smooth wave chart: no external library */
  function drawTrafficChart() {
    const svg = $("traffic-svg");
    if (!svg) return;
    const series = lastStats
      ? range === "today"
        ? lastStats.hourly || []
        : (lastStats.daily || []).map((d) => d.count)
      : [];
    const labels =
      range === "today"
        ? Array.from({ length: 24 }, (_, h) => h + ":00")
        : (lastStats && lastStats.daily ? lastStats.daily : []).map(
            (d) => d.label,
          );
    const data = series.length ? series : [0];
    const W = 600,
      H = 220,
      padX = 26,
      padT = 18,
      padB = 28;
    const max = Math.max(1, ...data);
    const stepX = (W - padX * 2) / Math.max(1, data.length - 1);
    const pts = data.map((v, i) => ({
      x: padX + i * stepX,
      y: H - padB - (v / max) * (H - padT - padB),
      v,
    }));
    let d = "M" + pts[0].x.toFixed(1) + "," + pts[0].y.toFixed(1);
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i],
        p1 = pts[i],
        p2 = pts[i + 1],
        p3 = pts[i + 2] || p2;
      d +=
        " C" +
        (p1.x + (p2.x - p0.x) / 6).toFixed(1) +
        "," +
        (p1.y + (p2.y - p0.y) / 6).toFixed(1) +
        " " +
        (p2.x - (p3.x - p1.x) / 6).toFixed(1) +
        "," +
        (p2.y - (p3.y - p1.y) / 6).toFixed(1) +
        " " +
        p2.x.toFixed(1) +
        "," +
        p2.y.toFixed(1);
    }
    const area =
      d +
      " L" +
      pts[pts.length - 1].x.toFixed(1) +
      "," +
      (H - padB) +
      " L" +
      pts[0].x.toFixed(1) +
      "," +
      (H - padB) +
      " Z";
    const dots = pts
      .map(
        (p) =>
          "<circle cx='" +
          p.x.toFixed(1) +
          "' cy='" +
          p.y.toFixed(1) +
          "' r='" +
          (p.v ? 3 : 1.6) +
          "' fill='#2563eb'/>",
      )
      .join("");
    const step = Math.max(1, Math.ceil(labels.length / 6));
    const ticks = labels
      .map((l, i) =>
        i % step === 0 && pts[i]
          ? "<text x='" +
            pts[i].x.toFixed(1) +
            "' y='" +
            (H - 8) +
            "' text-anchor='middle' font-size='10' fill='#6b7280'>" +
            esc(l) +
            "</text>"
          : "",
      )
      .join("");
    svg.innerHTML =
      "<defs><linearGradient id='gtWaveFill' x1='0' y1='0' x2='0' y2='1'>" +
      "<stop offset='0%' stop-color='#2563eb' stop-opacity='0.32'/>" +
      "<stop offset='100%' stop-color='#2563eb' stop-opacity='0'/></linearGradient></defs>" +
      "<line x1='" + padX + "' y1='" + (H - padB) + "' x2='" + (W - padX) + "' y2='" + (H - padB) + "' stroke='#e5e7eb'/>" +
      "<path d='" + area + "' fill='url(#gtWaveFill)'/>" +
      "<path d='" + d + "' fill='none' stroke='#2563eb' stroke-width='2.5' stroke-linecap='round'/>" +
      dots +
      ticks;
  }

  function paintCountries(stats) {
    const board = $("countries-board");
    if (!board) return;
    const top = stats.topCountries || [];
    if (!top.length) {
      board.innerHTML =
        "<p class='muted'>No country data yet — it appears after real visitors arrive.</p>";
      return;
    }
    const total = top.reduce((a, c) => a + c.count, 0) || 1;
    board.innerHTML = top
      .map((c, i) => {
        const pct = Math.round((c.count / total) * 100);
        return (
          "<div class='country-row'><div class='country-top'><span>#" +
          (i + 1) +
          " <strong>" +
          esc(c.country) +
          "</strong></span><span>" +
          c.count +
          " visitors · " +
          pct +
          "%</span></div><div class='bar'><i style='width:" +
          pct +
          "%'></i></div></div>"
        );
      })
      .join("");
  }

  function paintClicks(stats) {
    const cl = $("click-list");
    if (!cl) return;
    const recent = stats.recentClicks || [];
    cl.innerHTML = recent.length
      ? recent
          .map(
            (c) =>
              "<li><strong>" +
              esc(c.target || "book") +
              "</strong> — " +
              esc(c.country || "Unknown") +
              " · " +
              new Date(c.ts).toLocaleString() +
              "</li>",
          )
          .join("")
      : "<li class='muted'>No clicks logged yet.</li>";
  }

  /* ---------- Load / Save ---------- */
  async function loadAll() {
    note("Loading…");
    try {
      let site = null;
      try {
        site = await withTimeout(window.GT_API.getSite(), 4000, null);
      } catch {}
      if (site) SITE = site;
      ensureShape();
      paintAll();
      const provider = $("provider-pill");
      if (provider) provider.textContent = window.GT.provider;
      const status = $("storage-status");
      if (status)
        status.textContent = window.GT_API.isOnline()
          ? "Active storage: backend API (shared for every visitor)."
          : "Backend API unreachable — saving to this browser only.";
      note("Loaded. Edit anything, then press Save.");
    } catch (err) {
      ensureShape();
      paintAll();
      note("Loaded from local data.");
    }
    paintSiteCounts();
  }

  async function publish() {
    try {
      readSearchForm();
      readOfferMedia();
      ensureShape();
      const res = await withTimeout(window.GT_API.saveSite(SITE), 4000, null);
      note(res ? "Saved." : "Saved locally (API unreachable).");
      paintSiteCounts();
    } catch (err) {
      note("Save failed: " + (err && err.message ? err.message : err));
    }
  }

  async function autoSave(msg) {
    ensureShape();
    try {
      await withTimeout(window.GT_API.saveSite(SITE), 4000, null);
      note(msg + " Press Save to be sure.");
    } catch {
      note(msg + " Saved locally.");
    }
    paintSiteCounts();
  }

  function withTimeout(promise, ms, fallback) {
    return Promise.race([
      Promise.resolve(promise).catch(() => fallback),
      new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
    ]);
  }

  /* ---------- Top Refresh: re-fetch everything in place ---------- */
  async function refreshInPlace() {
    const btn = $("refresh-btn");
    if (btn) btn.disabled = true;
    try {
      /* Clear stale dashboard caches: the one-shot analytics timer is gone,
         and the in-memory stats are rebuilt from the API on the next call. */
      lastStats = null;
      try {
        const site = await withTimeout(window.GT_API.getSite(), 4000, null);
        if (site) SITE = site;
      } catch {}
      ensureShape();
      paintAll();
      paintSiteCounts();
      await loadDashboardAnalytics();
      await paintSubscribers();
      await paintNotifications();
      await paintEmails();
      await paintContactMessages();
      await paintSocial();
      note("Refreshed.");
    } catch (err) {
      note("Refresh failed: " + (err && err.message ? err.message : err));
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ---------- Paint all sections ---------- */
  function paintAll() {
    paintDests();
    paintDeals();
    paintReviews();
    paintSettings();
    resetDestForm();
    resetDealForm();
    resetRevForm();
    paintSubscribers();
    paintNotifications();
    paintEmails();
    paintContactMessages();
    paintSocial();
    paintSiteCounts();
  }

  async function paintSocial() {
    let links = {};
    try {
      links =
        (await withTimeout(window.GT_API.getSocialLinks(), 3000, {})) || {};
    } catch {}
    ["instagram", "facebook", "tiktok", "whatsapp"].forEach((k) => {
      const el = $("social-" + k);
      if (el) el.value = links[k] || "";
    });
  }

  function paintDests() {
    const tb = document.querySelector("#dest-table tbody");
    if (!tb) return;
    tb.innerHTML = "";
    (SITE.destinations || []).forEach((d) => {
      const tr = document.createElement("tr");
      tr.innerHTML =
        "<td><strong>" +
        esc(d.title) +
        "</strong></td><td>" +
        esc(d.category) +
        "</td><td>" +
        esc(d.location) +
        "</td><td>" +
        esc(d.price) +
        "</td><td>" +
        esc(d.rating) +
        "</td><td><a class='link-cell' href='" +
        esc(d.bookLink || d.affiliateLink || "#") +
        "' target='_blank' rel='noopener'>" +
        esc(d.bookLink || d.affiliateLink || "—") +
        "</a></td>" +
        "<td><div class='row-actions'><button type='button' data-e='" +
        esc(d.id) +
        "'>Edit</button><button type='button' class='del' data-d='" +
        esc(d.id) +
        "'>Delete</button></div></td>";
      tb.appendChild(tr);
    });
    paintSiteCounts();
    tb.querySelectorAll("[data-e]").forEach((b) =>
      b.addEventListener("click", () => editDest(b.getAttribute("data-e"))),
    );
    tb.querySelectorAll("[data-d]").forEach((b) =>
      b.addEventListener("click", () => {
        if (!confirm("Delete this destination?")) return;
        SITE.destinations = SITE.destinations.filter(
          (x) => String(x.id) !== String(b.getAttribute("data-d")),
        );
        paintDests();
        autoSave("Destination deleted.");
      }),
    );
  }

  function editDest(id) {
    const d = SITE.destinations.find((x) => String(x.id) === String(id));
    if (!d) return;
    editingDestId = d.id;
    $("dest-form-title").textContent = "Edit destination";
    $("dest-id").value = d.id;
    $("dest-title").value = d.title || "";
    $("dest-location").value = d.location || "";
    $("dest-category").value = d.category || "mountains";
    $("dest-price").value = d.price || "";
    $("dest-dates").value = d.dateRange || "";
    $("dest-rating").value = d.rating || "";
    $("dest-note").value = d.note || "";
    $("dest-desc").value = d.description || "";
    $("dest-book").value = d.bookLink || d.affiliateLink || "";
    pendingUploads.dest = (d.images || []).map((url) => ({ url }));
    renderUploadPreview("dest");
  }

  function paintDeals() {
    const tb = document.querySelector("#deal-table tbody");
    if (!tb) return;
    tb.innerHTML = "";
    (SITE.deals || []).forEach((d) => {
      const tr = document.createElement("tr");
      tr.innerHTML =
        "<td><strong>" +
        esc(d.tagline) +
        "</strong></td><td>" +
        esc(d.discount) +
        "</td><td>" +
        esc(d.validity) +
        "</td><td><a class='link-cell' href='" +
        esc(d.link || "#") +
        "' target='_blank' rel='noopener'>" +
        esc(d.link || "—") +
        "</a></td>" +
        "<td><div class='row-actions'><button type='button' data-e='" +
        esc(d.id) +
        "'>Edit</button><button type='button' class='del' data-d='" +
        esc(d.id) +
        "'>Delete</button></div></td>";
      tb.appendChild(tr);
    });
    paintSiteCounts();
    tb.querySelectorAll("[data-e]").forEach((b) =>
      b.addEventListener("click", () => {
        const d = SITE.deals.find(
          (x) => String(x.id) === String(b.getAttribute("data-e")),
        );
        if (!d) return;
        editingDealId = d.id;
        $("deal-form-title").textContent = "Edit deal";
        $("deal-id").value = d.id;
        $("deal-tagline").value = d.tagline || "";
        $("deal-discount").value = d.discount || "";
        $("deal-validity").value = d.validity || "";
        $("deal-desc").value = d.description || "";
        $("deal-link").value = d.link || "";
        pendingUploads.deal = d.bgImage ? [{ url: d.bgImage }] : [];
        renderUploadPreview("deal");
      }),
    );
    tb.querySelectorAll("[data-d]").forEach((b) =>
      b.addEventListener("click", () => {
        if (!confirm("Delete this deal?")) return;
        SITE.deals = SITE.deals.filter(
          (x) => String(x.id) !== String(b.getAttribute("data-d")),
        );
        paintDeals();
        autoSave("Deal deleted.");
      }),
    );
  }

  function paintReviews() {
    const tb = document.querySelector("#rev-table tbody");
    if (!tb) return;
    tb.innerHTML = "";
    (SITE.testimonials.reviews || []).forEach((r, i) => {
      const id = r._id || (r._id = "r" + (i + 1) + "_" + Date.now());
      const tr = document.createElement("tr");
      tr.innerHTML =
        "<td><strong>" +
        esc(r.author && r.author.name) +
        "</strong><br><span class='muted'>" +
        esc(r.heading || "") +
        "</span></td><td>" +
        esc((r.author && (r.author.role || r.author.country)) || "") +
        "</td><td>" +
        esc(r.stars || 5) +
        "★</td><td>" +
        esc((r.comment || "").slice(0, 90)) +
        "…</td>" +
        "<td><div class='row-actions'><button type='button' data-e='" +
        esc(id) +
        "'>Edit</button><button type='button' class='del' data-d='" +
        esc(id) +
        "'>Delete</button></div></td>";
      tb.appendChild(tr);
    });
    tb.querySelectorAll("[data-e]").forEach((b) =>
      b.addEventListener("click", () => {
        const r = SITE.testimonials.reviews.find(
          (x) => x._id === b.getAttribute("data-e"),
        );
        if (!r) return;
        editingRevId = r._id;
        $("rev-form-title").textContent = "Edit review";
        $("rev-id").value = r._id;
        $("rev-heading").value = r.heading || "";
        $("rev-name").value = (r.author || {}).name || "";
        $("rev-role").value = (r.author || {}).role || "";
        $("rev-stars").value = r.stars || 5;
        $("rev-comment").value = r.comment || "";
        pendingUploads.revAvatar =
          r.author && r.author.avatar ? [{ url: r.author.avatar }] : [];
        renderUploadPreview("rev-avatar");
      }),
    );
    tb.querySelectorAll("[data-d]").forEach((b) =>
      b.addEventListener("click", () => {
        if (!confirm("Delete this review?")) return;
        SITE.testimonials.reviews = SITE.testimonials.reviews.filter(
          (x) => x._id !== b.getAttribute("data-d"),
        );
        paintReviews();
        autoSave("Review deleted.");
      }),
    );
  }

  function paintSettings() {
    const set = (id, v) => {
      const el = $(id);
      if (el) el.value = v;
    };
    set("set-holiday", SITE.settings.affiliateHoliday || "");
    set("set-flight", SITE.settings.affiliateFlight || "");
    set("set-hotels", SITE.settings.affiliateHotels || "");
    const o = SITE.offerSection || {};
    set("offer-sub", o.subtitle || "");
    set("offer-disc", o.discount || "");
    set("offer-title", o.title || "");
    set("offer-link", o.link || "");
    const oen = $("offer-enabled");
    if (oen) oen.value = o.enabled === false ? "off" : "on";
    set("brand-name", (SITE.footer || {}).brandName || "Globe Traveller");
    set("brand-tagline", (SITE.footer || {}).tagline || "");
    set(
      "brand-copy",
      (SITE.footer || {}).copyright ||
        "© 2026 Globe Traveller. All rights reserved.",
    );
    pendingUploads.offerVideo = o.videoUrl
      ? [{ url: o.videoUrl, isVideo: true }]
      : [];
    renderUploadPreview("offer");
    pendingUploads.mediaHero =
      SITE.hero && SITE.hero.backgroundImage
        ? [{ url: SITE.hero.backgroundImage }]
        : [];
    renderUploadPreview("media-hero");
    pendingUploads.mediaAbout =
      SITE.aboutUs && SITE.aboutUs.rightImage
        ? [{ url: SITE.aboutUs.rightImage }]
        : [];
    renderUploadPreview("media-about");
    const fv = (SITE.testimonials || {}).featuredVideo || {};
    pendingUploads.mediaTesti = fv.image ? [{ url: fv.image }] : [];
    renderUploadPreview("media-testi");
    paintStorageList();
  }

  /* Storage record list: one row per stored collection with a radio selector
     so the Delete button removes exactly the selected record. */
  const STORAGE_RECORDS = [
    { key: "deals", label: "Deals", count: () => (SITE.deals || []).length, clear: () => (SITE.deals = []) },
    { key: "destinations", label: "Destinations", count: () => (SITE.destinations || []).length, clear: () => (SITE.destinations = []) },
    { key: "reviews", label: "Reviews", count: () => ((SITE.testimonials || {}).reviews || []).length, clear: () => { SITE.testimonials = SITE.testimonials || {}; SITE.testimonials.reviews = []; } },
    { key: "offerSection", label: "Offer media", count: () => Object.keys(SITE.offerSection || {}).length, clear: () => (SITE.offerSection = {}) },
    { key: "hero", label: "Hero media", count: () => Object.keys(SITE.hero || {}).length, clear: () => (SITE.hero = {}) },
    { key: "aboutUs", label: "About media", count: () => Object.keys(SITE.aboutUs || {}).length, clear: () => (SITE.aboutUs = {}) },
  ];

  function paintStorageList() {
    const box = $("storage-list");
    if (!box) return;
    box.innerHTML = STORAGE_RECORDS.map(
      (r) =>
        "<li><label style='display:flex;gap:8px;align-items:center'><input type='radio' name='storage-record' value='" +
        r.key +
        "'> <strong>" +
        esc(r.label) +
        "</strong></label><span class='muted small'>" +
        r.count() +
        " item(s)</span></li>",
    ).join("");
  }

  /* ---------- Uploads: compress images to WebP in the browser ---------- */
  const MAX_UPLOAD_WIDTH = 1600;
  const WEBP_QUALITY = 0.8;

  function compressImageToWebp(file, maxWidth, quality) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error("No file selected."));
      if (!/^image\//i.test(file.type || ""))
        return reject(new Error("Please choose an image file."));
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const scale = Math.min(1, maxWidth / (img.naturalWidth || maxWidth));
          const w = Math.max(
            1,
            Math.round((img.naturalWidth || maxWidth) * scale),
          );
          const h = Math.max(
            1,
            Math.round((img.naturalHeight || maxWidth) * scale),
          );
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          canvas.getContext("2d").drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL("image/webp", quality);
          canvas.toBlob(
            (blob) => {
              URL.revokeObjectURL(url);
              if (!blob)
                return reject(new Error("Could not encode the image as WebP."));
              const baseName = (file.name || "image").replace(/\.[^.]+$/, "");
              const webpFile = new File([blob], baseName + ".webp", {
                type: "image/webp",
              });
              resolve({ file: webpFile, dataUrl, width: w, height: h });
            },
            "image/webp",
            quality,
          );
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Could not read that image."));
      };
      img.src = url;
    });
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result || ""));
      fr.onerror = () => reject(new Error("Could not read the file."));
      fr.readAsDataURL(file);
    });
  }

  function uploadKeyFor(inputId) {
    return (
      {
        "dest-upload": "dest",
        "deal-upload": "deal",
        "offer-video-upload": "offerVideo",
        "media-hero-upload": "mediaHero",
        "media-about-upload": "mediaAbout",
        "media-testi-upload": "mediaTesti",
        "rev-avatar-upload": "revAvatar",
      }[inputId] || inputId
    );
  }
  function renderUploadPreview(key) {
    const box = $(key + "-preview");
    if (!box) return;
    const list = pendingUploads[key] || [];
    box.innerHTML = list.length
      ? list
          .map((u) => {
            if (u.isVideo || u.video) {
              return (
                "<span>Video ready: " +
                esc(u.name || "uploaded video") +
                "</span>"
              );
            }
            return (
              "<img src='" +
              esc(u.url || u.dataUrl || "") +
              "' alt='Uploaded preview' loading='lazy' decoding='async'>"
            );
          })
          .join("")
      : "";
    box.hidden = !list.length;
  }

  async function handleUploadPick(key, files) {
    if (!files || !files.length) return;
    const arr = Array.from(files);
    note("Preparing " + arr.length + " file(s)…");
    pendingUploads[key] = pendingUploads[key] || [];
    for (const f of arr) {
      try {
        if (/^video\//i.test(f.type || "")) {
          const dataUrl = await readFileAsDataUrl(f);
          pendingUploads[key] = [
            { dataUrl, name: f.name, file: f, video: true, isVideo: true },
          ];
        } else {
          const out = await compressImageToWebp(
            f,
            MAX_UPLOAD_WIDTH,
            WEBP_QUALITY,
          );
          pendingUploads[key].push(out);
        }
      } catch (err) {
        note("Upload failed: " + (err && err.message ? err.message : err));
      }
    }
    renderUploadPreview(key);
    note("Ready to upload when you press Save.");
  }

  async function uploadPending(key) {
    const list = pendingUploads[key] || [];
    if (!list.length) return [];
    const urls = [];
    for (const item of list) {
      if (item.url) {
        urls.push(item.url);
        continue;
      }
      try {
        const url = await window.GT_API.uploadFile(
          item.file || item,
          item.dataUrl,
        );
        urls.push(url);
      } catch (err) {
        note("Upload failed: " + (err && err.message ? err.message : err));
      }
    }
    return urls;
  }

  function bindUploadInput(id) {
    const el = $(id);
    if (!el) return;
    const key = uploadKeyFor(id);
    const cleanId = id.replace("-upload", "");
    el.addEventListener("change", (e) => {
      if (cleanId === "offer-video") pendingUploads.offerVideo = [];
      if (cleanId === "media-hero") pendingUploads.mediaHero = [];
      if (cleanId === "media-about") pendingUploads.mediaAbout = [];
      if (cleanId === "media-testi") pendingUploads.mediaTesti = [];
      if (cleanId === "rev-avatar") pendingUploads.revAvatar = [];
      handleUploadPick(key, e.target.files);
    });
  }

  /* ---------- Forms ---------- */
  function bindForms() {
    [
      "dest-upload",
      "deal-upload",
      "offer-video-upload",
      "media-hero-upload",
      "media-about-upload",
      "media-testi-upload",
      "rev-avatar-upload",
    ].forEach(bindUploadInput);

    /* Destination */
    $("dest-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const imgs = await uploadPending("dest");
        const existing = editingDestId
          ? SITE.destinations.find(
              (x) => String(x.id) === String(editingDestId),
            )
          : null;
        const rec = {
          id: editingDestId || "d" + Date.now(),
          title: $("dest-title").value.trim(),
          location: $("dest-location").value.trim(),
          category: $("dest-category").value,
          price: $("dest-price").value.trim(),
          dateRange: $("dest-dates").value.trim(),
          rating: $("dest-rating").value.trim() || "5.0 Rating",
          note: $("dest-note").value.trim(),
          description: $("dest-desc").value.trim(),
          bookLink: $("dest-book").value.trim(),
          images: imgs.length
            ? imgs
            : existing && existing.images && existing.images.length
              ? existing.images
              : [
                  "https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=900&q=80",
                ],
        };
        if (editingDestId) {
          const i = SITE.destinations.findIndex(
            (x) => String(x.id) === String(editingDestId),
          );
          if (i >= 0) SITE.destinations[i] = rec;
        } else SITE.destinations.push(rec);
        resetDestForm();
        paintDests();
        await autoSave("Destination saved.");
      } catch (err) {
        note("Save failed: " + (err && err.message ? err.message : err));
      }
    });

    /* Deal */
    $("deal-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const urls = await uploadPending("deal");
        const existing = editingDealId
          ? SITE.deals.find((x) => String(x.id) === String(editingDealId))
          : null;
        const rec = {
          id: editingDealId || "dl" + Date.now(),
          tagline: $("deal-tagline").value.trim(),
          discount: $("deal-discount").value.trim(),
          validity: $("deal-validity").value.trim(),
          description: $("deal-desc").value.trim(),
          link: $("deal-link").value.trim(),
          bgImage: urls.length ? urls[0] : existing ? existing.bgImage : "",
        };
        if (editingDealId) {
          const i = SITE.deals.findIndex(
            (x) => String(x.id) === String(editingDealId),
          );
          if (i >= 0) SITE.deals[i] = rec;
        } else SITE.deals.push(rec);
        resetDealForm();
        paintDeals();
        await autoSave("Deal saved.");
      } catch (err) {
        note("Save failed: " + (err && err.message ? err.message : err));
      }
    });

    /* Review */
    $("rev-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const avatars = await uploadPending("revAvatar");
        const existing = editingRevId
          ? SITE.testimonials.reviews.find((x) => x._id === editingRevId)
          : null;
        const rec = {
          _id: editingRevId || "r" + Date.now(),
          heading: $("rev-heading").value.trim(),
          stars: Math.max(
            1,
            Math.min(5, parseInt($("rev-stars").value, 10) || 5),
          ),
          comment: $("rev-comment").value.trim(),
          author: {
            name: $("rev-name").value.trim(),
            role: $("rev-role").value.trim(),
            avatar: avatars.length
              ? avatars[0]
              : existing && existing.author
                ? existing.author.avatar
                : "",
          },
        };
        if (editingRevId) {
          const i = SITE.testimonials.reviews.findIndex(
            (x) => x._id === editingRevId,
          );
          if (i >= 0) SITE.testimonials.reviews[i] = rec;
        } else SITE.testimonials.reviews.push(rec);
        resetRevForm();
        paintReviews();
        await autoSave("Review saved.");
      } catch (err) {
        note("Save failed: " + (err && err.message ? err.message : err));
      }
    });

    /* Search links */
    $("search-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        readSearchForm();
        await autoSave("Search links saved.");
      } catch (err) {
        note("Save failed: " + (err && err.message ? err.message : err));
      }
    });

    /* Offer + media */
    const offerForm = $("offer-form");
    if (offerForm)
      offerForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          readOfferMedia();
          const urls = await uploadPending("offerVideo");
          if (urls.length) SITE.offerSection.videoUrl = urls[0];
          const oen = $("offer-enabled");
          SITE.offerSection.enabled = !oen || oen.value !== "off";
          await autoSave("Offer saved.");
        } catch (err) {
          note("Save failed: " + (err && err.message ? err.message : err));
        }
      });

    const offerDel = $("offer-video-delete");
    if (offerDel)
      offerDel.addEventListener("click", async () => {
        SITE.offerSection = SITE.offerSection || {};
        SITE.offerSection.videoUrl = "";
        pendingUploads.offerVideo = [];
        const input = $("offer-video-upload");
        if (input) input.value = "";
        renderUploadPreview("offer");
        await autoSave("Offer video deleted.");
      });

    const mediaDeletes = {
      "media-hero-delete": { key: "mediaHero", clear: () => (SITE.hero.backgroundImage = ""), label: "Hero photo deleted." },
      "media-about-delete": { key: "mediaAbout", clear: () => (SITE.aboutUs.rightImage = ""), label: "About image deleted." },
      "media-testi-delete": { key: "mediaTesti", clear: () => { if (SITE.testimonials.featuredVideo) SITE.testimonials.featuredVideo.image = ""; }, label: "Testimonial image deleted." },
    };
    Object.keys(mediaDeletes).forEach((id) => {
      const btn = $(id);
      if (!btn) return;
      btn.addEventListener("click", async () => {
        const d = mediaDeletes[id];
        d.clear();
        pendingUploads[d.key] = [];
        const inputId = id.replace("-delete", "-upload");
        const input = $(inputId);
        if (input) input.value = "";
        renderUploadPreview(d.key);
        await autoSave(d.label);
      });
    });

    const mediaForm = $("media-form");
    if (mediaForm)
      mediaForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          readOfferMedia();
          const hero = await uploadPending("mediaHero");
          if (hero.length) SITE.hero.backgroundImage = hero[0];
          const about = await uploadPending("mediaAbout");
          if (about.length) SITE.aboutUs.rightImage = about[0];
          const testi = await uploadPending("mediaTesti");
          if (testi.length) {
            SITE.testimonials.featuredVideo =
              SITE.testimonials.featuredVideo || {};
            SITE.testimonials.featuredVideo.image = testi[0];
          }
          await autoSave("Media and offer saved.");
        } catch (err) {
          note("Save failed: " + (err && err.message ? err.message : err));
        }
      });

    /* Social links */
    const socialForm = $("social-form");
    if (socialForm)
      socialForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const links = {
          instagram: $("social-instagram").value.trim(),
          facebook: $("social-facebook").value.trim(),
          tiktok: $("social-tiktok").value.trim(),
          whatsapp: $("social-whatsapp").value.trim(),
        };
        const bad = Object.keys(links).find(
          (k) => links[k] && !/^https?:\/\//i.test(links[k]),
        );
        if (bad) {
          note(
            "Social links must start with https:// (example: https://instagram.com/yourname).",
          );
          return;
        }
        try {
          await window.GT_API.saveSocialLinks(links);
          note("Social links saved. Footer icons now open these links.");
        } catch (ex) {
          note(
            "Could not save social links: " +
              (ex && ex.message ? ex.message : ex),
          );
        }
      });

    /* Branding */
    $("brand-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        SITE.footer.brandName = $("brand-name").value;
        SITE.footer.tagline = $("brand-tagline").value;
        SITE.footer.copyright = $("brand-copy").value;
        await autoSave("Branding saved.");
      } catch (err) {
        note("Save failed: " + (err && err.message ? err.message : err));
      }
    });

    /* Notifications: sender + client email list */
    const notifForm = $("notif-form");
    if (notifForm)
      notifForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const sender = $("notif-sender").value.trim();
        const clientEmail = $("notif-client-email").value.trim();
        if (sender && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(sender)) {
          note("Please enter a valid sender email.");
          return;
        }
        if (clientEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clientEmail)) {
          note("Please enter a valid client email.");
          return;
        }
        try {
          await window.GT_API.saveEmails({ sender, clientEmail });
          if (clientEmail) $("notif-client-email").value = "";
          await paintEmails();
          note("Email settings saved.");
        } catch (err) {
          note("Save failed: " + (err && err.message ? err.message : err));
        }
      });

    /* Storage: delete the selected record */
    const storageDel = $("storage-delete-selected");
    if (storageDel)
      storageDel.addEventListener("click", async () => {
        const picked = document.querySelector("input[name='storage-record']:checked");
        if (!picked) {
          note("Select a record to delete first.");
          return;
        }
        const rec = STORAGE_RECORDS.find((r) => r.key === picked.value);
        if (!rec) return;
        if (!confirm("Delete the selected " + rec.label + " record?")) return;
        try {
          rec.clear();
          paintAll();
          await autoSave(rec.label + " record deleted.");
        } catch (err) {
          note("Delete failed: " + (err && err.message ? err.message : err));
        }
      });

    /* Export */
    $("export-btn").addEventListener("click", () => {
      try {
        const blob = new Blob([JSON.stringify(SITE, null, 2)], {
          type: "application/json",
        });
        const a = document.createElement("a");
        const url = URL.createObjectURL(blob);
        a.href = url;
        a.download = "globe-traveller-data.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (err) {
        note("Export failed: " + (err && err.message ? err.message : err));
      }
    });

    /* Wipe local test traffic */
    $("wipe-btn").addEventListener("click", () => {
      if (!confirm("Delete locally stored test traffic on this browser?"))
        return;
      try {
        localStorage.removeItem(
          ((window.GT_CONFIG || {}).localKeys || {}).visits ||
            "gt_site_visits_v1",
        );
      } catch {}
      note("Local traffic cleared.");
      loadDashboardAnalytics();
    });
  }

  /* ---------- Email list: Send (mailto) + Delete ---------- */
  async function paintEmails() {
    const box = $("email-list");
    if (!box) return;
    let data = { sender: "", clients: [] };
    try {
      data =
        (await withTimeout(window.GT_API.getEmails(), 3000, {
          sender: "",
          clients: [],
        })) || data;
    } catch {}
    const senderEl = $("notif-sender");
    if (senderEl) senderEl.value = data.sender || "";
    const clients = data.clients || [];
    box.innerHTML = clients.length
      ? clients
          .map(
            (email) =>
              "<li><strong>" +
              esc(email) +
              "</strong><span class='row-actions'><button type='button' class='mail-btn' data-mail='" +
              esc(email) +
              "'>Send</button><button type='button' class='del' data-email-del='" +
              esc(email) +
              "'>Delete</button></span></li>",
          )
          .join("")
      : "<li class='muted'>No client emails saved yet.</li>";
    box.querySelectorAll("[data-mail]").forEach((b) =>
      b.addEventListener("click", () => {
        const email = b.getAttribute("data-mail");
        window.location.href = "mailto:" + encodeURIComponent(email);
      }),
    );
    box.querySelectorAll("[data-email-del]").forEach((b) =>
      b.addEventListener("click", async () => {
        const email = b.getAttribute("data-email-del");
        try {
          await window.GT_API.deleteEmail(email);
          await paintEmails();
          note("Client email deleted.");
        } catch (err) {
          note("Delete failed: " + (err && err.message ? err.message : err));
        }
      }),
    );
  }

  /* ---------- Contact messages: received from the Contact page ---------- */
  async function paintContactMessages() {
    const box = $("contact-list");
    if (!box) return;
    let list = [];
    try {
      list =
        (await withTimeout(window.GT_API.getContactMessages(), 3000, [])) || [];
    } catch {}
    box.innerHTML = list.length
      ? list
          .map(
            (m) =>
              "<li><div><strong>" +
              esc(m.name || "Unknown") +
              "</strong> &lt;" +
              esc(m.email || "") +
              "&gt;<br><span class='muted small'>" +
              esc(m.ts ? new Date(m.ts).toLocaleString() : "") +
              "</span><br>" +
              esc(m.subject || m.message || "") +
              "</div><span class='row-actions'><button type='button' class='mail-btn' data-mail='" +
              esc(m.email || "") +
              "'>Send</button><button type='button' class='del' data-contact-del='" +
              esc(m.id || "") +
              "'>Delete</button></span></li>",
          )
          .join("")
      : "<li class='muted'>No contact messages yet.</li>";
    box.querySelectorAll("[data-mail]").forEach((b) =>
      b.addEventListener("click", () => {
        const email = b.getAttribute("data-mail");
        if (email) window.location.href = "mailto:" + encodeURIComponent(email);
      }),
    );
    box.querySelectorAll("[data-contact-del]").forEach((b) =>
      b.addEventListener("click", async () => {
        const id = b.getAttribute("data-contact-del");
        if (!id) return;
        b.disabled = true;
        try {
          await window.GT_API.deleteContactMessage(id);
          await paintContactMessages();
          note("Contact message deleted.");
        } catch (err) {
          note("Delete failed: " + (err && err.message ? err.message : err));
          b.disabled = false;
        }
      }),
    );
  }

  /* ---------- Subscribers ---------- */
  async function paintSubscribers() {
    const tb = document.querySelector("#subs-table tbody");
    if (!tb) return;
    let subs = [];
    try {
      subs =
        (await withTimeout(window.GT_API.getSubscribers(), 3000, [])) || [];
    } catch {}
    tb.innerHTML = subs
      .map(
        (s) =>
          "<tr><td><strong>" +
          esc(s.email) +
          "</strong></td><td>" +
          esc(s.name || "Not provided") +
          "</td><td>" +
          esc(s.logins || 0) +
          "</td><td>" +
          (s.lastLogin
            ? esc(new Date(s.lastLogin).toLocaleString())
            : s.ts
              ? esc(new Date(s.ts).toLocaleString())
              : "Not recorded") +
          "</td><td><div class='row-actions'><button type='button' class='del' data-sub-del='" +
          esc(s.email) +
          "'>Delete</button></div></td></tr>",
      )
      .join("");
    tb.querySelectorAll("[data-sub-del]").forEach((b) =>
      b.addEventListener("click", async () => {
        const email = b.getAttribute("data-sub-del");
        if (!confirm("Delete subscriber " + email + " permanently?")) return;
        b.disabled = true;
        try {
          await window.GT_API.deleteSubscriber(email);
          await paintSubscribers();
          note("Subscriber deleted.");
        } catch (err) {
          note(
            "Could not delete subscriber: " +
              (err && err.message ? err.message : err),
          );
        } finally {
          b.disabled = false;
        }
      }),
    );
    const empty = $("subs-empty");
    if (empty) empty.hidden = !!subs.length;
    const rc = $("notif-recipients");
    if (rc) rc.textContent = subs.length + " subscriber(s)";
    const stat = $("stat-subs");
    if (stat) stat.textContent = String(subs.length);
  }

  /* ---------- Notification log ---------- */
  async function paintNotifications() {
    const tb = document.querySelector("#notif-table tbody");
    if (!tb) return;
    let list = [];
    try {
      list =
        (await withTimeout(window.GT_API.getNotifications(), 3000, [])) || [];
    } catch {}
    function statusClass(n) {
      const raw = String(n.status || n.delivery || "logged").toLowerCase();
      if (raw.includes("fail") || raw.includes("error")) return "failed";
      if (raw.includes("sent") || raw.includes("deliver")) return "sent";
      return "logged";
    }
    tb.innerHTML = list
      .map((n) => {
        const when = n.ts ? new Date(n.ts).toLocaleString() : "Not recorded";
        const status = String(n.status || n.delivery || "logged");
        return (
          "<tr><td>" +
          esc(when) +
          "</td><td>" +
          esc(n.tripTitle || n.title || n.message || "Update") +
          "</td><td>" +
          esc(n.kind || "update") +
          "</td><td>" +
          esc(n.recipients || 0) +
          "</td><td><span class='status-pill " +
          statusClass(n) +
          "'>" +
          esc(status) +
          "</span></td>" +
          "<td><div class='row-actions'><button type='button' class='del' data-notif-del='" +
          esc(n.id || "") +
          "'>Delete</button></div></td></tr>"
        );
      })
      .join("");
    tb.querySelectorAll("[data-notif-del]").forEach((b) =>
      b.addEventListener("click", async () => {
        const id = b.getAttribute("data-notif-del");
        if (!id) return;
        b.disabled = true;
        try {
          await window.GT_API.deleteNotification(id);
          await paintNotifications();
          note("Notification deleted.");
        } catch (err) {
          note("Delete failed: " + (err && err.message ? err.message : err));
        } finally {
          b.disabled = false;
        }
      }),
    );
    const stat = $("stat-notifs");
    if (stat) stat.textContent = String(list.length);
  }

  /* ---------- Form readers ---------- */
  function readSearchForm() {
    const set = (id, fn) => {
      const el = $(id);
      if (el) fn(el.value);
    };
    set("set-holiday", (v) => (SITE.settings.affiliateHoliday = v.trim()));
    set("set-flight", (v) => (SITE.settings.affiliateFlight = v.trim()));
    set("set-hotels", (v) => (SITE.settings.affiliateHotels = v.trim()));
  }
  function readOfferMedia() {
    readSearchForm();
    const set = (id, fn) => {
      const el = $(id);
      if (el) fn(el.value);
    };
    set("offer-sub", (v) => (SITE.offerSection.subtitle = v));
    set("offer-disc", (v) => (SITE.offerSection.discount = v));
    set("offer-title", (v) => (SITE.offerSection.title = v));
    set("offer-link", (v) => (SITE.offerSection.link = v.trim()));
  }

  function resetDestForm() {
    editingDestId = null;
    if (!$("dest-form")) return;
    $("dest-form-title").textContent = "Add destination";
    $("dest-form").reset();
    $("dest-id").value = "";
    pendingUploads.dest = [];
    renderUploadPreview("dest");
  }
  function resetDealForm() {
    editingDealId = null;
    if (!$("deal-form")) return;
    $("deal-form-title").textContent = "Add deal";
    $("deal-form").reset();
    $("deal-id").value = "";
    pendingUploads.deal = [];
    renderUploadPreview("deal");
  }
  function resetRevForm() {
    editingRevId = null;
    if (!$("rev-form")) return;
    $("rev-form-title").textContent = "Add review";
    $("rev-form").reset();
    $("rev-id").value = "";
    $("rev-stars").value = 5;
    pendingUploads.revAvatar = [];
    renderUploadPreview("rev-avatar");
  }

  /* ---------- Logout ---------- */
  function bindLogout() {
    const logout = $("logout-btn");
    if (logout)
      logout.addEventListener("click", () => {
        if (window.GTAdmin && window.GTAdmin.revoke) window.GTAdmin.revoke();
        window.location.replace("index.html");
      });
  }

  /* ---------- Boot: exactly once ---------- */
  async function boot() {
    document.body.classList.add("admin-mode");
    bindLogout();
    bindNav();
    bindForms();
    bindDrawer();
    const refresh = $("refresh-btn");
    if (refresh) refresh.addEventListener("click", refreshInPlace);
    const saveAll = $("save-all-btn");
    if (saveAll) saveAll.addEventListener("click", publish);
    showView("dashboard");
    await loadAll();
    await loadDashboardAnalytics();
  }

  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
