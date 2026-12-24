import {
  ApiKeyServiceError,
  createUserApiKey,
  listUserApiKeyEmailConnections,
  listUserApiKeys,
  setUserApiKeyEmailConnection,
} from "../services/apiKeyService.js";
import { sendApiKeyCreatedEmail } from "../services/apiKeyNotificationEmailService.js";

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
    code: action === "LIST" || action === "CONNECTIONS"
      ? action === "LIST" ? "API_KEYS_UNAVAILABLE" : "API_KEY_CONNECTIONS_UNAVAILABLE"
      : action === "UPDATE"
        ? "API_KEY_UPDATE_FAILED"
        : "API_KEY_CREATE_FAILED",
    message: action === "LIST" || action === "CONNECTIONS"
      ? action === "LIST" ? "Could not load your API keys." : "Could not load your mail accounts."
      : action === "UPDATE"
        ? "Could not update your API key."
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

  async listEmailConnections(req, res) {
    try {
      const emailConnections = await listUserApiKeyEmailConnections(req.user.id);
      return res.status(200).json({ success: true, data: emailConnections });
    } catch (error) {
      return sendApiKeyError(res, error, "CONNECTIONS");
    }
  },

  async create(req, res) {
    try {
      const apiKey = await createUserApiKey(req.user.id, req.body);
      console.info(`[API_KEY_CREATED] ${JSON.stringify({
        timestamp: new Date().toISOString(),
        user_id: req.user.id,
        user_email: req.user.email || null,
        api_key_id: apiKey.id,
        api_name: apiKey.api_name,
      })}`);

      if (typeof req.user.email === "string" && req.user.email.trim()) {
        const metadata = req.user.user_metadata || {};
        const userName = metadata.full_name || metadata.name ||
          [metadata.first_name, metadata.last_name].filter(Boolean).join(" ") || "there";
        try {
          await sendApiKeyCreatedEmail({
            recipient: req.user.email,
            apiName: apiKey.api_name,
            userName,
          });
        } catch (error) {
          console.error("[API KEY CREATED EMAIL] Could not notify account:", {
            userId: req.user.id,
            apiKeyId: apiKey.id,
            error: error?.message || error,
          });
        }
      } else {
        console.error("[API KEY CREATED EMAIL] Account email is unavailable:", {
          userId: req.user.id,
          apiKeyId: apiKey.id,
        });
      }
      return res.status(201).json({ success: true, data: { api_key: apiKey } });
    } catch (error) {
      return sendApiKeyError(res, error, "CREATE");
    }
  },

  async setEmailConnection(req, res) {
    try {
      if (typeof req.body?.email_connection_id !== "string" &&
          req.body?.email_connection_id !== null) {
        return res.status(400).json({
          success: false,
          code: "INVALID_EMAIL_CONNECTION",
          message: "Choose a mail account or select no account.",
        });
      }
      const apiKey = await setUserApiKeyEmailConnection(
        req.user.id,
        req.params.id,
        req.body.email_connection_id,
      );
      return res.status(200).json({ success: true, data: { api_key: apiKey } });
    } catch (error) {
      return sendApiKeyError(res, error, "UPDATE");
    }
  },
};
