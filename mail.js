/* Sends password reset emails via Brevo HTTPS API (avoids Render SMTP blocks; no npm packages needed). */
const BREVO_URL = "https://api.brevo.com/v3/smtp/email";

function getConfig() {
  const apiKey = String(process.env.BREVO_API_KEY || "").trim();
  const fromEmail = String(process.env.MAIL_FROM || process.env.SMTP_FROM || "").trim();
  const fromName = String(process.env.MAIL_FROM_NAME || "Favour Solutions").trim();
  return { apiKey, fromEmail, fromName };
}

async function send({ to, subject, text, html }) {
  const { apiKey, fromEmail, fromName } = getConfig();
  if (!apiKey) {
    throw new Error("BREVO_API_KEY is not set in environment variables");
  }
  if (!fromEmail) {
    throw new Error("MAIL_FROM (or SMTP_FROM) is not set in environment variables");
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
    throw new Error(`Brevo API error ${res.status}: ${errText}`);
  }

  return res.json().catch(() => ({ ok: true }));
}

module.exports = { send };
