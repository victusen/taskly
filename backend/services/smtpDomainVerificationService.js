import { randomInt } from "node:crypto";
import { supabase } from "../config/supabase.js";
import {
  hashVerificationCode,
  verifyVerificationCode,
} from "../utils/credentialCrypto.js";
import {
  normalizeSmtpDomainRequest,
  normalizeVerificationCoordinates,
  normalizeVerificationLookup,
  SmtpDomainVerificationError,
} from "../utils/smtpDomainValidation.js";
import { assertProjectAccess } from "./projectAccessService.js";
import { sendVerificationCodeEmail } from "./verificationCodeEmailService.js";

const CODE_LIFETIME_MS = 10 * 60 * 1000;
const CODE_RESEND_COOLDOWN_MS = 60 * 1000;
const CONNECTION_COLUMNS =
  "id, provider, connection_type, email_address, credentials, status, verification_code_hash, created_at, updated_at";

function generateVerificationCode() {
  return String(randomInt(100000, 1000000));
}

function getUpdatedAt(connection) {
  return Date.parse(connection.updated_at || connection.created_at);
}

function getExpiresAt(connection) {
  return new Date(getUpdatedAt(connection) + CODE_LIFETIME_MS);
}

function isExpired(connection, now = Date.now()) {
  const updatedAt = getUpdatedAt(connection);
  return !Number.isFinite(updatedAt) || updatedAt + CODE_LIFETIME_MS <= now;
}

function verificationError(status, code, message) {
  return new SmtpDomainVerificationError(status, code, message);
}

async function getProjectEmailConnection(projectId) {
  const { data, error } = await supabase
    .from("email_connections")
    .select(CONNECTION_COLUMNS)
    .eq("project_id", projectId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function expireUnverifiedConnection(connection) {
  const { error } = await supabase
    .from("email_connections")
    .update({
      status: "expired",
      verification_code_hash: null,
      credentials: null,
    })
    .eq("id", connection.id)
    .eq("project_id", connection.project_id)
    .eq("status", "unverified");
  if (error) throw error;
}

function getUserName(user) {
  const metadata = user?.user_metadata || {};
  const name = metadata.full_name || metadata.name ||
    [metadata.first_name, metadata.last_name].filter(Boolean).join(" ");
  return String(name || "there").replace(/[\r\n]/g, " ").trim().slice(0, 80) || "there";
}

export async function requestSmtpDomainVerification({
  user,
  userId,
  projectId,
  senderEmail,
  provider,
  acceptedTerms,
}) {
  const { projectId: validatedProjectId, emailAddress, provider: smtpProvider } =
    normalizeSmtpDomainRequest({ projectId, senderEmail, provider, acceptedTerms });
  const requesterId = user?.id || userId;
  await assertProjectAccess(requesterId, validatedProjectId, {
    allowedStatuses: ["active"],
    allowedRoles: ["owner", "admin"],
  });

  let existing = await getProjectEmailConnection(validatedProjectId);
  if (existing?.status === "active") {
    throw verificationError(409, "CONNECTION_EXISTS", "This project already has an active mail account.");
  }
  if (existing && existing.status === "unverified" && isExpired(existing)) {
    await expireUnverifiedConnection({ ...existing, project_id: validatedProjectId });
    existing = { ...existing, status: "expired", verification_code_hash: null, credentials: null };
  }

  if (
    existing?.status === "unverified" &&
    existing.provider === "custom" &&
    existing.connection_type === "smtp" &&
    existing.email_address === emailAddress &&
    existing.verification_code_hash === null
  ) {
    return {
      connectionId: existing.id,
      emailAddress: existing.email_address,
      expiresAt: getExpiresAt(existing).toISOString(),
      state: "verified",
    };
  }

  const lastAttemptAt = existing?.status === "unverified"
    ? Date.parse(existing.updated_at || existing.created_at)
    : NaN;
  if (
    existing?.status === "unverified" &&
    existing.email_address === emailAddress &&
    Number.isFinite(lastAttemptAt) &&
    Date.now() - lastAttemptAt < CODE_RESEND_COOLDOWN_MS
  ) {
    throw verificationError(
      429,
      "VERIFICATION_RATE_LIMITED",
      "A verification code was sent recently. Wait a minute before requesting another.",
    );
  }

  const code = generateVerificationCode();
  const codeHash = hashVerificationCode(code);
  const connectionValues = {
    provider: "custom",
    connection_type: "smtp",
    email_address: emailAddress,
    credentials: null,
    status: "unverified",
    verification_code_hash: codeHash,
  };
  let connection;

  if (existing) {
    const { data, error } = await supabase
      .from("email_connections")
      .update(connectionValues)
      .eq("id", existing.id)
      .eq("project_id", validatedProjectId)
      .neq("status", "active")
      .select(CONNECTION_COLUMNS)
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      throw verificationError(409, "CONNECTION_EXISTS", "This project already has an active mail account.");
    }
    connection = data;
  } else {
    const { data, error } = await supabase
      .from("email_connections")
      .insert({ ...connectionValues, project_id: validatedProjectId })
      .select(CONNECTION_COLUMNS)
      .single();
    if (error) {
      if (error.code === "23505") {
        throw verificationError(409, "CONNECTION_EXISTS", "A mail account is already being connected to this project.");
      }
      throw error;
    }
    connection = data;
  }

  try {
    await sendVerificationCodeEmail({
      emailAddress,
      userName: getUserName(user),
      code,
    });
  } catch (error) {
    const { error: invalidateError } = await supabase
      .from("email_connections")
      .update({ status: "expired", verification_code_hash: null, credentials: null })
      .eq("id", connection.id)
      .eq("project_id", validatedProjectId)
      .eq("status", "unverified")
      .eq("verification_code_hash", codeHash);
    if (invalidateError) {
      console.error("[SMTP VERIFICATION] Could not invalidate an unsent code:", invalidateError);
    }
    throw error;
  }

  return {
    connectionId: connection.id,
    emailAddress,
    expiresAt: getExpiresAt(connection).toISOString(),
    state: "pending",
  };
}

async function getOwnedUnverifiedConnection(userId, projectId, connectionId) {
  await assertProjectAccess(userId, projectId, {
    allowedStatuses: ["active"],
    allowedRoles: ["owner", "admin"],
  });
  const { data, error } = await supabase
    .from("email_connections")
    .select(CONNECTION_COLUMNS)
    .eq("id", connectionId)
    .eq("project_id", projectId)
    .eq("provider", "custom")
    .eq("connection_type", "smtp")
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    throw verificationError(404, "VERIFICATION_NOT_FOUND", "This verification request was not found.");
  }
  return data;
}

