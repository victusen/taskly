import { parseFragment } from "parse5";
import { ENV } from "../config/env.js";
import { generateEmailTemplateContent } from "../gemini.js";
import { cleanEmailHtml } from "./emailBodyCleaner.js";
import { inspectTemplateVariables } from "./sheetTemplate.js";

const MAX_DESCRIPTION_LENGTH = 5_000;
const MAX_SELECTED_ASSETS = 100;
const MAX_DATA_VARIABLES = 100;
const MAX_CURRENT_TEMPLATE_LENGTH = 100_000;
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
  const assetNames = value.selectedAssetNames ?? [];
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
    !Array.isArray(assetNames) ||
    (assetNames.length > 0 && assetNames.length !== assetPaths.length) ||
    assetNames.some((name) =>
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 255 ||
      /[\/\\\u0000-\u001f\u007f]/.test(name)
    ) ||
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
    selectedAssetNames: [...assetNames],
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

function validateGeneratedTemplateVariables(html, selectedVariables) {
  const allowed = new Set(selectedVariables);
  let found;
  try {
    found = new Set(inspectTemplateVariables(html));
  } catch {
    throw new EmailTemplateGenerationError(
      502,
      "EMAIL_TEMPLATE_VARIABLES_MISMATCH",
      "Use {{variable_name}} for selected spreadsheet values or {{{amount * 2}}} for safe arithmetic. JavaScript and other code are not supported.",
    );
  }

  const missing = selectedVariables.filter((name) => !found.has(name));
  const unexpected = [...found].filter((name) => !allowed.has(name));
  if (!missing.length && !unexpected.length) return;

  const details = [];
  if (missing.length) details.push(`missing ${missing.map((name) => `{{${name}}}`).join(", ")}`);
  if (unexpected.length) details.push(`unselected ${unexpected.map((name) => `{{${name}}}`).join(", ")}`);
  throw new EmailTemplateGenerationError(
    502,
    "EMAIL_TEMPLATE_VARIABLES_MISMATCH",
    `The generated template's spreadsheet variables do not match your selection (${details.join("; ")}). Generate again or correct the variables in the template.`,
  );
}

function getElementAttributeValues(html, tagName, attributeName) {
  const values = [];
  const visit = (node) => {
    if (node.tagName === tagName) {
      const attribute = node.attrs?.find((item) => item.name === attributeName);
      if (attribute) values.push(attribute.value);
    }
    for (const child of node.childNodes || []) visit(child);
    if (node.content) visit(node.content);
  };
  visit(parseFragment(html));
  return values;
}

function normalizeUrl(value) {
  try {
    return new URL(value).href;
  } catch {
    return value;
  }
}

function getAllowedUrls(description, currentTemplate) {
  const allowed = new Set();
  const addUrl = (value) => {
    allowed.add(value);
    allowed.add(normalizeUrl(value));
  };
  for (const match of description.matchAll(/https?:\/\/[^\s"'<>]+/gi)) {
    addUrl(match[0].replace(/[),.!?;:]+$/, ""));
  }
  for (const match of description.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)) {
    addUrl(`mailto:${match[0]}`);
  }
  for (const tag of ["a", "img"]) {
    const attribute = tag === "a" ? "href" : "src";
    for (const value of getElementAttributeValues(currentTemplate, tag, attribute)) {
      addUrl(value);
    }
  }
  return allowed;
}

function validateGeneratedTemplateImages(html, selectedAssetPaths, allowedUrls) {
  const sources = getElementAttributeValues(html, "img", "src");
  const invalidSources = sources.filter((source) => {
    if (selectedAssetPaths.includes(source)) return false;
    try {
      const url = new URL(source);
      return (
        (url.protocol !== "http:" && url.protocol !== "https:") ||
        (!allowedUrls.has(source) && !allowedUrls.has(url.href))
      );
    } catch {
      return true;
    }
  });
  const missingOrRepeated = selectedAssetPaths.filter(
    (path) => sources.filter((source) => source === path).length !== 1,
  );
  if (!invalidSources.length && !missingOrRepeated.length) return;

  const details = [];
  if (missingOrRepeated.length) {
    details.push(`selected images must each be used exactly once: ${missingOrRepeated.join(", ")}`);
  }
  if (invalidSources.length) details.push("an image source was not selected or provided");
  throw new EmailTemplateGenerationError(
    502,
    "EMAIL_TEMPLATE_IMAGES_MISMATCH",
    `The generated template's images do not match your selection (${details.join("; ")}). Generate again or correct the image sources in the template.`,
  );
}

function validateGeneratedTemplateLinks(html, allowedUrls) {
  const invalidLinks = getElementAttributeValues(html, "a", "href").filter((href) => {
    if (allowedUrls.has(href)) return false;
    try {
      return !allowedUrls.has(new URL(href).href);
    } catch {
      return true;
    }
  });
  if (!invalidLinks.length) return;
  throw new EmailTemplateGenerationError(
    502,
    "EMAIL_TEMPLATE_LINKS_MISMATCH",
    "The generated template contains a link that was not provided. Remove it or include the exact link in your description.",
  );
}

export async function generateEmailTemplate(
  description,
  templateContext = {},
  { generateContent = generateEmailTemplateContent, currentTemplate = "" } = {},
) {
  const prompt = validateEmailDescription(description);
  const selectedResources = validateTemplateContext(templateContext);
  if (
    typeof currentTemplate !== "string" ||
    currentTemplate.length > MAX_CURRENT_TEMPLATE_LENGTH
  ) {
    throw new EmailTemplateGenerationError(
      400,
      "EMAIL_CURRENT_TEMPLATE_INVALID",
      "The template being refined is too large. Shorten it and try again.",
    );
  }
  if (!ENV.GEMINI_API_KEY) {
    throw new EmailTemplateGenerationError(
      503,
      "AI_GENERATION_UNAVAILABLE",
      "AI email generation is not configured. You can still write your email manually.",
    );
  }

  let generatedText;
  try {
    generatedText = generateContent === generateEmailTemplateContent
      ? await generateContent(prompt, selectedResources, undefined, currentTemplate)
      : await generateContent(prompt, selectedResources, currentTemplate);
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

  const html = sanitizeGeneratedEmailHtml(generatedText);
  const allowedUrls = getAllowedUrls(prompt, currentTemplate);
  validateGeneratedTemplateVariables(html, selectedResources.dataVariables);
  validateGeneratedTemplateImages(html, selectedResources.selectedAssetPaths, allowedUrls);
  validateGeneratedTemplateLinks(html, allowedUrls);
  return { html };
}
