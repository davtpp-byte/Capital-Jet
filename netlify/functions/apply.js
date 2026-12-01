function jsonResponse(statusCode, payload) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  };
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
    const contentType = event.headers["content-type"] || event.headers["Content-Type"] || "";
    const bodyBuffer = event.isBase64Encoded
      ? Buffer.from(event.body, "base64")
      : Buffer.from(event.body || "", "utf8");

    // Parse multipart/form-data using Web Request + formData() (Node 18+)
    const req = new Request("http://localhost/api/apply", {
      method: "POST",
      headers: { "content-type": contentType },
      body: bodyBuffer,
    });
    const formData = await req.formData();

    const getField = (name) => (formData.get(name) || "").toString().trim();
    const firstName = getField("first-name");
    const lastName = getField("last-name");
    const ageConfirmed = getField("age-confirm") === "yes";
    const address = getField("address");
    const phone = getField("phone");
    const email = getField("email");

    const nameRe = /^[A-Za-z][A-Za-z\s'\-]{1,49}$/;
    if (!nameRe.test(firstName)) {
      return jsonResponse(400, { ok: false, error: "Please enter a valid first name (letters only)." });
    }
    if (!nameRe.test(lastName)) {
      return jsonResponse(400, { ok: false, error: "Please enter a valid last name (letters only)." });
    }
    if (!ageConfirmed) {
      return jsonResponse(400, { ok: false, error: "Please confirm that you are at least 18 years old." });
    }
    if (address.length < 5) {
      return jsonResponse(400, { ok: false, error: "Please enter a valid address." });
    }
    const phoneDigits = phone.replace(/\D/g, "");
    if (phoneDigits.length < 7 || phoneDigits.length > 15) {
      return jsonResponse(400, { ok: false, error: "Please enter a valid phone number (7 to 15 digits)." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return jsonResponse(400, { ok: false, error: "Please enter a valid email address." });
    }

    const summary = [
      "New Capital Jets Application",
      "",
      `First Name: ${firstName}`,
      `Last Name: ${lastName}`,
      `18+ Confirmed: Yes`,
      `Address: ${address}`,
      `Phone: ${phone}`,
      `Email: ${email}`,
    ].join("\n");

    const msgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: summary }),
    });
    if (!msgRes.ok) {
      throw new Error(`Telegram sendMessage failed: ${await msgRes.text()}`);
    }

    for (const fieldName of ["id-front", "id-back", "resume"]) {
      const file = formData.get(fieldName);
      if (file && typeof file === "object" && file.size > 0) {
        const docForm = new FormData();
        docForm.append("chat_id", chatId);
        docForm.append("caption", fieldName);
        docForm.append("document", file, file.name || `${fieldName}.bin`);

        const docRes = await fetch(`https://api.telegram.org/bot${botToken}/sendDocument`, {
          method: "POST",
          body: docForm,
        });
        if (!docRes.ok) {
          throw new Error(`Telegram sendDocument (${fieldName}) failed: ${await docRes.text()}`);
        }
      }
    }

    return jsonResponse(200, { ok: true });
  } catch (err) {
    return jsonResponse(500, { ok: false, error: err.message });
  }
};
