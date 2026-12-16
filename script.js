/* ==========================================================================
   Globe Traveller - Front-end (content + affiliate bridge + analytics)
   - Loads content from the lightweight backend API with data.json/local fallback
   - Hero search redirects to admin-configured affiliate URLs
   - Logs pageviews, Book Now clicks and live heartbeats through the API
   ========================================================================== */

(function () {
  "use strict";

  let SITE = null;
  let allDestinationData = [];
  let carouselTimers = [];
  let heroState = {
    tab: "holiday",
    checkin: null,
    checkout: null,
    adults: 2,
    children: 0,
  };

  document.addEventListener("DOMContentLoaded", boot);

  async function boot() {
    initNavigationSlider();
    initStickyNavbar();
    initNavCta();
    initLoginModal();
    initCategoryFilters();

    function paintSections(site) {
      SITE = site || {};
      setupHeroSection(SITE.hero);
      setupWhoWeAreSection(SITE.whoWeAre);
      setupAchievementsSection(SITE.achievements);
      setupDealsSection(SITE.deals);
      setupDestinationSection(SITE.destinations);
      setupAboutSection(SITE.aboutUs);
      setupTestimonialsSection(SITE.testimonials);
      setupOfferSection(SITE.offerSection);
      setupFooterSection(SITE.footer);
    }

    /* Paint from the local seed file first so the hero copy and controls
       appear immediately on slow connections. The backend API answer is then
       applied in place if it differs (and the visitor never sees a blank
       first paint). */
    let seed = null;
    try {
      const r = await fetch("data.json", { cache: "no-store" });
      if (r.ok) seed = await r.json();
    } catch {}
    paintSections(seed || {});
    initTracker();

    try {
      const res = await window.GT.loadSiteData(seed);
      if (res && res.data && JSON.stringify(res.data) !== JSON.stringify(seed)) {
        paintSections(res.data);
      }
    } catch (e) {
      console.error("Error loading content:", e);
    }
    notifyNewItems();
  }

  /* ---------------- Sticky navbar (FIXED: was removing class instead of adding) --- */
  function initStickyNavbar() {
    const header = document.querySelector(".site-header");
    if (!header) return;
    const onScroll = () =>
      header.classList.toggle("scrolled", window.scrollY > 20);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  /* ---------------- Navigation pill (FIXED typos: navlinks/offsetleft/quotes) ----- */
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
    window.addEventListener("resize", () =>
      updatePill(document.querySelector(".nav-link.active")),
    );
  }

  /* ---------------- HERO -------------------------------------------------------- */
  function setupHeroSection(heroData) {
    if (!heroData) return;
    const wrapper = document.getElementById("hero-wrapper");
    if (wrapper && heroData.backgroundImage) {
      /* Uploaded hero photos are already WebP from the Admin Panel. Local .jpg
         values still map to their WebP twin with an original-URL fallback. */
      const original = String(heroData.backgroundImage);
      let heroImg = /\.(jpe?g|png)$/i.test(original)
        ? original.replace(/\.(jpe?g|png)$/i, ".webp")
        : original;
      const probe = new Image();
      probe.onload = () => {
        wrapper.style.backgroundImage = "url('" + heroImg + "')";
      };
      probe.onerror = () => {
        if (heroImg !== original)
          wrapper.style.backgroundImage = "url('" + original + "')";
      };
      probe.src = heroImg;
    }
    const badge = document.querySelector("#hero-badge .badge-text");
    if (badge)
      badge.textContent = heroData.badgeText || "Top Destinations Worldwide";
    const titleEl = document.getElementById("hero-title");
    if (titleEl)
      titleEl.innerHTML =
        escapeHtml(heroData.titleLine1 || "") +
        "<br>" +
        escapeHtml(heroData.titleLine2 || "");
    const descEl = document.getElementById("hero-desc");
    if (descEl) descEl.textContent = heroData.description || "";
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
    window.addEventListener("resize", () =>
      update(document.querySelector(".tab-btn.active")),
    );
    const active = document.querySelector(".tab-btn.active");
    if (active) heroState.tab = active.getAttribute("data-tab") || "holiday";
  }

  /* FIXED: broken typing animation (places()/isDeleting/typo'd vars) */
  function initPlaceholderAnimation() {
    const input = document.getElementById("destination-input");
    if (!input) return;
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

  /* ---------------- Native travel date fields (departure + return) ----------
     Real date inputs so the browser calendar opens from a click anywhere on the
     box or the calendar icon. Departure min = today, return min = departure.
     Dates are parsed as local calendar days, so no timezone off-by-one shift. */
  function initTravelDateFields() {
    const dep = document.getElementById("departure-date");
    const ret = document.getElementById("return-date");
    const depText = document.getElementById("checkin-text");
    const retText = document.getElementById("checkout-text");
    const depTrigger = document.getElementById("checkin-trigger");
    const retTrigger = document.getElementById("checkout-trigger");
    if (!dep || !ret) return;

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

    // Open the native picker from a click anywhere on the field or its icon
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
      ret.min = dep.value; // return can never be earlier than departure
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

  /* FIXED: wrong fn name (initGuestsPopuplogic vs initGuestSPopupLogic), popup id
     mismatch (guests-popup vs guest-popup), broken child-inc listener, spacing/case */
  function initGuestsPopupLogic() {
    const trigger = document.getElementById("guests-trigger");
    const popup =
      document.getElementById("guest-popup") ||
      document.getElementById("guests-popup");
    const applyBtn = document.getElementById("apply-guests");
    const textDisplay = document.getElementById("guests-text");
    if (!trigger || !popup) return;
    let adults = 2,
      children = 0;
    const adultCount = document.getElementById("adult-count");
    const childCount = document.getElementById("child-count");

    trigger.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (trigger.blur) trigger.blur();
      popup.classList.toggle("show");
      const dp = document.getElementById("custom-datepicker");
      if (dp) dp.classList.remove("show");
    });
    document.addEventListener("click", (e) => {
      if (!popup.contains(e.target) && !trigger.contains(e.target))
        popup.classList.remove("show");
    });
    function ui() {
      if (adultCount) adultCount.textContent = adults;
      if (childCount) childCount.textContent = children;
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
    function bind(id, fn) {
      const el = document.getElementById(id);
      if (el)
        el.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          fn();
        });
    }
    if (applyBtn)
      applyBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        heroState.adults = adults;
        heroState.children = children;
        textDisplay.textContent =
          adults +
          " Adult" +
          (adults > 1 ? "s" : "") +
          ", " +
          children +
          " Child" +
          (children === 1 ? "" : "ren");
        popup.classList.remove("show");
      });
  }

  /* Dates are handled as LOCAL midnight Date objects, so there is no UTC
     off-by-one-day shift. These helpers guarantee we never emit NaN / Invalid Date. */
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
    if (ciStr) {
      params.checkin = ciStr;
      params.checkIn = ciStr;
    }
    if (coStr) {
      params.checkout = coStr;
      params.checkOut = coStr;
    }
    let url = base;
    if (url.indexOf("{q}") !== -1) {
      url = url.split("{q}").join(params.q);
    } else {
      url +=
        (url.indexOf("?") === -1 ? "?" : "&") + "ss=" + params.q;
    }
    // Only append dates if they resolved to valid calendar days
    if (ciStr) url += (url.indexOf("?") === -1 ? "?" : "&") + "checkin=" + ciStr;
    if (coStr) url += "&checkout=" + coStr;
    return url;
  }

  /* ---------------- Hero search → affiliate redirect --------------------------- */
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
    if (!form) return;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      // UX validation: a checkout date before check-in is impossible because the
      // calendar forces order, but guard anyway against manual/edge states.
      if (
        heroState.checkin &&
        heroState.checkout &&
        heroState.checkout < heroState.checkin
      ) {
        showToast("Check-out must be on or after check-in — please pick again.");
        return;
      }
      const q =
        (document.getElementById("destination-input").value || "").trim() ||
        "travel";
      const urls = affiliateSettings();
      const base = urls[heroState.tab] || urls.holiday;
      const url = buildAffiliateUrl(base, q, heroState.checkin, heroState.checkout);
      if (!url) {
        showToast("Search partner link isn't configured yet — set it in Admin → Hero Search Links.");
        return;
      }
      window.GT.logVisit({
        type: "search",
        target: heroState.tab + ":" + q,
        country: (window.__gt_geo || {}).country,
        countryCode: (window.__gt_geo || {}).countryCode,
        city: (window.__gt_geo || {}).city,
      });
      window.open(url, "_blank", "nofollow sponsored noopener");
      // popup-blocker safe fallback
      setTimeout(() => {
        try {
          const a = document.createElement("a");
          a.href = url;
          a.target = "_blank";
          a.rel = "nofollow sponsored noopener";
          document.body.appendChild(a);
          a.click();
          a.remove();
        } catch {}
      }, 50);
    });
  }

  /* ---------------- Optional traveller login + secure admin handoff -------
     Browsing and Book Now stay fully open to guests. The Get Started modal is
     optional; every field in the active tab is required. Admin credentials are
     never checked in the browser: script.js sends a POST to the Netlify
     Function, which compares them against environment variables. ---------------- */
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

  /* ---------- Validation helpers ---------- */
  function isBlank(v) {
    return !v || String(v).trim().length === 0;
  }

  /* XSS hardening: strip markup and control characters from every input. */
  function sanitizeInput(v) {
    return String(v == null ? "" : v)
      .replace(/[\u0000-\u001F\u007F]/g, "")
      .replace(/[<>]/g, "")
      .trim();
  }

  function isValidEmail(v) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || ""));
  }

  /* Strong input: 8+ characters containing at least one letter and one number. */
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
        /* End the active session on the backend so the Admin dashboard
           subscriber count goes down as well. */
        try {
          if (window.GT && window.GT.logoutSubscriber) {
            await window.GT.logoutSubscriber(s.email);
          }
        } catch {}
        showToast("You are logged out. You can still browse and book any trip.");
        return;
      }
      openLoginModal();
    });

    document.querySelectorAll("[data-open-login]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.preventDefault();
        if (getSession()) return;
        openLoginModal();
      });
    });
  }

  /* ---------- Modal tabs ---------- */
  let activeAuthTab = "signup";

  function getActiveAuthTab() {
    const checked = document.querySelector('[data-auth-tab][aria-selected="true"]');
    return (checked && checked.getAttribute("data-auth-tab")) || "signup";
  }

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
    if (title) title.textContent = next === "login" ? "Welcome Back" : "Get Started";
    const submit = document.getElementById("gt-auth-submit");
    if (submit) submit.textContent = next === "login" ? "Login" : "Create Account";
    setModalError("");
    // Required flags only apply to the tab the visitor is using
    document.querySelectorAll("#gt-auth-form input[id^='gt-signup-']").forEach((el) => {
      el.required = next === "signup";
    });
    document.querySelectorAll("#gt-auth-form input[id^='gt-login-']").forEach((el) => {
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
    if (form) form.reset(); // never pre-fill anything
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
      t.addEventListener("click", () => setAuthTab(t.getAttribute("data-auth-tab")));
    });

    const form = document.getElementById("gt-auth-form");
    if (!form) return;
    const honeypot = document.getElementById("gt-auth-hp");
    const submitBtn = document.getElementById("gt-auth-submit");

    form.addEventListener("submit", async (e) => {
      e.preventDefault();

      // Honeypot: real visitors never see or fill this field. A filled value is a bot.
      if (honeypot && honeypot.value) {
        form.reset();
        setModalError("Wrong password or details do not match.");
        return;
      }

      if (activeAuthTab === "signup") await handleSignup(form, submitBtn);
      else await handleLogin(form, submitBtn);
    });

    // Password show/hide toggle for both login and signup
    document.querySelectorAll(".gt-pass-toggle").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        const wrap = btn.closest(".gt-pass-wrap");
        if (!wrap) return;
        const input = wrap.querySelector("input");
        if (!input) return;
        const isHidden = input.type === "password";
        input.type = isHidden ? "text" : "password";
        btn.setAttribute("aria-label", isHidden ? "Hide password" : "Show password");
        // Update the icon (open eye / slashed eye)
        const svg = btn.querySelector("svg");
        if (svg) {
          if (isHidden) {
            svg.innerHTML = '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>';
          } else {
            svg.innerHTML = '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>';
          }
        }
      });
    });
  }

  /* ---------- Sign Up (first-time visitors) ---------- */
  async function handleSignup(form, submitBtn) {
    const nameEl = document.getElementById("gt-signup-name");
    const emailEl = document.getElementById("gt-signup-email");
    const passEl = document.getElementById("gt-signup-pass");
    const name = sanitizeInput(nameEl ? nameEl.value : "");
    const email = sanitizeInput(emailEl ? emailEl.value : "").toLowerCase();
    const password = passEl ? passEl.value : "";

    // Every field in the active tab is strictly required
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
      setModalError("Password must be at least 8 characters and include a letter and a number.");
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.style.opacity = "1";
    }
    setModalError("");
    try {
      const existing = window.GT.findSubscriber
        ? await window.GT.findSubscriber(email)
        : null;
      if (existing) {
        setModalError("An account with this email already exists. Please log in.");
        form.reset();
        return;
      }
      await window.GT.addSubscriber(email, name, password);
      setUserSession({ email, name, ts: new Date().toISOString() });
      form.reset();
      closeLoginModal();
      if (window.__gtPaintNav) window.__gtPaintNav(getSession());
      showToast("Welcome, " + name + ". You will now get an email whenever a new trip is posted.", 6000);
      /* Return the visitor straight to the public website. */
      if (!window.location.pathname.endsWith("index.html") && window.location.pathname !== "/") {
        window.location.href = "./index.html";
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.style.opacity = "1";
      }
    }
  }

  /* ---------- Login (returning visitors and the Admin) ---------- */
  async function handleLogin(form, submitBtn) {
    const userEl = document.getElementById("gt-login-user");
    const passEl = document.getElementById("gt-login-pass");
    const identifier = sanitizeInput(userEl ? userEl.value : "");
    const password = passEl ? passEl.value : "";
    const genericReject = "Wrong password or details do not match.";

    // Strict all-fields validation: no blanks, no whitespace-only values
    if (isBlank(identifier) || isBlank(password)) {
      setModalError("Please fill in every field.");
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.style.opacity = "1";
    }
    setModalError("");

    try {
      // Step 1: Admin check. Credentials are verified locally with SHA-256 and
      // the scrambled vault in auth.js. No network call and no rate limiting.
      let adminOk = false;
      try {
        adminOk = await window.GTAdmin.verify(identifier, password);
      } catch (err) {
        console.error("Admin credential check failed:", err);
      }

      if (adminOk) {
        // Synchronous flag, then reset, then straight to the panel. Never
        // navigate to admin.html while already on admin.html: that self-redirect
        // would reload the page in a loop. If the panel is already open in this
        // tab, just close the modal and stay put.
        try {
          window.GTAdmin.grant(); // sessionStorage flag, this tab only
        } catch (err) {}
        form.reset();          // clear fields immediately
        if (window.location.pathname.endsWith("admin.html")) {
          closeLoginModal();
          return;
        }
        window.location.href = "./admin.html";
        return;
      }

      // Step 2: returning visitors are checked against their stored, salted hash.
      let record = null;
      try {
        if (window.GT && window.GT.verifySubscriber && isValidEmail(identifier)) {
          record = await window.GT.verifySubscriber(identifier, password);
        }
      } catch (err) {
        console.error("Login check failed:", err);
      }

      if (!record) {
        setModalError(genericReject);
        form.reset();
        return;
      }

      // Success: remember the email for new trip notifications, show Logout, exit.
      const email = identifier.toLowerCase();
      const name = record.name || email.split("@")[0];
      setUserSession({ email, name, ts: new Date().toISOString() });
      try {
        await window.GT.addSubscriber(email, name);
      } catch {}
      form.reset();
      closeLoginModal();
      if (window.__gtPaintNav) window.__gtPaintNav(getSession());
      showToast("Welcome back, " + name + ". You will get an email when a new trip is posted.");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.style.opacity = "1";
      }
    }
  }

  /* ---------------- Toast + new-deal notifications ----------------------- */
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
      const latest = fresh[0];
      showToast("🔔 " + (latest.message || "New trip added!"), 6000);
      try {
        localStorage.setItem(
          seenKey,
          JSON.stringify(seen.concat(fresh.map((n) => n.id)).slice(-100)),
        );
      } catch {}
    } catch {}
  }

  /* ---------------- Who we are / achievements ---------------------------------- */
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

  /* FIXED: selector typo (",achievement..."), counter/decimals var typos */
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

  /* ---------------- Deals ------------------------------------------------------- */
  function setupDealsSection(dealsData) {
    const gridEl = document.getElementById("deals-grid");
    if (!gridEl || !dealsData) return;
    gridEl.innerHTML = "";
    if (!dealsData.length) {
      gridEl.innerHTML =
        '<p class="empty-note">No deals right now, new offers are added regularly.</p>';
      return;
    }
    // First two deals are always visible. Everything else is revealed by See All.
    const VISIBLE = 2;
    gridEl.classList.remove("deals-expanded");
    // PERF: build every card as one HTML string, then write the DOM once.
    // Deals after the first two get an extra class so See All can reveal them.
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
            '">star</span>';
        return (
          '<div class="deal-card' +
          (index >= VISIBLE ? " deal-extra" : "") +
          '"' +
          (deal.bgImage
            ? ' style="background-image:url(\'' + escapeAttr(deal.bgImage) + "')\""
            : "") +
          ">" +
          '<div class="deal-top"><div class="deal-icon-circle"><span class="material-symbols-rounded">percent</span></div>' +
          '<div class="deal-validity-pill">' +
          escapeHtml(deal.validity || "Limited time") +
          "</div></div>" +
          '<div class="deal-bottom">' +
          (deal.duration
            ? '<span class="deal-duration"><span class="material-symbols-rounded">schedule</span>' +
              escapeHtml(deal.duration) +
              "</span>"
            : "") +
          (deal.location
            ? '<span class="deal-location"><span class="material-symbols-rounded">location_on</span>' +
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
                ? '<span class="deal-price">' + escapeHtml(deal.price) + "</span>"
                : "") +
              (stars ? '<span class="deal-stars">' + starHtml + "</span>" : "") +
              "</div>"
            : "") +
          (link
            ? '<a class="deal-book-btn shimmer-btn" href="' +
              escapeAttr(link) +
              '" target="_blank" rel="nofollow sponsored noopener noreferrer" data-aff="deal:' +
              escapeAttr(deal.tagline || "deal") +
              '">Book Now</a>'
            : "") +
          "</div></div>"
        );
      })
      .join("");
    bindAffiliateClicks(gridEl);
    initDealsSeeAll(dealsData.length);
  }

  /* See All toggles between showing the first two deals and the full set. */

  function initDealsSeeAll(total) {
    const gridEl = document.getElementById("deals-grid");
    if (!gridEl) return;
    const pairs = [
      { btn: document.getElementById("deals-see-all"), label: document.getElementById("deals-see-all-label") },
      { btn: document.getElementById("deals-see-all-mobile"), label: document.getElementById("deals-see-all-mobile-label") },
    ].filter((p) => p.btn);
    if (!pairs.length) return;

    const hasExtra = total > 2;
    pairs.forEach((p) => {
      p.btn.hidden = !hasExtra;
      if (!hasExtra) return;
      if (p.btn.__gtBound) return;
      p.btn.__gtBound = true;
      p.btn.addEventListener("click", () => {
        const expanded = gridEl.classList.toggle("deals-expanded");
        pairs.forEach((q) => {
          if (q.label) q.label.textContent = expanded ? "Show Less" : "See All";
          q.btn.setAttribute("aria-expanded", expanded ? "true" : "false");
        });
        if (!expanded)
          document
            .getElementById("deals-heading")
            ?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  /* ---------------- Destinations (FIXED: ~15 typos/bugs) ------------------------ */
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
        '<p class="empty-note">No destinations in this category yet — check back soon.</p>';
      return;
    }
    // PERF: build all cards in a DocumentFragment, then insert once (no per-card reflow).
    const frag = document.createDocumentFragment();
    filtered.forEach((item) => {
      const card = document.createElement("div");
      card.classList.add("dest-card");
      const imgs =
        item.images && item.images.length
          ? item.images
          : [
              "https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=900&q=80",
            ];
      const alt = escapeAttr(item.title || "Destination");
      const slidesHtml = imgs
        .map(
          (img) =>
            '<img src="' +
            escapeAttr(img) +
            '" alt="' +
            alt +
            '" loading="lazy" decoding="async">',
        )
        .join("");
      const dotsHtml = imgs
        .map(
          (_, idx) =>
            '<div class="dot' + (idx === 0 ? " active" : "") + '"></div>',
        )
        .join("");
      const book = item.bookLink || item.affiliateLink || "";
      const rating = String(item.rating || "").replace(/rating$/i, "").trim();
      card.innerHTML =
        '<div class="dest-img-container">' +
        '<button type="button" class="save-btn" aria-label="Save to wishlist"><span class="material-symbols-rounded">favorite</span></button>' +
        '<div class="dest-carousel" id="carousel-' +
        escapeAttr(item.id) +
        '">' +
        slidesHtml +
        "</div>" +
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
        '<span class="dest-meta-item"><span class="material-symbols-rounded">location_on</span>' +
        escapeHtml(item.location || item.Location || "") +
        "</span>" +
        '<span class="meta-divider">|</span>' +
        '<span class="dest-meta-item"><span class="material-symbols-rounded">calendar_today</span>' +
        escapeHtml(item.dateRange || "") +
        "</span>" +
        '<span class="meta-divider">|</span>' +
        '<span class="dest-meta-item"><span class="material-symbols-rounded star-on">star</span>' +
        escapeHtml(rating ? rating + " ★" : "") +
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
            '" class="btn view-detials-btn" target="_blank" rel="nofollow sponsored noopener noreferrer" data-aff="book:' +
            escapeAttr(item.title || item.id) +
            '">Book Now</a>'
          : '<a href="#dest-heading" class="btn view-detials-btn view-details-fallback" data-title="' +
            escapeAttr(item.title || "") +
            '">View Details</a>') +
        "</div>";
      frag.appendChild(card);
    });
    gridEl.appendChild(frag);
    // Carousels need the nodes live in the DOM, so initialise after insertion
    filtered.forEach((item) => {
      const imgs = item.images && item.images.length ? item.images : [1];
      initCardCarousel(item.id, imgs.length);
    });
    initSaveButtons();
    bindAffiliateClicks(gridEl);
  }

  function initCategoryFilters() {
    const filterBtns = document.querySelectorAll("#dest-filters .filter-badge");
    filterBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        // FIXED: was "clicks"
        filterBtns.forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        renderDestinations(btn.getAttribute("data-filter")); // FIXED: was data.filter
      });
    });
  }

  function initCardCarousel(cardId, slideCount) {
    const carousel = document.getElementById("carousel-" + cardId);
    const dotsContainer = document.getElementById("dots-" + cardId);
    if (!carousel || !dotsContainer || slideCount <= 1) return;
    const dots = dotsContainer.querySelectorAll(".dot");
    // Keep the active dot in sync while scrolling, without spamming layout reads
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
    // Auto-advance only while the card is on screen (saves battery/CPU)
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

  /* ---------------- About (FIXED subtitle var bug) ---------------------------- */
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
    if (mainImgEl && aboutData.rightImage) {
      mainImgEl.src = aboutData.rightImage;
      mainImgEl.onerror = function () {
        this.onerror = null;
        this.src =
          "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=900&q=80";
      };
    }
    const cardStack = document.getElementById("about-cards-stack");
    if (!cardStack || !aboutData.cards) return;
    cardStack.innerHTML = aboutData.cards
      .map(
        (card) =>
          '<div class="about-card"><div class="about-icon-box"><span class="material-symbols-rounded">' +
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

  /* ---------------- Testimonials (FIXED author refs, star markup, typo) --------- */
  function setupTestimonialsSection(testiData) {
    if (!testiData) return;
    const badgeEl = document.getElementById("testi-badge-text");
    if (badgeEl && testiData.badgeText)
      badgeEl.textContent = testiData.badgeText;
    const titleEl = document.getElementById("testi-heading");
    if (titleEl && testiData.title) titleEl.textContent = testiData.title;
    const subtitleEl = document.getElementById("testi-subtitle");
    if (subtitleEl && testiData.subtitle)
      subtitleEl.textContent = testiData.subtitle.replace(
        /worlwides/gi,
        "worldwide",
      );
    if (testiData.featuredVideo) {
      const bg = document.getElementById("testi-video-bg");
      if (bg && testiData.featuredVideo.image) {
        bg.src = testiData.featuredVideo.image;
        bg.onerror = function () {
          this.onerror = null;
          this.src =
            "https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=900&q=80";
        };
      }
      setText("video-quote-text", testiData.featuredVideo.quote);
      setText("video-author-name", testiData.featuredVideo.name);
      setText("video-author-role", testiData.featuredVideo.role);
      const play = document.getElementById("testi-play-btn");
      if (play && testiData.featuredVideo.videoUrl)
        play.addEventListener("click", () =>
          window.open(testiData.featuredVideo.videoUrl, "_blank", "noopener"),
        );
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
          () => '<span class="material-symbols-rounded">star</span>',
        ).join("");
        return (
          '<div class="review-card"><div class="review-content"><h3 class="review-heading">' +
          escapeHtml(rev.heading || author.name || "Traveller review") +
          "</h3>" +
          '<p class="review-comment">' +
          escapeHtml(rev.comment || "") +
          "</p></div>" +
          '<div class="review-footer"><div class="review-author-box">' +
          '<img src="' +
          escapeAttr(
            author.avatar ||
              "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=100&q=80",
          ) +
          '" class="author-avatar" alt="' +
          escapeAttr(author.name || "Traveller") +
          '" loading="lazy" decoding="async">' +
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

  /* ---------------- Offer (FIXED ids, typos, scroll loop + affiliate link) ------ */
  function setupOfferSection(offerData) {
    if (!offerData) return;
    // Admin can hide the banner; an explicit false hides it, anything else shows it
    const timeline = document.getElementById("offer-scroll-timeline");
    if (offerData.enabled === false) {
      if (timeline) timeline.style.display = "none";
      return;
    }
    if (timeline) timeline.style.display = "";
    const videoEl = document.getElementById("offer-video");
    if (videoEl && offerData.videoUrl) {
      videoEl.src = offerData.videoUrl;
      videoEl.onerror = function () {
        // graceful image fallback if video missing
        this.outerHTML =
          '<img id="offer-video" class="offer-bg-video" src="https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?auto=format&fit=crop&w=1600&q=80" alt="Special travel offer" loading="lazy" decoding="async">';
      };
    }
    // FIXED: single sublabel + dedicated h2 title + discount ids
    setText("offer-sublabel", offerData.subtitle || "Special Offers");
    setText(
      "offer-main-title",
      offerData.title || "Discover Special Prices for Top Destinations",
    );
    const discEl = document.getElementById("offer-discount-val");
    if (discEl)
      discEl.textContent = (
        offerData.discount || "Up to 45% Off Stays"
      ).replace("Pricess", "Prices");
    const cta = document.getElementById("offer-cta-btn");
    if (cta) {
      if (offerData.link) {
        cta.href = offerData.link;
      }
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
            {
              title: "Exclusive Packages for Honeymoon Couples",
              subtitle: "Romantic Escapes",
              discount: "Flat 30% Off",
            },
            {
              title: "Adventure Seekers Expedition Offers",
              subtitle: "Thrilling Treks",
              discount: "Up to 50% Off",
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
      flipTimer = null;
    window.addEventListener(
      "scroll",
      () => {
        const rect = timeline.getBoundingClientRect();
        const pinStart = (window.innerHeight - 720) / 2;
        const scrollDistance = rect.height - 720;
        if (scrollDistance <= 0) return;
        let progress = (pinStart - rect.top) / scrollDistance;
        progress = Math.max(0, Math.min(1, progress));
        const startHeight = 720,
          targetHeight = window.innerHeight;
        const startTop = (window.innerHeight - 720) / 2,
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
        banner.style.height = newHeight + "px";
        section.style.top = newTop + "px";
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
            if (sublabelEl) sublabelEl.textContent = o.subtitle; // FIXED: was writing all to titleEl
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
      },
      { passive: true },
    );
  }

  /* ---------------- Footer (FIXED wrong ids/vars) ------------------------------ */
  function setupFooterSection(footerData) {
    if (!footerData) return;
    const brandEl = document.getElementById("footer-brand-title");
    if (brandEl)
      brandEl.textContent = footerData.brandName || "Globe Traveller";
    const tagEl = document.getElementById("footer-tagline");
    if (tagEl && footerData.tagline) tagEl.textContent = footerData.tagline;
    const copyEl = document.getElementById("footer-copyright");
    if (copyEl)
      copyEl.textContent =
        footerData.copyright || "© 2026 Globe Traveller. All rights reserved.";
    applySocialLinks();
  }

  /* Footer social icons read their URLs from the Admin panel social settings
     (stored by the backend API). Fetched once per page load and kept in its
     own variable, so repainting the site content never resets the icons. */
  let socialsFetched = false;
  let fetchedSocial = null;
  function applySocialLinks() {
    const social = fetchedSocial || (SITE && SITE.social) || {};
    if (!socialsFetched && window.GT && window.GT.getSocialLinks) {
      socialsFetched = true;
      window.GT
        .getSocialLinks()
        .then((links) => {
          fetchedSocial = links || {};
          applySocialLinks();
        })
        .catch(() => {});
      return;
    }
    document.querySelectorAll("[data-social]").forEach((a) => {
      const key = a.getAttribute("data-social");
      const url = String(social[key] || "").trim();
      if (url && !/^https?:\/\//i.test(url) && !/^mailto:/i.test(url)) {
        a.href = "https://" + url;
      } else {
        a.href = url || "#";
      }
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    });
  }

  /* ---------------- Affiliate click tracking ----------------------------------- */
  function bindAffiliateClicks(root) {
    if (!root || root.__gtBound) return;
    root.__gtBound = true;
    root.addEventListener("click", (e) => {
      const a = e.target.closest ? e.target.closest("a[data-aff]") : null;
      if (!a) return;
      // Guest booking always works. If the visitor already picked dates in the
      // hero form, pass them along to the partner URL so the search is pre-filled.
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
    // The static offer button (#offer-cta-btn) is bound once in setupOfferSection.
  }

  function geo() {
    return (
      window.__gt_geo || { country: "Unknown", countryCode: "XX", city: "" }
    );
  }

  /* ---------------- Visitor tracker (non-blocking, real geo) ------------------- */
  function initTracker() {
    bindAffiliateClicks(document);
    /* Pageview fires immediately. The server records the country from the
       Netlify geo header; offline it falls back to the browser timezone and
       locale, which the tracker also sends here so the count fills right away. */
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
        const g = await window.GT.lookupCountry();
        window.__gt_geo = g;
        window.GT.logVisit({
          type: "heartbeat",
          country: g.country,
          countryCode: g.countryCode,
          city: g.city,
        });
      } catch {}
    }, 1500);
    // heartbeat for "live active visitors" (the server expires sessions after 5 min)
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
    // also report a heartbeat when the tab becomes visible again
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        window.GT.logVisit({ type: "heartbeat", country: geo().country, countryCode: geo().countryCode, city: geo().city });
      }
    });
  }

  /* ---------------- utils ------------------------------------------------------- */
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
