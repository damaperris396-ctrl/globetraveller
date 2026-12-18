/* ==========================================================================
   Globe Traveller - Admin publishing helper (publish.js)
   --------------------------------------------------------------------------
   - Prompts once per browser tab session for the Admin publish key and holds
     it strictly in sessionStorage under "gt_publish_key". The key is cleared
     automatically on any 401.
   - Compresses uploaded photos on a canvas to crisp WebP:
       Hero  -> max width 1600px
       Deals, Destinations, About, Testimonials, Reviews -> max width 1200px
     at quality 0.80.
   - Publishes images/name.webp and data/site.json straight to GitHub through
     the Cloudflare Worker (POST /publish) so every phone and laptop worldwide
     gets the same files.
   No token or secret is ever stored in this file or in localStorage.
   ========================================================================== */
(function () {
  "use strict";

  const KEY_STORAGE = "gt_publish_key";
  const SITE_PATH = "data/site.json";
  const IMAGE_MAX_WIDTH = 1200;
  const WEBP_QUALITY = 0.8;

  /* Widgets that need the wide Hero size; everything else uses 1200px. */
  const WIDE_WIDGETS = { hero: 1600 };
  function maxWidthFor(kind) {
    return WIDE_WIDGETS[kind] || IMAGE_MAX_WIDTH;
  }

  function getKey() {
    try {
      return sessionStorage.getItem(KEY_STORAGE) || "";
    } catch {
      return "";
    }
  }
  function setKey(key) {
    try {
      if (key) sessionStorage.setItem(KEY_STORAGE, String(key));
      else sessionStorage.removeItem(KEY_STORAGE);
    } catch {}
  }
  function clearKey() {
    try {
      sessionStorage.removeItem(KEY_STORAGE);
    } catch {}
  }

  /* Ask once per tab session. Returns the key (or "" if the user cancels). */
  function ensureKey() {
    const existing = getKey();
    if (existing) return existing;
    let entered = "";
    try {
      entered = window.prompt(
        "Enter the Admin publish key to save changes to the live site:",
        "",
      );
    } catch {
      entered = "";
    }
    const key = String(entered || "").trim();
    if (key) setKey(key);
    return key;
  }

  /* Fetch wrapper: always sends X-Admin-Key and clears the stored key on 401. */
  async function authedFetch(path, options) {
    const key = ensureKey();
    if (!key) {
      const err = new Error("Admin publish key is required.");
      err.code = "UNAUTHORIZED";
      throw err;
    }
    const base = window.GT_API.workerUrl();
    if (!base) throw new Error("Worker URL is not configured.");
    const opts = Object.assign({}, options || {});
    opts.headers = Object.assign({}, opts.headers || {}, {
      "X-Admin-Key": key,
    });
    const res = await fetch(base + path, opts);
    if (res.status === 401) {
      clearKey();
      const err = new Error("Unauthorized. Enter the Admin publish key again.");
      err.code = "UNAUTHORIZED";
      throw err;
    }
    return res;
  }

  /* Compress a File to WebP via canvas. Resolves { file, dataUrl, width, height }. */
  function compressToWebp(file, maxWidth, quality) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error("No file selected."));
      if (!/^image\//i.test(file.type || ""))
        return reject(new Error("Please choose an image file."));
      const url = URL.createObjectURL(file);
      const img = new Image();
      let settled = false;
      let guard = null;
      const finish = (fn) => {
        if (settled) return;
        settled = true;
        if (guard) clearTimeout(guard);
        fn();
      };
      /* Never let a stuck decode stall the Admin Panel: fail after 15s. */
      guard = setTimeout(() => {
        finish(() => {
          URL.revokeObjectURL(url);
          reject(new Error("The image took too long to load. Try a smaller file."));
        });
      }, 15000);
      img.onload = () => {
        if (settled) return;
        try {
          const limit = maxWidth || IMAGE_MAX_WIDTH;
          const scale = Math.min(1, limit / (img.naturalWidth || limit));
          const w = Math.max(
            1,
            Math.round((img.naturalWidth || limit) * scale),
          );
          const h = Math.max(
            1,
            Math.round((img.naturalHeight || limit) * scale),
          );
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          const q = typeof quality === "number" ? quality : WEBP_QUALITY;
          const dataUrl = canvas.toDataURL("image/webp", q);
          const finishWith = (blob) => {
            URL.revokeObjectURL(url);
            if (!blob) {
              finish(() => reject(new Error("Could not encode the image as WebP.")));
              return;
            }
            const baseName = (file.name || "image").replace(/\.[^.]+$/, "");
            const safe = (
              baseName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "image"
            ).replace(/^-+|-+$/g, "");
            const webpFile = new File([blob], safe + ".webp", {
              type: "image/webp",
            });
            finish(() =>
              resolve({ file: webpFile, dataUrl, width: w, height: h, slug: safe }),
            );
          };
          try {
            canvas.toBlob(finishWith, "image/webp", q);
          } catch {
            finishWith(null);
          }
        } catch (err) {
          finish(() => {
            URL.revokeObjectURL(url);
            reject(err);
          });
        }
      };
      img.onerror = () => {
        finish(() => {
          URL.revokeObjectURL(url);
          reject(new Error("Could not read that image."));
        });
      };
      img.src = url;
      /* Some mobile browsers need an explicit decode for blob-URL images. */
      if (typeof img.decode === "function") {
        img.decode().then(() => { if (!settled && img.naturalWidth) img.onload(); }).catch(() => {});
      }
    });
  }

  /* ---------- Worker path + base64 normalization (prevents HTTP 400) ----------
     The deployed Worker accepts only:
       data/site.json
       images/<lowercase-letters-digits-hyphens>.webp
     Every upload path goes through normalizeWorkerPath right before the POST
     body is built, and the final string is re-checked before fetch. */
  const WORKER_SITE_PATH = "data/site.json";
  const WORKER_IMAGE_PATH_RE = /^images\/[a-z0-9-]+\.webp$/;

  function isValidWorkerPath(path) {
    return (
      typeof path === "string" &&
      (path === WORKER_SITE_PATH || WORKER_IMAGE_PATH_RE.test(path))
    );
  }

  function normalizeWorkerPath(rawPath) {
    let clean = String(rawPath == null ? "" : rawPath);
    clean = clean.replace(/[?#][\s\S]*$/, "").trim();
    clean = clean.replace(/\\/g, "/");
    while (/^\.?\//.test(clean)) clean = clean.replace(/^\.?\/+/, "");
    if (clean.toLowerCase() === WORKER_SITE_PATH) return WORKER_SITE_PATH;
    clean = clean.replace(/^images\//i, "");
    clean = clean.replace(/\.[^./]*$/, "");
    const slug = clean
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return "images/" + (slug || "hero") + ".webp";
  }

  /* Strip any data:image/...;base64, prefix and all whitespace/newlines;
     fail with a plain-language error before fetch when nothing is left. */
  function cleanBase64(raw) {
    let b = String(raw == null ? "" : raw).trim();
    const marker = b.indexOf("base64,");
    if (/^data:/i.test(b) && marker !== -1) b = b.slice(marker + 7);
    b = b.replace(/\s+/g, "");
    if (!b) {
      throw new Error("The file data is empty. Choose the photo again and retry.");
    }
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b)) {
      throw new Error("The file data could not be read. Choose the photo again and retry.");
    }
    return b;
  }

  /* Base64-encode UTF-8 text (used for data/site.json) without breaking on
     non-Latin characters such as the copyright sign. */
  function utf8ToBase64(text) {
    const bytes = new TextEncoder().encode(String(text == null ? "" : text));
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  /* Publish a compressed WebP to images/<slug>.webp via POST /publish. */
  async function publishImage(compressed, targetName, ext) {
    const extension = String(ext || (compressed && compressed.ext) || "webp").toLowerCase();
    const rawTarget =
      targetName ||
      (compressed && (compressed.slug || (compressed.file && compressed.file.name))) ||
      "image";
    const path = normalizeWorkerPath("images/" + rawTarget + "." + extension);
    if (!isValidWorkerPath(path)) {
      throw new Error("Could not prepare a valid upload path. Check the file name and try again.");
    }
    const base64 = cleanBase64(compressed && compressed.dataUrl);
    if (base64.length > 450000) {
      throw new Error(
        "Image is too large to publish. Use a smaller photo (under about 330 KB after compression).",
      );
    }
    const res = await authedFetch("/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path,
        contentBase64: base64,
        content: base64,
        encoding: "base64",
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.ok) {
      throw new Error(
        "Publish failed (HTTP " +
          res.status +
          "): " +
          ((data && data.error) || res.statusText || "unknown error"),
      );
    }
    return (
      data.url || "https://globetraveller.co.ke/" + path + "?v=" + Date.now()
    );
  }

  /* Publish the shared data/site.json to GitHub via POST /publish. */
  async function publishSite(site) {
    const path = normalizeWorkerPath(SITE_PATH);
    if (!isValidWorkerPath(path)) {
      throw new Error("Could not prepare the site data path. Try again.");
    }
    const base64 = cleanBase64(utf8ToBase64(JSON.stringify(site)));
    const res = await authedFetch("/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path,
        contentBase64: base64,
        content: base64,
        encoding: "base64",
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.ok) {
      throw new Error(
        "Publish failed (HTTP " +
          res.status +
          "): " +
          ((data && data.error) || res.statusText || "unknown error"),
      );
    }
    return data;
  }

  window.GTPublish = {
    KEY_STORAGE,
    getKey,
    setKey,
    clearKey,
    ensureKey,
    maxWidthFor,
    compressToWebp,
    normalizeWorkerPath,
    isValidWorkerPath,
    cleanBase64,
    publishImage,
    publishSite,
    authedFetch,
  };
})();
