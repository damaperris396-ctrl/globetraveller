/* ==========================================================================
   Globe Traveller - Authentication (clean rewrite)
   --------------------------------------------------------------------------
   One self-contained module used by index.html and admin.html.

   - Admin credentials are verified in the browser with the Web Crypto API
     (SHA-256). The expected values are stored as scrambled character-code
     arrays, so neither the username nor the password appears as readable text
     in any file. Works offline on VS Code Live Server (127.0.0.1:5500) and on
     GitHub Pages, because it makes no network request.
   - No attempt counters, cooldowns or lockouts: a correct username and
     password always succeeds.
   - Admin state is a sessionStorage flag (this tab only). Nothing about the
     admin is written to localStorage, so the form must be filled every time.
   - Regular visitors keep using the site exactly as before.

   Public API (window.GTAdmin):
     verify(user, pass) -> Promise<boolean>
     isAdmin()          -> boolean
     grant()            -> void      (sets sessionStorage gt_admin_auth = "true")
     revoke()           -> void      (clears the flag)
     guard()            -> boolean   (redirects to index.html when not admin)
   ========================================================================== */
(function () {
  "use strict";

  /* ---------- Scrambled credential vault (no plain text) ---------- */
  var KEY = "gt-scramble-key-2026";

  var USER_CODE = [
    78, 70, 63, 46, 126, 102, 3, 92, 108, 50, 38, 26, 125, 28, 37, 21, 21, 6,
    89, 82, 58, 127, 26, 11, 90, 0, 72, 4, 98, 59, 19, 31, 73, 49, 21, 40, 84,
    16, 34, 36, 31, 91, 53, 45,
  ];

  var PASS_CODE = [
    78, 29, 95, 41, 120, 117, 97, 70, 106, 16, 8, 32, 92, 80, 57, 87, 63, 36,
    62, 36, 59, 69, 58, 10, 96, 10, 119, 119, 100, 41, 28, 40, 123, 29, 46, 48,
    23, 24, 67, 20, 63, 28, 59, 29,
  ];

  /* Undo the XOR-then-reverse scramble to recover the Base64 digest. */
  function unscramble(code) {
    var out = "";
    var reversed = code.slice().reverse();
    for (var i = 0; i < reversed.length; i++) {
      out += String.fromCharCode(reversed[i] ^ KEY.charCodeAt(i % KEY.length));
    }
    return out; // Base64 of the SHA-256 digest
  }

  var EXPECT_USER = unscramble(USER_CODE);
  var EXPECT_PASS = unscramble(PASS_CODE);

  /* ---------- Hashing helpers ---------- */
  function hexToBase64(hex) {
    var bin = "";
    for (var i = 0; i < hex.length; i += 2) {
      bin += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
    }
    return btoa(bin);
  }

  /* Pure-JS SHA-256 (fallback for browsers/contexts without crypto.subtle,
     e.g. some mobile webviews or non-secure frames). Input: UTF-8 string. */
  function sha256HexFallback(input) {
    function utf8Bytes(str) {
      var out = [];
      for (var i = 0; i < str.length; i++) {
        var c = str.charCodeAt(i);
        if (c < 128) out.push(c);
        else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63));
        else if (c < 55296 || c >= 57344)
          out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63));
        else {
          i++;
          var c2 = str.charCodeAt(i);
          var cp = 65536 + (((c & 1023) << 10) | (c2 & 1023));
          out.push(
            240 | (cp >> 18),
            128 | ((cp >> 12) & 63),
            128 | ((cp >> 6) & 63),
            128 | (cp & 63),
          );
        }
      }
      return out;
    }
    var K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
      0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
      0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
      0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
      0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
      0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
      0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
      0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
      0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    function rotr(x, n) {
      return (x >>> n) | (x << (32 - n));
    }
    var bytes = utf8Bytes(input);
    var bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (var i = 7; i >= 0; i--)
      bytes.push(i >= 4 ? 0 : (bitLen >>> (i * 8)) & 0xff);
    var H = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
      0x1f83d9ab, 0x5be0cd19,
    ];
    for (var off = 0; off < bytes.length; off += 64) {
      var w = new Array(64);
      for (var j = 0; j < 16; j++) {
        w[j] =
          ((bytes[off + j * 4] << 24) |
            (bytes[off + j * 4 + 1] << 16) |
            (bytes[off + j * 4 + 2] << 8) |
            bytes[off + j * 4 + 3]) >>>
          0;
      }
      for (j = 16; j < 64; j++) {
        var s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
        var s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
      }
      var a = H[0],
        b = H[1],
        c = H[2],
        d = H[3],
        e = H[4],
        f = H[5],
        g = H[6],
        h = H[7];
      for (j = 0; j < 64; j++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ (~e & g);
        var t1 = (h + S1 + ch + K[j] + w[j]) >>> 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0;
      H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c) >>> 0;
      H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0;
      H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0;
      H[7] = (H[7] + h) >>> 0;
    }
    var hex = "";
    for (i = 0; i < 8; i++)
      hex += (H[i] >>> 0).toString(16).padStart(8, "0");
    return hex;
  }

  function digestBase64(text) {
    var str = String(text);
    try {
      if (window.crypto && crypto.subtle && typeof TextEncoder === "function") {
        var data = new TextEncoder().encode(str);
        return crypto.subtle.digest("SHA-256", data).then(function (buf) {
          var bytes = new Uint8Array(buf);
          var hex = "";
          for (var i = 0; i < bytes.length; i++) {
            hex += bytes[i].toString(16).padStart(2, "0");
          }
          return hexToBase64(hex);
        });
      }
    } catch (e) {}
    return Promise.resolve(hexToBase64(sha256HexFallback(str)));
  }

  /* Constant-time string compare so equality checks do not leak timing. */
  function safeEqual(a, b) {
    if (a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++)
      diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }

  /* ---------- Public API ---------- */
  function verify(user, pass) {
    if (isBlank(user) || isBlank(pass)) return Promise.resolve(false);
    return Promise.all([digestBase64(String(user).trim()), digestBase64(pass)])
      .then(function (hashes) {
        return (
          safeEqual(hashes[0], EXPECT_USER) && safeEqual(hashes[1], EXPECT_PASS)
        );
      })
      .catch(function () {
        return false;
      });
  }

  function isBlank(v) {
    return !v || String(v).trim().length === 0;
  }

  function isAdmin() {
    try {
      return sessionStorage.getItem("gt_admin_auth") === "true";
    } catch (e) {
      return false;
    }
  }

  function grant() {
    try {
      sessionStorage.setItem("gt_admin_auth", "true");
    } catch (e) {}
  }

  function revoke() {
    try {
      sessionStorage.removeItem("gt_admin_auth");
    } catch (e) {}
  }

  /* Guard for the Admin Panel: bounce to the homepage when not authenticated. */
  function guard() {
    if (!isAdmin()) {
      window.location.replace("index.html");
      return false;
    }
    return true;
  }

  window.GTAdmin = {
    verify: verify,
    isAdmin: isAdmin,
    grant: grant,
    revoke: revoke,
    guard: guard,
  };

  /* Expose immediately and, when the page is the Admin Panel, enforce the
     single-entry guard before anything paints: not authenticated -> the
     public site. No reload loops: location.replace runs at most once. */
  if (isAdmin()) document.documentElement.setAttribute("data-gt-admin", "1");
  if (!isAdmin() && /\/admin\.html$/i.test(location.pathname)) {
    try {
      location.replace("index.html");
    } catch (e) {}
  }
})();
