/* ==========================================================================
   Globe Traveller - Authentication (clean rewrite)
   --------------------------------------------------------------------------
   One self-contained module used by index.html and admin.html.

   - Admin credentials are verified in the browser with the Web Crypto API
     (SHA-256). The expected values are stored as scrambled character-code
     arrays, so neither the username nor the password appears as readable text
     in any file. Works offline on VS Code Live Server (127.0.0.1:5500) and on
     Netlify, because it makes no network request.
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

  function digestBase64(text) {
    var data = new TextEncoder().encode(String(text));
    return crypto.subtle.digest("SHA-256", data).then(function (buf) {
      var bytes = new Uint8Array(buf);
      var hex = "";
      for (var i = 0; i < bytes.length; i++) {
        hex += bytes[i].toString(16).padStart(2, "0");
      }
      return hexToBase64(hex);
    });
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

  /* Expose immediately: a blocking <script> tag in <head> sets the flag before
     the page paints, so the Admin Panel guard can read it at the very top of its
     own script. */
  if (isAdmin()) document.documentElement.setAttribute("data-gt-admin", "1");
})();
