/* Globe Traveller Cloudflare Worker: secure publishing, contact inbox and privacy requests.
   Secrets (set with wrangler secret put): GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO, GITHUB_BRANCH, ADMIN_KEY
   KV binding: GT_KV */

const ALLOWED_ORIGINS = [
  "https://globetraveller.co.ke",
  "https://www.globetraveller.co.ke",
  "http://localhost:8788",
  "http://127.0.0.1:8788"
];
const ALLOWED_METHODS = "GET, POST, DELETE, OPTIONS";
const ALLOWED_HEADERS = "Content-Type, X-Admin-Key";
const TEXT_PATH = /^data\/site\.json$/;
const BINARY_PATH = /^images\/[a-z0-9-]+\.(webp|mp4|webm)$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/;

function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": ALLOWED_METHODS,
    "Access-Control-Allow-Headers": ALLOWED_HEADERS,
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function json(data, status, request) {
  const headers = Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, corsHeaders(request));
  return new Response(JSON.stringify(data), { status: status || 200, headers: headers });
}

function isAdmin(request, env) {
  const key = request.headers.get("X-Admin-Key") || "";
  return Boolean(env.ADMIN_KEY) && key.length > 0 && key === env.ADMIN_KEY;
}

async function readJson(request) {
  try { return await request.json(); } catch (e) { return null; }
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function normalizeBase64(value) {
  const clean = String(value || "").replace(/^data:[^,]*;base64,/i, "").replace(/\s+/g, "");
  if (!clean || !/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || (clean.includes("=") && clean.length % 4 !== 0)) {
    throw new Error("Content is not valid base64.");
  }
  const remainder = clean.length % 4;
  if (remainder === 1) throw new Error("Content is not valid base64.");
  return clean + (remainder ? "=".repeat(4 - remainder) : "");
}

function bytesToBase64(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function utf8ToBase64(text) {
  return bytesToBase64(new TextEncoder().encode(text));
}

function githubConfig(env) {
  return {
    token: String(env.GITHUB_TOKEN || env.GH_TOKEN || env["GITHUB-TOKEN"] || "").trim(),
    owner: String(env.GITHUB_OWNER || "damaperris396-ctrl").trim(),
    repo: String(env.GITHUB_REPO || "globetraveller").trim(),
    branch: String(env.GITHUB_BRANCH || "main").trim()
  };
}

async function githubErrorMessage(response) {
  const body = await response.text();
  if (!body) return "";
  try {
    const parsed = JSON.parse(body);
    if (parsed && typeof parsed.message === "string") return parsed.message;
  } catch (e) {}
  return body.trim();
}

async function publish(request, env) {
  if (!isAdmin(request, env)) return json({ ok: false, error: "Unauthorized. A valid admin key is required." }, 401, request);
  const github = githubConfig(env);
  const missingConfig = [];
  if (!github.owner) missingConfig.push({ name: "GITHUB_OWNER", label: "GitHub owner" });
  if (!github.repo) missingConfig.push({ name: "GITHUB_REPO", label: "GitHub repository" });
  if (!github.token) missingConfig.push({ name: "GITHUB_TOKEN", label: "GitHub token" });
  if (missingConfig.length) {
    return json({
      ok: false,
      error: "Server is missing required configuration: " + missingConfig.map(function (item) { return item.label; }).join(", ") + ".",
      missingVariables: missingConfig.map(function (item) { return item.name; })
    }, 500, request);
  }
  const body = await readJson(request);
  if (!body || typeof body.path !== "string") return json({ ok: false, error: "Request body must include a path." }, 400, request);

  const path = body.path;
  const isText = TEXT_PATH.test(path);
  const isBinary = BINARY_PATH.test(path);
  if (!isText && !isBinary) {
    return json({ ok: false, error: "Path not allowed. Only data/site.json and images/slug.webp, .mp4 or .webm are accepted." }, 400, request);
  }

  let contentB64 = "";
  if (typeof body.contentBase64 === "string" && body.contentBase64.length > 0) {
    try { contentB64 = normalizeBase64(body.contentBase64); } catch (e) {
      return json({ ok: false, error: "contentBase64 must contain valid standard base64 data." }, 400, request);
    }
  } else if (typeof body.content === "string") {
    if (isBinary) {
      try { contentB64 = normalizeBase64(body.content); } catch (e) {
        return json({ ok: false, error: "Binary content must be sent as valid base64 data." }, 400, request);
      }
    } else {
      contentB64 = utf8ToBase64(body.content);
    }
  } else {
    return json({ ok: false, error: "Request body must include content or contentBase64." }, 400, request);
  }
  if (!contentB64) return json({ ok: false, error: "Content is empty." }, 400, request);

  if (isText) {
    let decoded = "";
    try { decoded = new TextDecoder("utf-8", { fatal: true }).decode(base64ToBytes(contentB64)); } catch (e) {
      return json({ ok: false, error: "data/site.json must be valid UTF-8 text." }, 400, request);
    }
    try { JSON.parse(decoded); } catch (e) {
      return json({ ok: false, error: "data/site.json must contain valid JSON." }, 400, request);
    }
  }

  const owner = github.owner;
  const repo = github.repo;
  const branch = github.branch;
  const apiBase = "https://api.github.com/repos/" + owner + "/" + repo + "/contents/" + path;
  const ghHeaders = {
    "Authorization": "Bearer " + github.token,
    "Accept": "application/vnd.github+json",
    "User-Agent": "globe-traveller-publisher",
    "X-GitHub-Api-Version": "2022-11-28"
  };

  let sha = null;
  const existing = await fetch(apiBase + "?ref=" + encodeURIComponent(branch), { headers: ghHeaders });
  if (existing.status === 200) {
    const meta = await existing.json();
    sha = meta && meta.sha ? meta.sha : null;
  } else if (existing.status !== 404) {
    const detail = await githubErrorMessage(existing);
    return json({ ok: false, error: "Could not read existing file from GitHub (status " + existing.status + ")" + (detail ? ": " + detail : ".") }, 502, request);
  }

  const payload = { message: "Update " + path + " via Globe Traveller Admin", content: contentB64, branch: branch };
  if (sha) payload.sha = sha;

  const commit = await fetch(apiBase, { method: "PUT", headers: Object.assign({ "Content-Type": "application/json" }, ghHeaders), body: JSON.stringify(payload) });
  if (!commit.ok) {
    const detail = await githubErrorMessage(commit);
    return json({ ok: false, error: "GitHub commit failed (status " + commit.status + ")" + (detail ? ": " + detail : ".") }, 502, request);
  }
  const result = await commit.json();
  const now = Date.now();
  return json({
    ok: true,
    path: path,
    url: result && result.content ? result.content.html_url : "https://github.com/" + owner + "/" + repo + "/blob/" + branch + "/" + path,
    publicUrl: "https://globetraveller.co.ke/" + path + "?v=" + now
  }, 200, request);
}

async function deleteMedia(request, env, url) {
  if (!isAdmin(request, env)) return json({ ok: false, error: "Unauthorized. A valid admin key is required." }, 401, request);
  const github = githubConfig(env);
  if (!github.token || !github.owner || !github.repo) {
    return json({ ok: false, error: "Server is missing GitHub configuration secrets." }, 500, request);
  }
  const path = url.searchParams.get("path") || "";
  if (!BINARY_PATH.test(path)) return json({ ok: false, error: "Only uploaded image and video files can be deleted." }, 400, request);
  const owner = github.owner;
  const repo = github.repo;
  const branch = github.branch;
  const apiBase = "https://api.github.com/repos/" + owner + "/" + repo + "/contents/" + path;
  const ghHeaders = {
    "Authorization": "Bearer " + github.token,
    "Accept": "application/vnd.github+json",
    "User-Agent": "globe-traveller-publisher",
    "X-GitHub-Api-Version": "2022-11-28"
  };
  const existing = await fetch(apiBase + "?ref=" + encodeURIComponent(branch), { headers: ghHeaders });
  if (existing.status === 404) return json({ ok: true, path: path, deleted: false }, 200, request);
  if (!existing.ok) {
    const detail = await githubErrorMessage(existing);
    return json({ ok: false, error: "Could not read media from GitHub (status " + existing.status + ")" + (detail ? ": " + detail : ".") }, 502, request);
  }
  const meta = await existing.json();
  if (!meta || !meta.sha) return json({ ok: false, error: "GitHub did not return a file revision for this media." }, 502, request);
  const response = await fetch(apiBase, {
    method: "DELETE",
    headers: Object.assign({ "Content-Type": "application/json" }, ghHeaders),
    body: JSON.stringify({ message: "Delete " + path + " via Globe Traveller Admin", sha: meta.sha, branch: branch })
  });
  if (!response.ok) {
    const detail = await githubErrorMessage(response);
    return json({ ok: false, error: "GitHub media delete failed (status " + response.status + ")" + (detail ? ": " + detail : ".") }, 502, request);
  }
  return json({ ok: true, path: path, deleted: true }, 200, request);
}

async function track(request, env) {
  const origin = request.headers.get("Origin") || "";
  if (!ALLOWED_ORIGINS.includes(origin)) return json({ ok: false, error: "Origin is not allowed." }, 403, request);
  const body = await readJson(request);
  if (!body || (body.event !== "view" && body.event !== "booking")) {
    return json({ ok: false, error: "Event must be view or booking." }, 400, request);
  }
  if (!env.GT_KV) return json({ ok: false, error: "Traffic metrics storage is unavailable." }, 503, request);
  const date = new Date().toISOString().slice(0, 10);
  const eventId = crypto.randomUUID();
  await env.GT_KV.put("traffic:" + date + ":" + body.event + ":" + eventId, "1", { expirationTtl: 34560000 });
  return json({ ok: true }, 202, request);
}

async function trafficCounts(env, date) {
  const prefix = "traffic:" + date + ":";
  const counts = { views: 0, bookings: 0 };
  let cursor;
  while (true) {
    const page = await env.GT_KV.list({ prefix: prefix, limit: 1000, cursor: cursor });
    (page.keys || []).forEach(function (item) {
      if (item.name.indexOf(prefix + "view:") === 0) counts.views += 1;
      else if (item.name.indexOf(prefix + "booking:") === 0) counts.bookings += 1;
    });
    if (page.list_complete) return counts;
    if (!page.cursor || page.cursor === cursor) throw new Error("Traffic metrics pagination did not advance.");
    cursor = page.cursor;
  }
}

async function getMetrics(request, env, url) {
  if (!isAdmin(request, env)) return json({ ok: false, error: "Unauthorized." }, 401, request);
  if (!env.GT_KV) return json({ ok: false, error: "Traffic metrics storage is unavailable." }, 503, request);
  const requested = Number(url.searchParams.get("days") || "7");
  const days = Number.isInteger(requested) && requested >= 1 && requested <= 30 ? requested : 7;
  const result = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);
    const counts = await trafficCounts(env, date);
    result.push({ date: date, label: date.slice(5).replace("-", "/"), views: counts.views, bookings: counts.bookings });
  }
  return json({
    ok: true,
    days: result,
    totalViews: result.reduce((sum, day) => sum + day.views, 0),
    totalBookings: result.reduce((sum, day) => sum + day.bookings, 0)
  }, 200, request);
}

