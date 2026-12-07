/* Sends password reset emails via Brevo HTTPS API (avoids Render SMTP blocks; no npm packages needed). */
const BREVO_URL = "https://api.brevo.com/v3/smtp/email";

function getConfig() {
  const apiKey = String(process.env.BREVO_API_KEY || "").trim();
  const fromEmail = String(process.env.MAIL_FROM || process.env.SMTP_FROM || "").trim();
  const fromName = String(process.env.MAIL_FROM_NAME || "Favour Solutions").trim();
  return { apiKey, fromEmail, fromName };
}

function status() {
  const { apiKey, fromEmail } = getConfig();
  const missing = [];
  if (!apiKey) missing.push("BREVO_API_KEY");
  if (!fromEmail) missing.push("MAIL_FROM (or SMTP_FROM)");
  if (missing.length) return { ok: false, reason: "missing " + missing.join(" and ") };
  return { ok: true, reason: "ready (Brevo API, from " + fromEmail + ")" };
}

function hint(e) {
  const t = String((e && e.message) || e);
  if (/BREVO_API_KEY/.test(t)) return "Set BREVO_API_KEY in .env (https://app.brevo.com/settings/keys/api).";
  if (/MAIL_FROM|SMTP_FROM/.test(t)) return "Set MAIL_FROM to the sender address verified in Brevo.";
  if (/Brevo API error 401/.test(t)) return "Brevo rejected the API key. Check BREVO_API_KEY.";
  if (/Brevo API error 400/.test(t)) return "Brevo rejected the request. Make sure MAIL_FROM is a verified sender in Brevo.";
  return t;
}

async function send({ to, subject, text, html }) {
  const { apiKey, fromEmail, fromName } = getConfig();
  const s = status();
  if (!s.ok) {
    console.log("\n[EMAIL NOT SENT: " + s.reason + "]\nTo: " + to + "\nSubject: " + subject + "\n" + (text || "") + "\n");
    return false;
  }

  const payload = {
    sender: { name: fromName, email: fromEmail },
    to: [{ email: String(to).trim() }],
    subject: String(subject),
    textContent: String(text || ""),
    ...(html ? { htmlContent: String(html) } : {})
  };

  const res = await fetch(BREVO_URL, {
    method: "POST",
    headers: {
      "accept": "application/json",
      "api-key": apiKey,
      "content-type": "application/json"
    },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(hint("Brevo API error " + res.status + ": " + errText));
  }

  console.log("Email sent to " + to + " (" + subject + ")");
  return res.json().catch(() => ({ ok: true }));
}

module.exports = { send, status, hint };
