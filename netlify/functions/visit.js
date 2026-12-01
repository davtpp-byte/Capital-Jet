const RECENT_VISITS = new Map();
const DEDUPE_WINDOW_MS = 6 * 60 * 60 * 1000;
const MAX_RECENT_VISITS = 5000;

function jsonResponse(statusCode, payload) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
    body: JSON.stringify(payload),
  };
}

function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, maxLength);
}

function cleanHttpUrl(value, maxLength) {
  const cleaned = cleanText(value, maxLength);
  if (!cleaned) return "";
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    if (parsed.username || parsed.password) return "";
    return (parsed.origin + parsed.pathname).slice(0, maxLength);
  } catch (err) {
    return "";
  }
}

function isDuplicate(key) {
  const now = Date.now();
  const previous = RECENT_VISITS.get(key);
  if (previous && now - previous < DEDUPE_WINDOW_MS) {
    RECENT_VISITS.set(key, previous);
    return true;
  }

  RECENT_VISITS.set(key, now);
  if (RECENT_VISITS.size > MAX_RECENT_VISITS) {
    const oldestKey = RECENT_VISITS.keys().next().value;
    if (oldestKey) RECENT_VISITS.delete(oldestKey);
  }
  return false;
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return jsonResponse(405, { ok: false, error: "Method Not Allowed" });
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!botToken || !chatId) {
    return jsonResponse(500, { ok: false, error: "Missing Telegram env vars" });
  }

  try {
    const contentType = (
      event.headers["content-type"] ||
      event.headers["Content-Type"] ||
      ""
    ).toLowerCase();

    if (!contentType.includes("application/json")) {
      return jsonResponse(400, { ok: false, error: "Expected application/json" });
    }

    const rawBody = event.isBase64Encoded
      ? Buffer.from(event.body || "", "base64").toString("utf8")
      : event.body || "";

    if (rawBody.length > 4096) {
      return jsonResponse(413, { ok: false, error: "Payload too large" });
    }

    let data;
    try {
      data = JSON.parse(rawBody || "{}");
    } catch (err) {
      return jsonResponse(400, { ok: false, error: "Invalid JSON" });
    }

    const pageUrl = cleanHttpUrl(data.pageUrl, 1000);
    const rawReferrer = cleanText(data.referrer, 1000);
    const referrer = rawReferrer === "Internal" ? "Internal" : cleanHttpUrl(rawReferrer, 1000);
    const sessionId = cleanText(data.sessionId, 100);

    if (!pageUrl) {
      return jsonResponse(400, { ok: false, error: "A valid pageUrl is required" });
    }
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(sessionId)) {
      return jsonResponse(400, { ok: false, error: "A valid sessionId is required" });
    }

    const dedupeKey = sessionId + "|" + pageUrl;
    if (isDuplicate(dedupeKey)) {
      return jsonResponse(200, { ok: true, duplicate: true });
    }

    const message = [
      "👀 New Capital Jets website visit",
      "",
      "Page: " + pageUrl,
      "Referrer: " + (referrer || "Direct"),
      "Time: " + new Date().toISOString(),
      "Visit ID: " + sessionId,
    ].join("\n");

    const msgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: message,
        disable_web_page_preview: true,
      }),
    });

    if (!msgRes.ok) {
      RECENT_VISITS.delete(dedupeKey);
      throw new Error(`Telegram sendMessage failed: ${await msgRes.text()}`);
    }

    return jsonResponse(200, { ok: true });
  } catch (err) {
    return jsonResponse(500, { ok: false, error: err.message });
  }
};