async function addContact(request, env) {
  const body = await readJson(request);
  if (!body) return json({ ok: false, error: "Invalid request body." }, 400, request);
  const name = String(body.name || "").trim().slice(0, 120);
  const email = String(body.email || "").trim().slice(0, 160);
  const message = String(body.message || "").trim().slice(0, 4000);
  const consentTimestamp = String(body.consentTimestamp || "").trim().slice(0, 60);
  const ageConfirmed = body.ageConfirmed === true || body.ageConfirmed === "true";
  if (!name || !email || !EMAIL_RE.test(email) || !message || !consentTimestamp || !ageConfirmed) {
    return json({ ok: false, error: "Name, a valid email, message, consent timestamp and age confirmation are required." }, 400, request);
  }
  const key = "contacts";
  let list = [];
  try { const raw = await env.GT_KV.get(key); list = raw ? JSON.parse(raw) : []; } catch (e) { list = []; }
  if (!Array.isArray(list)) list = [];
  const record = {
    id: "c-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8),
    name: name,
    email: email,
    message: message,
    consentTimestamp: consentTimestamp,
    ageConfirmed: ageConfirmed,
    createdAt: new Date().toISOString()
  };
  list.unshift(record);
  await env.GT_KV.put(key, JSON.stringify(list.slice(0, 500)));
  return json({ ok: true, id: record.id }, 200, request);
}

