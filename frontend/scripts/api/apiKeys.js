import { authenticatedFetch } from "../auth/api.js";

export async function listApiKeys() {
  const response = await authenticatedFetch("/api/api-keys");
  if (!Array.isArray(response.data?.api_keys)) {
    throw new Error("The API returned an invalid API key list.");
  }
  return response.data.api_keys;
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
