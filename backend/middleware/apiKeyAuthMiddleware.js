import { authenticateApiKey } from "../services/apiKeyService.js";

export async function apiKeyAuthMiddleware(req, res, next) {
  const authorization = req.headers.authorization;
  const match = typeof authorization === "string"
    ? authorization.match(/^Bearer\s+(\S+)$/i)
    : null;
  if (!match) {
    return res.status(401).json({
      success: false,
      code: "API_KEY_UNAUTHORIZED",
      message: "Provide a valid API key using the Bearer authorization scheme.",
    });
  }

  try {
    const apiKey = await authenticateApiKey(match[1]);
    if (!apiKey) {
      return res.status(401).json({
        success: false,
        code: "API_KEY_UNAUTHORIZED",
        message: "The API key is invalid or revoked.",
      });
    }
    req.apiKey = apiKey;
    return next();
  } catch (error) {
    console.error("[API EMAIL AUTH]", error);
    return res.status(503).json({
      success: false,
      code: "API_KEY_AUTH_UNAVAILABLE",
      message: "API key authentication is temporarily unavailable.",
    });
  }
}
