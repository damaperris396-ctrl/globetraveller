/* ==========================================================================
   Globe Traveller - Cloudflare Worker backend
   --------------------------------------------------------------------------
   Replaces Firestore with a lightweight publisher:
     POST /publish     (X-Admin-Key)  -> GitHub Contents API
                                        (data/site.json, images/[a-z0-9-]+.webp)
     POST /contact     (public)       -> saves a contact message to KV (GT_KV)
     GET  /contacts    (X-Admin-Key)  -> lists contact messages
     DELETE /contacts?id=... (X-Admin-Key) -> deletes a contact message

   Secrets and variables (set in Cloudflare dashboard, never in this file):
     GITHUB_TOKEN   - fine-grained PAT with Contents read/write on the repo
     GITHUB_OWNER   - repo owner (damaperris396-ctrl)
     GITHUB_REPO    - repo name (globetraveller)
     GITHUB_BRANCH  - branch to publish to (main)
     ADMIN_KEY      - shared admin publish key
     GT_KV          - optional KV namespace binding for contact messages

   Zero npm dependencies: fetch, Request, Response and crypto are built in.
   ========================================================================== */

const ALLOWED_ORIGINS = [
  "https://globetraveller.co.ke",
  "https://www.globetraveller.co.ke",
];

const MAX_BASE64_LENGTH = 450000;
const SITE_PATH = "data/site.json";
const IMAGE_PATH_RE = /^images\/[a-z0-9-]+\.(webp|mp4|webm)$/;

function corsHeaders(origin) {
  const allow =
    ALLOWED_ORIGINS.indexOf(origin) !== -1 ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Admin-Key",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: Object.assign(
      { "Content-Type": "application/json; charset=utf-8" },
      corsHeaders(origin),
    ),
  });
}

