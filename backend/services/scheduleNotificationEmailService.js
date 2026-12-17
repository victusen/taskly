import {
  BZADE_NOTIFICATION_EMAIL,
  sendVerificationSenderEmail,
} from "./verificationCodeEmailService.js";

const SUBJECT = "Bzade has a new schedule";

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function getCreatorName(user) {
  const metadata = user?.user_metadata || {};
  const name = metadata.full_name || metadata.name ||
    [metadata.first_name, metadata.last_name].filter(Boolean).join(" ");
  return String(name || "").replace(/[\r\n]/g, " ").trim() || "Not provided";
}

function formatCreatedAt(value) {
  const createdAt = new Date(value);
  if (!Number.isFinite(createdAt.getTime())) {
    throw new Error("The new schedule has an invalid creation timestamp.");
  }
  const formatted = new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(createdAt);
  return { iso: createdAt.toISOString(), formatted: `${formatted} UTC` };
}

function formatNextRun(schedule) {
  const nextRun = schedule.next_run_at || schedule.scheduled_for;
  if (!nextRun) return "Not provided";

  const date = new Date(nextRun);
  if (!Number.isFinite(date.getTime())) {
    throw new Error("The new schedule has an invalid next-run timestamp.");
  }
  const formatted = new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date);
  return `${formatted} UTC`;
}

function getRecipientSource(schedule) {
  if (schedule.config?.spreadsheet) return "Google Sheets";
  const recipients = Array.isArray(schedule.config?.recipients)
    ? schedule.config.recipients.length
    : 0;
  return `${recipients} direct recipient${recipients === 1 ? "" : "s"}`;
}

function getTiming(schedule) {
  if (schedule.schedule_type === "recurring") {
    const frequency = schedule.schedule_rule?.every;
    return frequency ? `Repeating (${frequency})` : "Repeating";
  }
  return "One time";
}

export function buildNewScheduleNotificationEmail({ schedule, user }) {
  if (typeof schedule?.name !== "string" || !schedule.name.trim()) {
    throw new Error("A schedule name is required for the new-schedule notification.");
  }
  const createdAt = formatCreatedAt(schedule.created_at);
  const details = [
    ["Schedule name", schedule.name.trim()],
    ["Project ID", String(schedule.project_id || "").trim() || "Not provided"],
    ["Created by", getCreatorName(user)],
    ["Account email", String(user?.email || "").trim() || "Not connected"],
    ["Email subject", String(schedule.config?.subject || "").trim() || "Not provided"],
    ["Schedule type", getTiming(schedule)],
    ["Next run", formatNextRun(schedule)],
    ["Recipient source", getRecipientSource(schedule)],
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
          <div style="font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">Bzade schedule update</div>
          <h1 style="margin:10px 0 0;font-size:24px;line-height:1.3;">A new schedule was created</h1>
        </td>
      </tr>
      <tr>
        <td style="padding:26px 28px 12px;font-size:15px;line-height:1.6;">
          A user just created a schedule in Bzade.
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

export async function sendNewScheduleNotification(
  details,
  { sendEmail = sendVerificationSenderEmail } = {},
) {
  const { subject, html } = buildNewScheduleNotificationEmail(details);
  await sendEmail({
    recipient: BZADE_NOTIFICATION_EMAIL,
    subject,
    body: html,
    bodyType: "html",
  });
}
