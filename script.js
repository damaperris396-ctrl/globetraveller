/* ==========================================================================
   Globe Traveller - Front-end (content + affiliate bridge + analytics)
   - Content loads from the GitHub published data/site.json (via store.js),
     with a pre-paint local cache and data.json fallback so hero copy and
     every heading paint instantly, even offline.
   - Hero search redirects to admin-configured affiliate URLs.
   - Logs pageviews, Book Now clicks and live heartbeats locally.
   - Minimal JS: one delegated click listener for dynamic cards, native CSS
     transitions, no third-party SDK at boot.
   ========================================================================== */
(function () {
  "use strict";

  let SITE = null;
  let allDestinationData = [];
  let carouselTimers = [];
  /* Footer social state: declared up here (with the other module state) so
     boot() -> paintSections() -> setupFooterSection() -> applySocialLinks()
     can never read fetchedSocial before it is initialized. */
  let socialsFetched = false;
  let fetchedSocial = null;
  let heroState = {
    tab: "holiday",
    checkin: null,
    checkout: null,
    adults: 2,
    children: 0,
  };
  /* Hero paint state: declared before boot() runs (TDZ safety) so the very
     first synchronous applyHeroImage() call can update it. */
  let heroPaintToken = 0;

  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", boot);
  else boot();

  /* Landing rule: visiting the homepage always starts at the very top.
     No forced hash jump and no auto-redirect to login/admin. */
  (function ensureTopOnLanding() {
    try {
      if (!/index\.html$|\/$/.test(location.pathname) && location.pathname !== "/") return;
      if (location.hash) {
        history.replaceState(null, "", location.pathname + location.search);
      }
      if ("scrollRestoration" in history) history.scrollRestoration = "manual";
      if (window.scrollY !== 0) window.scrollTo(0, 0);
    } catch (e) {}
  })();

  async function boot() {
    initNavigationSlider();
    initStickyNavbar();
    initNavCta();
    initLoginModal();

    function paintSections(site, opts) {
      SITE = site || {};
      /* applyHeroFromData=false for the bundled data.json seed: the seed's
         hero URL is never painted; only the cached value (head script) or the
         fresh data/site.json decides the hero photo. */
      setupHeroSection(SITE.hero, !(opts && opts.skipHeroImage));
      setupWhoWeAreSection(SITE.whoWeAre);
      setupAchievementsSection(SITE.achievements);
      setupDealsSection(SITE.deals);
      setupDestinationSection(SITE.destinations);
      setupAboutSection(SITE.aboutUs);
      setupTestimonialsSection(SITE.testimonials);
      setupOfferSection(SITE.offerSection);
      setupFooterSection(SITE.footer);
    }

    /* Zero old-photo flash: the head script already painted the cached hero
       URL. Paint the cached site snapshot FIRST (repeat visits match the
       latest saved media before any network wait), then fetch the fresh
       data/site.json and repaint only if it differs. */
    const cached = window.GT && window.GT.getCachedSite ? window.GT.getCachedSite() : null;
    if (cached && typeof cached === "object") {
      paintSections(cached);
    } else {
      /* First-ever visit with no cache yet: show the deep backdrop tone and
         wait for data/site.json instead of painting a hardcoded old photo. */
      applyHeroImage("");
    }

    let seed = null;
    try {
      const r = await fetch("data.json", { cache: "no-store" });
      if (r.ok) seed = await r.json();
    } catch {}
    if (!cached) paintSections(seed || {}, { skipHeroImage: true });
    if (document.querySelector("#hero-badge .badge-text"))
      document.querySelector("#hero-badge .badge-text").textContent =
        ((cached || seed) && (cached || seed).hero && (cached || seed).hero.badgeText) ||
        "Top destinations worldwide";
    initTracker();

    try {
      const res =
        window.GT && window.GT.loadSiteData
          ? await window.GT.loadSiteData()
          : null;
      if (res && res.data) {
        /* Persist the hero URL from the fresh data/site.json immediately: ""
           keeps the hero hidden, a new URL is saved for the next zero-blink
           reload. Then repaint every section only when the data changed. */
        const nextHero =
          res.data.hero && typeof res.data.hero.backgroundImage === "string"
            ? res.data.hero.backgroundImage.trim()
            : "";
        applyHeroImage(nextHero);
        /* Hero background video is driven only from data.hero.backgroundVideo
           and only inside the hero wrapper (never the footer). */
        const nextHeroVideo =
          res.data.hero && typeof res.data.hero.backgroundVideo === "string"
            ? res.data.hero.backgroundVideo.trim()
            : res.data.hero && res.data.hero.videoUrl
              ? String(res.data.hero.videoUrl).trim()
              : "";
        applyHeroVideo(nextHeroVideo);
        if (JSON.stringify(res.data) !== JSON.stringify(cached || seed)) {
          paintSections(res.data, { skipHeroImage: true });
        }
      }
    } catch (e) {
      console.warn("Content refresh skipped:", e);
    }
    notifyNewItems();
  }

  /* ---------------- Sticky navbar ---------------- */
  function initStickyNavbar() {
    const header = document.querySelector(".site-header");
    if (!header) return;
    let scrolled = null;
    let rafId = 0;
    const apply = () => {
      rafId = 0;
      const next = window.scrollY > 20;
      /* Only touch the DOM when the state actually flips. */
      if (next !== scrolled) {
        scrolled = next;
        header.classList.toggle("scrolled", next);
      }
    };
    const onScroll = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(apply);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    apply();
  }

  /* ---------------- Navigation pill ---------------- */
  function initNavigationSlider() {
    const navLinks = document.querySelectorAll(".nav-link");
    const activePill = document.querySelector(".nav-active-pill");
    function updatePill(activeLink) {
      if (!activeLink || !activePill) return;
      activePill.style.width = activeLink.offsetWidth + "px";
      activePill.style.left = activeLink.offsetLeft + "px";
    }
    const def = document.querySelector(".nav-link.active");
    setTimeout(() => updatePill(def), 150);
    navLinks.forEach((link) => {
      link.addEventListener("click", () => {
        navLinks.forEach((l) => l.classList.remove("active"));
        link.classList.add("active");
        updatePill(link);
      });
    });
    let pillRaf = 0;
    window.addEventListener(
      "resize",
      () => {
        if (pillRaf) return;
        pillRaf = requestAnimationFrame(() => {
          pillRaf = 0;
          updatePill(document.querySelector(".nav-link.active"));
        });
      },
      { passive: true },
    );
  }

  /* ---------------- HERO ---------------- */
  /* The hero photo URL is persisted in localStorage ("gt_hero_bg_cache") on
     every data/site.json load (and "" when the admin deletes it) so the
     synchronous head script can paint the exact same URL through the
     --gt-hero-bg custom property before first paint on the next reload. */
  const HERO_CACHE_KEY = "gt_hero_bg_cache";
  const HERO_CSS_VAR = "--gt-hero-bg";

  function readCachedHeroUrl() {
    try {
      const url = (localStorage.getItem(HERO_CACHE_KEY) || "").trim();
      return url;
    } catch (e) {
      return "";
    }
  }

  function storeCachedHeroUrl(url) {
    try {
      localStorage.setItem(HERO_CACHE_KEY, String(url || ""));
    } catch (e) {}
  }

  function setHeroCssVar(url) {
    try {
      document.documentElement.style.setProperty(
        HERO_CSS_VAR,
        url ? "url(" + JSON.stringify(url) + ")" : "none",
      );
    } catch (e) {}
  }

  /* Remove any stale ./images/hero.* preload link so the browser stops
     downloading a deleted or replaced hero file. No-op when none exists. */
  function dropStaleHeroPreload() {
    document
      .querySelectorAll('link[rel="preload"][as="image"]')
      .forEach((link) => {
        const href = link.getAttribute("href") || "";
        if (/\/images\/hero\.[a-z0-9]+(\?|#|$)/i.test(href)) link.remove();
      });
  }

  function hideHeroPhoto(crawlImg) {
    setHeroCssVar("");
    dropStaleHeroPreload();
    if (crawlImg) {
      crawlImg.removeAttribute("src");
      crawlImg.hidden = true;
    }
  }

  function applyHeroImage(src) {
    const wrapper = document.getElementById("hero-wrapper");
    if (!wrapper) return;
    const crawlImg = wrapper.querySelector(".hero-crawl-img");
    const value = String(src == null ? "" : src).trim();
    /* Save the exact string ("" for deleted, URL for uploaded) so the next
       reload paints zero-blink from the head script's cached value. */
    storeCachedHeroUrl(value);
    const token = ++heroPaintToken;
    /* Explicitly deleted hero photo (empty string in data/site.json): remove
       the photo entirely instead of falling back to a stale/default image. */
    if (!value) {
      hideHeroPhoto(crawlImg);
      return;
    }
    const original = value;
    let heroImg = /\.(jpe?g|png)$/i.test(original)
      ? original.replace(/\.(jpe?g|png)$/i, ".webp")
      : original;
    /* Already painted with this exact URL (by the head script via
       --gt-hero-bg, or by an earlier pass): only sync the crawl img, no
       visual change, no flicker. */
    const painted =
      window.__gtInitialHeroBg === heroImg ||
      window.__gtInitialHeroBg === value ||
      (document.documentElement.style.getPropertyValue(HERO_CSS_VAR) || "").indexOf(heroImg) !== -1;
    if (painted) {
      if (crawlImg && crawlImg.getAttribute("src") !== heroImg) {
        crawlImg.hidden = false;
        crawlImg.src = heroImg;
      }
      storeCachedHeroUrl(value);
      window.__gtInitialHeroBg = heroImg;
      return;
    }
    setHeroCssVar(heroImg);
    dropStaleHeroPreload();
    if (crawlImg) {
      crawlImg.hidden = false;
      crawlImg.src = heroImg;
    }
    /* If the .jpg/.png fallback fails, retry the exact original URL. */
    if (heroImg !== original) {
      const probe = new Image();
      probe.decoding = "async";
      probe.onerror = () => {
        if (token !== heroPaintToken) return;
        setHeroCssVar(original);
        if (crawlImg) crawlImg.src = original;
      };
      probe.src = heroImg;
    }
    window.__gtInitialHeroBg = heroImg;
  }

  /* Hero background video (data.hero.backgroundVideo) lives strictly inside
     #hero-wrapper. Empty/deleted video: drop src and hide. The hero PHOTO
     (.hero-crawl-img / --gt-hero-bg) is managed separately by applyHeroImage. */
  function applyHeroVideo(src) {
    const wrapper = document.getElementById("hero-wrapper");
    if (!wrapper) return;
    const video = wrapper.querySelector(".hero-crawl-video");
    if (!video) return;
    const value = String(src == null ? "" : src).trim();
    if (!value) {
      if (video.getAttribute("src")) {
        video.removeAttribute("src");
        try {
          video.load();
        } catch (e) {}
      }
      video.hidden = true;
      return;
    }
    if (video.getAttribute("src") !== value) video.src = value;
    video.hidden = false;
    try {
      const p = video.play();
      if (p && p.catch) p.catch(() => {});
    } catch (e) {}
  }

  function setupHeroSection(heroData, applyImage) {
    if (!heroData) {
      if (applyImage !== false) applyHeroImage(readCachedHeroUrl());
      applyHeroVideo("");
      return;
    }
    if (applyImage !== false) applyHeroImage(heroData.backgroundImage);
    applyHeroVideo(heroData.backgroundVideo);
    const badge = document.querySelector("#hero-badge .badge-text");
    if (badge && heroData.badgeText)
      badge.textContent = heroData.badgeText;
    const titleEl = document.getElementById("hero-title");
    if (titleEl && (heroData.titleLine1 || heroData.titleLine2))
      titleEl.innerHTML =
        escapeHtml(heroData.titleLine1 || "") +
        "<br>" +
        escapeHtml(heroData.titleLine2 || "");
    const descEl = document.getElementById("hero-desc");
    if (descEl && heroData.description) descEl.textContent = heroData.description;
    initBookingFormLogic();
  }

  function initBookingFormLogic() {
    initTabSlider();
    initPlaceholderAnimation();
    initTravelDateFields();
    initGuestsPopupLogic();
    initHeroSearch();
  }

  function initTabSlider() {
    const tabBtns = document.querySelectorAll(".tab-btn");
    const pill = document.querySelector(".tab-active-pill");
    if (!tabBtns.length || tabBtns[0].__gtTabBound) {
      if (pill) setTimeout(() => update(document.querySelector(".tab-btn.active")), 100);
      return;
    }
    tabBtns[0].__gtTabBound = true;
    function update(active) {
      if (!active || !pill) return;
      pill.style.width = active.offsetWidth + "px";
      pill.style.left = active.offsetLeft + "px";
      tabBtns.forEach((t) =>
        t.setAttribute("aria-selected", t === active ? "true" : "false"),
      );
    }
    const def = document.querySelector(".tab-btn.active");
    setTimeout(() => update(def), 100);
    tabBtns.forEach((tab) => {
      tab.addEventListener("click", (e) => {
        e.preventDefault();
        tabBtns.forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        heroState.tab = tab.getAttribute("data-tab") || "holiday";
        update(tab);
      });
    });
    let resizeRaf = 0;
    window.addEventListener(
      "resize",
      () => {
        if (resizeRaf) return;
        resizeRaf = requestAnimationFrame(() => {
          resizeRaf = 0;
          update(document.querySelector(".tab-btn.active"));
        });
      },
      { passive: true },
    );
    const active = document.querySelector(".tab-btn.active");
    if (active) heroState.tab = active.getAttribute("data-tab") || "holiday";
  }

  function initPlaceholderAnimation() {
    const input = document.getElementById("destination-input");
    if (!input || input.__gtTypeBound) return;
    input.__gtTypeBound = true;
    if (
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const places = ["Kashmir", "Ladakh", "Kerala", "Goa", "Bali", "Dubai"];
    let placeIdx = 0,
      charIdx = 0,
      isDeleting = false,
      speed = 150;
    (function typeEffect() {
      const current = places[placeIdx];
      if (isDeleting) {
        charIdx--;
        speed = 60;
      } else {
        charIdx++;
        speed = 130;
      }
      input.placeholder = "e.g. " + current.substring(0, charIdx);
      if (!isDeleting && charIdx === current.length) {
        speed = 1600;
        isDeleting = true;
      } else if (isDeleting && charIdx === 0) {
        isDeleting = false;
        placeIdx = (placeIdx + 1) % places.length;
        speed = 350;
      }
      setTimeout(typeEffect, speed);
    })();
  }

  /* ---------------- Travel date fields (departure + return) ----------------
     Native date inputs so the browser calendar opens from a click anywhere on
     the field or the calendar icon. Departure min = today, return min = departure. */
  function initTravelDateFields() {
    const dep = document.getElementById("departure-date");
    const ret = document.getElementById("return-date");
    const depText = document.getElementById("checkin-text");
    const retText = document.getElementById("checkout-text");
    const depTrigger = document.getElementById("checkin-trigger");
    const retTrigger = document.getElementById("checkout-trigger");
    if (!dep || !ret || dep.__gtDateBound) return;
    dep.__gtDateBound = true;

    const todayISO = toISODate(new Date());
    dep.min = todayISO;
    ret.min = todayISO;

    const MONTHS_SHORT = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

    function parseISO(v) {
      if (!v) return null;
      const parts = String(v).split("-").map(Number);
      if (parts.length !== 3 || parts.some(isNaN)) return null;
      const d = new Date(parts[0], parts[1] - 1, parts[2]);
      return isNaN(d.getTime()) ? null : d;
    }
    function fmt(d) {
      if (!d) return "Select Date";
      return (
        DAYS[d.getDay()] +
        ", " +
        String(d.getDate()).padStart(2, "0") +
        " " +
        MONTHS_SHORT[d.getMonth()] +
        " " +
        d.getFullYear()
      );
    }
    function paint() {
      if (depText) depText.textContent = fmt(parseISO(dep.value));
      if (retText) retText.textContent = fmt(parseISO(ret.value));
    }

    function openPicker(input) {
      if (!input) return;
      try {
        if (typeof input.showPicker === "function") input.showPicker();
        else input.focus();
      } catch {
        input.focus();
      }
    }

    dep.addEventListener("change", () => {
      const d = parseISO(dep.value);
      if (!d) return;
      if (d < new Date(todayISO + "T00:00:00")) dep.value = todayISO;
      ret.min = dep.value;
      if (ret.value && ret.value < dep.value) ret.value = "";
      heroState.checkin = parseISO(dep.value);
      heroState.checkout = parseISO(ret.value);
      paint();
      if (!ret.value) setTimeout(() => openPicker(ret), 250);
    });

    ret.addEventListener("change", () => {
      if (ret.value && dep.value && ret.value < dep.value) {
        ret.value = "";
        showToast("Return date cannot be before the departure date.");
      }
      heroState.checkin = parseISO(dep.value);
      heroState.checkout = parseISO(ret.value);
      paint();
    });

    dep.addEventListener("focus", () => openPicker(dep));
    ret.addEventListener("focus", () => openPicker(ret));

    if (depTrigger)
      depTrigger.addEventListener("click", (e) => {
        e.preventDefault();
        openPicker(dep);
      });
    if (retTrigger)
      retTrigger.addEventListener("click", (e) => {
        e.preventDefault();
        openPicker(ret);
      });

    dep.value = todayISO;
    const plus3 = new Date();
    plus3.setDate(plus3.getDate() + 3);
    ret.min = todayISO;
    ret.value = toISODate(plus3);
    heroState.checkin = parseISO(dep.value);
    heroState.checkout = parseISO(ret.value);
    paint();
  }

  function initGuestsPopupLogic() {
    const trigger = document.getElementById("guests-trigger");
    const popup = document.getElementById("guest-popup");
    const applyBtn = document.getElementById("apply-guests");
    const textDisplay = document.getElementById("guests-text");
    if (!trigger || !popup || trigger.__gtGuestsBound) return;
    trigger.__gtGuestsBound = true;
    let adults = 2,
      children = 0;
    const adultCount = document.getElementById("adult-count");
    const childCount = document.getElementById("child-count");

    trigger.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      popup.classList.toggle("show");
    });
    document.addEventListener("click", (e) => {
      if (!popup.contains(e.target) && !trigger.contains(e.target))
        popup.classList.remove("show");
    });
    function ui() {
      if (adultCount) adultCount.textContent = adults;
      if (childCount) childCount.textContent = children;
    }
    function bind(id, fn) {
      const el = document.getElementById(id);
      if (el)
        el.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          fn();
        });
    }
    bind("adult-inc", () => {
      adults = Math.min(16, adults + 1);
      ui();
    });
    bind("adult-dec", () => {
      if (adults > 1) adults--;
      ui();
    });
    bind("child-inc", () => {
      children = Math.min(10, children + 1);
      ui();
    });
    bind("child-dec", () => {
      if (children > 0) children--;
      ui();
    });
    if (applyBtn)
      applyBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        heroState.adults = adults;
        heroState.children = children;
        if (textDisplay) {
          textDisplay.textContent =
            adults +
            " Adult" +
            (adults > 1 ? "s" : "") +
            ", " +
            children +
            " Child" +
            (children === 1 ? "" : "ren");
        }
        popup.classList.remove("show");
      });
  }

  function toISODate(d) {
    if (!(d instanceof Date) || isNaN(d.getTime())) return "";
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function buildAffiliateUrl(base, q, ci, co) {
    if (!base || base === "#") return "";
    const params = { q: encodeURIComponent(q || "travel") };
    const ciStr = toISODate(ci);
    const coStr = toISODate(co);
    let url = base;
    if (url.indexOf("{q}") !== -1) url = url.split("{q}").join(params.q);
    else url += (url.indexOf("?") === -1 ? "?" : "&") + "ss=" + params.q;
    if (ciStr)
      url += (url.indexOf("?") === -1 ? "?" : "&") + "checkin=" + ciStr;
    if (coStr) url += "&checkout=" + coStr;
    return url;
  }

  /* ---------------- Hero search → affiliate redirect ---------------- */
  function affiliateSettings() {
    const s = (SITE && SITE.settings) || {};
    const d = (window.GT_CONFIG || {}).affiliateDefaults || {};
    return {
      holiday: s.affiliateHoliday || d.holiday || "",
      flight: s.affiliateFlight || d.flight || "",
      hotels: s.affiliateHotels || d.hotels || "",
    };
  }
  function initHeroSearch() {
    const form = document.getElementById("hero-search-form");
    if (!form || form.__gtSearchBound) return;
    form.__gtSearchBound = true;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (
        heroState.checkin &&
        heroState.checkout &&
        heroState.checkout < heroState.checkin
      ) {
        showToast(
          "Check-out must be on or after check-in - please pick again.",
        );
        return;
      }
      const q =
        (document.getElementById("destination-input").value || "").trim() ||
        "travel";
      const urls = affiliateSettings();
      const base = urls[heroState.tab] || urls.holiday;
      const url = buildAffiliateUrl(
        base,
        q,
        heroState.checkin,
        heroState.checkout,
      );
      if (!url) {
        showToast(
          "Search partner link is not configured yet - set it in Admin > Hero Search Links.",
        );
        return;
      }
      window.GT.logVisit({
        type: "search",
        target: heroState.tab + ":" + q,
        country: (window.__gt_geo || {}).country,
        countryCode: (window.__gt_geo || {}).countryCode,
        city: (window.__gt_geo || {}).city,
      });
      window.open(url, "_blank", "noopener,noreferrer");
    });
  }

  /* ---------------- Optional traveller login + admin handoff ---------------- */
  const SESSION_KEY = () =>
    ((window.GT_CONFIG || {}).localKeys || {}).session || "gt_session_v1";
  const USER_ONLY = "gt_user_session_v1";

  function getSession() {
    try {
      return JSON.parse(localStorage.getItem(USER_ONLY) || "null");
    } catch {
      return null;
    }
  }
  function setUserSession(user) {
    try {
      localStorage.setItem(USER_ONLY, JSON.stringify(user));
    } catch {}
  }
  function clearSession() {
    try {
      localStorage.removeItem(USER_ONLY);
      localStorage.removeItem(SESSION_KEY());
    } catch {}
  }

  function isBlank(v) {
    return !v || String(v).trim().length === 0;
  }
  function sanitizeInput(v) {
    return String(v == null ? "" : v)
      .replace(/[\u0000-\u001F\u007F]/g, "")
      .replace(/[<>]/g, "")
      .trim();
  }
  function isValidEmail(v) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || ""));
  }
  function isStrongPassword(v) {
    const s = String(v || "");
    return s.length >= 8 && /[A-Za-z]/.test(s) && /[0-9]/.test(s);
  }
  function setModalError(msg) {
    const err = document.getElementById("gt-login-error");
    if (!err) return;
    err.textContent = msg || "";
    err.hidden = !msg;
  }

  function initNavCta() {
    const btn = document.getElementById("nav-cta-btn");
    if (!btn) return;
    const content = btn.querySelector(".btn-content");
    const session = getSession();

    function paintLoggedIn(user) {
      if (content) content.textContent = "Logout";
      btn.classList.add("is-logged-in");
      btn.setAttribute("aria-label", "Logout");
      if (user && user.email) btn.setAttribute("title", "Signed in");
    }
    function paintLoggedOut() {
      if (content) content.textContent = "Get Started";
      btn.classList.remove("is-logged-in");
      btn.setAttribute("aria-label", "Get Started");
      btn.removeAttribute("title");
    }
    window.__gtPaintNav = (user) =>
      user && user.email ? paintLoggedIn(user) : paintLoggedOut();

    if (session && session.email) paintLoggedIn(session);
    else paintLoggedOut();

    btn.addEventListener("click", async () => {
      const s = getSession();
      if (s && s.email) {
        clearSession();
        paintLoggedOut();
        try {
          if (window.GT && window.GT.logoutSubscriber) {
            await window.GT.logoutSubscriber(s.email);
          }
        } catch {}
        showToast(
          "You are logged out. You can still browse and book any trip.",
        );
        return;
      }
      openLoginModal();
    });
  }

  /* ---------- Modal tabs ---------- */
  let activeAuthTab = "signup";

  function setAuthTab(tab) {
    const next = tab === "login" ? "login" : "signup";
    activeAuthTab = next;
    document.querySelectorAll("[data-auth-tab]").forEach((t) => {
      const on = t.getAttribute("data-auth-tab") === next;
      t.classList.toggle("active", on);
      t.setAttribute("aria-selected", on ? "true" : "false");
    });
    const signupPanel = document.getElementById("gt-panel-signup");
    const loginPanel = document.getElementById("gt-panel-login");
    if (signupPanel) signupPanel.hidden = next !== "signup";
    if (loginPanel) loginPanel.hidden = next !== "login";
    const title = document.getElementById("login-modal-title");
    if (title)
      title.textContent = next === "login" ? "Welcome Back" : "Get Started";
    const submit = document.getElementById("gt-auth-submit");
    if (submit)
      submit.textContent = next === "login" ? "Login" : "Create Account";
    setModalError("");
    document
      .querySelectorAll("#gt-auth-form input[id^='gt-signup-']")
      .forEach((el) => {
        el.required = next === "signup";
      });
    document
      .querySelectorAll("#gt-auth-form input[id^='gt-login-']")
      .forEach((el) => {
        el.required = next === "login";
      });
    const first = document.getElementById(
      next === "login" ? "gt-login-user" : "gt-signup-name",
    );
    if (first) setTimeout(() => first.focus(), 40);
  }

  function openLoginModal() {
    const modal = document.getElementById("login-modal");
    if (!modal) return;
    const form = document.getElementById("gt-auth-form");
    if (form) form.reset();
    setModalError("");
    setAuthTab(activeAuthTab);
    modal.classList.add("show");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    const first = document.getElementById(
      activeAuthTab === "login" ? "gt-login-user" : "gt-signup-name",
    );
    if (first) setTimeout(() => first.focus(), 60);
  }

  function closeLoginModal() {
    const modal = document.getElementById("login-modal");
    if (!modal) return;
    modal.classList.remove("show");
    modal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  }

  function initLoginModal() {
    const modal = document.getElementById("login-modal");
    if (!modal) return;
    const closeBtn = document.getElementById("login-modal-close");
    if (closeBtn) closeBtn.addEventListener("click", closeLoginModal);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeLoginModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeLoginModal();
    });

    document.querySelectorAll("[data-auth-tab]").forEach((t) => {
      t.addEventListener("click", () =>
        setAuthTab(t.getAttribute("data-auth-tab")),
      );
    });

    const form = document.getElementById("gt-auth-form");
    if (!form) return;
    const submitBtn = document.getElementById("gt-auth-submit");

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (activeAuthTab === "signup") await handleSignup(form, submitBtn);
      else await handleLogin(form, submitBtn);
    });

    document.querySelectorAll(".gt-pass-toggle").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        const wrap = btn.closest(".gt-pass-wrap");
        if (!wrap) return;
        const input = wrap.querySelector("input");
        if (!input) return;
        const isHidden = input.type === "password";
        input.type = isHidden ? "text" : "password";
        btn.setAttribute(
          "aria-label",
          isHidden ? "Hide password" : "Show password",
        );
        const svg = btn.querySelector("svg");
        if (svg) {
          if (isHidden) {
            svg.innerHTML =
              '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>';
          } else {
            svg.innerHTML =
              '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>';
          }
        }
      });
    });
  }

  async function handleSignup(form, submitBtn) {
    const nameEl = document.getElementById("gt-signup-name");
    const emailEl = document.getElementById("gt-signup-email");
    const passEl = document.getElementById("gt-signup-pass");
    const name = sanitizeInput(nameEl ? nameEl.value : "");
    const email = sanitizeInput(emailEl ? emailEl.value : "").toLowerCase();
    const password = passEl ? passEl.value : "";

    if (isBlank(name) || isBlank(email) || isBlank(password)) {
      setModalError("Please fill in every field.");
      return;
    }
    if (name.length < 2) {
      setModalError("Please enter your full name.");
      return;
    }
    if (!isValidEmail(email)) {
      setModalError("Please enter a valid email address.");
      return;
    }
    if (!isStrongPassword(password)) {
      setModalError(
        "Password must be at least 8 characters and include a letter and a number.",
      );
      return;
    }

    if (submitBtn) submitBtn.disabled = true;
    setModalError("");
    try {
      const existing =
        window.GT && window.GT.findSubscriber
          ? await window.GT.findSubscriber(email)
          : null;
      if (existing) {
        setModalError(
          "An account with this email already exists. Please log in.",
        );
        return;
      }
      await window.GT.addSubscriber(email, name, password);
      setUserSession({ email, name, ts: new Date().toISOString() });
      form.reset();
      closeLoginModal();
      if (window.__gtPaintNav) window.__gtPaintNav(getSession());
      showToast("Welcome, " + name + ". You are now subscribed for new trips.");
    } catch (err) {
      console.warn("Signup failed:", err);
      setModalError("Could not create the account. Please try again.");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.style.opacity = "1";
      }
    }
  }

  async function handleLogin(form, submitBtn) {
    const userEl = document.getElementById("gt-login-user");
    const passEl = document.getElementById("gt-login-pass");
    const identifier = sanitizeInput(userEl ? userEl.value : "");
    const password = passEl ? passEl.value : "";
    const genericReject = "Wrong password or details do not match.";

    if (isBlank(identifier) || isBlank(password)) {
      setModalError("Please fill in every field.");
      return;
    }

    if (submitBtn) submitBtn.disabled = true;
    setModalError("");

    try {
      let adminOk = false;
      try {
        adminOk =
          window.GTAdmin && typeof window.GTAdmin.verify === "function"
            ? await window.GTAdmin.verify(identifier, password)
            : false;
      } catch (err) {
        console.warn("Admin credential check failed:", err);
      }

      if (adminOk) {
        try {
          window.GTAdmin.grant();
        } catch {}
        form.reset();
        window.location.href = "./admin.html";
        return;
      }

      let record = null;
      try {
        if (
          window.GT &&
          window.GT.verifySubscriber &&
          isValidEmail(identifier)
        ) {
          record = await window.GT.verifySubscriber(identifier, password);
        }
      } catch (err) {
        console.warn("Login check failed:", err);
      }

      if (!record) {
        setModalError(genericReject);
        return;
      }

      const email = identifier.toLowerCase();
      const name = record.name || email.split("@")[0];
      setUserSession({ email, name, ts: new Date().toISOString() });
      try {
        await window.GT.addSubscriber(email, name);
      } catch {}
      form.reset();
      closeLoginModal();
      if (window.__gtPaintNav) window.__gtPaintNav(getSession());
      showToast(
        "Welcome back, " + name + ". You are now subscribed for new trips.",
      );
    } catch (err) {
      console.warn("Login failed:", err);
      setModalError(genericReject);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.style.opacity = "1";
      }
    }
  }

  /* ---------------- Toast + new-deal notifications ---------------- */
  let toastTimer = null;
  function showToast(msg, ms) {
    const el = document.getElementById("gt-toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), ms || 4200);
  }

  async function notifyNewItems() {
    const s = getSession();
    if (!s || !s.email || !window.GT || !window.GT.getNotifications) return;
    const seenKey = "gt_seen_notifications_" + s.email;
    let seen = [];
    try {
      seen = JSON.parse(localStorage.getItem(seenKey) || "[]");
    } catch {}
    try {
      const list = await window.GT.getNotifications();
      const fresh = (list || []).filter((n) => !seen.includes(n.id));
      if (!fresh.length) return;
      showToast(fresh[0].message || "New trip added!", 6000);
      try {
        localStorage.setItem(
          seenKey,
          JSON.stringify(seen.concat(fresh.map((n) => n.id)).slice(-100)),
        );
      } catch {}
    } catch {}
  }

  /* ---------------- Who we are / achievements ---------------- */
  function setupWhoWeAreSection(whoData) {
    if (!whoData) return;
    const badgeEl = document.getElementById("who-badge-text");
    if (badgeEl && whoData.badgeText) badgeEl.textContent = whoData.badgeText;
    const statementEl = document.getElementById("who-statement");
    if (statementEl && whoData.statementParts) {
      statementEl.innerHTML = "";
      whoData.statementParts.forEach((part) => {
        const span = document.createElement("span");
        span.textContent = part.text;
        if (part.isBlack) span.classList.add("text-dark");
        statementEl.appendChild(span);
      });
    }
  }

  function setupAchievementsSection(aData) {
    if (!aData) return;
    const badgeEl = document.getElementById("achievements-badge-text");
    if (badgeEl && aData.badgeText) badgeEl.textContent = aData.badgeText;
    const gridEl = document.getElementById("achievements-grid");
    if (!gridEl || !aData.items) return;
    gridEl.innerHTML = aData.items
      .map(
        (item) =>
          '<div class="achivement-card"><div class="achievement-number"><span class="counter-val" data-target="' +
          item.count +
          '" data-decimals="' +
          (item.decimals || 0) +
          '">0</span><span class="achievements-suffix">' +
          escapeHtml(item.suffix || "") +
          "</span></div>" +
          '<div class="achievement-label">' +
          escapeHtml(item.label) +
          "</div></div>",
      )
      .join("");
    initCounterAnimation();
  }

  function initCounterAnimation() {
    const counters = document.querySelectorAll(".counter-val");
    const section = document.querySelector(".achivements-section");
    if (!section || counters.length === 0) return;
    let animated = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !animated) {
          animated = true;
          counters.forEach((counter) => {
            const target = parseFloat(counter.getAttribute("data-target")) || 0;
            const decimals =
              parseInt(counter.getAttribute("data-decimals") || "0", 10) || 0;
            const duration = 2000,
              frameRate = 1000 / 60;
            const totalFrames = Math.max(1, Math.round(duration / frameRate));
            let frame = 0;
            const iv = setInterval(() => {
              frame++;
              const p = 1 - Math.pow(1 - frame / totalFrames, 3);
              counter.textContent = (target * p).toFixed(decimals);
              if (frame >= totalFrames) {
                counter.textContent = target.toFixed(decimals);
                clearInterval(iv);
              }
            }, frameRate);
          });
        }
      },
      { threshold: 0.3 },
    );
    observer.observe(section);
  }

  /* ---------------- Deals ---------------- */
  function setupDealsSection(dealsData) {
    const gridEl = document.getElementById("deals-grid");
    if (!gridEl || !dealsData) return;
    gridEl.innerHTML = "";
    if (!dealsData.length) {
      gridEl.innerHTML =
        '<p class="empty-note">No deals right now, new offers are added regularly.</p>';
      return;
    }
    const VISIBLE = 2;
    gridEl.classList.remove("deals-expanded");
    gridEl.innerHTML = dealsData
      .map((deal, index) => {
        const link = deal.link || "";
        const stars = Math.max(
          0,
          Math.min(5, parseInt(deal.rating || 0, 10) || 0),
        );
        let starHtml = "";
        for (let i = 0; i < 5; i++)
          starHtml +=
            '<span class="material-symbols-rounded' +
            (i < stars ? " star-on" : "") +
            '" aria-hidden="true">star</span>';
        const dealAlt =
          (deal.tagline ? deal.tagline + " - " : "") +
          (deal.location ? "handpicked stay in " + deal.location : "handpicked travel deal");
        /* Every deal gets a tappable Book Now button. Use the deal's own link
           when present; otherwise fall back to the configured Holiday search
           URL with the deal tagline/title encoded as the query. */
        let bookHref = String(link || "").trim();
        if (!bookHref) {
          const ss = affiliateSettings();
          const base = String(ss.holiday || ss.hotels || "").trim();
          if (base) {
            const q = encodeURIComponent(
              String(deal.tagline || deal.title || "travel").trim() || "travel",
            );
            bookHref =
              base.indexOf("{q}") !== -1
                ? base.split("{q}").join(q)
                : base + (base.indexOf("?") === -1 ? "?" : "&") + "ss=" + q;
          }
        }
        return (
          '<div class="deal-card' +
          (index >= VISIBLE ? " deal-extra" : "") +
          '"' +
          (deal.bgImage
            ? " style=\"background-image:url('" +
              escapeAttr(deal.bgImage) +
              "')\""
            : "") +
          ">" +
          (deal.bgImage
            ? '<img class="deal-crawl-img" src="' +
              escapeAttr(deal.bgImage) +
              '" alt="' +
              escapeAttr(dealAlt) +
              '" width="800" height="560" loading="eager" decoding="async">'
            : "") +
          '<div class="deal-top"><div class="deal-icon-circle"><span class="material-symbols-rounded" aria-hidden="true">percent</span></div>' +
          '<div class="deal-validity-pill">' +
          escapeHtml(deal.validity || "Limited time") +
          "</div></div>" +
          '<div class="deal-bottom">' +
          (deal.duration
            ? '<span class="deal-duration"><span class="material-symbols-rounded" aria-hidden="true">schedule</span>' +
              escapeHtml(deal.duration) +
              "</span>"
            : "") +
          (deal.location
            ? '<span class="deal-location"><span class="material-symbols-rounded" aria-hidden="true">location_on</span>' +
              escapeHtml(deal.location) +
              "</span>"
            : "") +
          '<span class="deal-tagline">' +
          escapeHtml(deal.tagline || "") +
          "</span>" +
          '<div class="deal-discount">' +
          escapeHtml(deal.discount || "") +
          "</div>" +
          '<p class="deal-desc">' +
          escapeHtml(deal.description || "") +
          "</p>" +
          (deal.price || stars
            ? '<div class="deal-meta-row">' +
              (deal.price
                ? '<span class="deal-price">' +
                  escapeHtml(deal.price) +
                  "</span>"
                : "") +
              (stars
                ? '<span class="deal-stars">' + starHtml + "</span>"
                : "") +
              "</div>"
            : "") +
          (bookHref
            ? '<a class="deal-book-btn shimmer-btn" href="' +
              escapeAttr(bookHref) +
              '" target="_blank" rel="sponsored noopener noreferrer" data-aff="deal:' +
              escapeAttr(deal.tagline || "deal") +
              '">Book Now</a>'
            : "") +
          "</div></div>"
        );
      })
      .join("");
    initDealsSeeAll();
  }

  function initDealsSeeAll() {
    const gridEl = document.getElementById("deals-grid");
    const btn = document.getElementById("deals-see-all");
    const label = document.getElementById("deals-see-all-label");
    if (!gridEl || !btn) return;
    /* The single See All button is always visible and always tappable. */
    btn.hidden = false;
    if (btn.__gtBound) return;
    btn.__gtBound = true;
    btn.addEventListener(
      "click",
      () => {
        const extras = gridEl.querySelectorAll(".deal-extra");
        const hasExtra = extras.length > 0;
        /* Toggle See All <-> Show Less on every tap, even when only 1 or 2
           deals exist (then the grid expands in place with no extras). */
        const expanded = gridEl.classList.toggle("deals-expanded");
        if (label) label.textContent = expanded ? "Show Less" : "See All";
        btn.setAttribute("aria-expanded", expanded ? "true" : "false");
        const heading = document.getElementById("deals-heading");
        if (!expanded) {
          if (heading)
            heading.scrollIntoView({ behavior: "smooth", block: "start" });
        } else if (hasExtra && extras[0]) {
          extras[0].scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      },
      { passive: true },
    );
  }

  /* ---------------- Destinations ---------------- */
  function setupDestinationSection(destinations) {
    if (!destinations) return;
    allDestinationData = destinations;
    renderDestinations("all");
    initCategoryFilters();
  }

  function renderDestinations(category) {
    const gridEl = document.getElementById("dest-grid");
    if (!gridEl) return;
    carouselTimers.forEach((t) => clearInterval(t));
    carouselTimers = [];
    gridEl.innerHTML = "";
    const filtered =
      category === "all"
        ? allDestinationData
        : allDestinationData.filter((i) => i.category === category);
    if (!filtered.length) {
      gridEl.innerHTML =
        '<p class="empty-note">No destinations in this category yet - check back soon.</p>';
      return;
    }
    const frag = document.createDocumentFragment();
    filtered.forEach((item) => {
      const card = document.createElement("div");
      card.classList.add("dest-card");
      const imgs =
        item.images && item.images.length
          ? item.images
          : ["./images/hero.webp"];
      const stayType = {
        beaches: "beachfront villa stay",
        wildlife: "safari lodge stay",
        mountains: "mountain lodge stay",
        luxury: "luxury resort stay",
        budget: "budget guesthouse stay",
        heritage: "heritage hotel stay",
        adventure: "adventure camp stay",
        backwaters: "backwater cruise stay",
        spiritual: "spiritual retreat stay",
      }[item.category] || "handpicked stay";
      const alt = escapeAttr(
        (item.location || item.title || "Destination") +
          " " +
          stayType +
          (item.title ? " - " + item.title : ""),
      );
      const slidesHtml = imgs
        .map(
          (img) =>
            '<img src="' +
            escapeAttr(img) +
            '" alt="' +
            alt +
            '" loading="eager" decoding="async" width="800" height="560">',
        )
        .join("");
      const dotsHtml = imgs
        .map(
          (_, idx) =>
            '<div class="dot' + (idx === 0 ? " active" : "") + '"></div>',
        )
        .join("");
      const book = item.bookLink || item.affiliateLink || "";
      const rating = String(item.rating || "")
        .replace(/rating$/i, "")
        .trim();
      const arrowsHtml = imgs.length > 1
        ? '<button type="button" class="carousel-arrow carousel-prev" data-car="' +
          escapeAttr(item.id) +
          '" aria-label="Previous photo"><span class="material-symbols-rounded" aria-hidden="true">chevron_left</span></button>' +
          '<button type="button" class="carousel-arrow carousel-next" data-car="' +
          escapeAttr(item.id) +
          '" aria-label="Next photo"><span class="material-symbols-rounded" aria-hidden="true">chevron_right</span></button>'
        : "";
      card.innerHTML =
        '<div class="dest-img-container">' +
        '<button type="button" class="save-btn" aria-label="Save to wishlist"><span class="material-symbols-rounded" aria-hidden="true">favorite</span></button>' +
        '<div class="dest-carousel" id="carousel-' +
        escapeAttr(item.id) +
        '">' +
        slidesHtml +
        "</div>" +
        arrowsHtml +
        '<div class="carousel-dots" id="dots-' +
        escapeAttr(item.id) +
        '">' +
        dotsHtml +
        "</div>" +
        "</div>" +
        '<h3 class="dest-card-title">' +
        escapeHtml(item.title || "") +
        "</h3>" +
        '<div class="dest-meta-row">' +
        '<span class="dest-meta-item"><span class="material-symbols-rounded" aria-hidden="true">location_on</span>' +
        escapeHtml(item.location || "") +
        "</span>" +
        '<span class="meta-divider">|</span>' +
        '<span class="dest-meta-item"><span class="material-symbols-rounded" aria-hidden="true">calendar_today</span>' +
        escapeHtml(item.dateRange || "") +
        "</span>" +
        '<span class="meta-divider">|</span>' +
        '<span class="dest-meta-item"><span class="material-symbols-rounded star-on" aria-hidden="true">star</span>' +
        escapeHtml(rating) +
        "</span>" +
        "</div>" +
        (item.description
          ? '<p class="dest-desc">' + escapeHtml(item.description) + "</p>"
          : "") +
        '<div class="dest-footer-row"><div class="dest-price-box">' +
        '<div class="price-main">' +
        escapeHtml(item.price || "") +
        " <span>/ night</span></div>" +
        (item.note
          ? '<div class="price-note">' + escapeHtml(item.note) + "</div>"
          : "") +
        "</div>" +
        (book
          ? '<a href="' +
            escapeAttr(book) +
            '" class="btn view-detials-btn" target="_blank" rel="sponsored noopener noreferrer" data-aff="book:' +
            escapeAttr(item.title || item.id) +
            '">Book Now</a>'
          : '<a href="#dest-heading" class="btn view-detials-btn view-details-fallback" data-title="' +
            escapeAttr(item.title || "") +
            '">View Details</a>') +
        "</div>";
      frag.appendChild(card);
    });
    gridEl.appendChild(frag);
    filtered.forEach((item) => {
      const imgs = item.images && item.images.length ? item.images : [1];
      initCardCarousel(item.id, imgs.length);
    });
    initSaveButtons();
  }

  function initCategoryFilters() {
    const wrap = document.getElementById("dest-filters");
    if (!wrap || wrap.__gtFilterBound) return;
    wrap.__gtFilterBound = true;
    /* One delegated listener instead of one per pill. */
    wrap.addEventListener("click", (e) => {
      const btn = e.target.closest ? e.target.closest(".filter-badge") : null;
      if (!btn) return;
      wrap.querySelectorAll(".filter-badge").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      renderDestinations(btn.getAttribute("data-filter"));
    });
  }

  function initCardCarousel(cardId, slideCount) {
    const carousel = document.getElementById("carousel-" + cardId);
    const dotsContainer = document.getElementById("dots-" + cardId);
    if (!carousel || !dotsContainer || slideCount <= 1) return;
    const dots = dotsContainer.querySelectorAll(".dot");
    let raf = 0;
    carousel.addEventListener(
      "scroll",
      () => {
        if (raf) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          const w = carousel.offsetWidth || 1;
          const idx = Math.round(carousel.scrollLeft / w);
          dots.forEach((d, i) => d.classList.toggle("active", i === idx));
        });
      },
      { passive: true },
    );
    /* Tapping a dot jumps the carousel to that slide immediately. */
    dots.forEach((dot, i) => {
      dot.addEventListener("click", () => {
        const w = carousel.offsetWidth || 1;
        const target = Math.min(w * i, carousel.scrollWidth - w);
        dots.forEach((d, j) => d.classList.toggle("active", j === i));
        carousel.scrollTo({ left: target, behavior: "smooth" });
      });
    });
    /* Prev/next arrows step one photo with wrap-around. Delegated once per
       container (no layout reads on scroll; offsetWidth only on click). */
    const arrows = carousel.parentElement
      ? carousel.parentElement.querySelectorAll(".carousel-arrow")
      : [];
    arrows.forEach((arrow) => {
      arrow.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const w = carousel.offsetWidth || 1;
        const max = Math.max(0, w * (slideCount - 1));
        const cur = Math.round(carousel.scrollLeft / w);
        const nextIsBack = arrow.classList.contains("carousel-prev");
        let idx = nextIsBack ? cur - 1 : cur + 1;
        if (idx < 0) idx = slideCount - 1;
        if (idx >= slideCount) idx = 0;
        dots.forEach((d, j) => d.classList.toggle("active", j === idx));
        carousel.scrollTo({
          left: Math.min(w * idx, max),
          behavior: "smooth",
        });
      });
    });
    const timer = setInterval(() => {
      const rect = carousel.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) return;
      const w = carousel.offsetWidth;
      const max = w * (slideCount - 1);
      if (carousel.scrollLeft >= max - 10)
        carousel.scrollTo({ left: 0, behavior: "smooth" });
      else carousel.scrollBy({ left: w, behavior: "smooth" });
    }, 4000);
    carouselTimers.push(timer);
  }

  function initSaveButtons() {
    const saveBtns = document.querySelectorAll(".dest-card .save-btn");
    saveBtns.forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        btn.classList.toggle("saved");
        const icon = btn.querySelector(".material-symbols-rounded");
        if (icon)
          icon.style.fontVariationSettings = btn.classList.contains("saved")
            ? "'FILL' 1"
            : "'FILL' 0";
      });
    });
  }

  /* ---------------- About ---------------- */
  function setupAboutSection(aboutData) {
    if (!aboutData) return;
    const badgeEl = document.getElementById("about-badge-text");
    if (badgeEl && aboutData.badgeText)
      badgeEl.textContent = aboutData.badgeText;
    const titleEl = document.getElementById("about-heading");
    if (titleEl && aboutData.title) titleEl.textContent = aboutData.title;
    const subtitleEl = document.getElementById("about-subtitle");
    if (subtitleEl && aboutData.subtitle)
      subtitleEl.textContent = aboutData.subtitle;
    const mainImgEl = document.getElementById("about-main-img");
    if (mainImgEl) {
      if (aboutData.rightImage === "") {
        /* Deleted about image: hide instead of keeping a stale/default src. */
        mainImgEl.removeAttribute("src");
        mainImgEl.style.display = "none";
      } else if (aboutData.rightImage) {
        mainImgEl.style.display = "";
        mainImgEl.src = aboutData.rightImage;
      }
    }
    const cardStack = document.getElementById("about-cards-stack");
    if (!cardStack || !aboutData.cards) return;
    cardStack.innerHTML = aboutData.cards
      .map(
        (card) =>
          '<div class="about-card"><div class="about-icon-box"><span class="material-symbols-rounded" aria-hidden="true">' +
          escapeHtml(card.icon || "travel_explore") +
          "</span></div>" +
          '<div class="about-card-title">' +
          escapeHtml(card.title || "") +
          "</div>" +
          '<div class="about-card-desc">' +
          escapeHtml(card.desc || "") +
          "</div></div>",
      )
      .join("");
  }

  /* ---------------- Testimonials ---------------- */
  function setupTestimonialsSection(testiData) {
    if (!testiData) return;
    const badgeEl = document.getElementById("testi-badge-text");
    if (badgeEl && testiData.badgeText)
      badgeEl.textContent = testiData.badgeText;
    const titleEl = document.getElementById("testi-heading");
    if (titleEl && testiData.title) titleEl.textContent = testiData.title;
    const subtitleEl = document.getElementById("testi-subtitle");
    if (subtitleEl && testiData.subtitle)
      subtitleEl.textContent = testiData.subtitle;
    if (testiData.featuredVideo) {
      const bg = document.getElementById("testi-video-bg");
      if (bg) {
        if (testiData.featuredVideo.image === "") {
          /* Deleted testimonial image: hide instead of keeping a stale src. */
          bg.removeAttribute("src");
          bg.style.display = "none";
        } else if (testiData.featuredVideo.image) {
          bg.style.display = "";
          bg.src = testiData.featuredVideo.image;
        }
      }
      setText("video-quote-text", testiData.featuredVideo.quote);
      setText("video-author-name", testiData.featuredVideo.name);
      setText("video-author-role", testiData.featuredVideo.role);
      const play = document.getElementById("testi-play-btn");
      if (play && testiData.featuredVideo.videoUrl && !play.__gtBound) {
        play.__gtBound = true;
        play.addEventListener("click", () =>
          window.open(testiData.featuredVideo.videoUrl, "_blank", "noopener"),
        );
      }
    }
    const stack = document.getElementById("testi-reviews-stack");
    if (!stack || !testiData.reviews) return;
    stack.innerHTML = testiData.reviews
      .map((rev) => {
        const author = rev.author || {};
        const stars = Math.max(
          1,
          Math.min(5, parseInt(rev.stars || 5, 10) || 5),
        );
        const starHtml = Array.from(
          { length: stars },
          () => '<span class="material-symbols-rounded" aria-hidden="true">star</span>',
        ).join("");
        return (
          '<div class="review-card"><div class="review-content"><h3 class="review-heading">' +
          escapeHtml(rev.heading || author.name || "Traveller review") +
          "</h3>" +
          '<p class="review-comment">' +
          escapeHtml(rev.comment || "") +
          "</p></div>" +
          '<div class="review-footer"><div class="review-author-box">' +
          (author.avatar
            ? '<img src="' +
              escapeAttr(author.avatar) +
              '" class="author-avatar" alt="' +
              escapeAttr(author.name || "Traveller") +
              '" loading="eager" decoding="async" width="44" height="44">'
            : "") +
          '<div><div class="author-name">' +
          escapeHtml(author.name || "") +
          "</div>" +
          '<div class="author-role">' +
          escapeHtml(author.role || author.country || "") +
          "</div></div></div>" +
          '<div class="review-stars">' +
          starHtml +
          "</div></div></div>"
        );
      })
      .join("");
  }

  function setText(id, v) {
    const el = document.getElementById(id);
    if (el && v) el.textContent = v;
  }

  /* ---------------- Offer ---------------- */
  function setupOfferSection(offerData) {
    if (!offerData) return;
    const timeline = document.getElementById("offer-scroll-timeline");
    if (offerData.enabled === false) {
      if (timeline) timeline.style.display = "none";
      return;
    }
    if (timeline) timeline.style.display = "";
    const videoEl = document.getElementById("offer-video");
    if (videoEl) {
      if (offerData.videoUrl) {
        if (videoEl.getAttribute("src") !== offerData.videoUrl)
          videoEl.src = offerData.videoUrl;
        videoEl.style.display = "";
      } else {
        /* Deleted or unset offer video (empty string): drop the src and hide
           the video element so no stale/default media stays visible. */
        videoEl.removeAttribute("src");
        videoEl.style.display = "none";
        try {
          videoEl.load();
        } catch {}
      }
    }
    setText("offer-sublabel", offerData.subtitle);
    setText("offer-main-title", offerData.title);
    const discEl = document.getElementById("offer-discount-val");
    if (discEl && offerData.discount) discEl.textContent = offerData.discount;
    const cta = document.getElementById("offer-cta-btn");
    if (cta) {
      if (offerData.link) cta.href = offerData.link;
      if (!cta.__gtBound) {
        cta.__gtBound = true;
        cta.addEventListener("click", () => {
          window.GT.logVisit({
            type: "book_click",
            target: "offer:" + (offerData.title || "offer"),
            country: geo().country,
            countryCode: geo().countryCode,
            city: geo().city,
          });
        });
      }
    }
    const offers =
      offerData.slides && offerData.slides.length
        ? offerData.slides
        : [
            {
              title:
                offerData.title ||
                "Discover Special Prices for Top Destinations",
              subtitle: offerData.subtitle || "Special Offers",
              discount: offerData.discount || "Up to 45% Off Stays",
            },
          ];
    initOfferScrollAnimation(offers);
  }

  function initOfferScrollAnimation(offers) {
    const timeline = document.getElementById("offer-scroll-timeline");
    const section = document.getElementById("offer-section");
    const banner = document.getElementById("offer-banner-container");
    const titleEl = document.getElementById("offer-main-title");
    const sublabelEl = document.getElementById("offer-sublabel");
    const discountEl = document.getElementById("offer-discount-val");
    const dots = document.querySelectorAll(".offer-dot");
    if (!timeline || !banner || !section) return;
    if (
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    let current = -1,
      flipTimer = null,
      rafId = 0;
    /* Layout metrics are measured ONCE here and on debounced resize, never in
       the scroll handler, so scrolling does no layout reads (zero jank). */
    let metrics = { top: 0, height: 0, vh: 0 };
    function measureOffer() {
      const rect = timeline.getBoundingClientRect();
      metrics = {
        top: rect.top + window.scrollY,
        height: rect.height,
        vh: window.innerHeight,
      };
    }
    measureOffer();
    let resizeTimer = 0;
    window.addEventListener(
      "resize",
      () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(measureOffer, 150);
      },
      { passive: true },
    );
    /* Throttle to one update per animation frame: rapid scrolling never queues
       layout work faster than the screen can paint. */
    function onOfferScroll() {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const pinStart = (metrics.vh - 720) / 2;
        const scrollDistance = metrics.height - 720;
        if (scrollDistance <= 0) return;
        const viewportTop = metrics.top - window.scrollY;
        let progress = (pinStart - viewportTop) / scrollDistance;
        progress = Math.max(0, Math.min(1, progress));
        const startHeight = 720,
          targetHeight = metrics.vh;
        const startTop = (metrics.vh - 720) / 2,
          targetTop = 0;
        let newHeight = targetHeight,
          newTop = targetTop;
        if (progress < 0.2) {
          const p = progress / 0.2;
          newHeight = startHeight + (targetHeight - startHeight) * p;
          newTop = startTop + (targetTop - startTop) * p;
        } else if (progress > 0.8) {
          const p = (progress - 0.8) / 0.2;
          newHeight = targetHeight - (targetHeight - startHeight) * p;
          newTop = targetTop + (startTop - targetTop) * p;
        }
        /* Compositor-only: scale/translate instead of height/top so scrolling
           never triggers layout on each frame. */
        banner.style.transform = "scaleY(" + (newHeight / 720).toFixed(4) + ")";
        section.style.transform =
          "translate3d(0," + (newTop - startTop).toFixed(2) + "px,0)";
        let idx = 0;
        if (progress >= 0.2 && progress < 0.45) idx = 0;
        else if (progress >= 0.45 && progress < 0.7) idx = 1;
        else if (progress >= 0.7) idx = 2;
        idx = Math.min(idx, offers.length - 1);
        if (idx !== current) {
          current = idx;
          [titleEl, discountEl].forEach((el) => {
            if (el) {
              el.style.opacity = "0";
              el.style.transform = "translateY(-14px)";
            }
          });
          clearTimeout(flipTimer);
          flipTimer = setTimeout(() => {
            const o = offers[idx];
            if (titleEl) titleEl.textContent = o.title;
            if (sublabelEl) sublabelEl.textContent = o.subtitle;
            if (discountEl) discountEl.textContent = o.discount;
            dots.forEach((dot, i) => dot.classList.toggle("active", i === idx));
            [titleEl, discountEl].forEach((el) => {
              if (el) {
                el.style.opacity = "1";
                el.style.transform = "translateY(0)";
              }
            });
          }, 220);
        }
      });
    }
    window.addEventListener("scroll", onOfferScroll, { passive: true });
  }

  /* ---------------- Footer + social links ---------------- */

  function setupFooterSection(footerData) {
    if (footerData) {
      const brandEl = document.getElementById("footer-brand-title");
      if (brandEl && footerData.brandName)
        brandEl.textContent = footerData.brandName;
      const tagEl = document.getElementById("footer-tagline");
      if (tagEl && footerData.tagline) tagEl.textContent = footerData.tagline;
      const copyEl = document.getElementById("footer-copyright");
      if (copyEl && footerData.copyright)
        copyEl.textContent = footerData.copyright;
    }
    applySocialLinks();
  }

  function applySocialLinks() {
    const social = fetchedSocial || {};
    if (!socialsFetched && window.GT && window.GT.getSocialLinks) {
      socialsFetched = true;
      window.GT.getSocialLinks()
        .then((links) => {
          fetchedSocial = links || {};
          applySocialLinks();
        })
        .catch(() => {});
      return;
    }
    if (window.GT && window.GT.applyFooterSocialLinks) {
      window.GT.applyFooterSocialLinks(social);
    }
    if (window.GT && window.GT.syncBrandSameAs) {
      window.GT.syncBrandSameAs(social);
    }
  }

  /* ---------------- Affiliate click tracking ---------------- */
  function bindAffiliateClicks(root) {
    if (!root || root.__gtBound) return;
    root.__gtBound = true;
    root.addEventListener("click", (e) => {
      const a = e.target.closest ? e.target.closest("a[data-aff]") : null;
      if (!a) return;
      const ci = toISODate(heroState.checkin);
      const co = toISODate(heroState.checkout);
      if (ci && co && co >= ci && a.href && a.href !== "#") {
        a.href +=
          (a.href.indexOf("?") === -1 ? "?" : "&") +
          "checkin=" +
          ci +
          "&checkout=" +
          co;
      }
      window.GT.logVisit({
        type: "book_click",
        target: a.getAttribute("data-aff"),
        country: geo().country,
        countryCode: geo().countryCode,
        city: geo().city,
      });
    });
  }

  function geo() {
    return (
      window.__gt_geo || { country: "Unknown", countryCode: "XX", city: "" }
    );
  }

  /* ---------------- Visitor tracker ---------------- */
  function initTracker() {
    bindAffiliateClicks(document);
    window.GT.logVisit({
      type: "pageview",
      tz: (function () {
        try {
          return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
        } catch {
          return "";
        }
      })(),
      locale: navigator.language || "",
    });
    window.GT.lookupCountry()
      .then((g) => {
        window.__gt_geo = g;
      })
      .catch(() => {});
    setTimeout(async () => {
      try {
        const g = window.__gt_geo || (await window.GT.lookupCountry());
        window.__gt_geo = g;
        window.GT.logVisit({
          type: "heartbeat",
          country: g.country,
          countryCode: g.countryCode,
          city: g.city,
        });
      } catch {}
    }, 1500);
    setInterval(
      () => {
        window.GT.logVisit({
          type: "heartbeat",
          country: geo().country,
          countryCode: geo().countryCode,
          city: geo().city,
        });
      },
      4 * 60 * 1000,
    );
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        window.GT.logVisit({
          type: "heartbeat",
          country: geo().country,
          countryCode: geo().countryCode,
          city: geo().city,
        });
      }
    });
  }

  /* ---------------- utils ---------------- */
  function escapeHtml(s) {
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
  function escapeAttr(s) {
    return escapeHtml(s).replace(/`/g, "&#96;");
  }
})();
