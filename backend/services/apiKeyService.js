import { createHash, randomBytes } from "node:crypto";
import { supabase } from "../config/supabase.js";

const API_KEY_NAME_MAX_LENGTH = 100;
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
  if (!apiName) {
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

export async function listUserApiKeys(userId, database = supabase) {
  const { data, error } = await database
    .from("api_keys")
    .select("id, api_name, public_key, status, created_at, last_used_at, send_delay_seconds")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  if (!Array.isArray(data)) {
    throw new Error("Supabase returned an invalid API key list.");
  }

  return data;
}

export async function createUserApiKey(userId, options = {}, database = supabase) {
  const apiName = normalizeApiKeyName(options?.api_name);
  const sendDelaySeconds = normalizeSendDelay(
    options?.send_delay_value === undefined ? 0 : options.send_delay_value,
    options?.send_delay_unit === undefined ? "second" : options.send_delay_unit,
  );
  const publicKey = `tsk_pub_${randomBytes(12).toString("hex")}`;
  const secret = `tsk_secret_${randomBytes(32).toString("base64url")}`;
  const secretHash = createHash("sha256").update(secret).digest("hex");

  const { data: key, error: keyError } = await database
    .from("api_keys")
    .insert({
      user_id: userId,
      api_name: apiName,
      public_key: publicKey,
      send_delay_seconds: sendDelaySeconds,
    })
    .select("id, api_name, public_key, status, created_at, last_used_at, send_delay_seconds")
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
