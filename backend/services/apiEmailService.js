import { supabase } from "../config/supabase.js";
import { cleanEmailHtml, cleanPlainText } from "./emailBodyCleaner.js";
import { ApiKeyServiceError } from "./apiKeyService.js";
import { sendPersonalizedEmails } from "./sendService.js";
import { sendVerificationSenderEmail } from "./verificationCodeEmailService.js";
import { decryptJson } from "../utils/credentialCrypto.js";

const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]{1,64}@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const MAX_BODY_BYTES = 512 * 1024;
const MAX_METADATA_LENGTH = 16_000;
const LIFETIME_RECIPIENT_LIMIT = 3_001;
const ALLOWED_PAYLOAD_FIELDS = new Set(["from", "to", "subject", "html", "text", "metadata"]);

function invalidPayload(message) {
  return new ApiKeyServiceError(400, "INVALID_EMAIL_PAYLOAD", message);
}

function normalizeRecipient(value) {
  if (typeof value !== "string" || value.length > 254 || value !== value.trim() ||
      !EMAIL_PATTERN.test(value)) {
    throw invalidPayload("The `to` field must be one valid email address as a string.");
  }
  return value;
}

function normalizeSubject(value) {
  if (typeof value !== "string") throw invalidPayload("The `subject` must be text.");
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw invalidPayload("The `subject` cannot contain control characters.");
  }
  const subject = value.trim();
  if (!subject || subject.length > 240) throw invalidPayload("The `subject` must be between 1 and 240 characters.");
  return subject;
}

function normalizeFromName(value) {
  if (value === undefined) return null;
  if (typeof value !== "string") {
    throw invalidPayload("The `from` field must be a business display name.");
  }
  const name = value.trim();
  if (!name || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name) ||
      name.includes("@") || /[<>]/.test(name)) {
    throw invalidPayload("The `from` field must be a display name only, without an email address or HTML.");
  }
  return name;
}

function normalizeMetadata(value) {
  if (value === undefined) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw invalidPayload("The `metadata` field must be a JSON object.");
  }
  const encoded = JSON.stringify(value);
  if (encoded.length > MAX_METADATA_LENGTH) {
    throw invalidPayload("The `metadata` field is too large.");
  }
  return value;
}

export function normalizeApiEmailPayload(value, hasSender) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw invalidPayload("Send a JSON object containing email content.");
  }
  const unsupportedField = Object.keys(value).find((field) => !ALLOWED_PAYLOAD_FIELDS.has(field));
  if (unsupportedField) {
    throw invalidPayload(`The \`${unsupportedField}\` field is not supported.`);
  }
  const fromName = normalizeFromName(value.from);
  if (value.to !== undefined) normalizeRecipient(value.to);
  if (value.html !== undefined && typeof value.html !== "string") {
    throw invalidPayload("The `html` field must be text.");
  }
  if (value.text !== undefined && typeof value.text !== "string") {
    throw invalidPayload("The `text` field must be text.");
  }
  const bodyBytes = Buffer.byteLength(value.html || "", "utf8") + Buffer.byteLength(value.text || "", "utf8");
  if (bodyBytes > MAX_BODY_BYTES) {
    throw new ApiKeyServiceError(413, "EMAIL_BODY_TOO_LARGE", "The email content is too large.");
  }

  const html = value.html === undefined ? "" : cleanEmailHtml(value.html);
  const text = value.text === undefined ? "" : cleanPlainText(value.text);
  if (!html && !text) throw invalidPayload("Provide at least one non-empty `html` or `text` body.");

  const subject = value.subject === undefined ? "" : normalizeSubject(value.subject);
  if (/<\s*\/?\s*[a-z!][^>]*>/i.test(subject)) {
    throw invalidPayload("The `subject` must be plain text, not HTML.");
  }
  const metadata = normalizeMetadata(value.metadata);
  if (hasSender && !subject) throw invalidPayload("A `subject` is required when sending from your connected account.");
  if (hasSender && value.to === undefined) {
    throw invalidPayload("Add one recipient email address in the `to` field.");
  }

  return {
    payload: {
      ...(hasSender ? { to: value.to } : {}),
      ...(hasSender && fromName ? { from: fromName } : {}),
      subject,
      html,
      text,
      ...(metadata ? { metadata } : {}),
    },
    requestedRecipientCount: 1,
  };
}

async function getActiveKeyConnection(apiKey, database) {
  if (!apiKey.email_connection_id) return null;
  const { data: connection, error } = await database
    .from("email_connections")
    .select("*")
    .eq("id", apiKey.email_connection_id)
    .maybeSingle();
  if (error) throw error;
  if (!connection || connection.status !== "active" ||
      !["oauth2", "smtp"].includes(connection.connection_type)) return null;

  const { data: project, error: projectError } = await database
    .from("projects")
    .select("id")
    .eq("id", connection.project_id)
    .eq("user_id", apiKey.user_id)
    .maybeSingle();
  if (projectError) throw projectError;
  return project ? connection : null;
}

