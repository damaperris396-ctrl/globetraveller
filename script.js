/* Globe Traveller front end. Part 1: helpers, data loading, strict media isolation, section renderers. */
(function () {
  "use strict";
  var CFG = window.GT_CONFIG || { workerUrl: "https://gt-publish.damaperris396.workers.dev", dataUrl: "./data/site.json" };
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var state = { site: null, bookTab: "holiday", adults: 2, children: 0, category: "All", dealsOpen: false };

  function escapeHtml(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function textNoMarks(v) { return String(v == null ? "" : v).replace(/[*_]/g, ""); }
  function safeUrl(v) {
    var s = String(v || "").trim();
    if (/^(https:\/\/|mailto:|tel:|\/|\.\/|#)/i.test(s)) return s;
    if (/^http:\/\//i.test(s)) return "https://" + s.slice(7);
    return "#";
  }
  function storageGet(store, key) { try { return window[store].getItem(key); } catch (e) { return null; } }
  function storageSet(store, key, val) { try { window[store].setItem(key, val); } catch (e) { /* ignore */ } }
  var GA_ID = "G-7EBQV38XD8";
  window["ga-disable-" + GA_ID] = true;
  function recordTraffic(eventName) {
    try {
      fetch(CFG.workerUrl + "/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: eventName }),
        keepalive: true
      }).catch(function () {});
    } catch (e) {}
  }

  /* ---------- Modals ---------- */
  var lastFocus = null;
  function openModal(id) {
    var m = document.getElementById(id);
    if (!m) return;
    lastFocus = document.activeElement;
    $$(".gt-modal.is-open").forEach(function (o) { if (o !== m) closeModal(o); });
    m.classList.add("is-open");
    m.setAttribute("aria-hidden", "false");
    var focusable = m.querySelector("input, button, select, textarea, a[href]");
    if (focusable) focusable.focus();
  }
  function closeModal(m) {
    m = m || $(".gt-modal.is-open");
    if (!m) return;
    m.classList.remove("is-open");
    m.setAttribute("aria-hidden", "true");
    if (lastFocus && typeof lastFocus.focus === "function") { try { lastFocus.focus(); } catch (e) { /* ignore */ } }
  }
  function showAlert(message, title) {
    if (!$("#alert-modal")) { setAlertFallback(message, title); return; }
    $("#alert-title").textContent = title || "Thank you";
    $("#alert-text").textContent = message;
    openModal("alert-modal");
  }
  function setAlertFallback(message, title) {
    var existing = document.getElementById("gt-alert-fallback");
    if (!existing) {
      existing = document.createElement("div");
      existing.id = "gt-alert-fallback";
      existing.setAttribute("role", "dialog"); existing.setAttribute("aria-modal", "true");
      existing.className = "gt-modal is-open";
      existing.innerHTML = '<div class="gt-modal-panel"><button class="gt-modal-close" type="button" aria-label="Close dialog">&times;</button><h2></h2><p></p><button class="gt-btn gt-btn--primary" type="button" data-close-fallback>OK</button></div>';
      document.body.appendChild(existing);
    }
    existing.classList.add("is-open");
    existing.querySelector("h2").textContent = title || "Thank you";
    existing.querySelector("p").textContent = message;
    existing.querySelector("[data-close-fallback]").focus();
  }
  document.addEventListener("click", function (e) {
    var fb = e.target.closest ? e.target.closest("#gt-alert-fallback [data-close-fallback], #gt-alert-fallback .gt-modal-close") : null;
    if (fb) { var m = document.getElementById("gt-alert-fallback"); if (m) m.classList.remove("is-open"); }
  });
  window.GT_UI = { openModal: openModal, closeModal: closeModal, showAlert: showAlert };

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      if ($(".gt-modal.is-open")) { closeModal(); e.preventDefault(); }
    }
  });
  document.addEventListener("click", function (e) {
    var closer = e.target.closest ? e.target.closest("[data-close-modal]") : null;
    if (closer) { closeModal(closer.closest(".gt-modal")); return; }
    if (e.target.classList && e.target.classList.contains("gt-modal")) closeModal(e.target);
  });
  document.addEventListener("click", function (e) {
    var story = e.target.closest ? e.target.closest("#testi-play") : null;
    if (!story) return;
    var quote = $("#testi-quote"), author = $("#testi-author");
    showAlert(quote ? quote.textContent : "A travel note from our team.", author ? author.textContent : "Travel note");
  });

  /* ---------- Strict media isolation ---------- */
  /* ---------- Video playback: visible-only play + ended loop fallback ---------- */
  var gtVideoIO = null, gtVideos = [];
  function gtPlayVideo(v) {
    if (!v || v.hidden || v._gtVisible === false) return;
    var source = v.getAttribute("src") || (v.querySelector("source") && v.querySelector("source").getAttribute("src"));
    if (!source) return;
    var p = v.play();
    if (p && p.catch) p.catch(function () {});
  }
  function gtRegisterVideo(v) {
    if (!v) return;
    if (!v._gtVid) {
      v._gtVid = true; v._gtVisible = false; gtVideos.push(v);
      v.addEventListener("ended", function () { try { v.currentTime = 0; } catch (e) {} gtPlayVideo(v); }, { passive: true });
      v.addEventListener("stalled", function () { if (v.readyState < 3) gtPlayVideo(v); }, { passive: true });
    }
    if (!("IntersectionObserver" in window)) { v._gtVisible = true; gtPlayVideo(v); return; }
    if (!gtVideoIO) gtVideoIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { en.target._gtVisible = en.isIntersecting; if (en.isIntersecting) gtPlayVideo(en.target); else if (!en.target.paused) en.target.pause(); });
    }, { rootMargin: "120px 0px", threshold: 0.05 });
    if (!v._gtObserved) { v._gtObserved = true; gtVideoIO.observe(v); }
    if (v._gtVisible) gtPlayVideo(v);
  }
  function gtUnregisterVideo(v) { if (!v) return; if (gtVideoIO && v._gtObserved) gtVideoIO.unobserve(v); v._gtObserved = false; v._gtVisible = false; }
  function applyHeroImage(src) {
    var hero = $("#home");
    if (!hero) return;
    var img = $(".gt-hero-crawl-img", hero);
    var clean = String(src || "").trim();
    if (!clean) {
      document.documentElement.classList.remove("gt-hero-cache-background");
      document.documentElement.classList.add("gt-hero-cache-deleted");
      hero.style.setProperty("--gt-hero-bg", "none");
      if (img) { img.hidden = true; img.removeAttribute("src"); }
      try { localStorage.setItem("gt_hero_bg_cache", "__DELETED__"); } catch (e) { /* ignore */ }
      return;
    }
    document.documentElement.classList.remove("gt-hero-cache-deleted");
    hero.style.setProperty("--gt-hero-bg", 'url("' + clean.replace(/"/g, "") + '")');
    if (img) { if (img.getAttribute("src") !== clean) img.src = clean; img.hidden = false; }
    try { localStorage.setItem("gt_hero_bg_cache", clean); } catch (e) { /* ignore */ }
  }
  function applyHeroVideo(src) {
    var hero = $("#home");
    var v = hero && ($("#hero-bg-video", hero) || $("#hero-video", hero));
    if (!v) return;
    var clean = String(src || "").trim();
    if (!clean) {
      v.hidden = true; v.classList.remove("is-ready"); v.pause(); v.querySelectorAll("source").forEach(function (s) { s.removeAttribute("src"); }); v.removeAttribute("src"); v.load(); gtUnregisterVideo(v); return;
    }
    v.hidden = false; v.autoplay = true; v.muted = true; v.loop = true; v.playsInline = true; v.preload = "auto";
    v.setAttribute("autoplay", ""); v.setAttribute("muted", ""); v.setAttribute("loop", ""); v.setAttribute("preload", "auto"); v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", "");
    v.poster = "./images/diani-1.webp";
    var curSrc = v.getAttribute("src") || "";
    var inlineSrc = v.getAttribute("data-live-src") || "";
    if (curSrc !== clean && !(inlineSrc && (clean === inlineSrc || clean === "./" + inlineSrc.replace(/^\.\//, "")))) {
      var srcEl = v.querySelector("source");
      if (srcEl) { srcEl.setAttribute("src", clean); v.load(); }
      else { v.src = clean; v.load(); }
      v.oncanplay = function () { v.classList.add("is-ready"); };
    } else if (v.readyState >= 2) { v.classList.add("is-ready"); }
    gtRegisterVideo(v);
  }
  function setImageIn(containerSel, src, alt) {
    var box = $(containerSel);
    if (!box) return;
    var img = box.tagName === "IMG" ? box : box.querySelector("img");
    if (!img) return;
    var clean = String(src || "").trim();
    if (clean) { img.src = clean; img.hidden = false; } else { img.hidden = true; img.removeAttribute("src"); }
    if (alt) img.alt = alt;
  }
  function applyOfferMedia(media) {
    var img = $("#offer-image"), vid = $("#offer-video");
    media = media || {};
    var image = String(media.image || "").trim();
    var video = String(media.videoUrl || "").trim();
    if (video) {
      if (img) { img.hidden = true; img.removeAttribute("src"); }
      if (vid) {
        var safeVid = safeUrl(video);
        vid.hidden = false; vid.muted = true; vid.loop = true; vid.playsInline = true; vid.setAttribute("playsinline", ""); vid.setAttribute("webkit-playsinline", "");
        vid.poster = safeUrl(media.image || media.poster || "./images/offer-poster.webp");
        if (vid.getAttribute("src") !== safeVid) { vid.src = safeVid; vid.load(); }
        gtRegisterVideo(vid);
      }
      return;
    }
    if (vid) { vid.hidden = true; vid.pause(); vid.removeAttribute("src"); vid.load(); gtUnregisterVideo(vid); }
    if (img) {
      if (image) { img.src = safeUrl(image); img.hidden = false; }
      else { img.hidden = true; img.removeAttribute("src"); }
    }
  }

  /* ---------- Renderers ---------- */
  function setText(sel, value) {
    var n = $(sel);
    if (!n || value == null) return;
    var badgeText = $(".gt-badge-text", n);
    if (badgeText) badgeText.textContent = textNoMarks(value);
    else n.textContent = textNoMarks(value);
  }

  function renderHero(d) {
    var h = d.hero || {};
    setText("#hero-badge", h.badge); setText("#hero-title", h.headline); setText("#hero-copy", h.copy);
    var backgroundImage = Object.prototype.hasOwnProperty.call(h, "backgroundImage") ? h.backgroundImage : "./images/diani-1.webp";
    applyHeroImage(backgroundImage); applyHeroVideo(h.backgroundVideo);
  }
  function renderWho(d) {
    var w = d.whoWeAre || {};
    setText("#who-pill", "Who we are?");
    var title = $("#who-title");
    if (title && Array.isArray(w.statementParts)) {
      title.innerHTML = w.statementParts.map(function (p) {
        var cls = p.style === "dark" || p.style === "bold" ? "gt-strong" : "gt-muted-part";
        return '<span class="' + cls + '">' + escapeHtml(textNoMarks(p.text)) + "</span>";
      }).join("");
    }
  }
  function renderAchievements(d) {
    var a = d.achievements || {};
    setText("#achieve-pill", a.pill);
    var grid = $("#achieve-grid");
    if (grid && Array.isArray(a.items)) {
      grid.innerHTML = a.items.map(function (it) {
        return '<li class="gt-achieve-item"><span class="gt-achieve-num" data-value="' + escapeHtml(it.value) + '">' + escapeHtml(it.value) + '</span><span class="gt-achieve-label">' + escapeHtml(textNoMarks(it.label)) + "</span></li>";
      }).join("");
    }
  }
  function renderDeals(d) {
    var grid = $("#deals-grid");
    if (!grid || !Array.isArray(d.deals)) return;
    grid.innerHTML = d.deals.map(function (deal, i) {
      var extra = i >= 2 ? " is-extra" : "";
      var dealUrl = deal.url || (d.hero && d.hero.affiliateHoliday);
      var photo = deal.bgImage ? '<img class="gt-deal-bg" src="' + escapeHtml(safeUrl(deal.bgImage)) + '" width="1200" height="675" alt="' + escapeHtml(textNoMarks(deal.tagline) + " travel deal") + '" loading="lazy" decoding="async">' : "";
      return '<article class="gt-deal' + extra + '">' + photo +
        '<span class="gt-deal-tag">' + escapeHtml(textNoMarks(deal.tagline)) + "</span>" +
        "<h3><span>" + escapeHtml(textNoMarks(deal.discount)) + "</span> Off</h3>" +
        '<p class="gt-deal-valid">' + escapeHtml(textNoMarks(deal.validity)) + "</p>" +
        '<p class="gt-deal-desc">' + escapeHtml(textNoMarks(deal.description)) + "</p>" +
        '<a class="gt-deal-link" href="' + escapeHtml(safeUrl(dealUrl)) + '" target="_blank" rel="sponsored noopener noreferrer">Book Now</a>' +
        "</article>";
    }).join("");
    grid.classList.toggle("is-open", state.dealsOpen);
  }
  function renderDestinations(d) {
    var grid = $("#dest-grid");
    if (!grid || !Array.isArray(d.destinations)) return;
    $$(".gt-slides", grid).forEach(clearAutoSlider);
    grid.innerHTML = d.destinations.map(function (dc) {
      var imgs = Array.isArray(dc.images) ? dc.images : [];
      var alts = Array.isArray(dc.alts) ? dc.alts : [];
      var gallery = imgs.map(function (src, i) { return { src: src, alt: alts[i] }; }).filter(function (slide) { return String(slide.src || "").trim(); });
      var slides = gallery.map(function (slide) {
        return '<img class="gt-slide" src="' + escapeHtml(safeUrl(slide.src)) + '" width="1200" height="900" loading="eager" decoding="async" alt="' + escapeHtml(slide.alt || (dc.location + " stay photo")) + '">';
      }).join("");
      var dots = gallery.map(function (_, i) { return '<span class="gt-dot' + (i === 0 ? " is-active" : "") + '"></span>'; }).join("");
      var cats = (dc.categories || []).join("|");
      return '<article class="gt-card" data-id="' + escapeHtml(dc.id) + '" data-cats="' + escapeHtml(cats) + '">' +
        '<div class="gt-slider">' +
        '<div class="gt-slides" tabindex="0" aria-label="' + escapeHtml(dc.location + " photos") + '">' + slides + "</div>" +
        '<span class="gt-rating"><svg class="gt-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>' + escapeHtml(dc.rating) + "</span>" +
        '<button class="gt-heart" type="button" aria-pressed="false" aria-label="Save ' + escapeHtml(dc.location) + ' stay to favourites" data-heart="' + escapeHtml(dc.id) + '"><svg class="gt-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-9.5A4 4 0 0 1 12 7a4 4 0 0 1 7 3.5C19 15.6 12 20 12 20z"/></svg></button>' +
        '<button class="gt-slider-arrow gt-slider-arrow--prev" type="button" data-dir="-1" aria-label="Previous ' + escapeHtml(dc.location) + ' photo"><svg class="gt-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>' +
        '<button class="gt-slider-arrow gt-slider-arrow--next" type="button" data-dir="1" aria-label="Next ' + escapeHtml(dc.location) + ' photo"><svg class="gt-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>' +
        '<div class="gt-dots" aria-hidden="true">' + dots + "</div></div>" +
        '<div class="gt-card-body"><span class="gt-loc"><svg class="gt-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>' + escapeHtml(dc.location) + "</span>" +
        "<h3>" + escapeHtml(textNoMarks(dc.title)) + "</h3>" +
        '<p class="gt-dates"><svg class="gt-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/></svg>' + escapeHtml(textNoMarks(dc.dateRange)) + "</p>" +
        '<p class="gt-note">' + escapeHtml(textNoMarks(dc.inclusionNote)) + "</p>" +
        '<div class="gt-card-foot"><span class="gt-price">' + escapeHtml(textNoMarks(dc.price)) + "<small>per person, indicative</small></span>" +
        '<a class="gt-btn gt-btn--primary" href="' + escapeHtml(safeUrl(dc.url || (d.hero && d.hero.affiliateHoliday))) + '" target="_blank" rel="sponsored noopener noreferrer">Book Now</a></div></div></article>';
    }).join("");
    filteredStore = {};
    applyCategory(state.category, true);
  }
  function renderTestimonialReviews(d) {
    var box = $("#testi-reviews"), t = d.testimonials || {};
    if (!box || !Array.isArray(t.reviews)) return;
    box.innerHTML = t.reviews.map(function (review) {
      var stars = Math.max(1, Math.min(5, parseInt(review.stars, 10) || 5));
      var name = textNoMarks(review.name || "");
      var avatar = String(review.avatar || "").trim();
      var avatarHtml = avatar ? '<img class="gt-avatar" src="' + escapeHtml(safeUrl(avatar)) + '" width="46" height="46" loading="lazy" decoding="async" alt="' + escapeHtml("Travel planning illustration for " + name) + '">' : "";
      var ratingHtml = review.editorialLabel
        ? '<span class="gt-editorial-chip">Travel note</span>'
        : '<div class="gt-stars" aria-label="Rated ' + stars + ' out of 5">' + new Array(stars + 1).join("&#9733;") + "</div>";
      return '<article class="gt-review">' +
        ratingHtml +
        "<h3>" + escapeHtml(textNoMarks(review.heading)) + "</h3>" +
        "<p>" + escapeHtml(textNoMarks(review.comment)) + "</p>" +
        '<div class="gt-review-foot">' + avatarHtml + "<div>" +
        (name ? "<strong>" + escapeHtml(name) + "</strong>" : "") +
        '<span class="gt-editorial">' + escapeHtml(textNoMarks(review.editorialLabel || "")) + "</span>" +
        "</div></div></article>";
    }).join("") || '<p class="gt-editorial">No reviews are available yet.</p>';
  }
  var filteredStore = {};

  /* ---------- Achievements counter (single IntersectionObserver) ---------- */
  var counterIO = null;
  function animateNumber(el) {
    var target = el.getAttribute("data-value") || el.textContent;
    var m = String(target).match(/^(\d+(?:\.(\d+))?)(.*)$/);
    if (!m) { el.textContent = target; return; }
    var end = parseFloat(m[1]);
    var decimals = m[2] ? m[2].length : 0;
    var suffix = m[3] || "";
    if (el._gtCounterFrame) cancelAnimationFrame(el._gtCounterFrame);
    var run = (el._gtCounterRun || 0) + 1;
    el._gtCounterRun = run;
    var start = null, dur = 1200;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el._gtCounterFrame = 0;
      el.textContent = target;
      return;
    }
    function step(ts) {
      if (el._gtCounterRun !== run) return;
      if (!start) start = ts;
      var p = Math.min((ts - start) / dur, 1);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = (end * eased).toFixed(decimals) + suffix;
      if (p < 1) el._gtCounterFrame = requestAnimationFrame(step);
      else { el._gtCounterFrame = 0; el.textContent = end.toFixed(decimals) + suffix; }
    }
    el.textContent = "0" + (decimals ? "." + new Array(decimals + 1).join("0") : "") + suffix;
    el._gtCounterFrame = requestAnimationFrame(step);
  }
  function setupCounters() {
    var grid = $("#achieve-grid");
    if (!grid) return;
    if (counterIO) counterIO.disconnect();
    if (!("IntersectionObserver" in window)) return;
    var section = $("#achievements") || grid;
    counterIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          $$(".gt-achieve-num", grid).forEach(animateNumber);
        } else {
          $$(".gt-achieve-num", grid).forEach(function (el) {
            if (el._gtCounterFrame) cancelAnimationFrame(el._gtCounterFrame);
            el._gtCounterRun = (el._gtCounterRun || 0) + 1;
            el._gtCounterFrame = 0;
            el.textContent = el.getAttribute("data-value") || el.textContent;
          });
        }
      });
    }, { threshold: 0.45 });
    counterIO.observe(section);
  }

  /* ---------- Destination category filter ---------- */
  function applyCategory(cat, silent) {
    state.category = cat || "All";
    var shown = 0;
    $$("#dest-grid .gt-card").forEach(function (card) {
      var cats = (card.getAttribute("data-cats") || "").split("|");
      var ok = state.category === "All" || cats.indexOf(state.category) !== -1;
      card.hidden = !ok;
      if (ok) shown += 1;
    });
    var empty = $("#dest-empty");
    if (empty) empty.hidden = shown !== 0;
    if (!silent) {
      $$("#cat-strip .gt-cat").forEach(function (b) {
        var on = b.getAttribute("data-cat") === state.category;
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
    } else {
      $$("#cat-strip .gt-cat").forEach(function (b) {
        b.setAttribute("aria-pressed", b.getAttribute("data-cat") === state.category ? "true" : "false");
      });
    }
  }
  document.addEventListener("click", function (e) {
    var btn = e.target.closest ? e.target.closest("#cat-strip .gt-cat") : null;
    if (btn) applyCategory(btn.getAttribute("data-cat"), false);
  });

  /* ---------- Destination sliders, hearts ---------- */
  function slideTo(slides, index) {
    var w = slides.clientWidth || 1;
    slides.scrollTo({ left: index * w, behavior: "smooth" });
  }
  function syncDots(card) {
    var slides = card.querySelector(".gt-slides");
    if (!slides) return;
    var w = slides.clientWidth || 1;
    var idx = Math.round(slides.scrollLeft / w);
    $$(".gt-dot", card).forEach(function (d, i) { d.classList.toggle("is-active", i === idx); });
  }
  var sliderMotion = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  function clearAutoSlider(slides) {
    if (slides._gtAutoTimer) window.clearInterval(slides._gtAutoTimer);
    slides._gtAutoTimer = 0;
  }
  function updateAutoSlider(slides) {
    var slider = slides.parentNode;
    var paused = slides._gtAutoPause || {};
    if (paused.hover || paused.touch || paused.focus || (sliderMotion && sliderMotion.matches) || slides.children.length < 2) {
      clearAutoSlider(slides);
      return;
    }
    if (slides._gtAutoTimer) return;
    slides._gtAutoTimer = window.setInterval(function () {
      var card = slides.closest(".gt-card");
      if (document.hidden || !card || card.hidden) return;
      var count = slides.children.length;
      var current = Math.round(slides.scrollLeft / (slides.clientWidth || 1));
      slideTo(slides, (current + 1) % count);
    }, 3800);
  }
  function setAutoSliderPause(slides, reason, paused) {
    slides._gtAutoPause = slides._gtAutoPause || {};
    slides._gtAutoPause[reason] = paused;
    updateAutoSlider(slides);
  }
  function setupAutoSliders() {
    $$(".gt-slides").forEach(function (slides) {
      if (!slides._gtAutoSetup) {
        var slider = slides.parentNode;
        slides._gtAutoSetup = true;
        slider.addEventListener("pointerenter", function () { setAutoSliderPause(slides, "hover", true); });
        slider.addEventListener("pointerleave", function () { setAutoSliderPause(slides, "hover", false); });
        slider.addEventListener("touchstart", function () { setAutoSliderPause(slides, "touch", true); }, { passive: true });
        slider.addEventListener("touchend", function () { setAutoSliderPause(slides, "touch", false); }, { passive: true });
        slider.addEventListener("touchcancel", function () { setAutoSliderPause(slides, "touch", false); }, { passive: true });
        slider.addEventListener("focusin", function () { setAutoSliderPause(slides, "focus", true); });
        slider.addEventListener("focusout", function (event) {
          if (!slider.contains(event.relatedTarget)) setAutoSliderPause(slides, "focus", false);
        });
      }
      updateAutoSlider(slides);
    });
  }
  if (sliderMotion) {
    var refreshAutoSliders = function () { $$(".gt-slides").forEach(updateAutoSlider); };
    if (sliderMotion.addEventListener) sliderMotion.addEventListener("change", refreshAutoSliders);
    else if (sliderMotion.addListener) sliderMotion.addListener(refreshAutoSliders);
  }
  document.addEventListener("click", function (e) {
    var arrow = e.target.closest ? e.target.closest(".gt-slider-arrow") : null;
    if (arrow) {
      var card = arrow.closest(".gt-card");
      var slides = card && card.querySelector(".gt-slides");
      if (!slides) return;
      var count = slides.children.length;
      var w = slides.clientWidth || 1;
      var idx = Math.round(slides.scrollLeft / w) + parseInt(arrow.getAttribute("data-dir"), 10);
      if (idx < 0) idx = count - 1;
      if (idx >= count) idx = 0;
      slideTo(slides, idx);
      return;
    }
    var heart = e.target.closest ? e.target.closest(".gt-heart") : null;
    if (heart) {
      var on = heart.getAttribute("aria-pressed") === "true";
      heart.setAttribute("aria-pressed", on ? "false" : "true");
      var id = heart.getAttribute("data-heart") || "stay";
      try {
        var saved = JSON.parse(localStorage.getItem("gt_favourites") || "[]");
        saved = saved.filter(function (x) { return x !== id; });
        if (!on) saved.push(id);
        localStorage.setItem("gt_favourites", JSON.stringify(saved));
      } catch (err) { /* ignore */ }
    }
  });
  document.addEventListener("scroll", function (e) {
    var t = e.target;
    if (t && t.classList && t.classList.contains("gt-slides")) syncDots(t.closest(".gt-card"));
  }, { capture: true, passive: true });

  /* ---------- Booking card ---------- */
  function todayIso() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + m + "-" + day;
  }
  function syncBookingLinks() {
    var h = (state.site && state.site.hero) || {};
    var url = state.bookTab === "flight" ? h.affiliateFlight : state.bookTab === "hotels" ? h.affiliateHotels : h.affiliateHoliday;
    var link = $("#book-explore");
    if (!link) return;
    if (url) {
      link.href = safeUrl(url);
      link.target = "_blank";
      link.rel = "sponsored noopener noreferrer";
    } else {
      link.removeAttribute("href");
      link.removeAttribute("target");
      link.removeAttribute("rel");
    }
  }
  function formatBookingDate(input) {
    if (!input.value) return "Choose date";
    var parts = input.value.split("-");
    var date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric" }).format(date);
  }
  function setupBooking() {
    var dep = $("#book-departure"), ret = $("#book-return");
    if (dep && ret) {
      var t = todayIso();
      dep.min = t; ret.min = t;
      [dep, ret].forEach(function (input) {
        var trigger = $("#" + input.id + "-trigger");
        var updateLabel = function () {
          if (trigger) trigger.textContent = formatBookingDate(input);
        };
        updateLabel();
        if (trigger) trigger.addEventListener("click", function () {
          if (typeof input.showPicker === "function") {
            try { input.showPicker(); } catch (e) { input.focus(); input.click(); }
          } else {
            input.focus(); input.click();
          }
        });
        input.addEventListener("change", updateLabel);
      });
      dep.addEventListener("change", function () {
        if (dep.value && dep.value < t) dep.value = "";
        ret.min = dep.value || t;
        if (ret.value && dep.value && ret.value < dep.value) ret.value = "";
        var trigger = $("#book-departure-trigger");
        if (trigger) trigger.textContent = formatBookingDate(dep);
      });
      ret.addEventListener("change", function () {
        if (ret.value && ret.value < t) ret.value = "";
        if (dep.value && ret.value && ret.value < dep.value) ret.value = "";
        var trigger = $("#book-return-trigger");
        if (trigger) trigger.textContent = formatBookingDate(ret);
      });
    }
    var guestTrigger = $("#guest-trigger"), guestPopover = $("#guest-popover");
    if (guestTrigger && guestPopover) {
      guestTrigger.addEventListener("click", function () {
        guestPopover.hidden = !guestPopover.hidden;
        guestTrigger.setAttribute("aria-expanded", guestPopover.hidden ? "false" : "true");
      });
      document.addEventListener("click", function (event) {
        if (!guestPopover.contains(event.target) && !guestTrigger.contains(event.target)) {
          guestPopover.hidden = true;
          guestTrigger.setAttribute("aria-expanded", "false");
        }
      });
      document.addEventListener("keydown", function (event) {
        if (event.key === "Escape") {
          guestPopover.hidden = true;
          guestTrigger.setAttribute("aria-expanded", "false");
        }
      });
    }
    $$(".gt-counter button").forEach(function (b) {
      b.addEventListener("click", function () {
        var key = b.getAttribute("data-count");
        var step = parseInt(b.getAttribute("data-step"), 10);
        var min = key === "adults" ? 1 : 0;
        var max = key === "adults" ? 16 : 10;
        state[key] = Math.min(max, Math.max(min, state[key] + step));
        var out = $("#count-" + key);
        if (out) out.textContent = state[key];
        var summary = $("#guest-summary");
        if (summary) summary.textContent = state.adults + " Adults, " + state.children + " Children";
        $$('.gt-counter button[data-count="' + key + '"]').forEach(function (x) {
          var s = parseInt(x.getAttribute("data-step"), 10);
          x.disabled = (s < 0 && state[key] <= min) || (s > 0 && state[key] >= max);
        });
      });
    });
    $$(".gt-tabs [data-book-tab]").forEach(function (tab) {
      tab.addEventListener("click", function () {
        state.bookTab = tab.getAttribute("data-book-tab");
        $$(".gt-tabs [data-book-tab]").forEach(function (o) {
          var on = o === tab;
          o.setAttribute("aria-selected", on ? "true" : "false");
          o.tabIndex = on ? 0 : -1;
        });
        syncBookingLinks();
        var panel = $("#book-panel");
        if (panel) panel.setAttribute("aria-labelledby", tab.id);
      });
      tab.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        var tabs = $$(".gt-tabs [data-book-tab]");
        var i = tabs.indexOf(tab);
        var next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
        next.focus(); next.click();
      });
    });
    syncBookingLinks();
  }

  /* ---------- Deals See All / Show Less ---------- */
  function setupDeals() {
    var btn = $("#deals-toggle"), grid = $("#deals-grid");
    if (!btn || !grid) return;
    btn.style.display = "inline-flex";
    btn.style.opacity = "1";
    btn.style.visibility = "visible";
    if (!btn._gtDealsSetup) {
      btn._gtDealsSetup = true;
      btn.addEventListener("click", function () {
        state.dealsOpen = !state.dealsOpen;
        grid.classList.toggle("is-open", state.dealsOpen);
        btn.textContent = state.dealsOpen ? "Show Less" : "See All";
        btn.setAttribute("aria-expanded", state.dealsOpen ? "true" : "false");
      });
    }
    grid.classList.toggle("is-open", state.dealsOpen);
    btn.textContent = state.dealsOpen ? "Show Less" : "See All";
    btn.setAttribute("aria-expanded", state.dealsOpen ? "true" : "false");
  }
  /* ---------- Contact form ---------- */
  function setMsg(el, msg, ok) {
    if (!el) return;
    el.textContent = msg;
    el.hidden = !msg;
    el.classList.toggle("is-error", !ok && !!msg);
    el.classList.toggle("is-ok", !!ok);
  }
  function setupContact() {
    var form = $("#contact-form");
    if (!form) return;
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var msg = $("#contact-msg"), btn = $("#contact-submit");
      var name = $("#contact-name").value.trim();
      var email = $("#contact-email-input").value.trim();
      var message = $("#contact-message").value.trim();
      var consent = $("#contact-consent").checked;
      var age = $("#contact-age").checked;
      var honeypot = $("#contact-website").value;
      if (honeypot) return;
      if (!name || !message) { setMsg(msg, "Please add your name and a short message.", false); return; }
      if (!/^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(email)) { setMsg(msg, "Please enter a valid email address.", false); return; }
      if (!consent) { setMsg(msg, "Please tick the consent box so we may reply to you.", false); return; }
      if (!age) { setMsg(msg, "Please confirm you are 18 or older, or have parent or guardian permission.", false); return; }
      setMsg(msg, "Sending your message...", true);
      btn.disabled = true;
      fetch(CFG.workerUrl + "/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name, email: email, message: message, consentTimestamp: new Date().toISOString(), ageConfirmed: true })
      }).then(function (res) { return res.json().then(function (data) { return { ok: res.ok, data: data }; }); })
        .then(function (r) {
          btn.disabled = false;
          if (!r.ok || !r.data || !r.data.ok) { setMsg(msg, (r.data && r.data.error) || "We could not send your message. Please try again.", false); return; }
          form.reset(); setMsg(msg, "", true);
          showAlert("Thanks for reaching us. We will reply to you in 1 to 2 business days.", "Message sent");
        })
        .catch(function () { btn.disabled = false; setMsg(msg, "We could not reach the server. Please check your connection and try again.", false); });
    });
  }

  /* ---------- Password eye toggles ---------- */
  document.addEventListener("click", function (e) {
    var t = e.target.closest ? e.target.closest("[data-toggle-password]") : null;
    if (!t) return;
    var input = document.getElementById(t.getAttribute("data-toggle-password"));
    if (!input) return;
    var show = input.type === "password";
    input.type = show ? "text" : "password";
    t.setAttribute("aria-pressed", show ? "true" : "false");
    t.setAttribute("aria-label", show ? "Hide password" : "Show password");
  });


  /* ---------- Account: Get Started modal, login, logout ---------- */
  function setupAccount() {
    var signup = $("#account-signup"), login = $("#account-login");
    var tabs = $$('#account-modal [role="tab"]');
    function showPane(which) {
      tabs.forEach(function (t) {
        var on = t.id === (which === "signup" ? "tab-signup" : "tab-login");
        t.setAttribute("aria-selected", on ? "true" : "false"); t.tabIndex = on ? 0 : -1;
      });
      if (signup) signup.hidden = which !== "signup";
      if (login) login.hidden = which !== "login";
    }
    tabs.forEach(function (t) { t.addEventListener("click", function () { showPane(t.id === "tab-login" ? "login" : "signup"); }); });
    showPane("signup");
    if (signup) {
      signup.addEventListener("submit", function (e) {
        e.preventDefault();
        var msg = $("#signup-msg");
        var name = $("#signup-name").value.trim(), email = $("#signup-email").value.trim(), pw = $("#signup-password").value;
        if (!name || !/^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(email)) { setMsg(msg, "Please add your name and a valid email address.", false); return; }
        if (pw.length < 8) { setMsg(msg, "Please use a password of at least 8 characters.", false); return; }
        var salt = "";
        if (window.crypto && window.crypto.getRandomValues) {
          var random = new Uint8Array(16);
          window.crypto.getRandomValues(random);
          salt = Array.prototype.map.call(random, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
        } else {
          salt = Date.now().toString(36) + Math.random().toString(36).slice(2);
        }
        window.GT_SHA256(email.toLowerCase() + "|" + salt + "|" + pw).then(function (passwordHash) {
          storageSet("localStorage", "gt_account", JSON.stringify({ name: name, email: email, salt: salt, passwordHash: passwordHash }));
          signup.reset(); setMsg(msg, "", true);
          storageSet("sessionStorage", "gt_visitor_auth", "true");
          setLoggedIn(true); closeModal($("#account-modal"));
        }).catch(function () { setMsg(msg, "We could not create your account. Please try again.", false); });
      });
    }
    if (login) {
      login.addEventListener("submit", function (e) {
        e.preventDefault();
        var msg = $("#login-msg");
        var identifier = $("#login-email").value.trim();
        var password = $("#login-password").value;
        if (!identifier || !password) { setMsg(msg, "Enter your email or identifier and password.", false); return; }
        Promise.all([window.GT_SHA256(identifier), window.GT_SHA256(password)]).then(function (hashes) {
          if (hashes[0] !== "240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9" ||
              hashes[1] !== "cced4bc35cb3441c550b23c8106f1598d84718b111e54e6a2a6886b5018d37ed") {
            var account = null;
            try { account = JSON.parse(localStorage.getItem("gt_account") || "null"); } catch (err) {}
            if (!account || !account.email || !account.salt || !account.passwordHash ||
                account.email.toLowerCase() !== identifier.toLowerCase()) {
              setMsg(msg, "Those sign-in details did not match an account. Please try again or create an account.", false);
              return;
            }
            return window.GT_SHA256(account.email.toLowerCase() + "|" + account.salt + "|" + password).then(function (hash) {
              if (hash !== account.passwordHash) {
                setMsg(msg, "Those sign-in details did not match an account. Please try again.", false);
                return;
              }
              login.reset();
              setMsg(msg, "", true);
              storageSet("sessionStorage", "gt_visitor_auth", "true");
              setLoggedIn(true);
              closeModal($("#account-modal"));
            });
          }
          storageSet("sessionStorage", "gt_admin_auth", "true");
          login.reset();
          setMsg(msg, "", true);
          window.location.replace("./admin.html");
        }).catch(function () { setMsg(msg, "We could not verify your sign-in. Please try again.", false); });
      });
    }
    setLoggedIn(storageGet("sessionStorage", "gt_visitor_auth") === "true");
  }
  function setLoggedIn(on) {
    var btn = $("#gt-account-btn");
    if (!btn) return;
    btn.textContent = on ? "Logout" : "Get Started";
    btn.setAttribute("data-open", on ? "logout" : "account");
    var avatar = $("#gt-profile-avatar");
    if (avatar) {
      if (on) {
        var identity = "";
        try {
          var account = JSON.parse(storageGet("localStorage", "gt_account") || "null");
          identity = account && (account.name || account.email) ? String(account.name || account.email).trim() : "";
        } catch (e) {}
        avatar.textContent = identity ? identity.charAt(0).toUpperCase() : "G";
        avatar.setAttribute("aria-label", identity ? "Signed-in profile: " + identity : "Signed-in profile");
        avatar.hidden = false;
      } else {
        avatar.textContent = "";
        avatar.setAttribute("aria-label", "Signed-in profile");
        avatar.hidden = true;
      }
    }
  }
  document.addEventListener("click", function (e) {
    var opener = e.target.closest ? e.target.closest("[data-open]") : null;
    if (!opener) return;
    var what = opener.getAttribute("data-open");
    if (what === "account") { var sel = $$('#account-modal [role="tab"]')[0]; if (sel) sel.click(); openModal("account-modal"); }
    else if (what === "logout") {
      try { sessionStorage.removeItem("gt_visitor_auth"); } catch (err) {}
      setLoggedIn(false);
    }
    else if (what === "privacy-modal") {
      var ptype = opener.getAttribute("data-privacy") || "unsubscribe";
      var typeSel = $("#privacy-type"); if (typeSel) typeSel.value = ptype;
      setMsg($("#privacy-msg"), "", true);
      openModal("privacy-modal");
    }
  });

  /* ---------- Privacy request form ---------- */
  function setupPrivacy() {
    var form = $("#privacy-form");
    if (!form) return;
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var msg = $("#privacy-msg");
      var email = $("#privacy-email").value.trim(), type = $("#privacy-type").value;
      if (!/^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(email)) { setMsg(msg, "Please enter a valid email address.", false); return; }
      if (!$("#privacy-age").checked) { setMsg(msg, "Please confirm you are 18 or older, or have parent or guardian permission.", false); return; }
      fetch(CFG.workerUrl + "/privacy-request", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email, type: type }) })
        .then(function (res) { return res.json().then(function (data) { return { ok: res.ok, data: data }; }); })
        .then(function (r) {
          if (!r.ok || !r.data || !r.data.ok) { setMsg(msg, (r.data && r.data.error) || "Your request could not be sent. Please try again.", false); return; }
          form.reset(); setMsg(msg, "", true); closeModal($("#privacy-modal"));
          showAlert(type === "delete" ? "Your data deletion request has been recorded. We will action it within 30 days." : "Your unsubscribe request has been recorded. You will no longer receive emails from us.", "Request received");
        })
        .catch(function () { setMsg(msg, "We could not reach the server. Please try again shortly.", false); });
    });
  }

  /* ---------- Cookies ---------- */
  var COOKIE_KEY = "gt_cookie_consent";
  function isHomePage() { return !!document.getElementById("hero-title"); }
  function clearAnalyticsCookies() {
    var names = ["_ga", "_ga_7EBQV38XD8"];
    document.cookie.split(";").forEach(function (part) {
      var name = part.split("=")[0].trim();
      if (/^_ga(?:_|$)/.test(name) && names.indexOf(name) === -1) names.push(name);
    });
    names.forEach(function (name) {
      var expired = name + "=; Max-Age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; SameSite=Lax";
      document.cookie = expired;
      if (window.location.hostname) {
        document.cookie = expired + "; domain=" + window.location.hostname;
        document.cookie = expired + "; domain=." + window.location.hostname;
      }
    });
  }
  function syncAnalyticsConsent(allow) {
    window["ga-disable-" + GA_ID] = !allow;
    if (!allow) { clearAnalyticsCookies(); return; }
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    if (!window.__gtGaStarted) {
      window.gtag("js", new Date());
      window.__gtGaStarted = true;
    }
    window.gtag('config', GA_ID, { anonymize_ip: true });
    if (!document.getElementById("gt-google-analytics")) {
      var script = document.createElement("script");
      script.id = "gt-google-analytics";
      script.async = true;
      script.src = "https://www.googletagmanager.com/gtag/js?id=" + GA_ID;
      document.head.appendChild(script);
    }
  }
  function syncOptionalCookies(allow) {
    var metas = $$('meta[name="gt-optional-cookie"]');
    if (!allow) {
      try { document.cookie = "gt_opt_affiliate=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"; } catch (e) {}
    }
    metas.forEach(function (m) { m.content = allow ? "granted" : "denied"; });
  }
  function showCookieBar() {
    var bar = $("#cookie-bar");
    if (!bar) return;
    bar.classList.add("is-open"); bar.setAttribute("aria-hidden", "false");
  }
  function hideCookieBar() {
    var bar = $("#cookie-bar");
    if (!bar) return;
    bar.classList.remove("is-open"); bar.setAttribute("aria-hidden", "true");
  }
  function saveConsent(allow) {
    storageSet("localStorage", COOKIE_KEY, allow ? "accepted" : "declined");
    syncAnalyticsConsent(allow);
    syncOptionalCookies(allow);
    hideCookieBar();
  }
  function setupCookies() {
    setupAutoSliders();
    var current = storageGet("localStorage", COOKIE_KEY);
    syncAnalyticsConsent(current === "accepted");
    if (!isHomePage()) return;
    if (!current) showCookieBar(); else syncOptionalCookies(current === "accepted");
    var a = $("#cookie-accept"), d = $("#cookie-decline");
    if (a) a.addEventListener("click", function () { saveConsent(true); });
    if (d) d.addEventListener("click", function () { saveConsent(false); });
    document.addEventListener("click", function (e) {
      var cs = e.target.closest ? e.target.closest('[data-open="cookie-settings"]') : null;
      if (!cs) return;
      openModal("cookie-modal");
      var c = storageGet("localStorage", COOKIE_KEY);
      setMsg($("#cookie-current"), c === "accepted" ? "Optional services are currently ON." : c === "declined" ? "Optional services are currently OFF." : "You have not chosen yet.", true);
    });
    var withdraw = $("#cookie-withdraw");
    if (withdraw) withdraw.addEventListener("click", function () { saveConsent(false); closeModal($("#cookie-modal")); openModal("cookie-modal"); setMsg($("#cookie-current"), "Optional services are currently OFF. Your consent has been withdrawn.", true); });
  }

  /* ---------- Footer + schema sync ---------- */
  function syncDynamic(d) {
    var b = d.businessDetails || {}, s = d.social || {};
    var aboutCopy = d.aboutUs && typeof d.aboutUs.copy === "string" ? d.aboutUs.copy : "Handpicked stays and honest travel advice from our team in Nairobi, Kenya to Bali, Peru, Diani Beach and Zanzibar.";
    var city = typeof b.city === "string" ? b.city : "Nairobi";
    var country = typeof b.country === "string" ? b.country : "Kenya";
    var location = [city, country].filter(Boolean).join(", ");
    setText("#footer-about", aboutCopy);
    setText("#footer-name", b.name); setText("#footer-city", location);
    setText("#footer-badge", location);
    setText("#footer-hours", b.hours);
    var fe = $("#footer-email");
    if (fe) {
      fe.textContent = b.email || "";
      if (b.email) { fe.href = "mailto:" + b.email; fe.hidden = false; }
      else { fe.removeAttribute("href"); fe.hidden = true; }
    }
    setText("#contact-email", b.email); setText("#contact-address", location); setText("#contact-hours", b.hours);
    $$("#footer-social [data-social]").forEach(function (a) {
      var key = a.getAttribute("data-social");
      if (s[key]) { a.href = safeUrl(s[key]); a.hidden = false; }
      else { a.removeAttribute("href"); a.hidden = true; }
    });
    var brand = document.getElementById("gtBrandSchema");
    if (brand && "textContent" in brand) {
      try {
        var ld = JSON.parse(brand.textContent);
        (ld["@graph"] || []).forEach(function (n) { if (n["@type"] === "Organization") n.sameAs = [s.instagram, s.facebook, s.tiktok, s.whatsapp].filter(Boolean); });
        brand.textContent = JSON.stringify(ld);
      } catch (err) { /* keep static schema */ }
    }
  }

  function renderPolicyPage() {
    var keys = ["privacy", "terms", "refund", "cookies"], target = null, key = "";
    for (var i = 0; i < keys.length; i += 1) {
      target = $("#policy-" + keys[i]);
      if (target) { key = keys[i]; break; }
    }
    if (!target) return;
    fetch((CFG.dataUrl || "./data/site.json") + "?t=" + Date.now(), { cache: "no-store" })
      .then(function (res) { if (!res.ok) throw new Error("Could not load policy content."); return res.json(); })
      .then(function (d) {
        var content = d.policies && d.policies[key];
        var policyText = typeof content === "string" ? content.trim() : "";
        if (key === "privacy") {
          policyText = policyText.replace("Optional cookies are used only for affiliate partner attribution through Travelpayouts, and you can decline or withdraw consent at any time from Cookie Settings.", "Google Analytics 4 (GA4) and Travelpayouts affiliate attribution are optional services that activate only after you click Accept Optional, and you can decline or withdraw consent at any time from Cookie Settings.");
        } else if (key === "cookies") {
          policyText = policyText.replace("Optional cookies are used only for affiliate attribution through Travelpayouts and remain off until you consent.", "Optional Google Analytics 4 (GA4) analytics and Travelpayouts affiliate attribution remain off until you click Accept Optional.");
        }
        target.textContent = policyText;
        target.style.whiteSpace = "pre-line";
        if (key === "privacy" || key === "cookies") {
          var analyticsNote = document.createElement("p");
          analyticsNote.textContent = "Google Analytics 4 (GA4) is an optional analytics service that loads only after you click Accept Optional. Travelpayouts provides optional affiliate attribution, while Cloudflare may process request metadata for security and reliability.";
          target.appendChild(analyticsNote);
        }
      })
      .catch(function (err) { console.error("Could not load policy content.", err); });
  }

  /* ---------- Boot ---------- */
  document.addEventListener("DOMContentLoaded", function () {
    setupBooking(); setupDeals(); setupCounters(); setupContact(); setupAccount(); setupPrivacy(); setupCookies();
    recordTraffic("view");
    document.addEventListener("click", function (event) {
      var link = event.target.closest ? event.target.closest('a[target="_blank"][rel~="sponsored"]') : null;
      if (link) recordTraffic("booking");
    });
    var navShell = $("#site-header");
    var brand = $(".gt-brand", navShell || document);
    if (brand) {
      brand.addEventListener("click", function (event) {
        if (window.location.pathname === "/" || /\/index\.html$/i.test(window.location.pathname)) {
          event.preventDefault();
          window.history.replaceState(null, "", "./index.html");
          window.scrollTo(0, 0);
        }
      });
    }
    function updateNavGlass() {
      if (navShell) navShell.classList.toggle("is-scrolled", window.scrollY > 40);
    }
    updateNavGlass();
    window.addEventListener("scroll", updateNavGlass, { passive: true });
    setLoggedIn(storageGet("sessionStorage", "gt_visitor_auth") === "true");
    if (!isHomePage()) { renderPolicyPage(); return; }
    try {
      var favs = JSON.parse(localStorage.getItem("gt_favourites") || "[]");
      $$(".gt-heart").forEach(function (h) { if (favs.indexOf(h.getAttribute("data-heart")) !== -1) h.setAttribute("aria-pressed", "true"); });
    } catch (err) {}
    gtRegisterVideo($("#hero-bg-video") || $("#hero-video")); gtRegisterVideo($("#offer-video"));
    var url = (CFG.dataUrl || "./data/site.json") + "?t=" + Date.now();
    fetch(url, { cache: "no-store" }).then(function (res) { if (!res.ok) throw new Error("no data"); return res.json(); })
      .then(function (d) {
        state.site = d;
        syncBookingLinks();
        renderHero(d); renderWho(d); renderAchievements(d); renderDeals(d); renderDestinations(d); renderTestimonialReviews(d); setupAutoSliders();
        var a = d.aboutUs || {};
        setText("#about-title", a.heading); setText("#about-copy", a.copy);
        setImageIn("#about-main-img", a.rightImage, a.rightImageAlt);
        if (a.ratingCard) { var sc = $("#about-rating-score"); if (sc) sc.textContent = [a.ratingCard.score, a.ratingCard.outOf].filter(Boolean).join(" "); setText("#about-rating-label", a.ratingCard.label); }
        if (a.featuredStayCard) { setText("#about-stay-title", a.featuredStayCard.title); setText("#about-stay-price", (a.featuredStayCard.price || "") + " " + (a.featuredStayCard.unit || "")); }
        var t = d.testimonials || {}, fv = t.featuredVideo || {};
        setImageIn("#testi-video-bg", fv.image, fv.imageAlt);
        setText("#testi-quote", fv.quote); setText("#testi-author", fv.author); setText("#testi-role", fv.role);
        var o = d.offerSection || {};
        setText("#offer-badge", typeof o.label === "string" ? o.label : "Special Offers"); setText("#offer-title", o.headline); setText("#offer-discount", o.discountText);
        var cta = $("#offer-cta-text"), arrow = $("#offer-cta-arrow");
        if (cta) { cta.textContent = typeof o.ctaText === "string" ? textNoMarks(o.ctaText) : "View Offers"; cta.href = safeUrl(o.ctaUrl); }
        if (arrow) arrow.href = safeUrl(o.ctaUrl);
        applyOfferMedia(o);
        syncDynamic(d);
        setupDeals(); setupCounters();
        var favs2 = []; try { favs2 = JSON.parse(localStorage.getItem("gt_favourites") || "[]"); } catch (err) {}
        $$(".gt-heart").forEach(function (h) { if (favs2.indexOf(h.getAttribute("data-heart")) !== -1) h.setAttribute("aria-pressed", "true"); });
      })
      .catch(function () { /* static fallback stays visible */ });
  });
})();