/* Globe Traveller publishing helper used by admin.html.
   Stores the admin key only in sessionStorage (cleared when the tab closes or on HTTP 401). */
(function () {
  "use strict";
  var KEY_STORE = "gt_publish_key";
  var MAX_BINARY = 60 * 1024 * 1024;

  function workerUrl() {
    return (window.GT_CONFIG && window.GT_CONFIG.workerUrl) || "https://gt-publish.damaperris396.workers.dev";
  }

  function getKey() {
    try { return sessionStorage.getItem(KEY_STORE) || ""; } catch (e) { return ""; }
  }

  function setKey(value) {
    try { if (value) sessionStorage.setItem(KEY_STORE, value); else sessionStorage.removeItem(KEY_STORE); } catch (e) { /* ignore */ }
  }

  function clearKey() { setKey(""); }

  function promptKey(force) {
    var existing = getKey();
    if (existing && !force) return existing;
    var entered = window.prompt("Enter your Admin Key (kept only for this tab session):", "");
    if (entered === null) return existing;
    entered = entered.trim();
    if (!entered) return existing;
    setKey(entered);
    return entered;
  }

  function slugify(name) {
    return String(name || "")
      .toLowerCase()
      .replace(/^.*[\\/]/, "")
      .replace(/\.[a-z0-9]+$/, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "media";
  }

  function normalizePath(path, fallbackName) {
    var raw = String(path || "").trim();
    if (!raw) raw = fallbackName || "media";
    if (/^data\/site\.json$/i.test(raw)) return "data/site.json";
    var file = raw.replace(/^\.?\//, "").replace(/^images\//i, "");
    var dot = file.lastIndexOf(".");
    var ext = dot > -1 ? file.slice(dot + 1).toLowerCase() : "webp";
    if (["webp", "mp4", "webm"].indexOf(ext) === -1) ext = "webp";
    var slug = slugify(dot > -1 ? file.slice(0, dot) : file);
    return "images/" + slug + "." + ext;
  }

  function uniqueUploadPath(name, extension) {
    var suffix = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
    return "images/" + slugify(name).slice(0, 42) + "-" + suffix + "." + extension;
  }

  function normalizeBase64(value) {
    var cleaned = String(value || "").replace(/^data:[^,]*;base64,/i, "").replace(/\s+/g, "");
    if (!cleaned || !/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned) || cleaned.indexOf("=") > -1 && cleaned.length % 4 !== 0) {
      throw new Error("The selected file did not produce valid Base64 data.");
    }
    var remainder = cleaned.length % 4;
    if (remainder === 1) throw new Error("The selected file produced invalid Base64 data.");
    return cleaned + (remainder ? new Array(4 - remainder + 1).join("=") : "");
  }
  function stripDataUrl(value) {
    return normalizeBase64(value);
  }

  function bytesToBase64(bytes) {
    var bin = "";
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }
  function utf8ToBase64(text) {
    return bytesToBase64(new TextEncoder().encode(text));
  }
  function decodedJsonBase64(value) {
    var normalized = normalizeBase64(value);
    var decoded = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(normalized), function (c) { return c.charCodeAt(0); }));
    JSON.parse(decoded);
    return normalized;
  }

  /* SHA-256 (Web Crypto with pure JS fallback). Used for admin login; never stores plain text. */
  function sha256HexPure(text) {
    function rr(n, x) { return (x >>> n) | (x << (32 - n)); }
    var K = [], H = [], i;
    var primes = [], c = 2;
    while (primes.length < 64) {
      var isP = true;
      for (var d = 2; d * d <= c; d += 1) if (c % d === 0) { isP = false; break; }
      if (isP) primes.push(c);
      c += 1;
    }
    for (i = 0; i < 64; i += 1) K[i] = (Math.pow(primes[i], 1 / 3) % 1 * 4294967296) | 0;
    for (i = 0; i < 8; i += 1) H[i] = (Math.pow(primes[i], 1 / 2) % 1 * 4294967296) | 0;
    var bytes = [];
    var enc = unescape(encodeURIComponent(text));
    for (i = 0; i < enc.length; i += 1) bytes.push(enc.charCodeAt(i));
    var bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    var hiLen = Math.floor(bitLen / 4294967296), loLen = bitLen >>> 0;
    bytes.push((hiLen >>> 24) & 255, (hiLen >>> 16) & 255, (hiLen >>> 8) & 255, hiLen & 255);
    bytes.push((loLen >>> 24) & 255, (loLen >>> 16) & 255, (loLen >>> 8) & 255, loLen & 255);
    for (var off = 0; off < bytes.length; off += 64) {
      var w = new Array(64);
      for (i = 0; i < 16; i += 1) w[i] = (bytes[off + i * 4] << 24) | (bytes[off + i * 4 + 1] << 16) | (bytes[off + i * 4 + 2] << 8) | bytes[off + i * 4 + 3];
      for (i = 16; i < 64; i += 1) {
        var s0 = rr(7, w[i - 15]) ^ rr(18, w[i - 15]) ^ (w[i - 15] >>> 3);
        var s1 = rr(17, w[i - 2]) ^ rr(19, w[i - 2]) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      var a = H[0], b = H[1], cc = H[2], dd = H[3], e0 = H[4], f = H[5], g = H[6], h = H[7];
      for (i = 0; i < 64; i += 1) {
        var S1 = rr(6, e0) ^ rr(11, e0) ^ rr(25, e0);
        var ch = (e0 & f) ^ (~e0 & g);
        var t1 = (h + S1 + ch + K[i] + w[i]) | 0;
        var S0 = rr(2, a) ^ rr(13, a) ^ rr(22, a);
        var maj = (a & b) ^ (a & cc) ^ (b & cc);
        var t2 = (S0 + maj) | 0;
        h = g; g = f; f = e0; e0 = (dd + t1) | 0; dd = cc; cc = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + cc) | 0; H[3] = (H[3] + dd) | 0;
      H[4] = (H[4] + e0) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    var hex = "";
    for (i = 0; i < 8; i += 1) hex += ("00000000" + (H[i] >>> 0).toString(16)).slice(-8);
    return hex;
  }
  function sha256Hex(text) {
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      return window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
      }).catch(function () { return sha256HexPure(text); });
    }
    return Promise.resolve(sha256HexPure(text));
  }
  window.GT_SHA256 = sha256Hex;

  function compressImage(file, maxWidth, quality) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error("Could not read the selected image.")); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error("The selected file is not a readable image.")); };
        img.onload = function () {
          var limit = maxWidth || 1200;
          var scale = img.naturalWidth > limit ? limit / img.naturalWidth : 1;
          var w = Math.max(1, Math.round(img.naturalWidth * scale));
          var h = Math.max(1, Math.round(img.naturalHeight * scale));
          var canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext("2d");
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, 0, 0, w, h);
          var dataUrl = canvas.toDataURL("image/webp", quality || 0.8);
          if (dataUrl.indexOf("data:image/webp") !== 0) {
            reject(new Error("This browser cannot encode WebP images. Please use a recent browser."));
            return;
          }
          resolve({ dataUrl: dataUrl, width: w, height: h });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error("Could not read the selected file.")); };
      reader.onload = function () { resolve({ dataUrl: String(reader.result || ""), width: 0, height: 0 }); };
      reader.readAsDataURL(file);
    });
  }

  async function prepareUpload(file, kind) {
    var name = (file && file.name) || "media";
    var type = (file && file.type) || "";
    var isVideo = /\.(mp4|webm)$/i.test(name) || /^video\/(?:mp4|webm)$/i.test(type);
    if (isVideo) {
      if (file.size > MAX_BINARY) throw new Error("Video is larger than 60 MB. Please compress it first.");
      var raw = await fileToBase64(file);
      var videoExtension = /\.(mp4|webm)$/i.exec(name);
      var videoName = videoExtension ? name : name + (type.toLowerCase() === "video/webm" ? ".webm" : ".mp4");
      var videoFormat = videoExtension ? videoExtension[1].toLowerCase() : type.toLowerCase() === "video/webm" ? "webm" : "mp4";
      return { path: uniqueUploadPath(videoName, videoFormat), contentBase64: stripDataUrl(raw.dataUrl), kind: "video", width: 0, height: 0 };
    }
    if (!/^image\//i.test(type) && !/\.(png|jpe?g|webp|gif|avif)$/i.test(name)) {
      throw new Error("Please choose an image (WebP, PNG or JPG) or a video (MP4 or WebM).");
    }
    var maxWidth = kind === "hero" ? 1600 : 1200;
    var out = await compressImage(file, maxWidth, 0.82);
    return { path: uniqueUploadPath(name, "webp"), contentBase64: stripDataUrl(out.dataUrl), kind: "image", width: out.width, height: out.height };
  }

  async function publish(payload) {
    if (!payload || !payload.path) throw new Error("Nothing to publish: a path is required.");
    var key = promptKey(false);
    if (!key) throw new Error("An Admin Key is required to publish.");
    var body = { path: normalizePath(payload.path) };
    if (body.path === "data/site.json") {
      if (typeof payload.content === "string") {
        body.contentBase64 = utf8ToBase64(payload.content);
      } else if (typeof payload.contentBase64 === "string" && payload.contentBase64) {
        try { body.contentBase64 = decodedJsonBase64(payload.contentBase64); }
        catch (e) {
          JSON.parse(payload.contentBase64);
          body.contentBase64 = utf8ToBase64(payload.contentBase64);
        }
      } else {
        throw new Error("Nothing to publish: valid site JSON content is required.");
      }
    } else if (typeof payload.contentBase64 === "string" && payload.contentBase64) {
      body.contentBase64 = stripDataUrl(payload.contentBase64);
    } else if (typeof payload.content === "string") {
      body.contentBase64 = stripDataUrl(payload.content);
    } else {
      throw new Error("Nothing to publish: content is required.");
    }
    var res;
    try {
      res = await fetch(workerUrl() + "/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Admin-Key": key.trim() },
        body: JSON.stringify(body)
      });
    } catch (e) {
      throw new Error("Could not reach the publishing service. Check your connection and try again.");
    }
    var data = null, responseText = "";
    try {
      responseText = await res.text();
      data = responseText ? JSON.parse(responseText) : null;
    } catch (e) { data = null; }
    if (res.status === 401) {
      clearKey();
      throw new Error("Worker HTTP 401: " + ((data && (data.error || data.message)) || responseText || "The Admin Key was rejected and cleared for this session."));
    }
    if (!res.ok || !data || !data.ok) {
      throw new Error("Worker HTTP " + res.status + ": " + ((data && (data.error || data.message)) || responseText || "Publish failed."));
    }
    return data;
  }

  function publishSite(site) {
    return publish({ path: "data/site.json", content: JSON.stringify(site, null, 2) });
  }
  async function deleteMedia(path) {
    var key = promptKey(false);
    if (!key) throw new Error("An Admin Key is required to delete media.");
    var mediaUrl;
    try { mediaUrl = new URL(String(path || ""), "https://globetraveller.co.ke/"); }
    catch (e) { throw new Error("Only uploaded image and video files can be deleted."); }
    var cleanPath = decodeURIComponent(mediaUrl.pathname).replace(/^\/+/, "");
    if (mediaUrl.origin !== "https://globetraveller.co.ke") throw new Error("Only uploaded image and video files can be deleted.");
    if (!/^images\/[a-z0-9-]+\.(webp|mp4|webm)$/i.test(cleanPath)) {
      throw new Error("Only uploaded image and video files can be deleted.");
    }
    var response;
    try {
      response = await fetch(workerUrl() + "/publish?path=" + encodeURIComponent(cleanPath), {
        method: "DELETE",
        headers: { "X-Admin-Key": key.trim() }
      });
    } catch (e) {
      throw new Error("Could not reach the publishing service. Check your connection and try again.");
    }
    var text = await response.text(), data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) {}
    if (response.status === 401) {
      clearKey();
      throw new Error("Worker HTTP 401: " + ((data && (data.error || data.message)) || text || "The Admin Key was rejected and cleared for this session."));
    }
    if (!response.ok || !data || !data.ok) {
      throw new Error("Worker HTTP " + response.status + ": " + ((data && (data.error || data.message)) || text || "Delete failed."));
    }
    return data;
  }

  window.GT_PUBLISH = {
    getKey: getKey,
    setKey: setKey,
    clearKey: clearKey,
    promptKey: promptKey,
    slugify: slugify,
    normalizePath: normalizePath,
    stripDataUrl: stripDataUrl,
    bytesToBase64: bytesToBase64,
    normalizeBase64: normalizeBase64,
    compressImage: compressImage,
    prepareUpload: prepareUpload,
    publish: publish,
    publishSite: publishSite,
    deleteMedia: deleteMedia
  };
})();
