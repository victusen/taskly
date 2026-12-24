import { createHash, randomBytes } from "node:crypto";
import { supabase } from "../config/supabase.js";

const API_KEY_NAME_MAX_LENGTH = 100;
const API_KEY_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEND_DELAY_UNITS = Object.freeze({
  second: { seconds: 1, maximum: 3600 },
  minute: { seconds: 60, maximum: 60 },
  hour: { seconds: 3600, maximum: 744 },
  day: { seconds: 86400, maximum: 185 },
});
const INVALID_SEND_DELAY_MESSAGE =
  "That wait is longer than we can schedule right now. Please choose a shorter delay.";

export class ApiKeyServiceError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "ApiKeyServiceError";
    this.status = status;
    this.code = code;
  }
}

export function normalizeApiKeyName(value) {
  if (typeof value !== "string") {
    throw new ApiKeyServiceError(400, "INVALID_API_KEY_NAME", "Enter a name for this API key.");
  }
  const apiName = value.trim();
  if (!apiName || /[\u0000-\u001f\u007f]/.test(apiName)) {
    throw new ApiKeyServiceError(400, "INVALID_API_KEY_NAME", "Enter a name for this API key.");
  }
  if (apiName.length > API_KEY_NAME_MAX_LENGTH) {
    throw new ApiKeyServiceError(
      400,
      "INVALID_API_KEY_NAME",
      `API key names must be between 1 and ${API_KEY_NAME_MAX_LENGTH} characters.`,
    );
  }
  return apiName;
}

export function normalizeSendDelay(value, unit) {
  if (value === 0 && unit === "second") return 0;
  const unitConfig = Object.hasOwn(SEND_DELAY_UNITS, unit) ? SEND_DELAY_UNITS[unit] : null;
  if (!unitConfig || !Number.isSafeInteger(value) || value < 1) {
    throw new ApiKeyServiceError(400, "INVALID_SEND_DELAY", "Enter a valid delay before sending.");
  }
  if (value > unitConfig.maximum) {
    throw new ApiKeyServiceError(400, "INVALID_SEND_DELAY", INVALID_SEND_DELAY_MESSAGE);
  }
  return value * unitConfig.seconds;
}

export async function authenticateApiKey(secret, database = supabase) {
  if (typeof secret !== "string" || !/^(?:bz|tsk)_secret_[A-Za-z0-9_-]{43}$/.test(secret)) {
    return null;
  }
  const secretHash = createHash("sha256").update(secret).digest("hex");
  const { data: secretRecord, error: secretError } = await database
    .from("api_key_secrets")
    .select("api_key_id")
    .eq("secret_hash", secretHash)
    .maybeSingle();

  if (secretError) throw secretError;
  if (!secretRecord?.api_key_id) return null;

  const { data: apiKey, error: keyError } = await database
    .from("api_keys")
    .select("id, user_id, api_name, status, send_delay_seconds, email_connection_id")
    .eq("id", secretRecord.api_key_id)
    .maybeSingle();

  if (keyError) throw keyError;
  if (!apiKey || apiKey.status !== "active") return null;
  return apiKey;
}

export async function assertUserApiKey(userId, apiKeyId, database = supabase) {
  if (typeof apiKeyId !== "string" || !API_KEY_ID_PATTERN.test(apiKeyId)) {
    throw new ApiKeyServiceError(400, "INVALID_API_KEY", "Choose a valid API key.");
  }
  const { data: key, error } = await database
    .from("api_keys")
    .select("id")
    .eq("id", apiKeyId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!key) throw new ApiKeyServiceError(404, "API_KEY_NOT_FOUND", "API key not found.");
  return key;
}

export async function listUserApiKeys(userId, database = supabase) {
  const { data, error } = await database
    .from("api_keys")
    .select("id, api_name, public_key, status, created_at, last_used_at, send_delay_seconds, email_connection_id, successful_recipient_count")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  if (!Array.isArray(data)) {
    throw new Error("Supabase returned an invalid API key list.");
  }

  return data;
}

