/* Authenticated Cloudflare Worker requests for the admin panel. */
(function () {
  "use strict";
  function request(path, method) {
    var publisher = window.GT_PUBLISH;
    var key = publisher.getKey().trim();
    if (!key) key = publisher.promptKey(false).trim();
    if (!key) return Promise.reject(new Error("An Admin Key is required."));

    return fetch((window.GT_CONFIG && window.GT_CONFIG.workerUrl || "https://gt-publish.damaperris396.workers.dev") + path, {
      method: method,
      headers: { "X-Admin-Key": key }
    }).then(function (response) {
      return response.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (response.status === 401) publisher.clearKey();
        if (!response.ok) {
          throw new Error("Worker HTTP " + response.status + ": " + ((data && (data.error || data.message)) || text || "Request failed."));
        }
        if (!data) throw new Error(text || "The Worker returned an empty response.");
        return data;
      });
    });
  }
  function metrics() {
    return request("/metrics?days=7", "GET");
  }
  window.GT_API = { request: request, metrics: metrics };
})();