async function listContacts(request, env) {
  if (!isAdmin(request, env)) return json({ ok: false, error: "Unauthorized." }, 401, request);
  let list = [];
  try { const raw = await env.GT_KV.get("contacts"); list = raw ? JSON.parse(raw) : []; } catch (e) { list = []; }
  return json({ ok: true, contacts: Array.isArray(list) ? list : [] }, 200, request);
}

async function deleteContact(request, env, url) {
  if (!isAdmin(request, env)) return json({ ok: false, error: "Unauthorized." }, 401, request);
  const id = url.searchParams.get("id") || "";
  if (!id) return json({ ok: false, error: "An id query parameter is required." }, 400, request);
  let list = [];
  try { const raw = await env.GT_KV.get("contacts"); list = raw ? JSON.parse(raw) : []; } catch (e) { list = []; }
  if (!Array.isArray(list)) list = [];
  const next = list.filter(function (item) { return item && item.id !== id; });
  await env.GT_KV.put("contacts", JSON.stringify(next));
  return json({ ok: true, removed: id, remaining: next.length }, 200, request);
}

async function addPrivacyRequest(request, env) {
  const body = await readJson(request);
  if (!body) return json({ ok: false, error: "Invalid request body." }, 400, request);
  const email = String(body.email || "").trim().slice(0, 160);
  const type = String(body.type || "").trim().toLowerCase();
  const allowed = ["unsubscribe", "delete"];
  if (!EMAIL_RE.test(email) || allowed.indexOf(type) === -1) {
    return json({ ok: false, error: "A valid email and request type (unsubscribe or delete) are required." }, 400, request);
  }
  const key = "privacyRequests";
  let list = [];
  try { const raw = await env.GT_KV.get(key); list = raw ? JSON.parse(raw) : []; } catch (e) { list = []; }
  if (!Array.isArray(list)) list = [];
  const record = {
    id: "p-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8),
    type: type === "delete" ? "Data Deletion" : "Unsubscribe",
    email: email,
    note: String(body.note || "").trim().slice(0, 1000),
    createdAt: new Date().toISOString()
  };
  list.unshift(record);
  await env.GT_KV.put(key, JSON.stringify(list.slice(0, 500)));
  return json({ ok: true, id: record.id }, 200, request);
}

