import {
  sendVerificationSenderTextEmail,
  VERIFICATION_SENDER_EMAIL,
} from "./verificationCodeEmailService.js";
import { buildScheduleFailureEmail } from "./scheduleFailureEmailTemplates.js";

const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]{1,64}@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

export async function notifyScheduleFailure(context) {
  const { subject, body } = buildScheduleFailureEmail(context);
  const ownerEmail = String(context.ownerEmail || "").trim();
  const ownerHasValidEmail = ownerEmail.length <= 254 && EMAIL_PATTERN.test(ownerEmail);
  const recipient = ownerHasValidEmail ? ownerEmail : VERIFICATION_SENDER_EMAIL;
  if (!ownerHasValidEmail) {
    console.warn("[SCHEDULE FAILURE EMAIL] Project owner's email is unavailable; notifying the admin sender only.");
  }

  const bcc = ownerHasValidEmail && ownerEmail.toLowerCase() !== VERIFICATION_SENDER_EMAIL
    ? [VERIFICATION_SENDER_EMAIL]
    : [];
  try {
    await sendVerificationSenderTextEmail({ recipient, bcc, subject, body });
  } catch (error) {
    console.error(
      `[SCHEDULE FAILURE EMAIL] Could not notify about schedule ${context.schedule?.id || "unknown"}:`,
      error?.message || error,
    );
  }
}
