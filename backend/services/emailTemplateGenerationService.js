import { ENV } from "../config/env.js";
import { generateEmailTemplateContent } from "../gemini.js";
import { cleanEmailHtml } from "./emailBodyCleaner.js";

const MAX_DESCRIPTION_LENGTH = 5_000;
const MAX_SELECTED_ASSETS = 100;
const MAX_DATA_VARIABLES = 100;
const RELATIVE_IMAGE_PATH = /^images\/[A-Za-z0-9._/-]+$/;
const DATA_VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

export class EmailTemplateGenerationError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "EmailTemplateGenerationError";
    this.status = status;
    this.code = code;
  }
}

export function validateEmailDescription(description) {
  if (typeof description !== "string" || !description.trim()) {
    throw new EmailTemplateGenerationError(
      400,
      "EMAIL_DESCRIPTION_REQUIRED",
      "Describe the email you want to send before generating a template.",
    );
  }
  if (description.trim().length > MAX_DESCRIPTION_LENGTH) {
    throw new EmailTemplateGenerationError(
      400,
      "EMAIL_DESCRIPTION_TOO_LONG",
      `Keep the email description under ${MAX_DESCRIPTION_LENGTH.toLocaleString()} characters.`,
    );
  }
  return description.trim();
}

export function validateTemplateContext(value = {}) {
  if (value == null) value = {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new EmailTemplateGenerationError(
      400,
      "EMAIL_TEMPLATE_CONTEXT_INVALID",
      "The selected email template resources are invalid. Refresh the editor and try again.",
    );
  }

  const assetPaths = value.selectedAssetPaths ?? [];
  const dataVariables = value.dataVariables ?? [];
  if (
    !Array.isArray(assetPaths) ||
    assetPaths.length > MAX_SELECTED_ASSETS ||
    assetPaths.some((path) =>
      typeof path !== "string" ||
      path.length > 512 ||
      !RELATIVE_IMAGE_PATH.test(path) ||
      path.split("/").some((segment) => !segment || segment === "." || segment === "..")
    )
  ) {
    throw new EmailTemplateGenerationError(
      400,
      "EMAIL_TEMPLATE_CONTEXT_INVALID",
      "The selected image paths are invalid. Re-select the images and try again.",
    );
  }
  if (
    new Set(assetPaths).size !== assetPaths.length ||
    !Array.isArray(dataVariables) ||
    dataVariables.length > MAX_DATA_VARIABLES ||
    dataVariables.some((name) =>
      typeof name !== "string" || !DATA_VARIABLE_NAME.test(name)
    ) ||
    new Set(dataVariables).size !== dataVariables.length
  ) {
    throw new EmailTemplateGenerationError(
      400,
      "EMAIL_TEMPLATE_CONTEXT_INVALID",
      "The selected email template resources are invalid. Refresh the editor and try again.",
    );
  }

  return {
    selectedAssetPaths: [...assetPaths],
    dataVariables: [...dataVariables],
  };
}

export function sanitizeGeneratedEmailHtml(value) {
  const source = String(value || "")
    .trim()
    .replace(/^```(?:html)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const html = cleanEmailHtml(source);
  if (!html || !/<[a-z][\s\S]*>/i.test(html)) {
    throw new EmailTemplateGenerationError(
      502,
      "EMAIL_TEMPLATE_INVALID",
      "The AI did not return a usable email template. Try describing the email another way.",
    );
  }
  return html;
}

export async function generateEmailTemplate(
  description,
  templateContext = {},
  { generateContent = generateEmailTemplateContent } = {},
) {
  const prompt = validateEmailDescription(description);
  const selectedResources = validateTemplateContext(templateContext);
  if (!ENV.GEMINI_API_KEY) {
    throw new EmailTemplateGenerationError(
      503,
      "AI_GENERATION_UNAVAILABLE",
      "AI email generation is not configured. You can still write your email manually.",
    );
  }

  let generatedText;
  try {
    generatedText = await generateContent(prompt, selectedResources);
  } catch (error) {
    const status = Number(error?.status || error?.statusCode);
    console.error(`[AI EMAIL TEMPLATE] Gemini request failed${status ? ` with HTTP ${status}` : ""}.`);
    const messages = {
      400: "Gemini rejected the request. Check that the backend GEMINI_API_KEY is valid and Gemini API access is enabled.",
      403: "Gemini rejected the request. Check that the backend GEMINI_API_KEY is valid and Gemini API access is enabled.",
      404: "The configured Gemini model is unavailable to this API key. Check the backend model configuration.",
      429: "Gemini's quota or rate limit was reached. Check the Google AI project's quota.",
      503: "Gemini is experiencing high demand. Try again shortly.",
    };
    throw new EmailTemplateGenerationError(
      502,
      "EMAIL_GENERATION_FAILED",
      messages[status] || "Could not generate the email template right now. Try again or continue editing manually.",
    );
  }

  return { html: sanitizeGeneratedEmailHtml(generatedText) };
}
