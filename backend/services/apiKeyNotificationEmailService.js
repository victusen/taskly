import { sendVerificationSenderEmail } from "./verificationCodeEmailService.js";

const SUBJECT = "[Bzade] API key successfully created. Connect a mailing account";
const DASHBOARD_URL = `${(process.env.FRONTEND_URL || "https://bzade.app").replace(/\/+$/, "")}/dashboard`;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

export function buildApiKeyCreatedEmail({ apiName, userName = "there" }) {
  const safeApiName = String(apiName || "").replace(/[\r\n]/g, " ").trim();
  if (!safeApiName) throw new Error("An API key name is required for its notification email.");
  const greetingName = String(userName || "there").replace(/[\r\n]/g, " ").trim().slice(0, 80) || "there";
  const text = [
    `Hello ${greetingName},`,
    "",
    `We noticed that you created the API key "${safeApiName}" in Bzade.`,
    "",
    "Please connect the Gmail or custom email inbox you want Bzade to send through.",
    "Until you connect a mailing account, Bzade sends the submitted email template to your Bzade account email. Any `to` value in the API request is ignored for delivery, so it will not be sent to that address.",
    "After you connect a mailing account, Bzade sends your email template to the recipient address in `to` on your behalf, from that connected account. Emails cannot be sent to your users until a mailing account is connected to this key.",
    "",
    "To connect one: open your Bzade dashboard, choose API keys, find this key, select Connect a mail account, then connect Gmail or your custom email inbox.",
    "",
    "Thanks,",
    "Bzade Team",
  ].join("\n");
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:32px 16px;background:#f3f6f4;font-family:Arial,Helvetica,sans-serif;color:#101828;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:12px;">
      <tr><td style="padding:26px 28px;background:#111827;color:#fff;border-radius:12px 12px 0 0;">
        <div style="font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">Bzade Team</div>
        <h1 style="margin:9px 0 0;font-size:23px;line-height:1.35;">Your API key is ready</h1>
      </td></tr>
      <tr><td style="padding:24px 28px 8px;font-size:15px;line-height:1.65;">
        <p style="margin:0 0 16px;">Hello ${escapeHtml(greetingName)},</p>
        <p style="margin:0 0 16px;">We noticed that you created the API key <strong>${escapeHtml(safeApiName)}</strong> in Bzade. Please connect the Gmail or custom email inbox you want Bzade to send through.</p>
        <p style="margin:0 0 16px;"><strong>Until you connect a mailing account:</strong> Bzade sends the submitted email template to your Bzade account email. Any <code>to</code> value in the API request is ignored for delivery, so it will not be sent to that address.</p>
        <p style="margin:0 0 16px;"><strong>After you connect a mailing account:</strong> Bzade sends your email template to the recipient address in <code>to</code> on your behalf, from that connected account. Emails cannot be sent to your users until a mailing account is connected to this key.</p>
        <p style="margin:0;">To connect one, open your <a href="${escapeHtml(DASHBOARD_URL)}" style="color:#15803d;font-weight:700;">Bzade dashboard</a>, choose <strong>API keys</strong>, find this key, select <strong>Connect a mail account</strong>, then connect Gmail or your custom email inbox.</p>
      </td></tr>
      <tr><td style="padding:18px 28px 24px;color:#667085;font-size:13px;">Thanks,<br><strong style="color:#344054;">Bzade Team</strong></td></tr>
    </table>
  </body>
</html>`;
  return { subject: SUBJECT, text, html };
}

export async function sendApiKeyCreatedEmail(
  details,
  { sendEmail = sendVerificationSenderEmail } = {},
) {
  const { subject, html } = buildApiKeyCreatedEmail(details);
  await sendEmail({
    recipient: details.recipient,
    subject,
    body: html,
    bodyType: "html",
    fromName: "Bzade Team",
  });
}
