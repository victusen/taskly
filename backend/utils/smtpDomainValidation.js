const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN =
  /^[^\s@<>()[\]\\,;:"]{1,64}@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const DOMAIN_PATTERN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])$/i;
const VERIFICATION_CODE_PATTERN = /^\d{6}$/;

export class SmtpDomainVerificationError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "SmtpDomainVerificationError";
    this.status = status;
    this.code = code;
  }
}

export function normalizeSenderEmail(value) {
  if (
    typeof value !== "string" ||
    value.length > 254 ||
    !EMAIL_PATTERN.test(value.trim())
  ) {
    throw new SmtpDomainVerificationError(
      400,
      "INVALID_SENDER_EMAIL",
      "Enter a valid sending mailbox address.",
    );
  }

  const emailAddress = value.trim().toLowerCase();
  const domain = emailAddress.slice(emailAddress.lastIndexOf("@") + 1);
  const topLevelDomain = domain.slice(domain.lastIndexOf(".") + 1);
  if (!DOMAIN_PATTERN.test(domain) || topLevelDomain.length < 2) {
    throw new SmtpDomainVerificationError(
      400,
      "INVALID_SENDER_EMAIL",
      "Enter a valid sending mailbox address.",
    );
  }

  return { emailAddress, domain };
}

export function normalizeSmtpDomainRequest(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new SmtpDomainVerificationError(400, "VALIDATION_FAILED", "Enter a valid sending mailbox.");
  }
  if (typeof input.projectId !== "string" || !UUID_PATTERN.test(input.projectId)) {
    throw new SmtpDomainVerificationError(400, "INVALID_PROJECT", "A valid project is required.");
  }
  if (input.acceptedTerms !== true) {
    throw new SmtpDomainVerificationError(400, "TERMS_NOT_ACCEPTED", "Confirm the mailbox and accept the terms to continue.");
  }
  if (input.provider !== undefined && input.provider !== null && input.provider !== "yahoo") {
    throw new SmtpDomainVerificationError(400, "INVALID_PROVIDER", "Choose a supported mail provider.");
  }

  return {
    projectId: input.projectId,
    provider: input.provider || null,
    ...normalizeSenderEmail(input.senderEmail),
  };
}

export function normalizeVerificationCoordinates({ projectId, connectionId, code }) {
  if (typeof projectId !== "string" || !UUID_PATTERN.test(projectId)) {
    throw new SmtpDomainVerificationError(400, "INVALID_PROJECT", "A valid project is required.");
  }
  if (typeof connectionId !== "string" || !UUID_PATTERN.test(connectionId)) {
    throw new SmtpDomainVerificationError(400, "INVALID_CONNECTION", "The verification request is invalid.");
  }
  if (typeof code !== "string" || !VERIFICATION_CODE_PATTERN.test(code)) {
    throw new SmtpDomainVerificationError(400, "INVALID_CODE", "Enter the six-digit verification code.");
  }
  return { projectId, connectionId, code };
}

export function normalizeVerificationLookup({ projectId, connectionId }) {
  if (typeof projectId !== "string" || !UUID_PATTERN.test(projectId)) {
    throw new SmtpDomainVerificationError(400, "INVALID_PROJECT", "A valid project is required.");
  }
  if (typeof connectionId !== "string" || !UUID_PATTERN.test(connectionId)) {
    throw new SmtpDomainVerificationError(400, "INVALID_CONNECTION", "The verification details are invalid.");
  }
  return { projectId, connectionId };
}
