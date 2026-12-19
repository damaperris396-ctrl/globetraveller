/* ==========================================================================
   Globe Traveller - Admin Panel
   --------------------------------------------------------------------------
   - Never reloads the page or resets the active tab. Content is read/written
     through store.js -> api.js: data/site.json published to GitHub by the
     Cloudflare Worker (worker.js), with a local cache fallback.
   - Exclusive single-section switching tracked in memory (activeTab).
   - Images are compressed to WebP in the browser and published to
     images/<name>.webp via POST /publish (publish.js).
   - Every save button is labelled exactly: Save.
   ========================================================================== */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);

  let SITE = null;
  let activeTab = "dashboard";
  let editingDestId = null;
  let editingDealId = null;
  let editingRevId = null;
  let lastStats = null;
  let dashboardRange = "today";
  const pendingUploads = {};

  function esc(s) {
    return String(s == null ? "" : s).replace(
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
  }

  let noteTimer = null;
  function note(msg, isError) {
    const el = $("save-note");
    if (!el) return;
    el.textContent = msg || "";
    el.classList.toggle("is-error", !!isError);
    el.classList.add("show");
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => el.classList.remove("show"), 4200);
  }

  function withTimeout(promise, ms, fallback) {
    return Promise.race([
      Promise.resolve(promise).catch(() => fallback),
      new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
    ]);
  }

  /* ---------- Shape guard: every section exists before we paint ---------- */
  function ensureShape() {
    if (!SITE || typeof SITE !== "object") SITE = {};
    if (!SITE.settings) SITE.settings = {};
    if (!SITE.hero) SITE.hero = {};
    if (!SITE.aboutUs) SITE.aboutUs = {};
    if (!SITE.testimonials) SITE.testimonials = {};
    if (!Array.isArray(SITE.testimonials.reviews))
      SITE.testimonials.reviews = [];
    if (!SITE.testimonials.featuredVideo) SITE.testimonials.featuredVideo = {};
    if (!SITE.offerSection) SITE.offerSection = {};
    if (!SITE.footer) SITE.footer = {};
    if (!Array.isArray(SITE.deals)) SITE.deals = [];
    if (!Array.isArray(SITE.destinations)) SITE.destinations = [];
  }

  /* ---------- Navigation: exclusive single-section switching ---------- */
  function showView(view) {
    const next = String(view || "dashboard");
    activeTab = next;
    document.querySelectorAll(".side-nav [data-view]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-view") === next);
    });
    document.querySelectorAll(".view").forEach((section) => {
      section.hidden = section.id !== "view-" + next;
    });
    const title = $("view-title");
    if (title) {
      const activeBtn = document.querySelector(
        '.side-nav [data-view="' + next + '"]',
      );
      if (activeBtn) {
        const clone = activeBtn.cloneNode(true);
        clone.querySelectorAll(".material-symbols-rounded").forEach((n) => n.remove());
        title.textContent = clone.textContent.trim().replace(/\s+/g, " ");
      } else {
        title.textContent = next;
      }
    }
    closeDrawer();
    if (next === "dashboard") loadDashboardAnalytics();
    return activeTab;
  }

  function bindNav() {
    const nav = document.querySelector(".side-nav");
    if (!nav || nav.__gtBound) return;
    nav.__gtBound = true;
    nav.addEventListener("click", (e) => {
      const btn = e.target.closest ? e.target.closest("[data-view]") : null;
      if (!btn) return;
      e.preventDefault();
      showView(btn.getAttribute("data-view"));
    });
  }

  /* ---------- Mobile drawer ---------- */
  function openDrawer() {
    const app = $("admin-app");
    const backdrop = $("admin-backdrop");
    const toggle = $("sidebar-toggle");
    if (app) app.classList.add("drawer-open");
    if (backdrop) backdrop.classList.add("show");
    if (toggle) toggle.setAttribute("aria-expanded", "true");
    document.body.classList.add("drawer-open");
  }
  function closeDrawer() {
    const app = $("admin-app");
    const backdrop = $("admin-backdrop");
    const toggle = $("sidebar-toggle");
    if (app) app.classList.remove("drawer-open");
    if (backdrop) backdrop.classList.remove("show");
    if (toggle) toggle.setAttribute("aria-expanded", "false");
    document.body.classList.remove("drawer-open");
  }
  function bindDrawer() {
    const toggle = $("sidebar-toggle");
    if (toggle)
      toggle.addEventListener("click", () => {
        const app = $("admin-app");
        if (app && app.classList.contains("drawer-open")) closeDrawer();
        else openDrawer();
      });
    const close = $("sidebar-close");
    if (close) close.addEventListener("click", closeDrawer);
    const backdrop = $("admin-backdrop");
    if (backdrop) backdrop.addEventListener("click", closeDrawer);
  }

  /* ---------- Dashboard analytics (in-place, no reload, no timers) ---------- */
  async function loadDashboardAnalytics() {
    const safe = async (fn, fallback) => {
      try {
        return (await withTimeout(fn(), 3500, fallback)) ?? fallback;
      } catch {
        return fallback;
      }
    };
    let stats = await safe(() => window.GT_API.getStats(), null);
    if (!stats) {
      stats = {
        pageViews: 0,
        bookClicks: 0,
        liveVisitors: 0,
        countriesReached: 0,
        subscribers: 0,
        topCountries: [],
        hourly: new Array(24).fill(0),
        daily: [],
        recentClicks: [],
      };
    }
    lastStats = stats;

    const set = (id, v) => {
      const el = $(id);
      if (el) el.textContent = String(v);
    };
    set("stat-views", stats.pageViews || 0);
    set("stat-clicks", stats.bookClicks || 0);
    set("stat-live", stats.liveVisitors || 0);
    set("stat-countries", stats.countriesReached || 0);
    set("stat-trips", SITE && SITE.destinations ? SITE.destinations.length : 0);
    set("stat-deals", SITE && SITE.deals ? SITE.deals.length : 0);
    set("stat-dests", SITE && SITE.destinations ? SITE.destinations.length : 0);
    set("stat-subs", stats.subscribers || 0);
    const notifStat = $("stat-notifs");
    if (notifStat && !notifStat.textContent) notifStat.textContent = "0";

    paintTrafficChart(stats);
    paintCountries(stats);
    paintRecentClicks(stats);
  }

  function paintTrafficChart(stats) {
    const svg = $("traffic-svg");
    if (!svg) return;
    const values =
      dashboardRange === "7d"
        ? (stats.daily || []).map((d) => d.count || 0)
        : (stats.hourly || []).slice();
    const points = values.length ? values : [0];
    const max = Math.max.apply(null, points.concat([1]));
    const n = points.length;
    const stepX = n > 1 ? 600 / (n - 1) : 600;
    const coords = points.map((v, i) => ({
      x: Math.round(i * stepX),
      y: Math.round(200 - (v / max) * 170),
    }));
    /* Smooth wavy line using quadratic midpoints */
    let d = "M" + coords[0].x + " " + coords[0].y;
    for (let i = 1; i < coords.length; i++) {
      const prev = coords[i - 1];
      const cur = coords[i];
      const mx = Math.round((prev.x + cur.x) / 2);
      const my = Math.round((prev.y + cur.y) / 2);
      d += " Q " + prev.x + " " + prev.y + " " + mx + " " + my;
    }
    const last = coords[coords.length - 1];
    d += " T" + last.x + " " + last.y;
    const area = d + " L600 220 L0 220 Z";
    const labels =
      dashboardRange === "7d"
        ? (stats.daily || [])
            .map((day, i) => {
              const x = Math.round(i * stepX);
              return (
                "<text x='" +
                x +
                "' y='214' text-anchor='middle' font-size='11' fill='#888'>" +
                esc(day.label || "") +
                "</text>"
              );
            })
            .join("")
        : [0, 6, 12, 18, 23]
            .map(
              (h) =>
                "<text x='" +
                Math.round((h / 23) * 600) +
                "' y='214' text-anchor='middle' font-size='11' fill='#888'>" +
                (h === 0 ? "12am" : h === 12 ? "12pm" : h + "h") +
                "</text>",
            )
            .join("");
    svg.innerHTML =
      "<path d='" + area + "' fill='rgba(22,163,74,0.12)'></path>" +
      "<path d='" + d + "' fill='none' stroke='#16a34a' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'></path>" +
      labels;
  }

  function paintCountries(stats) {
    const board = $("countries-board");
    if (!board) return;
    const list = stats.topCountries || [];
    board.innerHTML = list.length
      ? list
          .map(
            (c, i) =>
              "<div class='country-row'><span class='rank'>#" +
              (i + 1) +
              "</span><strong>" +
              esc(c.country) +
              "</strong><span class='muted'>" +
              esc(c.count) +
              " visits</span></div>",
          )
          .join("")
      : "<p class='muted small'>No visitor countries yet.</p>";
  }

  function paintRecentClicks(stats) {
    const cl = $("click-list");
    if (!cl) return;
    const recent = stats.recentClicks || [];
    cl.innerHTML = recent.length
      ? recent
          .map(
            (c) =>
              "<li><strong>" +
              esc(c.target || "book") +
              "</strong> - " +
              esc(c.country || "Unknown") +
              " - " +
              new Date(c.ts).toLocaleString() +
              "</li>",
          )
          .join("")
      : "<li class='muted'>No clicks logged yet.</li>";
  }

  /* ---------- Load / Save ---------- */
  function paintProvider() {
    const provider = $("provider-pill");
    if (provider)
      provider.textContent = window.GT_API.hasWorker() ? "github" : "local";
    const status = $("storage-status");
    if (status) {
      status.textContent = window.GT_API.hasWorker()
        ? "Publishing target: GitHub via Cloudflare Worker (data/site.json and images/). Changes appear on every device and phone."
        : "Worker URL is not set yet. Changes stay in this browser only. Paste your Worker URL below to publish to GitHub.";
    }
  }

  async function loadAll() {
    note("Loading...");
    try {
      let site = null;
      try {
        site = await withTimeout(window.GT_API.getSite(), 5000, null);
      } catch {}
      if (site) SITE = site;
      ensureShape();
      paintAll();
      paintProvider();
      note("Loaded. Edit anything, then press Save.");
    } catch (err) {
      ensureShape();
      paintAll();
      paintProvider();
      note("Loaded from local data.");
    }
    paintSiteCounts();
  }

  async function publish() {
    ensureShape();
    readSearchForm();
    readOfferMedia();
    try {
      if (!window.GT_API.hasWorker()) {
        window.GT_API.saveSite(SITE);
        note("Saved in this browser. Set the Worker URL to publish to GitHub.");
        paintSiteCounts();
        return;
      }
      const key = window.GTPublish.ensureKey();
      if (!key) {
        note("Publish cancelled. Enter the Admin publish key to publish.", true);
        return;
      }
      note("Publishing to GitHub...");
      await window.GTPublish.publishSite(SITE);
      window.GT_API.saveSite(SITE);
      note("Saved and published to GitHub. Live on every device within a minute.");
      paintProvider();
      paintSiteCounts();
    } catch (err) {
      note(
        "Publish failed: " + (err && err.message ? err.message : err),
        true,
      );
    }
  }

  async function autoSave(msg) {
    ensureShape();
    try {
      if (!window.GT_API.hasWorker()) {
        window.GT_API.saveSite(SITE);
        note(msg + " Saved in this browser only (Worker URL not set).");
        paintSiteCounts();
        return;
      }
      const key = window.GTPublish.ensureKey();
      if (!key) {
        note(msg + " Not published: publish key is required.", true);
        paintSiteCounts();
        return;
      }
      await window.GTPublish.publishSite(SITE);
      window.GT_API.saveSite(SITE);
      note(msg + " Published to GitHub.");
    } catch (err) {
      /* Do not keep a laptop-only copy that pretends it published: refresh the
         local cache from the live source on the next load. */
      note(
        msg + " Not published: " + (err && err.message ? err.message : err),
        true,
      );
    }
    paintSiteCounts();
  }

  async function refreshInPlace() {
    const btn = $("refresh-btn");
    if (btn) btn.disabled = true;
    try {
      lastStats = null;
      try {
        const site = await withTimeout(window.GT_API.getSite(), 5000, null);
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
      note("Refresh failed: " + (err && err.message ? err.message : err), true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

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

  function paintSiteCounts() {
    ensureShape();
    const set = (id, v) => {
      const el = $(id);
      if (el) el.textContent = String(v);
    };
    set("stat-trips", (SITE.destinations || []).length);
    set("stat-deals", (SITE.deals || []).length);
    set("stat-dests", (SITE.destinations || []).length);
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

  /* ---------- Destinations ---------- */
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
        "' target='_blank' rel='noopener noreferrer'>" +
        esc(d.bookLink || d.affiliateLink || "-") +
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

  /* ---------- Deals ---------- */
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
        "' target='_blank' rel='noopener noreferrer'>" +
        esc(d.link || "-") +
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

  /* ---------- Reviews ---------- */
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
        "</td><td>" +
        esc((r.comment || "").slice(0, 90)) +
        "</td>" +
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

  /* ---------- Settings / media forms ---------- */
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
    pendingUploads.mediaHero =
      SITE.hero && SITE.hero.backgroundImage
        ? [{ url: SITE.hero.backgroundImage }]
        : [];
    pendingUploads.mediaAbout =
      SITE.aboutUs && SITE.aboutUs.rightImage
        ? [{ url: SITE.aboutUs.rightImage }]
        : [];
    const fv = (SITE.testimonials || {}).featuredVideo || {};
    pendingUploads.mediaTesti = fv.image ? [{ url: fv.image }] : [];
    paintAllSlotLocks();
    set("worker-url", window.GT_API.workerUrl() || "");
    paintStorageList();
  }

  /* ---------- Storage record list ---------- */
  const STORAGE_RECORDS = [
    {
      key: "deals",
      label: "Deals",
      count: () => (SITE.deals || []).length,
      clear: () => (SITE.deals = []),
    },
    {
      key: "destinations",
      label: "Destinations",
      count: () => (SITE.destinations || []).length,
      clear: () => (SITE.destinations = []),
    },
    {
      key: "reviews",
      label: "Reviews",
      count: () => ((SITE.testimonials || {}).reviews || []).length,
      clear: () => {
        SITE.testimonials = SITE.testimonials || {};
        SITE.testimonials.reviews = [];
      },
    },
    {
      key: "offerSection",
      label: "Offer media",
      count: () => Object.keys(SITE.offerSection || {}).length,
      clear: () => (SITE.offerSection = {}),
    },
    {
      key: "hero",
      label: "Hero media",
      count: () => Object.keys(SITE.hero || {}).length,
      clear: () => (SITE.hero = {}),
    },
    {
      key: "aboutUs",
      label: "About media",
      count: () => Object.keys(SITE.aboutUs || {}).length,
      clear: () => (SITE.aboutUs = {}),
    },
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

  /* ---------- Uploads: compress to WebP via publish.js, then push to GitHub -----
     Hero -> 1600px wide; Deals, Destinations, About, Testimonials, Reviews ->
     1200px wide, all at quality 0.80. Files are published to images/<slug>.webp
     through the Cloudflare Worker so every phone and laptop sees them. */
  const PUB_KIND = {
    mediaHero: "hero",
    mediaAbout: "about",
    mediaTesti: "testimonial",
    revAvatar: "review",
    dest: "destination",
    deal: "deal",
  };

  function publishMaxWidth(key) {
    return window.GTPublish
      ? window.GTPublish.maxWidthFor(PUB_KIND[key] || key)
      : 1200;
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

  /* Key -> preview element id (HTML ids use the input's own prefix). */
  const PREVIEW_IDS = {
    dest: "dest-preview",
    deal: "deal-preview",
    offerVideo: "offer-preview",
    mediaHero: "media-hero-preview",
    mediaAbout: "media-about-preview",
    mediaTesti: "media-testi-preview",
    revAvatar: "rev-avatar-preview",
  };

  function renderUploadPreview(key) {
    if (SLOT_LOCK[key]) {
      paintSlotLock(key);
      return;
    }
    const box = $(PREVIEW_IDS[key] || key + "-preview");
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
              "' alt='Uploaded preview' loading='eager' decoding='async'>"
            );
          })
          .join("")
      : "";
    box.hidden = !list.length;
  }

  /* Revoke any object URLs held for a preview key so no stale blob leaks. */
  function revokePreviewUrls(key) {
    const list = pendingUploads[key] || [];
    list.forEach((u) => {
      if (u && u.previewUrl && /^blob:/i.test(u.previewUrl)) {
        try {
          URL.revokeObjectURL(u.previewUrl);
        } catch {}
      }
    });
  }

  /* ---------- Single-active-media slot lock (Hero, About, Testimonial, Offer) ----
     One active photo or video per slot. When the slot holds a saved media URL,
     its thumbnail (or compact muted video) is shown with ONE Delete button
     beside it. The file input stays clickable; picking or dropping a new file
     while media exists opens a centered popup instead of queueing anything. */
  const SLOT_LOCK = {
    offerVideo: {
      inputId: "offer-video-upload",
      previewId: "offer-preview",
      deleteId: "offer-video-delete",
      getValue: () => (SITE.offerSection || {}).videoUrl || "",
    },
    mediaHero: {
      inputId: "media-hero-upload",
      previewId: "media-hero-preview",
      deleteId: "media-hero-delete",
      getValue: () => (SITE.hero || {}).backgroundImage || "",
    },
    mediaAbout: {
      inputId: "media-about-upload",
      previewId: "media-about-preview",
      deleteId: "media-about-delete",
      getValue: () => (SITE.aboutUs || {}).rightImage || "",
    },
    mediaTesti: {
      inputId: "media-testi-upload",
      previewId: "media-testi-preview",
      deleteId: "media-testi-delete",
      getValue: () =>
        ((SITE.testimonials || {}).featuredVideo || {}).image || "",
    },
  };

  const SLOT_HELP_NOTE =
    "Delete the current media first before uploading a new one.";

  /* Centered popup (single OK button) shown when a slot already holds media. */
  let slotPopupEl = null;
  let slotPopupOk = null;
  let slotPopupText = null;
  let slotPopupTimer = null;
  function buildSlotPopup() {
    if (slotPopupEl) return;
    slotPopupEl = document.createElement("div");
    slotPopupEl.className = "gt-slot-popup-overlay";
    slotPopupEl.setAttribute("role", "alertdialog");
    slotPopupEl.setAttribute("aria-modal", "true");
    slotPopupEl.setAttribute("aria-labelledby", "gt-slot-popup-text");
    slotPopupEl.hidden = true;
    slotPopupEl.innerHTML =
      "<div class='gt-slot-popup'>" +
      "<p class='gt-slot-popup-text' id='gt-slot-popup-text'></p>" +
      "<button type='button' class='btn-primary gt-slot-popup-ok' id='gt-slot-popup-ok'>OK</button>" +
      "</div>";
    document.body.appendChild(slotPopupEl);
    slotPopupText = $("gt-slot-popup-text");
    slotPopupOk = $("gt-slot-popup-ok");
    if (slotPopupOk) slotPopupOk.addEventListener("click", closeSlotPopup);
    /* Only the OK button or the backdrop dismiss the popup: a click anywhere
       else (for example the page or a slot input) must not close it. */
    slotPopupEl.addEventListener("click", (e) => {
      if (e.target === slotPopupEl) closeSlotPopup();
    });
    document.addEventListener("keydown", (e) => {
      if (!slotPopupEl || slotPopupEl.hidden) return;
      if (e.key === "Escape" || e.key === "Enter") closeSlotPopup();
    });
  }
  function openSlotPopup(msg) {
    buildSlotPopup();
    if (slotPopupText) slotPopupText.textContent = msg || SLOT_HELP_NOTE;
    slotPopupEl.hidden = false;
    slotPopupEl.classList.add("is-open");
    if (slotPopupOk) {
      try {
        slotPopupOk.focus();
      } catch {}
    }
  }
  function closeSlotPopup() {
    if (slotPopupEl) {
      slotPopupEl.classList.remove("is-open");
      slotPopupEl.hidden = true;
    }
  }

  function slotHasMedia(key) {
    const spec = SLOT_LOCK[key];
    if (!spec) return false;
    if (String(spec.getValue() || "").trim()) return true;
    const pending = pendingUploads[key] || [];
    return pending.some((u) => u && (u.url || u.dataUrl));
  }

  /* Clear one media slot completely: state field, pending upload, file input,
     preview URLs and preview box. Safe to call before a fresh pick. */
  function clearMediaSlot(key, inputId, previewKey) {
    revokePreviewUrls(key);
    pendingUploads[key] = [];
    const input = $(inputId);
    if (input) input.value = "";
    renderUploadPreview(previewKey || key);
  }

  /* Ensure a cleared media slot keeps its key as an empty string (not
     undefined) so JSON.stringify overwrites the old URL on GitHub. */
  function keepEmpty(obj, key) {
    if (!obj || typeof obj !== "object") return;
    obj[key] = "";
  }

  /* Drop cached site snapshots so the next paint reads the fresh file. */
  function dropSiteCache() {
    try {
      if (window.GT_API && window.GT_API.clearSiteCache)
        window.GT_API.clearSiteCache();
    } catch {}
  }

  /* Per-slot field clear config (kept in module scope so the slot Delete
     handlers below can reach it). */
  const mediaDeletes = {
    "media-hero-delete": {
      key: "mediaHero",
      previewKey: "mediaHero",
      inputId: "media-hero-upload",
      clear: () => {
        ensureShape();
        keepEmpty(SITE.hero, "backgroundImage");
      },
      label: "Hero photo deleted.",
    },
    "media-about-delete": {
      key: "mediaAbout",
      previewKey: "mediaAbout",
      inputId: "media-about-upload",
      clear: () => {
        ensureShape();
        keepEmpty(SITE.aboutUs, "rightImage");
      },
      label: "About image deleted.",
    },
    "media-testi-delete": {
      key: "mediaTesti",
      previewKey: "mediaTesti",
      inputId: "media-testi-upload",
      clear: () => {
        ensureShape();
        SITE.testimonials.featuredVideo =
          SITE.testimonials.featuredVideo || {};
        keepEmpty(SITE.testimonials.featuredVideo, "image");
      },
      label: "Testimonial image deleted.",
    },
  };

  /* Delete handler per slot key; registered by the slot Delete buttons and by
     the bindings below. Every slot renders strictly ONE Delete button. */
  const SLOT_DELETES = {
    offerVideo: async () => {
      const form = $("offer-form");
      const saveBtn = form
        ? form.querySelector("button[type=submit]")
        : $("save-all-btn");
      try {
        ensureShape();
        SITE.offerSection = SITE.offerSection || {};
        keepEmpty(SITE.offerSection, "videoUrl");
        clearMediaSlot("offerVideo", "offer-video-upload", "offer");
        unlockSlotAfterDelete("offerVideo");
        dropSiteCache();
        await autoSave("Offer video deleted.");
      } catch (err) {
        note(
          "Delete failed: " + (err && err.message ? err.message : err),
          true,
        );
      } finally {
        const del = $("offer-video-delete");
        const input = $("offer-video-upload");
        if (input) {
          input.value = "";
          input.disabled = false;
        }
        if (del) {
          del.disabled = false;
          del.hidden = !slotHasMedia("offerVideo");
        }
        if (saveBtn) saveBtn.disabled = false;
      }
    },
    mediaHero: async () => {
      const d = mediaDeletes["media-hero-delete"];
      const form = $("media-form");
      const saveBtn = form
        ? form.querySelector("button[type=submit]")
        : $("save-all-btn");
      try {
        ensureShape();
        d.clear();
        clearMediaSlot(d.key, d.inputId, d.previewKey);
        unlockSlotAfterDelete(d.key);
        dropSiteCache();
        await autoSave(d.label);
      } catch (err) {
        note(
          "Delete failed: " + (err && err.message ? err.message : err),
          true,
        );
      } finally {
        const del = $("media-hero-delete");
        const input = $("media-hero-upload");
        if (input) {
          input.value = "";
          input.disabled = false;
        }
        if (del) {
          del.disabled = false;
          del.hidden = !slotHasMedia("mediaHero");
        }
        if (saveBtn) saveBtn.disabled = false;
      }
    },
    mediaAbout: async () => {
      const d = mediaDeletes["media-about-delete"];
      const form = $("media-form");
      const saveBtn = form
        ? form.querySelector("button[type=submit]")
        : $("save-all-btn");
      try {
        ensureShape();
        d.clear();
        clearMediaSlot(d.key, d.inputId, d.previewKey);
        unlockSlotAfterDelete(d.key);
        dropSiteCache();
        await autoSave(d.label);
      } catch (err) {
        note(
          "Delete failed: " + (err && err.message ? err.message : err),
          true,
        );
      } finally {
        const del = $("media-about-delete");
        const input = $("media-about-upload");
        if (input) {
          input.value = "";
          input.disabled = false;
        }
        if (del) {
          del.disabled = false;
          del.hidden = !slotHasMedia("mediaAbout");
        }
        if (saveBtn) saveBtn.disabled = false;
      }
    },
    mediaTesti: async () => {
      const d = mediaDeletes["media-testi-delete"];
      const form = $("media-form");
      const saveBtn = form
        ? form.querySelector("button[type=submit]")
        : $("save-all-btn");
      try {
        ensureShape();
        d.clear();
        clearMediaSlot(d.key, d.inputId, d.previewKey);
        unlockSlotAfterDelete(d.key);
        dropSiteCache();
        await autoSave(d.label);
      } catch (err) {
        note(
          "Delete failed: " + (err && err.message ? err.message : err),
          true,
        );
      } finally {
        const del = $("media-testi-delete");
        const input = $("media-testi-upload");
        if (input) {
          input.value = "";
          input.disabled = false;
        }
        if (del) {
          del.disabled = false;
          del.hidden = !slotHasMedia("mediaTesti");
        }
        if (saveBtn) saveBtn.disabled = false;
      }
    },
  };
  /* Returns the ONE Delete button for a slot, creating it on demand when the
     static button is not in the markup. Never creates a second button. */
  function ensureSlotDeleteButton(spec) {
    if (!spec || !spec.deleteId) return null;
    let del = $(spec.deleteId);
    if (del) return del;
    const preview = $(spec.previewId);
    if (!preview) return null;
    del = document.createElement("button");
    del.type = "button";
    del.id = spec.deleteId;
    del.className = "btn-ghost danger slot-delete-btn";
    del.textContent = "Delete";
    del.hidden = true;
    preview.parentNode.insertBefore(del, preview.nextSibling);
    return del;
  }

  let slotDeleteBound = false;
  function bindSlotDeletes() {
    if (slotDeleteBound) return;
    slotDeleteBound = true;
    Object.keys(SLOT_LOCK).forEach((key) => {
      const spec = SLOT_LOCK[key];
      const del = ensureSlotDeleteButton(spec);
      if (!del) return;
      del.addEventListener("click", () => {
        const handler = SLOT_DELETES[key];
        if (!handler) return;
        const form = key === "offerVideo" ? $("offer-form") : $("media-form");
        const saveBtn = form
          ? form.querySelector("button[type=submit]")
          : $("save-all-btn");
        del.disabled = true;
        if (saveBtn) saveBtn.disabled = true;
        /* Run the full delete flow, then always unlock the slot and re-enable
           Delete, file selection and Save (finally semantics) so a new file
           can be picked right away without refreshing. */
        const run = async () => {
          try {
            await handler();
          } catch (e) {
            note(
              "Delete failed: " + (e && e.message ? e.message : e),
              true,
            );
          } finally {
            del.disabled = false;
            const input = $(spec.inputId);
            if (input) {
              input.value = "";
              input.disabled = false;
            }
            if (saveBtn) saveBtn.disabled = false;
            unlockSlotAfterDelete(key);
            del.disabled = false;
          }
        };
        run();
      });
    });
  }

  function paintSlotLock(key) {
    const spec = SLOT_LOCK[key];
    if (!spec) return;
    const input = $(spec.inputId);
    const preview = $(spec.previewId);
    const delBtn = ensureSlotDeleteButton(spec);
    const pending = pendingUploads[key] || [];
    const savedUrl = String(spec.getValue() || "").trim();
    const pendingUrl = pending.length
      ? pending[0].url || pending[0].dataUrl || ""
      : "";
    const mediaUrl = pendingUrl || savedUrl;
    const locked = !!mediaUrl;
    if (input) input.disabled = false;
    if (delBtn) {
      /* Keep the ONE Delete button attached beside its preview box: move it
         next to the box if it sits elsewhere so it is never duplicated. */
      if (preview && preview.parentNode && !preview.contains(delBtn) && delBtn.parentNode !== preview.parentNode) {
        preview.parentNode.insertBefore(delBtn, preview.nextSibling);
      }
      delBtn.hidden = !locked;
    }
    if (!preview) return;
    if (!locked) {
      /* Keep the ONE Delete button attached next to the preview (hidden) so
         it is reused later instead of spawning a second button. */
      if (delBtn && preview.contains(delBtn) && preview.parentNode) {
        preview.parentNode.insertBefore(delBtn, preview.nextSibling);
      }
      preview.innerHTML = "";
      preview.hidden = true;
      return;
    }
    preview.hidden = false;
    const isVideo = /\.(mp4|webm|mov)(\?|#|$)/i.test(mediaUrl);
    const thumb = isVideo
      ? "<video class='slot-media-video' src='" +
        esc(mediaUrl) +
        "' muted playsinline preload='metadata' width='160' height='90'></video>"
      : "<img class='slot-media-img' src='" +
        esc(mediaUrl) +
        "' alt='Current media' loading='eager' decoding='async' width='120' height='90'>";
    preview.innerHTML = thumb;
    if (delBtn) {
      /* Attach the ONE Delete button directly beside its live preview. */
      preview.appendChild(delBtn);
      delBtn.disabled = false;
      delBtn.hidden = !locked;
    }
    /* Re-enable Save / file selection as soon as a slot has media. */
    const form = $("media-form");
    if (form) {
      const submit = form.querySelector("button[type=submit]");
      if (submit) submit.disabled = false;
      form.querySelectorAll("input[type=file]").forEach((inp) => {
        inp.disabled = false;
      });
    }
  }

  function paintAllSlotLocks() {
    Object.keys(SLOT_LOCK).forEach(paintSlotLock);
  }

  function unlockSlotAfterDelete(key) {
    const spec = SLOT_LOCK[key];
    if (!spec) return;
    const input = $(spec.inputId);
    if (input) {
      input.disabled = false;
      input.value = "";
    }
    pendingUploads[key] = [];
    const delBtn = ensureSlotDeleteButton(spec);
    if (delBtn) {
      delBtn.disabled = false;
      delBtn.hidden = true;
    }
    const preview = $(spec.previewId);
    if (preview) {
      /* The single Delete button lives inside this preview box, so remove it
         from the DOM before the box is emptied and re-attached when media
         returns. The preview element itself is removed from view. */
      if (delBtn && preview.contains(delBtn) && preview.parentNode) {
        preview.parentNode.insertBefore(delBtn, preview.nextSibling);
      }
      preview.innerHTML = "";
      preview.hidden = true;
    }
    /* Fire after the DOM is clean so the form-level finally-style handler can
       re-enable Save, Delete and file selection for an instant re-upload. */
    const form = key === "offerVideo" ? $("offer-form") : $("media-form");
    if (form) {
      try {
        form.dispatchEvent(new Event("gt:slot-unlocked"));
      } catch {}
    }
  }

  function blockIfSlotLocked(key) {
    if (!SLOT_LOCK[key]) return false;
    if (!slotHasMedia(key)) return false;
    const input = $(SLOT_LOCK[key].inputId);
    if (input) input.value = "";
    openSlotPopup(SLOT_HELP_NOTE);
    return true;
  }

  async function handleUploadPick(key, files) {
    if (!files || !files.length) return;
    const arr = Array.from(files);
    note("Compressing " + arr.length + " photo(s)...");
    pendingUploads[key] = pendingUploads[key] || [];
    const maxW = publishMaxWidth(key);
    for (const f of arr) {
      try {
        if (/^video\//i.test(f.type || "")) {
          const dataUrl = await readFileAsDataUrl(f);
          pendingUploads[key] = [
            { dataUrl, name: f.name, file: f, video: true, isVideo: true },
          ];
        } else {
          const out = await window.GTPublish.compressToWebp(
            f,
            maxW,
            0.8,
          );
          pendingUploads[key].push(out);
        }
      } catch (err) {
        note(
          "Upload failed: " + (err && err.message ? err.message : err),
          true,
        );
      }
    }
    renderUploadPreview(key);
    note("Ready to publish when you press Save.");
  }

  /* A stable, lowercase target filename per upload kind so the real GitHub
     file is overwritten in place (no old-photo flash). */
  function targetImageName(key, index) {
    const base = {
      mediaHero: "hero",
      mediaAbout: "about-us",
      mediaTesti: "testimonial-1",
      revAvatar: "review-avatar",
      dest: "destination",
      deal: "deal-banner",
    }[key];
    if (!base) return "image";
    return index === 0 ? base : base + "-" + (index + 1);
  }

  async function uploadPending(key) {
    const list = pendingUploads[key] || [];
    if (!list.length) return [];
    const urls = [];
    let index = 0;
    let failed = 0;
    let firstError = null;
    for (const item of list) {
      const target = targetImageName(key, index);
      index++;
      if (item.url) {
        urls.push(item.url);
        continue;
      }
      try {
        const url = await window.GT_API.uploadFile(
          item.file || item,
          item.dataUrl,
          "images/" + target + ".webp",
        );
        urls.push(url);
      } catch (err) {
        failed++;
        if (!firstError) firstError = err;
      }
    }
    /* Never let a failed upload look like a successful publish: stop the form
       save and show the real reason from the Worker. */
    if (failed) {
      const reason = firstError && firstError.message ? firstError.message : firstError;
      note(
        "Upload failed: " + reason,
        true,
      );
      throw firstError instanceof Error
        ? firstError
        : new Error(String(reason || "Upload failed."));
    }
    return urls;
  }

  function bindUploadInput(id) {
    const el = $(id);
    if (!el) return;
    const key = uploadKeyFor(id);
    el.addEventListener("change", (e) => {
      if (blockIfSlotLocked(key)) {
        e.preventDefault();
        e.stopPropagation();
        el.value = "";
        return;
      }
      if (
        key === "offerVideo" ||
        key === "mediaHero" ||
        key === "mediaAbout" ||
        key === "mediaTesti" ||
        key === "revAvatar"
      ) {
        pendingUploads[key] = [];
      }
      handleUploadPick(key, e.target.files);
    });
    if (SLOT_LOCK[key]) {
      el.addEventListener("click", (e) => {
        if (!slotHasMedia(key)) return;
        e.preventDefault();
        e.stopPropagation();
        el.value = "";
        openSlotPopup(SLOT_HELP_NOTE);
      });
      ["dragenter", "dragover", "drop"].forEach((evt) => {
        el.addEventListener(evt, (e) => {
          if (!slotHasMedia(key)) return;
          e.preventDefault();
          e.stopPropagation();
          if (evt === "drop") blockIfSlotLocked(key);
        });
      });
    }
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

    $("dest-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector("button[type=submit]");
      if (btn) btn.disabled = true;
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
              : ["./images/hero.webp"],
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
        note("Save failed: " + (err && err.message ? err.message : err), true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $("deal-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector("button[type=submit]");
      if (btn) btn.disabled = true;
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
        note("Save failed: " + (err && err.message ? err.message : err), true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $("rev-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector("button[type=submit]");
      if (btn) btn.disabled = true;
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
        note("Save failed: " + (err && err.message ? err.message : err), true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $("search-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        readSearchForm();
        await autoSave("Search links saved.");
      } catch (err) {
        note("Save failed: " + (err && err.message ? err.message : err), true);
      }
    });

    const offerForm = $("offer-form");
    if (offerForm)
      offerForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = offerForm.querySelector("button[type=submit]");
        if (btn) btn.disabled = true;
        try {
          readOfferMedia();
          const urls = await uploadPending("offerVideo");
          if (urls.length) {
            SITE.offerSection.videoUrl = urls[0];
            pendingUploads.offerVideo = [{ url: urls[0], isVideo: true }];
            renderUploadPreview("offer");
          }
          const oen = $("offer-enabled");
          SITE.offerSection.enabled = !oen || oen.value !== "off";
          await autoSave("Offer saved.");
          paintAllSlotLocks();
        } catch (err) {
          note(
            "Save failed: " + (err && err.message ? err.message : err),
            true,
          );
        } finally {
          if (btn) btn.disabled = false;
        }
      });

    /* Bind the single Delete button per media slot (Hero, About,
       Testimonial, Offer). */
    bindSlotDeletes();

    /* Keep Delete / file selection / Save re-enabled once a delete finishes,
       even if the publish step fails, so a new file can be picked right away. */
    ["offer-form", "media-form"].forEach((formId) => {
      const form = $(formId);
      if (!form) return;
      form.addEventListener("gt:slot-unlocked", () => {
        const submit = form.querySelector("button[type=submit]");
        if (submit) submit.disabled = false;
        form.querySelectorAll(".slot-delete-btn").forEach((btn) => {
          btn.disabled = false;
        });
        form.querySelectorAll("input[type=file]").forEach((inp) => {
          inp.disabled = false;
        });
      });
    });

    const mediaForm = $("media-form");
    if (mediaForm)
      mediaForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = mediaForm.querySelector("button[type=submit]");
        if (btn) btn.disabled = true;
        try {
          readOfferMedia();
          const hero = await uploadPending("mediaHero");
          if (hero.length && hero[0]) {
            SITE.hero.backgroundImage = hero[0];
            /* Clear the pending list so a later Save keeps the saved URL. */
            pendingUploads.mediaHero = [{ url: hero[0] }];
          }
          const about = await uploadPending("mediaAbout");
          if (about.length && about[0]) {
            SITE.aboutUs.rightImage = about[0];
            pendingUploads.mediaAbout = [{ url: about[0] }];
          }
          const testi = await uploadPending("mediaTesti");
          if (testi.length && testi[0]) {
            SITE.testimonials.featuredVideo =
              SITE.testimonials.featuredVideo || {};
            SITE.testimonials.featuredVideo.image = testi[0];
            pendingUploads.mediaTesti = [{ url: testi[0] }];
          }
          await autoSave("Media and offer saved.");
          /* Preview the new hero photo immediately in the form. */
          renderUploadPreview("mediaHero");
          renderUploadPreview("mediaAbout");
          renderUploadPreview("mediaTesti");
          paintAllSlotLocks();
        } catch (err) {
          note(
            "Save failed: " + (err && err.message ? err.message : err),
            true,
          );
        } finally {
          if (btn) btn.disabled = false;
        }
      });

    const socialForm = $("social-form");
    if (socialForm)
      socialForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const raw = {
          instagram: $("social-instagram").value.trim(),
          facebook: $("social-facebook").value.trim(),
          tiktok: $("social-tiktok").value.trim(),
          whatsapp: $("social-whatsapp").value.trim(),
        };
        const clean = window.GT_API.cleanSocialUrl;
        const bad = Object.keys(raw).find((k) => raw[k] && !clean(raw[k]));
        if (bad) {
          note(
            "Social links must be a full https:// address (example: https://instagram.com/yourname).",
            true,
          );
          return;
        }
        const links = {};
        Object.keys(raw).forEach((k) => {
          if (raw[k]) links[k] = clean(raw[k]);
        });
        try {
          const res = await window.GT_API.saveSocialLinks(links);
          /* Reflect the cleaned URLs (tracking params removed) back in the fields. */
          ["instagram", "facebook", "tiktok", "whatsapp"].forEach((k) => {
            const el = $("social-" + k);
            if (el) el.value = links[k] || "";
          });
          const saved = (res && res.links) || links;
          ensureShape();
          SITE.social = saved;
          if (window.GT && window.GT.applyFooterSocialLinks)
            window.GT.applyFooterSocialLinks(saved);
          if (window.GT && window.GT.syncBrandSameAs)
            window.GT.syncBrandSameAs(saved);
          await autoSave("Social links saved.");
        } catch (ex) {
          note(
            "Could not save social links: " +
              (ex && ex.message ? ex.message : ex),
            true,
          );
        }
      });

    $("brand-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        SITE.footer.brandName = $("brand-name").value;
        SITE.footer.tagline = $("brand-tagline").value;
        SITE.footer.copyright = $("brand-copy").value;
        await autoSave("Branding saved.");
      } catch (err) {
        note("Save failed: " + (err && err.message ? err.message : err), true);
      }
    });

    const workerForm = $("worker-form");
    if (workerForm)
      workerForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const raw = $("worker-url").value.trim();
        if (raw && !/^https:\/\//i.test(raw)) {
          note("Worker URL must start with https://", true);
          return;
        }
        const url = window.GT_API.setWorkerUrl(raw);
        $("worker-url").value = url;
        paintProvider();
        note(url ? "Worker URL saved." : "Worker URL cleared.");
      });

    const notifForm = $("notif-form");
    if (notifForm)
      notifForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const sender = $("notif-sender").value.trim();
        const clientEmail = $("notif-client-email").value.trim();
        if (sender && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(sender)) {
          note("Please enter a valid sender email.", true);
          return;
        }
        if (clientEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clientEmail)) {
          note("Please enter a valid client email.", true);
          return;
        }
        try {
          await window.GT_API.saveEmails({ sender, clientEmail });
          if (clientEmail) $("notif-client-email").value = "";
          await paintEmails();
          note("Email settings saved.");
        } catch (err) {
          note(
            "Save failed: " + (err && err.message ? err.message : err),
            true,
          );
        }
      });

    const storageDel = $("storage-delete-selected");
    if (storageDel)
      storageDel.addEventListener("click", async () => {
        const picked = document.querySelector(
          "input[name='storage-record']:checked",
        );
        if (!picked) {
          note("Select a record to delete first.", true);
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
          note(
            "Delete failed: " + (err && err.message ? err.message : err),
            true,
          );
        }
      });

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
        note(
          "Export failed: " + (err && err.message ? err.message : err),
          true,
        );
      }
    });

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

  /* ---------- Emails ---------- */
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
          note(
            "Delete failed: " + (err && err.message ? err.message : err),
            true,
          );
        }
      }),
    );
  }

  /* ---------- Contact messages ---------- */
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
          note(
            "Delete failed: " + (err && err.message ? err.message : err),
            true,
          );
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
            true,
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
          note(
            "Delete failed: " + (err && err.message ? err.message : err),
            true,
          );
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

  /* ---------- Range buttons on the traffic panel ---------- */
  function bindRanges() {
    const wrap = document.querySelector(".range-btns");
    if (!wrap || wrap.__gtBound) return;
    wrap.__gtBound = true;
    wrap.addEventListener("click", (e) => {
      const btn = e.target.closest ? e.target.closest("[data-range]") : null;
      if (!btn) return;
      dashboardRange = btn.getAttribute("data-range") || "today";
      wrap
        .querySelectorAll("[data-range]")
        .forEach((b) => b.classList.toggle("active", b === btn));
      if (lastStats) paintTrafficChart(lastStats);
    });
  }

  /* ---------- Boot: exactly once, no reloads ---------- */
  async function boot() {
    document.body.classList.add("admin-mode");
    bindLogout();
    bindNav();
    bindForms();
    bindDrawer();
    bindRanges();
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
