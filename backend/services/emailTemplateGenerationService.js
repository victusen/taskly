import { ENV } from "../config/env.js";
import { cleanEmailHtml } from "./emailBodyCleaner.js";

const GEMINI_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent";
const MAX_DESCRIPTION_LENGTH = 5_000;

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

export async function generateEmailTemplate(description) {
  const prompt = validateEmailDescription(description);
  if (!ENV.GEMINI_API_KEY) {
    throw new EmailTemplateGenerationError(
      503,
      "AI_GENERATION_UNAVAILABLE",
      "AI email generation is not configured. You can still write your email manually.",
    );
  }

  let response;
  try {
    response = await fetch(GEMINI_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": ENV.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{
            text: [
              "Create polished, responsive email-body HTML from the user's description.",
              "Return only an HTML fragment: no Markdown fences, explanations, scripts, style tags, forms, or full document wrapper.",
              "Use email-safe tables and inline styles only. Keep the content clear, readable, and suitable for mobile.",
              "Do not invent factual claims, links, offers, or details absent from the description. Use obvious editable placeholders only when necessary.",
            ].join(" "),
          }],
        },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.6,
          maxOutputTokens: 8192,
        },
      }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    console.error("[AI EMAIL TEMPLATE] Gemini request failed:", error?.name || "network error");
    throw new EmailTemplateGenerationError(
      502,
      "EMAIL_GENERATION_FAILED",
      "Could not generate the email template right now. Try again or continue editing manually.",
    );
  }

  if (!response.ok) {
    console.error(`[AI EMAIL TEMPLATE] Gemini returned HTTP ${response.status}.`);
    const messages = {
      400: "Gemini rejected the request. Check that the backend GEMINI_API_KEY is valid and Gemini API access is enabled.",
      403: "Gemini rejected the request. Check that the backend GEMINI_API_KEY is valid and Gemini API access is enabled.",
      404: "The configured Gemini model is unavailable to this API key. Check the backend model configuration.",
      429: "Gemini's quota or rate limit was reached. Check the Google AI project's quota.",
      503: "Gemini is experiencing high demand. Try again shortly.",
    };
    const message = messages[response.status] ||
      "Could not generate the email template right now. Try again or continue editing manually.";
    throw new EmailTemplateGenerationError(
      502,
      "EMAIL_GENERATION_FAILED",
      message,
    );
  }

  let result;
  try {
    result = await response.json();
  } catch (error) {
    console.error("[AI EMAIL TEMPLATE] Gemini returned invalid JSON:", error?.message || error);
    throw new EmailTemplateGenerationError(
      502,
      "EMAIL_GENERATION_FAILED",
      "Could not generate the email template right now. Try again or continue editing manually.",
    );
  }

  const generatedText = result.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || "")
    .join("")
    .trim();
  return { html: sanitizeGeneratedEmailHtml(generatedText) };
}