async function listPrivacyRequests(request, env) {
  if (!isAdmin(request, env)) return json({ ok: false, error: "Unauthorized." }, 401, request);
  let list = [];
  try { const raw = await env.GT_KV.get("privacyRequests"); list = raw ? JSON.parse(raw) : []; } catch (e) { list = []; }
  return json({ ok: true, requests: Array.isArray(list) ? list : [] }, 200, request);
}

async function deletePrivacyRequest(request, env, url) {
  if (!isAdmin(request, env)) return json({ ok: false, error: "Unauthorized." }, 401, request);
  const id = url.searchParams.get("id") || "";
  if (!id) return json({ ok: false, error: "An id query parameter is required." }, 400, request);
  const raw = await env.GT_KV.get("privacyRequests");
  const list = raw ? JSON.parse(raw) : [];
  if (!Array.isArray(list)) return json({ ok: false, error: "Stored privacy requests are invalid." }, 500, request);
  const next = list.filter(function (item) { return item && item.id !== id; });
  if (next.length === list.length) return json({ ok: false, error: "Privacy request not found." }, 404, request);
  await env.GT_KV.put("privacyRequests", JSON.stringify(next));
  return json({ ok: true, removed: id, remaining: next.length }, 200, request);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request) });
    try {
      if (request.method === "POST" && url.pathname === "/publish") return await publish(request, env);
    if (request.method === "DELETE" && url.pathname === "/publish") return await deleteMedia(request, env, url);
    if (request.method === "POST" && url.pathname === "/track") return await track(request, env);
    if (request.method === "GET" && url.pathname === "/metrics") return await getMetrics(request, env, url);
      if (request.method === "POST" && url.pathname === "/contact") return await addContact(request, env);
      if (request.method === "GET" && url.pathname === "/contacts") return await listContacts(request, env);
      if (request.method === "DELETE" && url.pathname === "/contacts") return await deleteContact(request, env, url);
      if (request.method === "POST" && url.pathname === "/privacy-request") return await addPrivacyRequest(request, env);
      if (request.method === "GET" && url.pathname === "/privacy-requests") return await listPrivacyRequests(request, env);
      if (request.method === "DELETE" && url.pathname === "/privacy-requests") return await deletePrivacyRequest(request, env, url);
      if (request.method === "GET" && url.pathname === "/") return json({ ok: true, service: "globe-traveller-publisher" }, 200, request);
      return json({ ok: false, error: "Not found." }, 404, request);
    } catch (e) {
      return json({ ok: false, error: "Unexpected server error: " + (e && e.message ? e.message : "unknown") }, 500, request);
    }
  }
};