export async function confirmSmtpDomainVerification({ userId, projectId, connectionId, code }) {
  const coordinates = normalizeVerificationCoordinates({ projectId, connectionId, code });
  const connection = await getOwnedUnverifiedConnection(
    userId,
    coordinates.projectId,
    coordinates.connectionId,
  );
  if (connection.status === "expired") {
    throw verificationError(410, "VERIFICATION_EXPIRED", "This code has expired. Request a new one.");
  }
  if (connection.status === "active") {
    throw verificationError(409, "VERIFICATION_USED", "This mailbox is already connected.");
  }
  if (connection.status !== "unverified") {
    throw verificationError(409, "VERIFICATION_UNAVAILABLE", "This verification request is no longer available.");
  }
  if (isExpired(connection)) {
    await expireUnverifiedConnection({ ...connection, project_id: coordinates.projectId });
    throw verificationError(410, "VERIFICATION_EXPIRED", "This code has expired. Request a new one.");
  }

  if (connection.verification_code_hash === null) {
    return {
      connectionId: connection.id,
      emailAddress: connection.email_address,
      expiresAt: getExpiresAt(connection).toISOString(),
      state: "verified",
    };
  }

  const codeHash = hashVerificationCode(coordinates.code);
  if (!verifyVerificationCode(coordinates.code, connection.verification_code_hash)) {
    throw verificationError(400, "INVALID_CODE", "That code is incorrect. Check the email and try again.");
  }

  const { data, error } = await supabase
    .from("email_connections")
    .update({ verification_code_hash: null })
    .eq("id", connection.id)
    .eq("project_id", coordinates.projectId)
    .eq("status", "unverified")
    .eq("verification_code_hash", codeHash)
    .gt("updated_at", new Date(Date.now() - CODE_LIFETIME_MS).toISOString())
    .select("id, email_address, status, verification_code_hash, created_at, updated_at")
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    const latest = await getOwnedUnverifiedConnection(
      userId,
      coordinates.projectId,
      coordinates.connectionId,
    );
    if (
      latest.status === "unverified" &&
      latest.verification_code_hash === null &&
      !isExpired(latest)
    ) {
      return {
        connectionId: latest.id,
        emailAddress: latest.email_address,
        expiresAt: getExpiresAt(latest).toISOString(),
        state: "verified",
      };
    }
    throw verificationError(409, "VERIFICATION_UNAVAILABLE", "This verification request is no longer available.");
  }

  return {
    connectionId: data.id,
    emailAddress: data.email_address,
    expiresAt: getExpiresAt(data).toISOString(),
    state: "verified",
  };
}

export async function getSmtpDomainVerification({ userId, projectId, connectionId }) {
  const coordinates = normalizeVerificationLookup({ projectId, connectionId });
  const connection = await getOwnedUnverifiedConnection(
    userId,
    coordinates.projectId,
    coordinates.connectionId,
  );
  if (connection.status === "expired" || (connection.status === "unverified" && isExpired(connection))) {
    if (connection.status === "unverified") {
      await expireUnverifiedConnection({ ...connection, project_id: coordinates.projectId });
    }
    throw verificationError(410, "VERIFICATION_EXPIRED", "This verification request has expired. Start again.");
  }
  if (connection.status !== "unverified") {
    throw verificationError(409, "VERIFICATION_UNAVAILABLE", "This verification request is no longer available.");
  }
  return {
    connectionId: connection.id,
    emailAddress: connection.email_address,
    expiresAt: getExpiresAt(connection).toISOString(),
    state: connection.verification_code_hash === null ? "verified" : "pending",
  };
}
