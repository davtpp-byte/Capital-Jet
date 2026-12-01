(function () {
  "use strict";

  if (window.__cjVisitNotificationLoaded) return;
  window.__cjVisitNotificationLoaded = true;

  var SESSION_KEY = "cj_visit_session_id";
  var NOTIFIED_PREFIX = "cj_visit_notified_";

  function randomId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      var bytes = new Uint8Array(16);
      window.crypto.getRandomValues(bytes);
      return Array.prototype.map.call(bytes, function (byte) {
        return byte.toString(16).padStart(2, "0");
      }).join("");
    }
    return "visit-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
  }

  function getSessionId() {
    try {
      var existing = window.sessionStorage.getItem(SESSION_KEY);
      if (existing) return existing;
      var created = randomId();
      window.sessionStorage.setItem(SESSION_KEY, created);
      return created;
    } catch (err) {
      return randomId();
    }
  }

  function getPageUrl() {
    return (window.location.origin + window.location.pathname).slice(0, 1000);
  }

  function getReferrer() {
    if (!document.referrer) return "";
    try {
      var ref = new URL(document.referrer);
      if (ref.protocol !== "http:" && ref.protocol !== "https:") return "";
      if (ref.origin === window.location.origin) return "Internal";
      return (ref.origin + ref.pathname).slice(0, 1000);
    } catch (err) {
      return "";
    }
  }

  function wasNotified(pageUrl) {
    try {
      return window.sessionStorage.getItem(NOTIFIED_PREFIX + pageUrl) === "1";
    } catch (err) {
      return false;
    }
  }

  function markNotified(pageUrl) {
    try {
      window.sessionStorage.setItem(NOTIFIED_PREFIX + pageUrl, "1");
    } catch (err) {
      // Storage can be unavailable in private or restricted browsing modes.
    }
  }

  function sendVisit() {
    var pageUrl = getPageUrl();
    if (wasNotified(pageUrl)) return;

    var payload = JSON.stringify({
      pageUrl: pageUrl,
      referrer: getReferrer(),
      sessionId: getSessionId(),
    });

    var queued = false;
    try {
      if (navigator.sendBeacon) {
        queued = navigator.sendBeacon(
          "/api/visit",
          new Blob([payload], { type: "application/json" })
        );
      }
    } catch (err) {
      queued = false;
    }

    if (queued) {
      markNotified(pageUrl);
      return;
    }

    try {
      fetch("/api/visit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        credentials: "same-origin",
        keepalive: true,
      }).then(function (response) {
        if (response.ok) markNotified(pageUrl);
      }).catch(function () {
        // A failed visit notification must never affect the visitor experience.
      });
    } catch (err) {
      // Ignore environments where fetch/Beacon is unavailable.
    }
  }

  if (document.readyState === "complete") {
    window.setTimeout(sendVisit, 0);
  } else {
    window.addEventListener("load", function () {
      window.setTimeout(sendVisit, 0);
    }, { once: true });
  }
})();
