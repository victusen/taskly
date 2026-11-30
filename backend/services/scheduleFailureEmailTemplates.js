const FAILURE_GUIDANCE = {
  plan_limit: {
    issue: "Your account has reached its current sending limit.",
    action: "Review your plan limits, then try the schedule again when sending is available.",
  },
  spreadsheet_access: {
    issue: "Bzade could not read the Google Sheets recipient source for this schedule.",
    action: "Reconnect Google Sheets, confirm the selected spreadsheet and tab are accessible, and resume the schedule.",
  },
  gmail_access: {
    issue: "Google could not authorize the connected Gmail account to send this email.",
    action: "Reconnect the Gmail account in this project, then resume or retry the schedule.",
  },
  smtp_authentication: {
    issue: "The SMTP server did not accept the saved mailbox credentials.",
    action: "Check the SMTP username and password with your mail provider, update the connection, and retry.",
  },
  smtp_connection: {
    issue: "Bzade could not establish a secure connection to the SMTP server.",
    action: "Check the SMTP host, port, and SSL/TLS setting with your mail provider, then retry.",
  },
  provider_limit: {
    issue: "The mail provider temporarily limited or declined this send.",
    action: "Check the provider's sending limits and mailbox status, then retry after the limit clears.",
  },
  recipient_rejected: {
    issue: "The mail provider rejected one or more recipient addresses.",
    action: "Review the recipient addresses and remove invalid or unavailable mailboxes before retrying.",
  },
  mailbox_unavailable: {
    issue: "The connected mail account is missing, inactive, or unavailable.",
    action: "Connect or reconnect a mail account for this project, then update or resume the schedule.",
  },
  gmail_delivery: {
    issue: "Gmail could not complete the send.",
    action: "Check the Gmail account's sending status and permissions, then retry the schedule.",
  },
  smtp_delivery: {
    issue: "The SMTP server could not complete the send.",
    action: "Check the mailbox status and SMTP settings with your mail provider, then retry.",
  },
  delivery: {
    issue: "Bzade could not complete the scheduled email send.",
    action: "Check the mail account and schedule settings, then retry the schedule.",
  },
  partial: {
    issue: "The email was accepted for some recipients, but one or more recipients could not be processed or accepted.",
    action: "Review the recipient data and connected mail account before the next scheduled send.",
  },
};

const SHEETS_ERROR_CODES = new Set([
  "SCHEDULE_DATABASE_MISSING",
  "SCHEDULE_DATABASE_REAUTH_REQUIRED",
  "SCHEDULE_DATABASE_DISCONNECTED",
  "SCHEDULE_DATABASE_UNAVAILABLE",
  "SCHEDULE_DATABASE_RECONNECT_REQUIRED",
  "SHEET_ACCESS_DENIED",
  "SHEET_NOT_FOUND",
]);

function safeText(value, fallback, maxLength = 180) {
  const text = String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
  return text || fallback;
}

export function classifyScheduleFailure({ connectionType, code, error, partialDelivery = false }) {
  const normalizedCode = String(code || "").toUpperCase();
  const message = String(error || "").toLowerCase();

  if (partialDelivery) return "partial";
  if (normalizedCode === "PLAN_LIMIT_REACHED") return "plan_limit";
  if (SHEETS_ERROR_CODES.has(normalizedCode)) return "spreadsheet_access";
  if (["CONNECTION_MISSING", "CONNECTION_INACTIVE", "CONNECTION_UNSUPPORTED"].includes(normalizedCode)) {
    return "mailbox_unavailable";
  }
  if (
    connectionType === "oauth2" &&
    (normalizedCode === "GMAIL_REVOKED" ||
      /invalid_grant|revoked|reauth|authorization|access token|\b401\b|\b403\b/.test(message))
  ) {
    return "gmail_access";
  }
  if (
    connectionType === "smtp" &&
    (/\bauth(?:entication)?\b|invalid login|invalid credentials|\b535\b|\b530\b/.test(message))
  ) {
    return "smtp_authentication";
  }
  if (
    /rate.?limit|quota|too many requests|\b429\b/.test(message)
  ) {
    return "provider_limit";
  }
  if (
    connectionType === "smtp" &&
    (/timeout|timed out|\betimedout\b|\beconn(refused|reset)\b|\benotfound\b|\besocket\b|tls|connection closed/.test(message))
  ) {
    return "smtp_connection";
  }
  if (/recipient|invalid address|mailbox unavailable|rejected/.test(message)) {
    return "recipient_rejected";
  }
  if (connectionType === "oauth2") return "gmail_delivery";
  if (connectionType === "smtp") return "smtp_delivery";
  return "delivery";
}

export function buildScheduleFailureEmail({
  schedule,
  project,
  connection,
  error,
  code,
  partialDelivery = false,
  occurredAt = new Date(),
}) {
  const connectionType = connection?.connection_type || null;
  const category = classifyScheduleFailure({ connectionType, code, error, partialDelivery });
  const guidance = FAILURE_GUIDANCE[category];
  const scheduleName = safeText(schedule?.name, "Unnamed schedule");
  const projectName = safeText(project?.project_name, "Unnamed project");
  const senderEmail = safeText(connection?.email_address, "Unavailable");
  const senderName = safeText(schedule?.config?.sender_name, senderEmail, 100);
  const mailService = connectionType === "oauth2"
    ? "Gmail"
    : connectionType === "smtp" ? "Custom SMTP" : "Mail account";
  const deliveryStatus = partialDelivery ? "Partial delivery" : "Not delivered";
  const timestamp = new Date(occurredAt).toISOString();
  const subject = `[Bzade] Schedule send issue: ${scheduleName}`.slice(0, 240);
  const body = [
    "Hello,",
    "",
    "There was an issue sending a scheduled email from your Bzade project.",
    "",
    `Project: ${projectName}`,
    `Schedule: ${scheduleName}`,
    `Status: ${deliveryStatus}`,
    `Mail service: ${mailService}`,
    `Sender: ${senderName} <${senderEmail}>`,
    `Time (UTC): ${timestamp}`,
    "",
    `What happened: ${guidance.issue}`,
    `What to do: ${guidance.action}`,
    "",
    "No message content or recipient addresses are included in this notice.",
    "",
    "Bzade Support",
  ].join("\n");

  return { category, subject, body };
}
