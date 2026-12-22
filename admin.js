/* Globe Traveller Admin Panel logic. Part 1: state, login, tabs, chart, popup helpers. */
(function () {
  "use strict";
  var CFG = window.GT_CONFIG || { workerUrl: "https://gt-publish.damaperris396.workers.dev/", dataUrl: "./data/site.json" };
  var PUB = window.GT_PUBLISH;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var site = null;              /* working copy of data/site.json */
  var activeTab = "dashboard";  /* in memory only, never forces a reload */
  var slots = {};               /* media slot metadata: key -> { label, get(), set(v) } */
  var trafficSeries = [];
  var dealDraft = null;
  var editingDealIndex = -1;
  var destinationDraft = null;
  var editingDestinationIndex = -1;

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function setStatus(key, msg, ok) {
    var el = document.querySelector('[data-status="' + key + '"]');
    if (!el) return;
    el.textContent = msg || "";
    el.classList.toggle("is-ok", !!ok);
    el.classList.toggle("is-error", !ok && !!msg);
  }
  function showPopup(title, text) {
    var heading = $("#ad-popup-title"), message = $("#ad-popup-text"), p = $("#ad-popup"), ok = $("#ad-popup-ok");
    if (!heading || !message || !p || !ok) {
      console.error("Admin popup elements are missing.");
      return;
    }
    heading.textContent = title || "Notice";
    message.textContent = text || "";
    p.classList.add("is-open"); p.setAttribute("aria-hidden", "false");
    ok.focus();
  }
  function hidePopup() {
    var p = $("#ad-popup"); if (!p) return;
    p.classList.remove("is-open"); p.setAttribute("aria-hidden", "true");
  }
  $("#ad-popup-ok").addEventListener("click", hidePopup);
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    hidePopup();
    var sidebar = $("#ad-sidebar");
    if (sidebar && sidebar.classList.contains("is-open")) closeDrawer();
  });

  /* ---------- Auth (SHA-256 only) ---------- */
  function requireLogin() {
    if (sessionStorage.getItem("gt_admin_auth") === "true") return true;
    window.location.replace("./index.html");
    return false;
  }
  /* ---------- Tabs (exclusive, in memory, no reload) ---------- */
  var TAB_TITLES = {
    dashboard: "Dashboard", media: "Hero and About Media", deals: "Deals", destinations: "Destinations",
    who: "Who We Are and Achievements", testimonials: "Testimonials", offer: "Offer Section",
    affiliate: "Affiliate and Social Links", business: "Business and Policies", inbox: "Inbox and Privacy Requests"
  };
  function setTab(name) {
    if (!TAB_TITLES[name]) name = "dashboard";
    activeTab = name;
    $$(".ad-nav-btn").forEach(function (b) { b.setAttribute("aria-current", b.getAttribute("data-tab") === name ? "true" : "false"); });
    $$(".ad-section").forEach(function (s) { s.classList.toggle("is-active", s.getAttribute("data-section") === name); });
    $("#ad-topbar-title").textContent = TAB_TITLES[name];
    closeDrawer();
    if (name === "inbox") loadInbox();
    if (name === "dashboard") { renderDashboard(); refreshTraffic(); }
  }
  function closeDrawer() {
    var sb = $("#ad-sidebar"), sc = $("#ad-scrim"), btn = $("#ad-menu-btn");
    if (sb) sb.classList.remove("is-open");
    if (sc) { sc.classList.remove("is-open"); sc.hidden = true; }
    if (btn) btn.setAttribute("aria-expanded", "false");
  }
  $("#ad-menu-btn").addEventListener("click", function () {
    var sb = $("#ad-sidebar"), sc = $("#ad-scrim"), btn = $("#ad-menu-btn");
    var open = !sb.classList.contains("is-open");
    sb.classList.toggle("is-open", open); sc.classList.toggle("is-open", open); sc.hidden = !open;
    btn.setAttribute("aria-expanded", open ? "true" : "false");
  });
  $("#ad-scrim").addEventListener("click", closeDrawer);
  $("#ad-nav").addEventListener("click", function (e) {
    var b = e.target.closest("[data-tab]");
    if (b) setTab(b.getAttribute("data-tab"));
  });

  /* ---------- Dashboard + SVG chart (no libraries) ---------- */
  function drawChart(series) {
    var svg = $("#ad-chart");
    if (!svg) return;
    var W = 520, H = 150, pad = 28, top = 36, bottom = H - 24;
    var max = Math.max.apply(null, series.reduce(function (values, point) {
      values.push(point.v, point.bookings);
      return values;
    }, [])) * 1.15 || 1;
    var stepX = (W - pad * 2) / (series.length - 1);
    function pointsFor(key) {
      return series.map(function (point, i) {
        return { x: pad + i * stepX, y: bottom - (point[key] / max) * (bottom - top) };
      });
    }
    function cubic(p0, p1) {
      var c1x = p0.x + (p1.x - p0.x) * 0.45, c1y = p0.y, c2x = p0.x + (p1.x - p0.x) * 0.55, c2y = p1.y;
      return "C " + c1x.toFixed(1) + " " + c1y.toFixed(1) + ", " + c2x.toFixed(1) + " " + c2y.toFixed(1) + ", " + p1.x.toFixed(1) + " " + p1.y.toFixed(1);
    }
    function pathFor(points) {
      var d = "M " + points[0].x.toFixed(1) + " " + points[0].y.toFixed(1);
      for (var i = 1; i < points.length; i += 1) d += " " + cubic(points[i - 1], points[i]);
      return d;
    }
    var views = pointsFor("v"), bookings = pointsFor("bookings");
    var viewDots = views.map(function (point) { return '<circle class="ad-chart-view-dot" cx="' + point.x.toFixed(1) + '" cy="' + point.y.toFixed(1) + '" r="3"></circle>'; }).join("");
    var bookingDots = bookings.map(function (point) { return '<circle class="ad-chart-booking-dot" cx="' + point.x.toFixed(1) + '" cy="' + point.y.toFixed(1) + '" r="3"></circle>'; }).join("");
    var labels = series.map(function (point, i) { return '<text x="' + (pad + i * stepX).toFixed(1) + '" y="' + (H - 5) + '" text-anchor="middle">' + esc(point.label) + "</text>"; }).join("");
    svg.innerHTML = '<line x1="' + pad + '" y1="' + bottom + '" x2="' + (W - pad) + '" y2="' + bottom + '" stroke="#e2e8f0" stroke-width="1"/>' +
      '<path class="ad-line" d="' + pathFor(views) + '"></path><path class="ad-booking-line" d="' + pathFor(bookings) + '"></path>' +
      viewDots + bookingDots + labels;
  }
  function renderDashboard() {
    if (!site) return;
    var contacts = parseInt(sessionStorage.getItem("gt_inbox_count") || "0", 10) || 0;
    var privacy = parseInt(sessionStorage.getItem("gt_privacy_count") || "0", 10) || 0;
    var views = trafficSeries.reduce(function (sum, point) { return sum + point.v; }, 0);
    var bookings = trafficSeries.reduce(function (sum, point) { return sum + point.bookings; }, 0);
    var cards = [
      { n: (site.destinations || []).length, l: "Destinations" },
      { n: (site.deals || []).length, l: "Deals" },
      { n: views, l: "Page views" },
      { n: bookings, l: "Book Now clicks" },
      { n: contacts, l: "Contact messages" },
      { n: privacy, l: "Privacy requests" }
    ];
    $("#ad-stats").innerHTML = cards.map(function (c) { return '<div class="ad-stat"><strong>' + esc(c.n) + "</strong><span>" + esc(c.l) + "</span></div>"; }).join("");
    drawChart(trafficSeries.length ? trafficSeries : zeroTrafficSeries());
  }
  function zeroTrafficSeries() {
    var result = [];
    for (var i = 6; i >= 0; i -= 1) {
      var d = new Date();
      d.setUTCDate(d.getUTCDate() - i);
      result.push({ label: (d.getUTCMonth() + 1) + "/" + d.getUTCDate(), v: 0, bookings: 0 });
    }
    return result;
  }
  function refreshTraffic() {
    var status = $("#ad-traffic-status");
    if (status) { status.textContent = "Loading live traffic..."; status.className = "ad-status"; }
    return window.GT_API.metrics().then(function (data) {
      if (!data || !Array.isArray(data.days) || data.days.length !== 7) throw new Error("The Worker returned invalid traffic data.");
      trafficSeries = data.days.map(function (day) {
        return { label: day.label, v: Number(day.views) || 0, bookings: Number(day.bookings) || 0 };
      });
      if (status) { status.textContent = "Live counts from the last seven days."; status.className = "ad-status is-ok"; }
      renderDashboard();
    }).catch(function (err) {
      trafficSeries = zeroTrafficSeries();
      if (status) { status.textContent = (err.message || "Live traffic is unavailable.") + " Showing a zero baseline."; status.className = "ad-status is-error"; }
      renderDashboard();
    });
  }
  /* ---------- Media slots (Hero photo, Hero video, About image, Testimonial image, Offer media) ---------- */
  function defineSlots() {
    site.hero = site.hero || {};
    site.aboutUs = site.aboutUs || {};
    site.testimonials = site.testimonials || {};
    site.testimonials.featuredVideo = site.testimonials.featuredVideo || {};
    site.offerSection = site.offerSection || {};
    slots = {
      heroPhoto: {
        label: "Hero photo", kind: "hero", mediaType: "image", statusKey: "media", field: "Hero photo",
        get: function () { return site.hero.backgroundImage || ""; },
        set: function (v) { site.hero.backgroundImage = v; }
      },
      heroVideo: {
        label: "Hero video", kind: "hero", mediaType: "video", statusKey: "media", field: "Hero video",
        get: function () { return site.hero.backgroundVideo || ""; },
        set: function (v) { site.hero.backgroundVideo = v; }
      },
      aboutImage: {
        label: "About image", kind: "card", mediaType: "image", statusKey: "media", field: "About image",
        get: function () { return site.aboutUs.rightImage || ""; },
        set: function (v) { site.aboutUs.rightImage = v; }
      },
      testiImage: {
        label: "Testimonial featured image", kind: "card", mediaType: "image", statusKey: "media", field: "Testimonial image",
        get: function () { return site.testimonials.featuredVideo.image || ""; },
        set: function (v) { site.testimonials.featuredVideo.image = v; }
      },
      offerMedia: {
        label: "Offer media", kind: "card", mediaType: "mixed", statusKey: "media", field: "Offer media",
        get: function () { return site.offerSection.videoUrl || site.offerSection.image || ""; },
        set: function (v) {
          site.offerSection.videoUrl = isVideoPath(v) ? v : "";
          site.offerSection.image = isVideoPath(v) ? "" : v;
        }
      }
    };
    (Array.isArray(site.deals) ? site.deals : []).forEach(function (deal, i) {
      slots["dealPhoto-" + i] = {
        label: "Deal " + (i + 1) + " photo", kind: "card", mediaType: "image", statusKey: "deals", field: "deals." + i + ".bgImage",
        get: function () { return deal.bgImage || ""; },
        set: function (v) { deal.bgImage = v; }
      };
    });
    (Array.isArray(site.destinations) ? site.destinations : []).forEach(function (destination, i) {
      if (!Array.isArray(destination.images) || !destination.images.length) destination.images = [""];
      destination.images.forEach(function (image, j) {
        slots["destinationPhoto-" + i + "-" + j] = {
          label: (destination.title || "Destination " + (i + 1)) + " photo " + (j + 1),
          kind: "card", mediaType: "image", statusKey: "destinations", field: "destinations." + i + ".images." + j,
          get: function () { return destination.images[j] || ""; },
          set: function (v) { destination.images[j] = v; }
        };
      });
    });
    (Array.isArray(site.testimonials.reviews) ? site.testimonials.reviews : []).forEach(function (review, i) {
      slots["reviewAvatar-" + i] = {
        label: (review.name || "Review " + (i + 1)) + " photo", kind: "card", mediaType: "image",
        statusKey: "testimonials", field: "testimonials.reviews." + i + ".avatar",
        get: function () { return review.avatar || ""; },
        set: function (v) { review.avatar = v; }
      };
    });
  }
  function isVideoPath(p) { return /\.(mp4|webm)$/i.test(String(p || "").split(/[?#]/, 1)[0]); }
  function isUploadedMediaPath(path) {
    try {
      var url = new URL(String(path || ""), "https://globetraveller.co.ke/");
      return url.origin === "https://globetraveller.co.ke" && /^\/images\/[a-z0-9-]+\.(?:webp|mp4|webm)$/i.test(url.pathname);
    } catch (e) { return false; }
  }
  function slotMarkup(key, slot) {
    var val = slot.get();
    var preview = val ? (isVideoPath(val) ? '<video src="' + esc(val) + '" muted playsinline preload="metadata"></video>' : '<img src="' + esc(val) + '" alt="' + esc(slot.label) + ' live preview">') : "";
    var accept = slot.mediaType === "video" ? "video/mp4,video/webm" : slot.mediaType === "mixed" ? "image/*,video/mp4,video/webm" : "image/*";
    var uploadLabel = slot.mediaType === "video" || (slot.mediaType === "mixed" && isVideoPath(val)) ? "Upload Video" : "Upload Photo";
    var disabled = slot.busy ? " disabled" : "";
    return '<div class="ad-item" data-slot="' + esc(key) + '" data-field="' + esc(slot.field) + '">' +
      '<div class="ad-item-head"><strong>' + esc(slot.label) + '</strong><span class="ad-inbox-meta" data-path>' + esc(val || "Empty") + "</span></div>" +
      '<div class="ad-media">' +
      '<div class="ad-media-preview' + (val ? "" : " is-empty") + '" data-preview>' + preview + '</div>' +
      '<div>' +
      '<input class="sr-only" id="file-' + esc(key) + '" type="file" accept="' + accept + '" aria-label="' + uploadLabel + '" data-file' + disabled + ">" +
      '<div class="ad-media-actions">' +
      '<button class="ad-btn ad-btn--primary ad-upload-button" type="button" data-upload' + disabled + '>' + uploadLabel + '</button>' +
      (val ? '<button class="ad-btn ad-btn--danger ad-btn--sm" type="button" data-delete' + disabled + '>Delete</button>' : "") +
      '</div>' +
      '</div></div></div>';
  }
  function draftPhotoMarkup(kind) {
    var isDeal = kind === "deal";
    var inputId = isDeal ? "deal-draft-photo" : "destination-draft-photos";
    var label = isDeal ? "Upload Deal Photo" : "Upload Destination Photos";
    var paths = isDeal ? (dealDraft && dealDraft.bgImage ? [dealDraft.bgImage] : []) :
      (destinationDraft && Array.isArray(destinationDraft.images) ? destinationDraft.images.filter(Boolean) : []);
    var previews = paths.map(function (path) {
      return '<img src="' + esc(path) + '" alt="' + (isDeal ? "Deal photo preview" : "Destination photo preview") + '">';
    }).join("");
    var emptyLabel = isDeal ? "No deal photo selected yet." : "No destination photos selected yet.";
    return '<div class="ad-draft-photo-upload"><div class="ad-draft-photo-previews">' +
      (previews || '<span class="ad-inbox-meta">' + emptyLabel + '</span>') + '</div>' +
      '<input class="sr-only" id="' + inputId + '" type="file" accept="image/*"' +
      (isDeal ? "" : " multiple") + ' data-draft-photo="' + kind + '" aria-label="' + label + '">' +
      '<button class="ad-btn ad-btn--primary" type="button" data-open-draft-photo="' + kind + '">' + label + '</button></div>';
  }
  function uploadDraftPhotos(kind, files) {
    var selected = Array.prototype.slice.call(files || []);
    var input = document.querySelector('[data-draft-photo="' + kind + '"]');
    if (input) input.value = "";
    if (!selected.length) return;
    var isDeal = kind === "deal";
    var accepted = selected.every(function (file) {
      return /^image\//i.test(file.type || "") || /\.(png|jpe?g|webp|gif|avif)$/i.test(file.name || "");
    });
    if (!accepted) {
      setStatus(isDeal ? "deals" : "destinations", "Choose image files for this upload.", false);
      return;
    }
    if (isDeal && (!dealDraft || !String(dealDraft.tagline || "").trim() || !isHttpsUrl(dealDraft.url))) {
      setStatus("deals", "Add a deal tagline and valid HTTPS booking link before uploading its photo.", false);
      return;
    }
    if (!isDeal && (!destinationDraft || !String(destinationDraft.title || "").trim() || !isHttpsUrl(destinationDraft.url))) {
      setStatus("destinations", "Add a destination title and valid HTTPS booking link before uploading photos.", false);
      return;
    }
    var button = document.querySelector('[data-open-draft-photo="' + kind + '"]');
    if (!button || !input || button.disabled) return;
    button.disabled = true;
    input.disabled = true;
    var form = document.getElementById(isDeal ? "deal-form" : "destination-form");
    if (form) {
      Array.prototype.forEach.call(form.querySelectorAll(isDeal ? "[data-save-deal], [data-cancel-deal]" : "[data-save-destination], [data-cancel-destination]"), function (control) {
        control.disabled = true;
      });
    }
    var statusKey = isDeal ? "deals" : "destinations";
    setStatus(statusKey, "Preparing " + selected.length + (isDeal ? " deal photo..." : " destination photos..."), true);
    var uploaded = 0;
    function uploadAt(index) {
      if (index >= selected.length) return Promise.resolve();
      return PUB.prepareUpload(selected[index], "card").then(function (prepared) {
        return PUB.publish({ path: prepared.path, contentBase64: prepared.contentBase64 }).then(function (result) {
          if (!result || !result.publicUrl) throw new Error("The Worker uploaded the file but did not return its public URL.");
          if (isDeal) {
            dealDraft.bgImage = result.publicUrl;
          } else {
            destinationDraft.images = (Array.isArray(destinationDraft.images) ? destinationDraft.images : []).filter(Boolean);
            destinationDraft.images.push(result.publicUrl);
          }
          uploaded += 1;
          return uploadAt(index + 1);
        });
      });
    }
    uploadAt(0).then(function () {
      var previousSite = clone(site);
      var previousDraft = clone(isDeal ? dealDraft : destinationDraft);
      var previousIndex = isDeal ? editingDealIndex : editingDestinationIndex;
      var saveResult = isDeal ? saveDealDraft() : saveDestinationDraft();
      return Promise.resolve(saveResult).then(function (result) {
        if (!result || !result.ok) {
          site = previousSite;
          if (isDeal) { dealDraft = previousDraft; editingDealIndex = previousIndex; renderDealsEditor(); }
          else { destinationDraft = previousDraft; editingDestinationIndex = previousIndex; renderDestEditor(); }
          throw (result && result.error) || new Error("The uploaded file could not be published with the site data.");
        }
        setStatus(statusKey, (isDeal ? "Deal photo and deal" : uploaded + " destination photo(s)") + " uploaded and published.", true);
      });
    }).catch(function (err) {
      if (isDeal) renderDealsEditor();
      else renderDestEditor();
      var partial = uploaded ? uploaded + " photo(s) uploaded. " : "";
      setStatus(statusKey, partial + (err.message || "Photo upload failed."), false);
    });
  }
  function renderMediaSlots() {
    defineSlots();
    var box = $("#media-slots");
    box.innerHTML = ["heroPhoto", "heroVideo", "aboutImage"].map(function (k) { return slotMarkup(k, slots[k]); }).join("");
  }
  function refreshSlot(key) {
    var el = document.querySelector('[data-slot="' + key + '"]');
    if (el) { el.outerHTML = slotMarkup(key, slots[key]); }
  }
  function guardedUploadGuard(el) {
    var key = el.getAttribute("data-slot");
    var slot = slots[key];
    if (slot && slot.busy) {
      showPopup("Media slot", "Please wait for the current media action to finish.");
      return true;
    }
    if (slot && slot.get()) {
      var input = el.querySelector("[data-file]");
      if (input) input.value = "";
      showPopup("Media slot", "Delete the current media first before uploading a new one.");
      return true;
    }
    return false;
  }
  function handleFile(key, file) {
    if (!file) return;
    var slot = slots[key];
    if (!slot) return;
    var isVideo = isVideoPath(file.name) || /^video\//i.test(file.type || "");
    if ((slot.mediaType === "image" && isVideo) || (slot.mediaType === "video" && !isVideo)) {
      setStatus(slot.statusKey, slot.mediaType === "video" ? "Choose an MP4 or WebM video for this slot." : "Choose an image for this slot.", false);
      return;
    }
    var previousPath = slot.get();
    slot.busy = true;
    refreshSlot(key);
    setStatus(slot.statusKey, "Preparing " + slot.label + "...", true);
    Promise.resolve().then(function () { return PUB.prepareUpload(file, slot.kind); }).then(function (prep) {
      return PUB.publish({ path: prep.path, contentBase64: prep.contentBase64 }).then(function (res) {
        if (!res || !res.publicUrl) throw new Error("The Worker uploaded the file but did not return its public URL.");
        slot.set(res.publicUrl);
        site.meta = site.meta || {};
        site.meta.updatedAt = new Date().toISOString();
        return PUB.publishSite(site).then(function () {
          clearSiteCache();
          slot.busy = false;
          refreshSlot(key);
          setStatus(slot.statusKey, slot.label + " uploaded and published.", true);
        }, function (err) {
          slot.set(previousPath);
          throw new Error("Media uploaded, but site data could not be published: " + err.message);
        });
      });
    }).catch(function (err) {
      setStatus(slot.statusKey, err.message || "Upload failed.", false);
    }).then(function () {
      if (slot.busy) { slot.busy = false; refreshSlot(key); }
    });
  }
  function handleDelete(key) {
    var slot = slots[key];
    if (!slot) return;
    var previousPath = slot.get();
    slot.busy = true;
    slot.set("");
    var input = document.querySelector('#file-' + key);
    if (input) input.value = "";
    refreshSlot(key);
    setStatus(slot.statusKey, slot.label + " cleared. Publishing change...", true);
    var sitePublished = false;
    Promise.resolve().then(function () { return PUB.publishSite(site); }).then(function () {
      sitePublished = true;
      clearSiteCache();
      if (isUploadedMediaPath(previousPath)) {
        return PUB.deleteMedia(previousPath);
      }
      return null;
    }).then(function () {
      setStatus(slot.statusKey, slot.label + " deleted and published. You can upload a new file now.", true);
    }).catch(function (err) {
      if (!sitePublished) slot.set(previousPath);
      setStatus(slot.statusKey, (err.message || "Publish failed") + (sitePublished ? " Site data is cleared; retry cleanup if the media file remains." : " The existing media remains published."), false);
    }).then(function () {
      slot.busy = false;
      refreshSlot(key);
    });
  }
  document.addEventListener("click", function (e) {
    var input = e.target.closest ? e.target.closest("[data-file]") : null;
    if (!input) return;
    var box = input.closest("[data-slot]");
    if (box && guardedUploadGuard(box)) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  document.addEventListener("click", function (e) {
    var del = e.target.closest ? e.target.closest("[data-delete]") : null;
    if (del) {
      var box = del.closest("[data-slot]");
      if (box) handleDelete(box.getAttribute("data-slot"));
      return;
    }
    var up = e.target.closest ? e.target.closest("[data-upload]") : null;
    if (up) {
      var b2 = up.closest("[data-slot]");
      if (!b2) return;
      var key = b2.getAttribute("data-slot");
      if (guardedUploadGuard(b2)) return;
      var input = document.querySelector('#file-' + key);
      if (input && !input.disabled) input.click();
    }
  });
  document.addEventListener("click", function (e) {
    var button = e.target.closest ? e.target.closest("[data-open-draft-photo]") : null;
    if (!button || button.disabled) return;
    var input = document.querySelector('[data-draft-photo="' + button.getAttribute("data-open-draft-photo") + '"]');
    if (input && !input.disabled) input.click();
  });
  document.addEventListener("change", function (e) {
    var draftInput = e.target.closest ? e.target.closest("[data-draft-photo]") : null;
    if (draftInput) {
      uploadDraftPhotos(draftInput.getAttribute("data-draft-photo"), draftInput.files);
      return;
    }
    var input = e.target.closest ? e.target.closest("[data-file]") : null;
    if (!input) return;
    var box = input.closest("[data-slot]");
    if (box && guardedUploadGuard(box)) { input.value = ""; return; }
    if (box && input.files && input.files[0]) handleFile(box.getAttribute("data-slot"), input.files[0]);
  });
  /* ---------- Path helpers + generic binding ---------- */
  function getPath(obj, path) {
    return path.split(".").reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }
  function setPath(obj, path, value) {
    var keys = path.split(".");
    var last = keys.pop();
    var cur = keys.reduce(function (o, k) { return o[k]; }, obj);
    cur[last] = value;
  }
  function field(label, path, value, opts) {
    opts = opts || {};
    var type = opts.type || "text";
    var id = "f-" + path.replace(/[^a-zA-Z0-9]/g, "-");
    if (type === "textarea") {
      return '<div class="ad-field"><label for="' + id + '">' + esc(label) + '</label><textarea class="ad-textarea" id="' + id + '" data-path="' + esc(path) + '" rows="' + (opts.rows || 3) + '">' + esc(value || "") + "</textarea></div>";
    }
    return '<div class="ad-field"><label for="' + id + '">' + esc(label) + '</label><input class="ad-input" id="' + id + '" type="' + esc(type) + '" data-path="' + esc(path) + '"' + (type === "number" ? ' data-type="number"' : "") + ' value="' + esc(value == null ? "" : value) + '"' + (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : "") + "></div>";
  }
  function bindInputs() {
    document.addEventListener("input", function (e) {
      var t = e.target;
      if (!t || !t.getAttribute) return;
      var p = t.getAttribute("data-path");
      if (!p || !site) return;
      var v = t.type === "checkbox" ? t.checked : t.value;
      if (t.getAttribute("data-type") === "number") v = Number(v);
      if (p.indexOf("dealDraft.") === 0) setPath(dealDraft, p.slice("dealDraft.".length), v);
      else if (p.indexOf("destinationDraft.") === 0) setPath(destinationDraft, p.slice("destinationDraft.".length), v);
      else setPath(site, p, v);
    });
  }
  function editorHtml(inner) { return '<div class="ad-grid">' + inner + "</div>"; }

  function emptyDeal() {
    return { id: "", tagline: "", discount: "", validity: "", description: "", url: "", bgImage: "" };
  }
  function emptyDestination() {
    return { id: "", categories: [], title: "", images: [""], alts: [""], rating: "", location: "", dateRange: "", inclusionNote: "", price: "", url: "" };
  }
  function renderDealsEditor() {
    site.deals = Array.isArray(site.deals) ? site.deals : [];
    if (!dealDraft) dealDraft = emptyDeal();
    var title = editingDealIndex < 0 ? "Add a Deal" : "Edit Deal";
    var form = '<div class="ad-item" id="deal-form"><div class="ad-item-head"><strong>' + title + '</strong></div>' +
      editorHtml(
        field("Tagline", "dealDraft.tagline", dealDraft.tagline) +
        field("Discount", "dealDraft.discount", dealDraft.discount) +
        field("Validity", "dealDraft.validity", dealDraft.validity) +
        field("Description", "dealDraft.description", dealDraft.description, { type: "textarea" }) +
        field("Book Now URL", "dealDraft.url", dealDraft.url, { type: "url" })
      ) + draftPhotoMarkup("deal") + '<div class="ad-form-actions"><button class="ad-btn ad-btn--primary" type="button" data-save-deal>Save</button>' +
      (editingDealIndex >= 0 ? '<button class="ad-btn ad-btn--ghost" type="button" data-cancel-deal>Cancel</button>' : "") + "</div></div>";
    var list = site.deals.map(function (deal, i) {
      return '<div class="ad-item"><div class="ad-item-head"><strong class="ad-list-title">' + esc(deal.tagline || ("Deal " + (i + 1))) +
        '</strong><div class="ad-record-actions"><button class="ad-btn ad-btn--ghost ad-btn--sm" type="button" data-edit-deal="' + i + '">Edit</button>' +
        '<button class="ad-btn ad-btn--danger ad-btn--sm" type="button" data-delete-deal="' + i + '">Delete</button></div></div>' +
        slotMarkup("dealPhoto-" + i, slots["dealPhoto-" + i]) + "</div>";
    }).join("");
    $("#deals-editor").innerHTML = form + (list || '<p class="ad-empty">No deals yet.</p>');
  }
  function renderDestEditor() {
    site.destinations = Array.isArray(site.destinations) ? site.destinations : [];
    if (!destinationDraft) destinationDraft = emptyDestination();
    var cats = (site.destinationCategories || ["All"]).filter(function (category) { return category !== "All"; });
    var title = editingDestinationIndex < 0 ? "Add a Destination" : "Edit Destination";
    var chips = cats.map(function (category) {
      var on = (destinationDraft.categories || []).indexOf(category) !== -1;
      return '<label class="ad-chip"><input type="checkbox" data-draft-cats value="' + esc(category) + '"' + (on ? " checked" : "") + ">" + esc(category) + "</label>";
    }).join("");
    var form = '<div class="ad-item" id="destination-form"><div class="ad-item-head"><strong>' + title + '</strong></div>' +
      editorHtml(
        field("Title", "destinationDraft.title", destinationDraft.title) +
        field("Location", "destinationDraft.location", destinationDraft.location) +
        field("Rating", "destinationDraft.rating", destinationDraft.rating) +
        field("Travel dates", "destinationDraft.dateRange", destinationDraft.dateRange) +
        field("Inclusion note", "destinationDraft.inclusionNote", destinationDraft.inclusionNote) +
        field("Price", "destinationDraft.price", destinationDraft.price) +
        field("Book Now URL", "destinationDraft.url", destinationDraft.url, { type: "url" }) +
        '<div class="ad-field"><span class="ad-label">Categories</span><div class="ad-chips">' + chips + "</div></div>" +
        '<div class="ad-field"><label class="ad-label" for="destination-draft-alts">Image alt text, one per line</label><textarea class="ad-textarea" id="destination-draft-alts" data-draft-alts rows="3">' + esc((destinationDraft.alts || []).join("\n")) + "</textarea></div>"
      ) + draftPhotoMarkup("destination") + '<div class="ad-form-actions"><button class="ad-btn ad-btn--primary" type="button" data-save-destination>Save</button>' +
      (editingDestinationIndex >= 0 ? '<button class="ad-btn ad-btn--ghost" type="button" data-cancel-destination>Cancel</button>' : "") + "</div></div>";
    var list = site.destinations.map(function (destination, i) {
      return '<div class="ad-item"><div class="ad-item-head"><strong class="ad-list-title">' + esc(destination.title || ("Destination " + (i + 1))) +
        '</strong><div class="ad-record-actions"><button class="ad-btn ad-btn--ghost ad-btn--sm" type="button" data-edit-destination="' + i + '">Edit</button>' +
        '<button class="ad-btn ad-btn--danger ad-btn--sm" type="button" data-delete-destination="' + i + '">Delete</button></div></div>' +
        '<div class="ad-field"><span class="ad-label">Destination photos</span>' + (destination.images || []).map(function (_, j) {
          return slotMarkup("destinationPhoto-" + i + "-" + j, slots["destinationPhoto-" + i + "-" + j]);
        }).join("") + "</div></div>";
    }).join("");
    $("#dest-editor").innerHTML = form + (list || '<p class="ad-empty">No destinations yet.</p>');
  }
  function makeRecordId(prefix) {
    return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }
  function isHttpsUrl(value) {
    try { return new URL(String(value || "")).protocol === "https:"; } catch (e) { return false; }
  }
  function clearSiteCache() {
    try {
      localStorage.removeItem("gt_site_cache");
      localStorage.removeItem("gt_site_cache_v1");
      localStorage.removeItem("gt_site_data_v1");
      localStorage.removeItem("gt_hero_bg_cache");
    } catch (e) {}
  }
  function publishListUpdate(key, message) {
    site.meta = site.meta || {};
    site.meta.updatedAt = new Date().toISOString();
    setStatus(key, message + " Publishing...", true);
    return Promise.resolve().then(function () { return PUB.publishSite(site); }).then(function (result) {
      clearSiteCache();
      setStatus(key, message + " Published " + (result.publicUrl || "data/site.json") + ".", true);
      return { ok: true, result: result };
    }).catch(function (err) {
      setStatus(key, err.message || "Could not publish the list update.", false);
      return { ok: false, error: err };
    });
  }
  function saveDealDraft() {
    if (!dealDraft || !String(dealDraft.tagline || "").trim() || !isHttpsUrl(dealDraft.url)) {
      setStatus("deals", "Add a deal tagline and a valid HTTPS booking link.", false);
      return;
    }
    var previousDeals = clone(site.deals || []);
    var previousMeta = clone(site.meta || {});
    var previousDraft = clone(dealDraft);
    var previousIndex = editingDealIndex;
    var record = clone(dealDraft);
    if (editingDealIndex >= 0 && site.deals[editingDealIndex]) {
      var previous = site.deals[editingDealIndex];
      record.id = previous.id || record.id || makeRecordId("deal");
      record.bgImage = record.bgImage || previous.bgImage || "";
      site.deals.splice(editingDealIndex, 1, record);
    } else {
      record.id = record.id || makeRecordId("deal");
      record.bgImage = record.bgImage || "";
      site.deals.unshift(record);
    }
    dealDraft = emptyDeal();
    editingDealIndex = -1;
    paintAll();
    return publishListUpdate("deals", "Deal saved.").then(function (result) {
      if (!result.ok) {
        site.deals = previousDeals;
        site.meta = previousMeta;
        dealDraft = previousDraft;
        editingDealIndex = previousIndex;
        paintAll();
      }
      return result;
    });
  }
  function saveDestinationDraft() {
    if (!destinationDraft || !String(destinationDraft.title || "").trim() || !isHttpsUrl(destinationDraft.url)) {
      setStatus("destinations", "Add a destination title and a valid HTTPS booking link.", false);
      return;
    }
    var previousDestinations = clone(site.destinations || []);
    var previousMeta = clone(site.meta || {});
    var previousDraft = clone(destinationDraft);
    var previousIndex = editingDestinationIndex;
    var record = clone(destinationDraft);
    if (editingDestinationIndex >= 0 && site.destinations[editingDestinationIndex]) {
      var previous = site.destinations[editingDestinationIndex];
      record.id = previous.id || record.id || makeRecordId("destination");
      record.images = Array.isArray(record.images) && record.images.length ? record.images : previous.images || [""];
      site.destinations.splice(editingDestinationIndex, 1, record);
    } else {
      record.id = record.id || makeRecordId("destination");
      record.images = Array.isArray(record.images) && record.images.length ? record.images : [""];
      site.destinations.unshift(record);
    }
    destinationDraft = emptyDestination();
    editingDestinationIndex = -1;
    paintAll();
    return publishListUpdate("destinations", "Destination saved.").then(function (result) {
      if (!result.ok) {
        site.destinations = previousDestinations;
        site.meta = previousMeta;
        destinationDraft = previousDraft;
        editingDestinationIndex = previousIndex;
        paintAll();
      }
      return result;
    });
  }
  function renderWhoEditor() {
    var w = site.whoWeAre || {}, a = site.achievements || {};
    var parts = (w.statementParts || []).map(function (p, i) {
      return '<div class="ad-item"><div class="ad-item-head"><strong>Statement part ' + (i + 1) + '</strong></div>' +
        editorHtml(field("Text", "whoWeAre.statementParts." + i + ".text", p.text, { type: "textarea" }) + field("Style (muted or dark)", "whoWeAre.statementParts." + i + ".style", p.style)) + "</div>";
    }).join("");
    var items = (a.items || []).map(function (it, i) {
      return '<div class="ad-item"><div class="ad-item-head"><strong>Achievement ' + (i + 1) + '</strong></div>' +
        editorHtml(field("Value", "achievements.items." + i + ".value", it.value) + field("Label", "achievements.items." + i + ".label", it.label)) + "</div>";
    }).join("");
    $("#who-editor").innerHTML =
      '<div class="ad-card"><h2>Who We Are</h2>' + editorHtml(field("Pill badge", "whoWeAre.pill", w.pill)) + parts + "</div>" +
      '<div class="ad-card"><h2>Our Achievements</h2>' + editorHtml(field("Pill badge", "achievements.pill", a.pill)) + items + "</div>";
  }
  function renderTestiEditor() {
    var t = site.testimonials || {}, fv = t.featuredVideo || {};
    var revs = (t.reviews || []).map(function (r, i) {
      return '<div class="ad-item"><div class="ad-item-head"><strong>Review ' + (i + 1) + '</strong></div>' +
        editorHtml(
          field("Stars (1 to 5)", "testimonials.reviews." + i + ".stars", r.stars, { type: "number" }) +
          field("Heading", "testimonials.reviews." + i + ".heading", r.heading) +
          field("Comment", "testimonials.reviews." + i + ".comment", r.comment, { type: "textarea" }) +
          field("Reviewer name", "testimonials.reviews." + i + ".name", r.name) +
          field("Editorial label", "testimonials.reviews." + i + ".editorialLabel", r.editorialLabel, { type: "textarea" })
        ) + slotMarkup("reviewAvatar-" + i, slots["reviewAvatar-" + i]) + "</div>";
    }).join("");
    $("#testi-editor").innerHTML =
      '<div class="ad-card"><h2>Featured story</h2>' + editorHtml(
        field("Quote", "testimonials.featuredVideo.quote", fv.quote, { type: "textarea" }) +
        field("Author", "testimonials.featuredVideo.author", fv.author) +
        field("Role or label", "testimonials.featuredVideo.role", fv.role) +
        field("Image alt text", "testimonials.featuredVideo.imageAlt", fv.imageAlt)
      ) + slotMarkup("testiImage", slots.testiImage) + "</div>" +
      '<div class="ad-card"><h2>Reviews</h2>' + revs + "</div>";
  }
  function renderOfferEditor() {
    var o = site.offerSection || {};
    $("#offer-editor").innerHTML = editorHtml(
      field("Label", "offerSection.label", o.label) +
      field("Headline", "offerSection.headline", o.headline) +
      field("Discount callout", "offerSection.discountText", o.discountText) +
      field("Button text", "offerSection.ctaText", o.ctaText) +
      field("Button URL", "offerSection.ctaUrl", o.ctaUrl, { type: "url" })
    ) + slotMarkup("offerMedia", slots.offerMedia);
  }
  function renderAffiliateEditor() {
    var h = site.hero || {}, s = site.social || {};
    $("#affiliate-editor").innerHTML = editorHtml(
      field("Holiday tab link", "hero.affiliateHoliday", h.affiliateHoliday, { type: "url" }) +
      field("Hotels tab link", "hero.affiliateHotels", h.affiliateHotels, { type: "url" }) +
      field("Flight tab link", "hero.affiliateFlight", h.affiliateFlight, { type: "url" }) +
      field("Instagram URL", "social.instagram", s.instagram, { type: "url" }) +
      field("Facebook URL", "social.facebook", s.facebook, { type: "url" }) +
      field("TikTok URL", "social.tiktok", s.tiktok, { type: "url" }) +
      field("WhatsApp URL", "social.whatsapp", s.whatsapp, { type: "url" }) +
      field("Hero badge", "hero.badge", h.badge) +
      field("Hero headline", "hero.headline", h.headline) +
      field("Hero copy", "hero.copy", h.copy, { type: "textarea" })
    );
  }
  function renderBusinessEditor() {
    var b = site.businessDetails || {}, p = site.policies || {};
    $("#business-editor").innerHTML = '<div class="ad-card"><h2>Business details</h2>' + editorHtml(
      field("Business name", "businessDetails.name", b.name) +
      field("City", "businessDetails.city", b.city) +
      field("Country", "businessDetails.country", b.country) +
      field("Email", "businessDetails.email", b.email, { type: "email" }) +
      field("Hours", "businessDetails.hours", b.hours)
    ) + '</div><div class="ad-card"><h2>Policy pages</h2>' +
      field("Privacy policy", "policies.privacy", p.privacy, { type: "textarea", rows: 6 }) +
      field("Terms of service", "policies.terms", p.terms, { type: "textarea", rows: 6 }) +
      field("Refund policy", "policies.refund", p.refund, { type: "textarea", rows: 6 }) +
      field("Cookie policy", "policies.cookies", p.cookies, { type: "textarea", rows: 6 }) + "</div>";
  }
  /* ---------- Save handlers (one shared Save pipeline) ---------- */
  function adminFetch(path, method) {
    return window.GT_API.request(path, method);
  }
  function loadInbox(successMessage) {
    var cBox = $("#inbox-contacts"), pBox = $("#inbox-privacy"), st = $("#inbox-status");
    st.textContent = "Loading..."; st.className = "ad-status";
    return adminFetch("/contacts", "GET").then(function (cData) {
      return adminFetch("/privacy-requests", "GET").then(function (pData) { return { c: cData, p: pData }; });
    }).then(function (r) {
      var contacts = (r.c && r.c.contacts) || [], privacy = (r.p && r.p.requests) || [];
      sessionStorage.setItem("gt_inbox_count", String(contacts.length));
      sessionStorage.setItem("gt_privacy_count", String(privacy.length));
      renderDashboard();
      cBox.innerHTML = contacts.length ? contacts.map(function (c) {
        return '<article class="ad-inbox-item"><header><strong>' + esc(c.name) + '</strong><span class="ad-inbox-meta">' + esc(c.createdAt || "") + '</span></header>' +
          '<div class="ad-inbox-meta">' + esc(c.email) + ' &middot; consent ' + esc(c.consentTimestamp || "") + ' &middot; age confirmed ' + (c.ageConfirmed ? "yes" : "no") + '</div>' +
          '<p>' + esc(c.message) + '</p>' +
          '<div class="ad-inbox-actions"><a class="ad-btn ad-btn--ghost ad-btn--sm" data-mailto-send href="mailto:' + esc(c.email) + '?subject=Re%3A%20Your%20Globe%20Traveller%20message">mailto Send</a>' +
          '<button class="ad-btn ad-btn--danger ad-btn--sm" type="button" data-del-contact="' + esc(c.id) + '">Delete</button></div></article>';
      }).join("") : '<p class="ad-empty">No contact messages yet.</p>';
      pBox.innerHTML = privacy.length ? privacy.map(function (p) {
        return '<article class="ad-inbox-item"><header><strong>' + esc(p.type) + '</strong><span class="ad-inbox-meta">' + esc(p.createdAt || "") + '</span></header>' +
          '<div class="ad-inbox-meta">' + esc(p.email) + '</div>' +
          '<div class="ad-inbox-actions"><a class="ad-btn ad-btn--ghost ad-btn--sm" data-mailto-send href="mailto:' + esc(p.email) + '?subject=Your%20privacy%20request">mailto Send</a>' +
          '<button class="ad-btn ad-btn--danger ad-btn--sm" type="button" data-del-privacy="' + esc(p.id) + '">Delete</button></div></article>';
      }).join("") : '<p class="ad-empty">No privacy requests yet.</p>';
      st.textContent = successMessage || "Inbox refreshed."; st.className = "ad-status is-ok";
    }).catch(function (err) {
      st.textContent = err.message || "Could not load the inbox."; st.className = "ad-status is-error";
      cBox.innerHTML = '<p class="ad-empty">Enter the admin key to load messages.</p>';
      pBox.innerHTML = '<p class="ad-empty">Privacy requests appear here.</p>';
    });
  }
  document.addEventListener("click", function (e) {
    var mail = e.target.closest ? e.target.closest("[data-mailto-send]") : null;
    if (!mail) return;
    var status = $("#inbox-status");
    if (status) { status.textContent = "Opening your email app to prepare this message."; status.className = "ad-status is-ok"; }
  });
  document.addEventListener("click", function (e) {
    var del = e.target.closest ? e.target.closest("[data-del-contact]") : null;
    var privacyDel = e.target.closest ? e.target.closest("[data-del-privacy]") : null;
    if (!del && !privacyDel) return;
    var id = (del || privacyDel).getAttribute(del ? "data-del-contact" : "data-del-privacy");
    var path = del ? "/contacts?id=" : "/privacy-requests?id=";
    adminFetch(path + encodeURIComponent(id), "DELETE").then(function () { return loadInbox(del ? "Contact message deleted." : "Privacy request deleted."); })
      .catch(function (err) { $("#inbox-status").textContent = err.message; $("#inbox-status").className = "ad-status is-error"; });
  });
  $("#inbox-refresh").addEventListener("click", function () { loadInbox(); });

  function saveSection(key) {
    var btn = document.querySelector('[data-save="' + key + '"]');
    if (!site) {
      setStatus(key, "Site data is still loading. Refresh and try again.", false);
      return;
    }
    if (btn) btn.disabled = true;
    setStatus(key, "Saving and publishing...", true);
    site.meta = site.meta || {}; site.meta.updatedAt = new Date().toISOString();
    Promise.resolve().then(function () { return PUB.publishSite(site); }).then(function (res) {
      clearSiteCache();
      setStatus(key, "Published. Public link updated: " + (res.publicUrl || "data/site.json"), true);
    }).catch(function (err) {
      setStatus(key, err.message || "Save failed.", false);
    }).then(function () { if (btn) btn.disabled = false; });
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("[data-save]") : null;
    if (b) saveSection(b.getAttribute("data-save"));
  });
  document.addEventListener("click", function (e) {
    var target = e.target.closest ? e.target.closest("[data-save-deal], [data-cancel-deal], [data-edit-deal], [data-delete-deal], [data-save-destination], [data-cancel-destination], [data-edit-destination], [data-delete-destination]") : null;
    if (!target || !site) return;
    if (target.hasAttribute("data-save-deal")) { saveDealDraft(); return; }
    if (target.hasAttribute("data-cancel-deal")) {
      dealDraft = emptyDeal(); editingDealIndex = -1; renderDealsEditor(); return;
    }
    if (target.hasAttribute("data-edit-deal")) {
      editingDealIndex = Number(target.getAttribute("data-edit-deal"));
      dealDraft = clone(site.deals[editingDealIndex] || emptyDeal());
      renderDealsEditor();
      var dealForm = $("#deal-form");
      if (dealForm) {
        dealForm.scrollIntoView({ behavior: "smooth", block: "start" });
        var dealInput = dealForm.querySelector("input, textarea");
        if (dealInput) dealInput.focus();
      }
      return;
    }
    if (target.hasAttribute("data-delete-deal")) {
      var dealIndex = Number(target.getAttribute("data-delete-deal"));
      if (!site.deals[dealIndex]) return;
      site.deals.splice(dealIndex, 1);
      dealDraft = emptyDeal(); editingDealIndex = -1;
      paintAll();
      publishListUpdate("deals", "Deal deleted.");
      return;
    }
    if (target.hasAttribute("data-save-destination")) { saveDestinationDraft(); return; }
    if (target.hasAttribute("data-cancel-destination")) {
      destinationDraft = emptyDestination(); editingDestinationIndex = -1; renderDestEditor(); return;
    }
    if (target.hasAttribute("data-edit-destination")) {
      editingDestinationIndex = Number(target.getAttribute("data-edit-destination"));
      destinationDraft = clone(site.destinations[editingDestinationIndex] || emptyDestination());
      renderDestEditor();
      var destinationForm = $("#destination-form");
      if (destinationForm) {
        destinationForm.scrollIntoView({ behavior: "smooth", block: "start" });
        var destinationInput = destinationForm.querySelector("input, textarea");
        if (destinationInput) destinationInput.focus();
      }
      return;
    }
    if (target.hasAttribute("data-delete-destination")) {
      var destinationIndex = Number(target.getAttribute("data-delete-destination"));
      if (!site.destinations[destinationIndex]) return;
      site.destinations.splice(destinationIndex, 1);
      destinationDraft = emptyDestination(); editingDestinationIndex = -1;
      paintAll();
      publishListUpdate("destinations", "Destination deleted.");
    }
  });
  document.addEventListener("input", function (e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    if (t.hasAttribute("data-draft-alts") && destinationDraft) destinationDraft.alts = t.value.split(/\r?\n/).map(function (s) { return s.trim(); });
  });
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t && t.hasAttribute && t.hasAttribute("data-draft-cats") && destinationDraft) {
      destinationDraft.categories = $$('input[data-draft-cats]', $("#dest-editor")).filter(function (box) { return box.checked; }).map(function (box) { return box.value; });
    }
  });

  /* ---------- Load site data (no reload, no tab reset) ---------- */
  function paintAll() {
    renderMediaSlots();
    renderDealsEditor();
    renderDestEditor();
    renderWhoEditor();
    renderTestiEditor();
    renderOfferEditor();
    renderAffiliateEditor();
    renderBusinessEditor();
    renderDashboard();
  }
  function loadSite() {
    return fetch((CFG.dataUrl || "./data/site.json") + "?t=" + Date.now(), { cache: "no-store" })
      .then(function (res) { if (!res.ok) throw new Error("Could not load data/site.json"); return res.json(); })
      .then(function (data) {
        site = clone(data);
        paintAll();
        if (activeTab === "dashboard") renderDashboard();
        return data;
      })
      .catch(function (err) {
        uploadError(err);
        throw err;
      });
  }
  function uploadError(err) {
    var st = $("#ad-traffic-status");
    if (st) { st.textContent = err.message || "Refresh failed."; st.className = "ad-status is-error"; }
  }

  /* ---------- Refresh ---------- */
  $("#ad-refresh").addEventListener("click", function () {
    var button = $("#ad-refresh");
    if (button.disabled) return;
    button.disabled = true;
    Promise.all([loadSite(), refreshTraffic(), loadInbox()]).catch(function (err) {
      uploadError(err);
    }).finally(function () {
      button.disabled = false;
    });
  });

  /* ---------- Boot ---------- */
  document.addEventListener("DOMContentLoaded", function () {
    bindInputs();
    if (!requireLogin()) return;
    loadSite().catch(function (err) { console.error("Could not load site data.", err); });
    setTab("dashboard");
  });
})();
