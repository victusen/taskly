import { supabase } from "../config/supabase.js";
import {
  encryptJson,
  decryptJson,
} from "../utils/credentialCrypto.js";
import { assertProjectAccess } from "./projectAccessService.js";

export class EmailConnectionError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function assertOwnedProject(userId, projectId) {
  return assertProjectAccess(userId, projectId, { allowedStatuses: ["active"] });
}

export async function assertProjectCanConnect(userId, projectId) {
  await assertOwnedProject(userId, projectId);
  const { data, error } = await supabase
    .from("email_connections")
    .select("id, provider, status, email_address")
    .eq("project_id", projectId)
    .maybeSingle();

  if (error) throw error;
  if (data?.status === "active") {
    throw new EmailConnectionError(409, "CONNECTION_EXISTS", "This project already has a mail account.");
  }
  if (data?.status === "unverified") {
    throw new EmailConnectionError(
      409,
      "CONNECTION_PENDING",
      "Finish or wait for the pending SMTP verification before connecting another mail account.",
    );
  }
  return data;
}

export async function createCustomSmtpConnection({
  userId,
  projectId,
  connectionId,
  host,
  port,
  secure,
  username,
  password,
}) {
  await assertOwnedProject(userId, projectId);

  const updatedAfter = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: pendingConnection, error: pendingError } = await supabase
    .from("email_connections")
    .select("id, email_address")
    .eq("id", connectionId)
    .eq("project_id", projectId)
    .eq("provider", "custom")
    .eq("connection_type", "smtp")
    .eq("status", "unverified")
    .is("verification_code_hash", null)
    .gt("updated_at", updatedAfter)
    .maybeSingle();
  if (pendingError) throw pendingError;
  if (!pendingConnection) {
    const { data: current, error: currentError } = await supabase
      .from("email_connections")
      .select("id, status, updated_at")
      .eq("id", connectionId)
      .eq("project_id", projectId)
      .maybeSingle();
    if (currentError) throw currentError;
    if (
      current?.status === "unverified" &&
      Date.parse(current.updated_at) <= Date.now() - 10 * 60 * 1000
    ) {
      const { error: expireError } = await supabase
        .from("email_connections")
        .update({ status: "expired", verification_code_hash: null, credentials: null })
        .eq("id", connectionId)
        .eq("project_id", projectId)
        .eq("status", "unverified");
      if (expireError) throw expireError;
      throw new EmailConnectionError(
        410,
        "VERIFICATION_EXPIRED",
        "The mailbox verification expired. Request a new code and try again.",
      );
    }
    throw new EmailConnectionError(
      409,
      "VERIFICATION_REQUIRED",
      "Enter a valid mailbox verification code before saving SMTP settings.",
    );
  }

  const credentials = encryptJson({ host, port, secure, username, password });
  const { data, error } = await supabase
    .from("email_connections")
    .update({
      credentials,
      status: "active",
      verification_code_hash: null,
    })
    .eq("id", connectionId)
    .eq("project_id", projectId)
    .eq("status", "unverified")
    .is("verification_code_hash", null)
    .gt("updated_at", updatedAfter)
    .select("id, project_id, provider, connection_type, email_address, status, created_at")
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    throw new EmailConnectionError(
      409,
      "VERIFICATION_REQUIRED",
      "The mailbox verification expired. Request a new code and try again.",
    );
  }
  return data;
}


export async function createGoogleConnection({
  projectId,
  email,
  tokens,
}) {
  const {
    data: existing,
    error: existingError,
  } = await supabase
    .from("email_connections")
    .select("id, credentials")
    .eq("project_id", projectId)
    .maybeSingle();

  if (existingError) {
    throw existingError;
  }

  let previousCredentials = null;

  if (existing?.credentials) {
    previousCredentials =
      decryptJson(existing.credentials);
  }

  const credentials = {
    access_token:
      tokens.access_token ||
      previousCredentials?.access_token ||
      null,

    refresh_token:
      tokens.refresh_token ||
      previousCredentials?.refresh_token ||
      null,

    expiry_date:
      tokens.expiry_date ||
      previousCredentials?.expiry_date ||
      null,

    scope:
      tokens.scope ||
      previousCredentials?.scope ||
      null,

    token_type:
      tokens.token_type ||
      previousCredentials?.token_type ||
      "Bearer",
  };

  if (!credentials.refresh_token) {
    throw new Error(
      "Google refresh token was not provided."
    );
  }

  const encrypted =
    encryptJson(credentials);

  const query = existing
    ? supabase
      .from("email_connections")
      .update({
        provider: "google",
        connection_type: "oauth2",
        email_address: email,
        credentials: encrypted,
        status: "active",
        verification_code_hash: null,
      })
      .eq("id", existing.id)
    : supabase
      .from("email_connections")
      .insert({
        project_id: projectId,
        provider: "google",
        connection_type: "oauth2",
        email_address: email,
        credentials: encrypted,
        status: "active",
      });

  const { data, error } = await query
    .select("id, project_id, provider, connection_type, email_address, status, created_at")
    .single();

  if (error) {
    throw error;
  }

  return data;
}

export async function listConnections(userId) {
  const { data: projects, error: projectsError } = await supabase
    .from("projects")
    .select("id")
    .eq("user_id", userId)
    .eq("status", "active");

  if (projectsError) throw projectsError;
  const projectIds = (projects || []).map((project) => project.id);
  if (projectIds.length === 0) return [];

  const { data, error } = await supabase
    .from("email_connections")
    .select("id, project_id, provider, connection_type, email_address, status, created_at")
    .in("project_id", projectIds)
    .order("created_at", { ascending: false });

  if (error) {
    throw error;
  }

  return data;
}

export async function getProjectConnection(userId, projectId) {
  await assertOwnedProject(userId, projectId);
  const { data, error } = await supabase
    .from("email_connections")
    .select("id, project_id, provider, connection_type, email_address, status, last_used_at, created_at, updated_at")
    .eq("project_id", projectId)
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function deleteConnection(userId, connectionId) {
  const { data: connection, error: connectionError } = await supabase
    .from("email_connections")
    .select("id, project_id")
    .eq("id", connectionId)
    .maybeSingle();

  if (connectionError) throw connectionError;
  if (!connection) return null;
  await assertOwnedProject(userId, connection.project_id);

  const { data, error } = await supabase
    .from("email_connections")
    .delete()
    .eq("id", connectionId)
    .eq("project_id", connection.project_id)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  return data;
}