export async function queueApiEmail(apiKey, body, database = supabase) {
  const connection = await getActiveKeyConnection(apiKey, database);
  const { payload, requestedRecipientCount } = normalizeApiEmailPayload(body, Boolean(connection));
  const dueAt = new Date(Date.now() + apiKey.send_delay_seconds * 1000).toISOString();
  const { data, error } = await database.rpc("queue_api_email_delivery", {
    p_api_key_id: apiKey.id,
    p_email_connection_id: connection?.id || null,
    p_payload: payload,
    p_requested_recipient_count: requestedRecipientCount,
    p_due_at: dueAt,
    p_lifetime_recipient_limit: LIFETIME_RECIPIENT_LIMIT,
  });

  if (error?.message?.includes("API_EMAIL_RECIPIENT_LIMIT")) {
    throw new ApiKeyServiceError(
      429,
      "API_RECIPIENT_LIMIT_REACHED",
      "This account has reached its lifetime limit of 3,001 API email recipients.",
    );
  }
  if (error) throw error;
  if (!Array.isArray(data) || !data[0]?.id) {
    throw new Error("Supabase returned an invalid API email delivery.");
  }
  return data[0];
}

export async function getApiEmailDelivery(apiKeyId, deliveryId, database = supabase) {
  const { data, error } = await database
    .from("api_email_deliveries")
    .select("id, status, due_at, created_at, updated_at, successful_recipient_count")
    .eq("id", deliveryId)
    .eq("api_key_id", apiKeyId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function resolveDeliveryContext(delivery, database) {
  const { data: apiKey, error: keyError } = await database
    .from("api_keys")
    .select("id, user_id, api_name, status")
    .eq("id", delivery.api_key_id)
    .maybeSingle();
  if (keyError) throw keyError;
  if (!apiKey || apiKey.status !== "active") {
    throw new Error("The API key was revoked before this email could be sent.");
  }

  const { data: owner, error: ownerError } = await database
    .from("users")
    .select("email")
    .eq("id", apiKey.user_id)
    .maybeSingle();
  if (ownerError) throw ownerError;
  if (typeof owner?.email !== "string" || !EMAIL_PATTERN.test(owner.email)) {
    throw new Error("The API key owner's email address is unavailable.");
  }

  let connection = null;
  if (delivery.email_connection_id) {
    const { data, error } = await database
      .from("email_connections")
      .select("*")
      .eq("id", delivery.email_connection_id)
      .maybeSingle();
    if (error) throw error;
    if (data?.status === "active" && ["oauth2", "smtp"].includes(data.connection_type)) {
      const { data: project, error: projectError } = await database
        .from("projects")
        .select("id")
        .eq("id", data.project_id)
        .eq("user_id", apiKey.user_id)
        .maybeSingle();
      if (projectError) throw projectError;
      if (project) connection = data;
    }
  }

  return { apiKey, ownerEmail: owner.email, connection };
}

async function sendApiEmail(delivery, { apiKey, ownerEmail, connection }) {
  const payload = delivery.payload;
  const body = payload.html || payload.text;
  const bodyType = payload.html ? "html" : "text";
  if (connection) {
    const result = await sendPersonalizedEmails({
      connection,
      credentials: decryptJson(connection.credentials),
      senderName: payload.from,
      messages: [{
        recipients: [payload.to],
        cc: [],
        bcc: [],
        subject: payload.subject,
        body,
        body_type: bodyType,
      }],
    });
    if (result.sentRecipients < 1) {
      throw new Error(result.failures?.[0]?.reason || "The connected mail provider did not accept the email.");
    }
    return result.sentRecipients;
  }

  const safeApiName = String(apiKey.api_name || "API key")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, 100) || "API key";
  const fallbackSubject = payload.subject || `Email from ${safeApiName}`;
  await sendVerificationSenderEmail({
    recipient: ownerEmail,
    subject: fallbackSubject,
    body,
    bodyType,
    fromName: "Bzade Team",
  });
  return 1;
}

async function markDeliveryFailed(delivery, error, database) {
  const { error: updateError } = await database.rpc("fail_api_email_delivery", {
    p_delivery_id: delivery.id,
    p_error_message: String(error?.message || "Email delivery failed.").slice(0, 1000),
  });
  if (updateError) throw updateError;
}

async function processDelivery(delivery, database) {
  try {
    const context = await resolveDeliveryContext(delivery, database);
    const acceptedRecipients = await sendApiEmail(delivery, context);
    const { data, error } = await database.rpc("complete_api_email_delivery", {
      delivery_id: delivery.id,
      accepted_recipients: acceptedRecipients,
    });
    if (error) throw error;
    if (data !== true) throw new Error("The delivery state changed before it could be recorded.");
  } catch (error) {
    console.error(`[API EMAIL DELIVERY] ${delivery.id} failed:`, error?.message || error);
    try {
      await markDeliveryFailed(delivery, error, database);
    } catch (recordError) {
      console.error(`[API EMAIL DELIVERY] Could not record failure for ${delivery.id}:`, recordError);
    }
  }
}

export async function processDueApiEmailDeliveries(database = supabase, batchSize = 20) {
  const { data, error } = await database.rpc("claim_due_api_email_deliveries", {
    batch_size: batchSize,
  });
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error("Supabase returned an invalid API email job batch.");
  for (const delivery of data) {
    await processDelivery(delivery, database);
  }
  return data.length;
}
