import { google } from "googleapis";
import { ENV } from "../config/env.js";
import { decryptJson } from "../utils/credentialCrypto.js";
import { SmtpDomainVerificationError } from "../utils/smtpDomainValidation.js";
import { getGoogleAccount } from "./googleOAuthService.js";
import { buildRawMessage } from "./sendService.js";

const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const SENDER_EMAIL = "usenvictor599@gmail.com";
const SENDER_NAME = "no-reply";
const REPLY_TO_EMAIL = "Victor@bzade.app";
const SUBJECT = "[Bzade] Confirm Your Custom Email Domain";
export const VERIFICATION_SENDER_EMAIL = SENDER_EMAIL;
export const BZADE_NOTIFICATION_EMAIL = REPLY_TO_EMAIL;

function getSenderCredentials() {
  const encryptedCredentials = {
    iv: ENV.VERIFICATION_CODE_IV,
    authTag: ENV.VERIFICATION_CODE_AUTHTAG,
    ciphertext: ENV.VERIFICATION_CODE_CIPHERTEXT,
  };
  if (Object.values(encryptedCredentials).some((value) => !value)) {
    throw new SmtpDomainVerificationError(
      503,
      "EMAIL_SENDER_UNAVAILABLE",
      "Mailbox verification email is temporarily unavailable.",
    );
  }

  let credentials;
  try {
    credentials = decryptJson(encryptedCredentials);
  } catch (error) {
    console.error("[SMTP VERIFICATION EMAIL] Could not decrypt the configured Gmail credentials:", error.message);
    throw new SmtpDomainVerificationError(
      503,
      "EMAIL_SENDER_UNAVAILABLE",
      "The Bzade verification email account is not configured correctly.",
    );
  }
  const scopes = String(credentials.scope || "").split(/\s+/);
  const hasEmailScope = scopes.includes("email") ||
    scopes.includes("https://www.googleapis.com/auth/userinfo.email");
  if (
    !credentials.refresh_token ||
    !scopes.includes(GMAIL_SEND_SCOPE) ||
    !scopes.includes("openid") ||
    !hasEmailScope
  ) {
    throw new SmtpDomainVerificationError(
      503,
      "EMAIL_SENDER_UNAVAILABLE",
      "The Bzade verification email account needs Gmail send and email identity access.",
    );
  }
  return credentials;
}

export function buildVerificationCodeMessage({ emailAddress, userName, code }) {
  const safeName = String(userName || "there").replace(/[\r\n]/g, " ").trim().slice(0, 80) || "there";
  const body = [
    `Hello ${safeName},`,
    "",
    `You requested to connect ${emailAddress} as the sending mailbox for your Bzade project.`,
    "Enter this one-time code on the SMTP connection page:",
    "Verification code:",
    "",
    code,
    "",
    "The code expires in 10 minutes and can be used once. If you did not request this, you can ignore this email.",
    "Your mailbox will not be connected until you finish entering your SMTP settings.",
    "",
    "Thanks,",
    "The Bzade Team",
  ].join("\n");

  return buildRawMessage({
    from: SENDER_EMAIL,
    fromName: SENDER_NAME,
    recipients: [emailAddress],
    replyTo: REPLY_TO_EMAIL,
    subject: SUBJECT,
    body,
    bodyType: "text",
  });
}

async function getSenderGmailClient() {
  const credentials = getSenderCredentials();
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    throw new SmtpDomainVerificationError(
      503,
      "EMAIL_SENDER_UNAVAILABLE",
      "The Bzade verification email account is not configured correctly.",
    );
  }
  const oauth2Client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI,
  );
  oauth2Client.setCredentials(credentials);

  let account;
  try {
    account = await getGoogleAccount(oauth2Client);
  } catch (error) {
    console.error("[SMTP VERIFICATION EMAIL] Could not verify the Gmail sender account:", error.message);
    throw new SmtpDomainVerificationError(
      503,
      "EMAIL_SENDER_UNAVAILABLE",
      "The Bzade verification email account could not be reached.",
    );
  }
  if (account.email.toLowerCase() !== SENDER_EMAIL) {
    throw new SmtpDomainVerificationError(
      503,
      "EMAIL_SENDER_MISMATCH",
      "The configured Gmail credentials do not belong to the Bzade verification sender.",
    );
  }

  return google.gmail({ version: "v1", auth: oauth2Client });
}

export async function sendVerificationCodeEmail({ emailAddress, userName, code }) {
  const gmail = await getSenderGmailClient();
  try {
    await gmail.users.messages.send({
      userId: "me",
      requestBody: {
        raw: buildVerificationCodeMessage({ emailAddress, userName, code }),
      },
    });
  } catch (error) {
    console.error("[SMTP VERIFICATION EMAIL] Gmail rejected the message:", error?.response?.status || error.code || "unknown");
    throw new SmtpDomainVerificationError(
      502,
      "VERIFICATION_EMAIL_FAILED",
      "We could not send the verification code. Please try again.",
    );
  }
}

export async function sendVerificationSenderEmail({
  recipient,
  bcc = [],
  subject,
  body,
  bodyType = "text",
  fromName = "Bzade Support",
}) {
  const gmail = await getSenderGmailClient();
  const safeSubject = String(subject || "Bzade notification")
    .replace(/[\r\n\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, 240);
  const encodedSubject = /^[\x20-\x7e]*$/.test(safeSubject)
    ? safeSubject
    : `=?UTF-8?B?${Buffer.from(safeSubject, "utf8").toString("base64")}?=`;
  const raw = buildRawMessage({
    from: SENDER_EMAIL,
    fromName: String(fromName || "Bzade Support")
      .replace(/[\r\n\u0000-\u001f\u007f]/g, " ")
      .trim()
      .slice(0, 100),
    recipients: [recipient],
    bcc,
    replyTo: REPLY_TO_EMAIL,
    subject: encodedSubject,
    body,
    bodyType,
  });
  try {
    await gmail.users.messages.send({
      userId: "me",
      requestBody: { raw },
    });
  } catch (error) {
    console.error("[BZADE NOTIFICATION EMAIL] Gmail rejected the message:", error?.response?.status || error.code || "unknown");
    throw new Error("The Bzade notification email could not be sent.");
  }
}

export async function sendVerificationSenderTextEmail(options) {
  return sendVerificationSenderEmail({ ...options, bodyType: "text" });
}
