/* Sends password reset emails via Brevo HTTPS API (avoids Render SMTP blocks; no npm packages needed). */
const BREVO_URL = "https://api.brevo.com/v3/smtp/email";
const DEFAULT_FROM = "peculiarleonard@gmail.com";
const DEFAULT_FROM_NAME = "Favour Solutions";

function getConfig() {
  const apiKey = String(process.env.BREVO_API_KEY || "").trim();
  const fromEmail = String(process.env.MAIL_FROM || DEFAULT_FROM).trim().toLowerCase() || DEFAULT_FROM;
  const fromName = String(process.env.MAIL_FROM_NAME || DEFAULT_FROM_NAME).trim() || DEFAULT_FROM_NAME;
  const replyTo = String(process.env.MAIL_REPLY_TO || process.env.MAIL_FROM || DEFAULT_FROM).trim().toLowerCase() || fromEmail;
  return { apiKey, fromEmail, fromName, replyTo };
}

function status() {
  const { apiKey, fromEmail } = getConfig();
  const missing = [];
  if (!apiKey) missing.push("BREVO_API_KEY");
  if (!fromEmail) missing.push("MAIL_FROM");
  if (missing.length) return { ok: false, reason: "missing " + missing.join(" and ") };
  return { ok: true, reason: "ready (Brevo API, from " + fromEmail + ")" };
}

function hint(e) {
  const { fromEmail } = getConfig();
  const t = String((e && e.message) || e);
  if (/BREVO_API_KEY/.test(t)) return "Set BREVO_API_KEY in .env (https://app.brevo.com/settings/keys/api).";
  if (/MAIL_FROM|SMTP_FROM/.test(t)) return "Set MAIL_FROM to a sender verified in Brevo, or verify " + fromEmail + ".";
  if (/Brevo API error 401/.test(t)) return "Brevo rejected the API key. Check BREVO_API_KEY.";
  if (/Brevo API error 400/.test(t)) return "Brevo rejected the request. Make sure the sender (" + fromEmail + ") is verified in Brevo.";
  return t;
}

function normEmail(value) {
  return String(value || "").trim().toLowerCase();
}

async function send({ to, subject, text, html, replyTo, attachments }) {
  const cfg = getConfig();
  const { apiKey, fromEmail, fromName } = cfg;
  const recipients = (Array.isArray(to) ? to : [to]).map(normEmail).filter(Boolean).slice(0, 90);
  const s = status();
  if (!s.ok) {
    console.log("\n[EMAIL NOT SENT: " + s.reason + "]\nTo: " + recipients.join(", ") + "\nSubject: " + subject + "\n" + (text || "") + "\n");
    return false;
  }
  if (!recipients.length) throw new Error("No valid recipient email address was provided.");

  const replyToEmail = normEmail(replyTo || cfg.replyTo) || cfg.replyTo;
  const payload = {
    sender: { name: fromName, email: fromEmail },
    replyTo: { email: replyToEmail },
    to: recipients.map(email => ({ email })),
    subject: String(subject),
    textContent: String(text || ""),
    ...(html ? { htmlContent: String(html) } : {}),
    ...(attachments && attachments.length ? { attachment: attachments } : {})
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

  console.log("Email sent to " + recipients.join(", ") + " (" + subject + ")");
  return res.json().catch(() => ({ ok: true }));
}

module.exports = { send, status, hint };
