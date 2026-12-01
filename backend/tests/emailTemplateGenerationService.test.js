import assert from "node:assert/strict";
import { test } from "node:test";

import {
  generateEmailTemplate,
  sanitizeGeneratedEmailHtml,
  validateEmailDescription,
} from "../services/emailTemplateGenerationService.js";
import { ENV } from "../config/env.js";

test("email generation requires a non-empty, bounded description", () => {
  assert.equal(validateEmailDescription("  Welcome new clients  "), "Welcome new clients");
  assert.throws(() => validateEmailDescription(" "), { code: "EMAIL_DESCRIPTION_REQUIRED" });
  assert.throws(
    () => validateEmailDescription("x".repeat(5_001)),
    { code: "EMAIL_DESCRIPTION_TOO_LONG" },
  );
});

test("generated email HTML is sanitized before it reaches the editor", () => {
  const html = sanitizeGeneratedEmailHtml(
    '<table style="width:100%" onclick="run()"><tr><td><script>alert(1)</script><a href="javascript:run()">Welcome</a></td></tr></table>',
  );

  assert.match(html, /<table/);
  assert.match(html, /Welcome/);
  assert.doesNotMatch(html, /<script|onclick|javascript:/i);
});

test("Gemini credential and quota failures explain how to resolve the issue", async () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = ENV.GEMINI_API_KEY;
  ENV.GEMINI_API_KEY = "test-gemini-api-key";

  try {
    for (const [status, messagePattern] of [
      [403, /GEMINI_API_KEY.*Gemini API access/i],
      [429, /quota or rate limit/i],
      [404, /model is unavailable/i],
      [503, /experiencing high demand/i],
    ]) {
      globalThis.fetch = async (_url, options) => {
        assert.equal(options.headers["x-goog-api-key"], "test-gemini-api-key");
        return { ok: false, status };
      };

      await assert.rejects(
        generateEmailTemplate("Write a welcome email."),
        (error) => {
          assert.equal(error.code, "EMAIL_GENERATION_FAILED");
          assert.match(error.message, messagePattern);
          return true;
        },
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
    ENV.GEMINI_API_KEY = originalApiKey;
  }
});
