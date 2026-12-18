import { createHash, randomBytes } from "node:crypto";
import { supabase } from "../config/supabase.js";

const API_KEY_NAME_MAX_LENGTH = 100;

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

export async function listUserApiKeys(userId, database = supabase) {
  const { data, error } = await database
    .from("api_keys")
    .select("id, api_name, public_key, status, created_at, last_used_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  if (!Array.isArray(data)) {
    throw new Error("Supabase returned an invalid API key list.");
  }

  return data;
}

export async function createUserApiKey(userId, value, database = supabase) {
  const apiName = normalizeApiKeyName(value);
  const publicKey = `tsk_pub_${randomBytes(12).toString("hex")}`;
  const secret = `tsk_secret_${randomBytes(32).toString("base64url")}`;
  const secretHash = createHash("sha256").update(secret).digest("hex");

  const { data: key, error: keyError } = await database
    .from("api_keys")
    .insert({
      user_id: userId,
      api_name: apiName,
      public_key: publicKey,
    })
    .select("id, api_name, public_key, status, created_at, last_used_at")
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
