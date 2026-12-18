import { authenticatedFetch } from "../auth/api.js";

export async function listApiKeys() {
  const response = await authenticatedFetch("/api/api-keys");
  if (!Array.isArray(response.data?.api_keys)) {
    throw new Error("The API returned an invalid API key list.");
  }
  return response.data.api_keys;
}

export async function listApiKeyEmailConnections() {
  const response = await authenticatedFetch("/api/api-keys/email-connections");
  if (!Array.isArray(response.data?.connections) || !Array.isArray(response.data?.projects)) {
    throw new Error("The API returned an invalid mail account list.");
  }
  return response.data;
}

export async function setApiKeyEmailConnection(apiKeyId, emailConnectionId) {
  const response = await authenticatedFetch(
    `/api/api-keys/${encodeURIComponent(apiKeyId)}/email-connection`,
    {
      method: "PATCH",
      body: JSON.stringify({ email_connection_id: emailConnectionId }),
    },
  );
  if (!response.data?.api_key) {
    throw new Error("The API did not confirm the sender connection.");
  }
  return response.data.api_key;
}

export async function createApiKey(apiName, { sendDelayValue = 0, sendDelayUnit = "second" } = {}) {
  const response = await authenticatedFetch("/api/api-keys", {
    method: "POST",
    body: JSON.stringify({
      api_name: apiName,
      send_delay_value: sendDelayValue,
      send_delay_unit: sendDelayUnit,
    }),
  });
  if (!response.data?.api_key?.secret) {
    throw new Error("The API did not return the new API key secret.");
  }
  return response.data.api_key;
}