export async function listUserApiKeyEmailConnections(userId, database = supabase) {
  const { data: projects, error: projectError } = await database
    .from("projects")
    .select("id, project_name, status")
    .eq("user_id", userId)
    .in("status", ["active", "paused"])
    .order("created_at", { ascending: true });

  if (projectError) throw projectError;
  if (!Array.isArray(projects) || projects.length === 0) {
    return { connections: [], projects: [] };
  }

  const projectNames = new Map(projects.map((project) => [project.id, project.project_name]));
  const { data: connections, error: connectionError } = await database
    .from("email_connections")
    .select("id, project_id, provider, connection_type, email_address, status")
    .in("project_id", projects.map((project) => project.id))
    .order("created_at", { ascending: false });

  if (connectionError) throw connectionError;
  if (!Array.isArray(connections)) {
    throw new Error("Supabase returned an invalid mail account list.");
  }
  return {
    connections: connections.map((connection) => ({
      ...connection,
      project_name: projectNames.get(connection.project_id) || "Project",
    })),
    projects,
  };
}

export async function setUserApiKeyEmailConnection(userId, apiKeyId, emailConnectionId, database = supabase) {
  await assertUserApiKey(userId, apiKeyId, database);

  if (emailConnectionId !== null) {
    if (typeof emailConnectionId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(emailConnectionId)) {
      throw new ApiKeyServiceError(400, "INVALID_EMAIL_CONNECTION", "Choose a valid mail account.");
    }

    const { data: connection, error: connectionError } = await database
      .from("email_connections")
      .select("id, project_id, connection_type, status")
      .eq("id", emailConnectionId)
      .maybeSingle();

    if (connectionError) throw connectionError;
    if (!connection || connection.status !== "active" ||
        !["oauth2", "smtp"].includes(connection.connection_type)) {
      throw new ApiKeyServiceError(400, "INVALID_EMAIL_CONNECTION", "Choose an active Gmail or SMTP mail account.");
    }

    const { data: project, error: projectError } = await database
      .from("projects")
      .select("id")
      .eq("id", connection.project_id)
      .eq("user_id", userId)
      .maybeSingle();

    if (projectError) throw projectError;
    if (!project) {
      throw new ApiKeyServiceError(400, "INVALID_EMAIL_CONNECTION", "Choose a mail account connected to one of your projects.");
    }
  }

  const { data, error } = await database
    .from("api_keys")
    .update({ email_connection_id: emailConnectionId })
    .eq("id", apiKeyId)
    .eq("user_id", userId)
    .select("id, email_connection_id")
    .single();

  if (error) throw error;
  if (!data) throw new Error("Supabase returned an invalid API key record.");
  return data;
}

export async function createUserApiKey(userId, options = {}, database = supabase) {
  const apiName = normalizeApiKeyName(options?.api_name);
  const sendDelaySeconds = normalizeSendDelay(
    options?.send_delay_value === undefined ? 0 : options.send_delay_value,
    options?.send_delay_unit === undefined ? "second" : options.send_delay_unit,
  );
  const publicKey = `bz_pub_${randomBytes(12).toString("hex")}`;
  const secret = `bz_secret_${randomBytes(32).toString("base64url")}`;
  const secretHash = createHash("sha256").update(secret).digest("hex");

  const { data: key, error: keyError } = await database
    .from("api_keys")
    .insert({
      user_id: userId,
      api_name: apiName,
      public_key: publicKey,
      send_delay_seconds: sendDelaySeconds,
    })
    .select("id, api_name, public_key, status, created_at, last_used_at, send_delay_seconds, email_connection_id, successful_recipient_count")
    .single();

  if (keyError) throw keyError;
  if (!key?.id) throw new Error("Supabase returned an invalid API key record.");

  const { error: secretError } = await database
    .from("api_key_secrets")
    .insert({
      api_key_id: key.id,
      secret_hash: secretHash,
    });

  if (secretError) {
    const { error: cleanupError } = await database
      .from("api_keys")
      .delete()
      .eq("id", key.id)
      .eq("user_id", userId);
    if (cleanupError) {
      console.error("[API KEY CREATE] Could not remove incomplete API key:", cleanupError);
    }
    throw secretError;
  }

  return { ...key, secret };
}