/* Constant-time-ish comparison so key checks do not leak timing. */
function safeEqual(a, b) {
  const x = String(a == null ? "" : a);
  const y = String(b == null ? "" : b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

function isAdmin(request, env) {
  const key = request.headers.get("X-Admin-Key") || "";
  return !!env.ADMIN_KEY && safeEqual(key, env.ADMIN_KEY);
}

function githubConfig(env) {
  return {
    owner: env.GITHUB_OWNER || "",
    repo: env.GITHUB_REPO || "",
    branch: env.GITHUB_BRANCH || "main",
    token: env.GITHUB_TOKEN || "",
  };
}

function githubHeaders(token) {
  return {
    Authorization: "Bearer " + token,
    Accept: "application/vnd.github+json",
    "User-Agent": "globe-traveller-publisher",
    "Content-Type": "application/json",
  };
}

/* ---------- GitHub Contents API ------------------------------------------ */

/* Read the existing file sha on the configured branch (null when absent). */
async function ghGetSha(env, path) {
  const cfg = githubConfig(env);
  const apiUrl = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/${path}`;
  const url = apiUrl + "?ref=" + encodeURIComponent(env.GITHUB_BRANCH || "main");
  const res = await fetch(url, { headers: githubHeaders(cfg.token) });
  if (res.status === 404) return { sha: null, exists: false };
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(
      "GitHub read failed (" + res.status + "): " + txt.slice(0, 200),
    );
  }
  const data = await res.json();
  return { sha: data.sha || null, exists: true };
}

/* Create or update a file. `base64Content` is the base64 file body. */
async function ghPutFile(env, path, base64Content, message) {
  const cfg = githubConfig(env);
  const existing = await ghGetSha(env, path);
  const apiUrl = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/${path}`;
  const body = {
    message: message || "Publish " + path,
    content: base64Content,
    branch: cfg.branch,
  };
  if (existing.sha) body.sha = existing.sha;
  const res = await fetch(apiUrl, {
    method: "PUT",
    headers: githubHeaders(cfg.token),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(
      "GitHub write failed (" + res.status + "): " + txt.slice(0, 300),
    );
  }
  const data = await res.json();
  return {
    sha: (data.content && data.content.sha) || existing.sha || null,
    commit: (data.commit && data.commit.sha) || null,
  };
}

/* ---------- Path + payload validation ------------------------------------ */

function validBase64(str) {
  return (
    typeof str === "string" &&
    str.replace(/\s+/g, "").length > 0 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(str.replace(/\s+/g, ""))
  );
}

/* Accept both raw base64 and data:*;base64,... payloads, and drop any
   whitespace/newlines before validation or decoding. */
function sanitizeBase64(value) {
  let s = String(value == null ? "" : value).trim();
  const comma = s.indexOf("base64,");
  if (comma !== -1 && /^data:[^,]*;base64,/i.test(s)) {
    s = s.slice(comma + "base64,".length);
  }
  return s.replace(/\s+/g, "");
}

function decodeBase64ToBytes(b64) {
  const clean = String(b64 || "").replace(/\s+/g, "");
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function encodeUtf8Base64(text) {
  const bytes = new TextEncoder().encode(String(text));
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function validatePublishPath(path) {
  if (path === SITE_PATH) return true;
  return IMAGE_PATH_RE.test(String(path || ""));
}

/* ---------- Handlers ---------------------------------------------------- */

async function handlePublish(request, env, origin) {
  if (!isAdmin(request, env))
    return json({ ok: false, error: "Unauthorized" }, 401, origin);
  const cfg = githubConfig(env);
  if (!cfg.owner || !cfg.repo || !cfg.token) {
    return json(
      {
        ok: false,
        error: "GitHub publishing is not configured on the Worker.",
      },
      500,
      origin,
    );
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid JSON body." }, 400, origin);
  }
  const path = String((body && body.path) || "")
    .replace(/^\/+/, "")
    .trim();
  const rawBase64 = String(
    (body && (body.contentBase64 || body.content)) || "",
  );
  const encoding = String((body && body.encoding) || "base64").toLowerCase();

  if (!validatePublishPath(path)) {
    return json(
      {
        ok: false,
        field: "path",
        error:
          "Invalid path: '" +
          path +
          "'. Use data/site.json or images/lowercase-name.webp, .mp4 or .webm.",
      },
      400,
      origin,
    );
  }
  const rawText = rawBase64.trim();
  if (!rawText.length) {
    return json(
      {
        ok: false,
        field: "contentBase64",
        error: "Invalid contentBase64: content is missing or empty.",
      },
      400,
      origin,
    );
  }

  let base64;
  if (encoding === "plain" || encoding === "utf8") {
    /* Only data/site.json may arrive as plain JSON text. */
    if (path !== SITE_PATH) {
      return json(
        {
          ok: false,
          field: "encoding",
          error: "Only data/site.json may be sent as plain text.",
        },
        400,
        origin,
      );
    }
    if (rawText.length > MAX_BASE64_LENGTH) {
      return json(
        { ok: false, field: "contentBase64", error: "Payload too large." },
        413,
        origin,
      );
    }
    base64 = encodeUtf8Base64(rawText);
  } else if (encoding === "base64") {
    const clean = sanitizeBase64(rawBase64);
    if (!clean.length) {
      return json(
        {
          ok: false,
          field: "contentBase64",
          error: "Invalid contentBase64: content is empty after stripping prefix.",
        },
        400,
        origin,
      );
    }
    if (clean.length > MAX_BASE64_LENGTH) {
      return json(
        { ok: false, field: "contentBase64", error: "Payload too large." },
        413,
        origin,
      );
    }
    if (!validBase64(clean)) {
      return json(
        {
          ok: false,
          field: "contentBase64",
          error: "Invalid contentBase64: content is not valid base64.",
        },
        400,
        origin,
      );
    }
    base64 = clean;
  } else {
    return json(
      { ok: false, field: "encoding", error: "Unknown encoding." },
      400,
      origin,
    );
  }

  /* Validate that .webp bytes really are a WebP (RIFF....WEBP);
     .mp4 / .webm are accepted as-is by the path regex above. */
  if (path !== SITE_PATH && /\.webp$/i.test(path)) {
    try {
      const bytes = decodeBase64ToBytes(base64);
      const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
      const webp = String.fromCharCode(
        bytes[8],
        bytes[9],
        bytes[10],
        bytes[11],
      );
      if (riff !== "RIFF" || webp !== "WEBP") {
        return json(
          { ok: false, field: "contentBase64", error: "Image must be a WebP file." },
          400,
          origin,
        );
      }
    } catch {
      return json(
        { ok: false, field: "contentBase64", error: "Could not read image bytes." },
        400,
        origin,
      );
    }
  }

  try {
    const out = await ghPutFile(
      env,
      path,
      base64,
      "Publish " + path + " from Admin Panel",
    );
    const publicUrl = `https://globetraveller.co.ke/${path}?v=${Date.now()}`;
    return json(
      {
        ok: true,
        path,
        sha: out.sha,
        commit: out.commit,
        url: publicUrl,
        publicUrl,
      },
      200,
      origin,
    );
  } catch (err) {
    return json(
      {
        ok: false,
        error: err && err.message ? err.message : "GitHub publish failed.",
      },
      502,
      origin,
    );
  }
}

/* ---------- Contact messages (KV) ---------------------------------------- */

const CONTACTS_KEY = "contacts";
const MAX_CONTACTS = 500;

async function readContacts(env) {
  if (!env.GT_KV) return [];
  try {
    const raw = await env.GT_KV.get(CONTACTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeContacts(env, list) {
  await env.GT_KV.put(
    CONTACTS_KEY,
    JSON.stringify(list.slice(0, MAX_CONTACTS)),
  );
}

function isEmail(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || ""));
}

async function handleContact(request, env, origin) {
  if (!env.GT_KV) {
    return json(
      { ok: false, error: "Contact storage is not configured." },
      503,
      origin,
    );
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid JSON body." }, 400, origin);
  }
  const name = String((body && body.name) || "")
    .trim()
    .slice(0, 120);
  const email = String((body && body.email) || "")
    .trim()
    .slice(0, 160);
  const message = String((body && body.message) || "")
    .trim()
    .slice(0, 4000);
  const subject = String((body && body.subject) || "")
    .trim()
    .slice(0, 160);
  if (!name || !email || !message) {
    return json(
      { ok: false, error: "Name, email and message are required." },
      400,
      origin,
    );
  }
  if (!isEmail(email)) {
    return json(
      { ok: false, error: "Please enter a valid email address." },
      400,
      origin,
    );
  }
  const rec = {
    id: "c" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
    ts: Date.now(),
    name,
    email,
    subject,
    message,
  };
  try {
    const list = await readContacts(env);
    list.unshift(rec);
    await writeContacts(env, list);
  } catch (err) {
    return json(
      { ok: false, error: "Could not save the message." },
      500,
      origin,
    );
  }
  return json({ ok: true, id: rec.id }, 200, origin);
}

async function handleContacts(request, env, origin) {
  if (!isAdmin(request, env))
    return json({ ok: false, error: "Unauthorized" }, 401, origin);
  if (!env.GT_KV) return json({ ok: true, contacts: [] }, 200, origin);
  const url = new URL(request.url);
  if (request.method === "GET") {
    const list = await readContacts(env);
    return json({ ok: true, contacts: list }, 200, origin);
  }
  if (request.method === "DELETE") {
    const id = String(url.searchParams.get("id") || "").trim();
    if (!id) return json({ ok: false, error: "Missing id." }, 400, origin);
    try {
      const list = await readContacts(env);
      const next = list.filter((m) => String(m.id) !== id);
      if (next.length === list.length) {
        return json({ ok: false, error: "Message not found." }, 404, origin);
      }
      await writeContacts(env, next);
      return json({ ok: true, deleted: id }, 200, origin);
    } catch (err) {
      return json(
        { ok: false, error: "Could not delete the message." },
        500,
        origin,
      );
    }
  }
  return json({ ok: false, error: "Method not allowed." }, 405, origin);
}

/* ---------- Router ------------------------------------------------------- */

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const route = url.pathname.replace(/\/+$/, "") || "/";

    try {
      if (route === "/publish") {
        if (request.method !== "POST")
          return json({ ok: false, error: "Method not allowed." }, 405, origin);
        return await handlePublish(request, env, origin);
      }
      if (route === "/contact") {
        if (request.method === "POST")
          return await handleContact(request, env, origin);
        return json({ ok: false, error: "Method not allowed." }, 405, origin);
      }
      if (route === "/contacts") {
        return await handleContacts(request, env, origin);
      }
      if (route === "/" || route === "/health") {
        return json(
          { ok: true, service: "globe-traveller-publisher" },
          200,
          origin,
        );
      }
      return json({ ok: false, error: "Not found." }, 404, origin);
    } catch (err) {
      return json(
        {
          ok: false,
          error: err && err.message ? err.message : "Worker error.",
        },
        500,
        origin,
      );
    }
  },
};
