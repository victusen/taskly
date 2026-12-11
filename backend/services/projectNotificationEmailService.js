import {
  BZADE_NOTIFICATION_EMAIL,
  sendVerificationSenderEmail,
} from "./verificationCodeEmailService.js";

const SUBJECT = "Bzade has a new project 🥰";

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function getOwnerName(user) {
  const metadata = user?.user_metadata || {};
  const name = metadata.full_name || metadata.name ||
    [metadata.first_name, metadata.last_name].filter(Boolean).join(" ");
  return String(name || "").replace(/[\r\n]/g, " ").trim() || "Not provided";
}

function formatCreatedAt(value) {
  const createdAt = new Date(value);
  if (!Number.isFinite(createdAt.getTime())) {
    throw new Error("The new project has an invalid creation timestamp.");
  }
  const formatted = new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(createdAt);
  return { iso: createdAt.toISOString(), formatted: `${formatted} UTC` };
}

export function buildNewProjectNotificationEmail({ project, user }) {
  if (typeof project?.project_name !== "string" || !project.project_name.trim()) {
    throw new Error("A project name is required for the new-project notification.");
  }
  const createdAt = formatCreatedAt(project.created_at);
  const details = [
    ["Project name", project.project_name.trim()],
    ["Business name", String(project.business_name || "").trim() || "Not provided"],
    ["Owned by", getOwnerName(user)],
    ["Account email", String(user?.email || "").trim() || "Not connected"],
  ];
  const rows = details.map(([label, value]) => `
    <tr>
      <th align="left" style="padding:12px 14px;border-bottom:1px solid #e5e7eb;color:#667085;font-size:13px;font-weight:600;">${escapeHtml(label)}</th>
      <td align="left" style="padding:12px 14px;border-bottom:1px solid #e5e7eb;color:#101828;font-size:14px;word-break:break-word;">${escapeHtml(value)}</td>
    </tr>`).join("");

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:32px 16px;background:#f3f6f4;font-family:Arial,Helvetica,sans-serif;color:#101828;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
      <tr>
        <td style="padding:24px 28px;background:#047857;color:#ffffff;">
          <div style="font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">Bzade project update</div>
          <h1 style="margin:10px 0 0;font-size:24px;line-height:1.3;">A new project was created</h1>
        </td>
      </tr>
      <tr>
        <td style="padding:26px 28px 12px;font-size:15px;line-height:1.6;">
          A user just created a project in Bzade.
        </td>
      </tr>
      <tr>
        <td style="padding:8px 28px 22px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border:1px solid #e5e7eb;border-radius:8px;">
            ${rows}
            <tr>
              <th align="left" style="padding:12px 14px;color:#667085;font-size:13px;font-weight:600;">Created at</th>
              <td align="left" style="padding:12px 14px;color:#101828;font-size:14px;"><time datetime="${escapeHtml(createdAt.iso)}">${escapeHtml(createdAt.formatted)}</time></td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 28px 24px;border-top:1px solid #e5e7eb;color:#667085;font-size:12px;">
          Automated notification from Bzade.
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject: SUBJECT, html };
}

export async function sendNewProjectNotification(
  details,
  { sendEmail = sendVerificationSenderEmail } = {},
) {
  const { subject, html } = buildNewProjectNotificationEmail(details);
  await sendEmail({
    recipient: BZADE_NOTIFICATION_EMAIL,
    subject,
    body: html,
    bodyType: "html",
  });
}
