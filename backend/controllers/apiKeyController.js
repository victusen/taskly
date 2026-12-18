import {
  ApiKeyServiceError,
  createUserApiKey,
  listUserApiKeys,
} from "../services/apiKeyService.js";

function sendApiKeyError(res, error, action) {
  if (error instanceof ApiKeyServiceError) {
    return res.status(error.status).json({
      success: false,
      code: error.code,
      message: error.message,
    });
  }

  console.error(`[API KEY ${action}]`, error);
  return res.status(500).json({
    success: false,
    code: action === "LIST" ? "API_KEYS_UNAVAILABLE" : "API_KEY_CREATE_FAILED",
    message: action === "LIST"
      ? "Could not load your API keys."
      : "Could not create your API key. Please try again.",
  });
}

export const apiKeyController = {
  async list(req, res) {
    try {
      const apiKeys = await listUserApiKeys(req.user.id);
      return res.status(200).json({ success: true, data: { api_keys: apiKeys } });
    } catch (error) {
      return sendApiKeyError(res, error, "LIST");
    }
  },

  async create(req, res) {
    try {
      const apiKey = await createUserApiKey(req.user.id, req.body?.api_name);
      return res.status(201).json({ success: true, data: { api_key: apiKey } });
    } catch (error) {
      return sendApiKeyError(res, error, "CREATE");
    }
  },
};
