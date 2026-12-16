import { ENV } from "../config/env.js";
import { sendVerificationSenderEmail } from "./verificationCodeEmailService.js";

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function readableRole(role) {
  return role.charAt(0).toUpperCase() + role.slice(1);
}

export function buildInvitationEmail({
  invitation,
  inviterEmail,
  projectName,
  token,
}) {
  const workspaceName = invitation.scope === "project"
    ? projectName || "a Bzade project"
    : "Your Bzade workspace";
  const safeWorkspaceName = escapeHtml(workspaceName);
  const safeInviterEmail = escapeHtml(inviterEmail);
  const safeNote = invitation.personal_note
    ? escapeHtml(invitation.personal_note).replace(/\r?\n/g, "<br>")
    : "";
  const frontendUrl = (ENV.FRONTEND_URL || "https://bzade.app").replace(/\/+$/, "");
  const acceptUrl = `${frontendUrl}/invitation?token=${encodeURIComponent(token)}`;
  const subject = `${workspaceName} has invited you to work with them`;
  const roleName = readableRole(invitation.role);
  const noteSection = safeNote
    ? `<div style="margin:24px 0;padding:16px 18px;border-left:3px solid #16a34a;background:#f8fafc;color:#334155;line-height:1.6">${safeNote}</div>`
    : "";

  const body = `
    <div style="margin:0;padding:40px 16px;background:#f4f7f5;font-family:Arial,Helvetica,sans-serif;color:#17211b">
      <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e6ece8;border-radius:16px;overflow:hidden">
        <div style="padding:28px 32px;background:#10291e;color:#ffffff">
          <div style="font-size:13px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#b9e8ca">Bzade</div>
          <h1 style="margin:14px 0 0;font-size:25px;line-height:1.3;font-weight:650">You’re invited to collaborate</h1>
        </div>
        <div style="padding:30px 32px">
          <p style="margin:0 0 12px;font-size:15px;line-height:1.65">Hello,</p>
          <p style="margin:0;font-size:15px;line-height:1.65"><strong>${safeInviterEmail}</strong> invited you to join <strong>${safeWorkspaceName}</strong> as a <strong>${escapeHtml(roleName)}</strong>.</p>
          ${noteSection}
          <p style="margin:22px 0;color:#526158;font-size:14px;line-height:1.65">Accept using the email address this invitation was sent to. The invitation expires in 7 days.</p>
          <a href="${escapeHtml(acceptUrl)}" style="display:inline-block;padding:13px 20px;border-radius:8px;background:#16803c;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700">Accept invitation</a>
          <p style="margin:26px 0 0;color:#76827a;font-size:12px;line-height:1.6">If you weren’t expecting this invitation, you can ignore this message. No access is granted unless you accept while signed in to the invited email address.</p>
        </div>
      </div>
      <p style="max-width:560px;margin:16px auto 0;text-align:center;color:#8a968e;font-size:11px">Bzade · Thoughtful communication, made easier.</p>
    </div>`;

  return {
    subject,
    fromName: `${roleName} invite to Bzade`,
    body,
    acceptUrl,
  };
}

export async function sendInvitationEmail({ invitation, inviterEmail, projectName, token }) {
  const message = buildInvitationEmail({ invitation, inviterEmail, projectName, token });
  await sendVerificationSenderEmail({
    recipient: invitation.invited_email,
    subject: message.subject,
    fromName: message.fromName,
    body: message.body,
    bodyType: "html",
  });
}
