import assert from "node:assert/strict";
import { test } from "node:test";

import {
  generateEmailTemplate,
  sanitizeGeneratedEmailHtml,
  validateEmailDescription,
  validateTemplateContext,
} from "../services/emailTemplateGenerationService.js";
import { ENV } from "../config/env.js";
import {
  buildEmailTemplateContextCsv,
  generateEmailTemplateContent,
} from "../gemini.js";
import { cleanEmailHtml } from "../services/emailBodyCleaner.js";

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

test("sanitizing a complete email document preserves its doctype and html root", () => {
  const html = cleanEmailHtml(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body><p>Hello</p></body></html>',
  );

  assert.match(html, /^<!DOCTYPE html><html>/);
  assert.match(html, /<body><p>Hello<\/p><\/body><\/html>$/);
});

test("template context keeps only image paths and available data variables", () => {
  assert.deepEqual(validateTemplateContext({
    selectedAssetPaths: ["images/hero.png"],
    dataVariables: ["first_name"],
    selectedLinks: ["https://example.com/welcome"],
    scheduleSettings: { subject: "Welcome", recipientCount: 2 },
  }), {
    selectedAssetPaths: ["images/hero.png"],
    dataVariables: ["first_name"],
  });
});

test("missing template context is optional and empty context produces no CSV", () => {
  const emptyContext = {
    selectedAssetPaths: [],
    dataVariables: [],
  };
  assert.deepEqual(validateTemplateContext(null), emptyContext);
  assert.deepEqual(validateTemplateContext(undefined), emptyContext);
  assert.equal(buildEmailTemplateContextCsv(), "");
  assert.equal(buildEmailTemplateContextCsv(null), "");
  assert.equal(buildEmailTemplateContextCsv({
    dataVariables: [],
    selectedAssetPaths: [],
    scheduleSettings: { subject: "", scheduleName: null },
    selectedLinks: ["https://example.com"],
  }), "");
});

test("template context rejects unsafe paths, duplicate assets, and invalid data variables", () => {
  assert.throws(
    () => validateTemplateContext({ selectedAssetPaths: ["images/../secret.png"] }),
    { code: "EMAIL_TEMPLATE_CONTEXT_INVALID" },
  );
  assert.throws(
    () => validateTemplateContext({ selectedAssetPaths: ["images/a.png", "images/a.png"] }),
    { code: "EMAIL_TEMPLATE_CONTEXT_INVALID" },
  );
  assert.throws(
    () => validateTemplateContext({ dataVariables: ["first name"] }),
    { code: "EMAIL_TEMPLATE_CONTEXT_INVALID" },
  );
  assert.throws(
    () => validateTemplateContext({ dataVariables: ["first_name", "first_name"] }),
    { code: "EMAIL_TEMPLATE_CONTEXT_INVALID" },
  );
});

test("Gemini generateContent receives the client message, image paths, and data variables as CSV", async () => {
  const originalApiKey = ENV.GEMINI_API_KEY;
  let generationRequest;
  ENV.GEMINI_API_KEY = "test-gemini-api-key";
  const mockAi = {
    models: {
      generateContent: async (request) => {
        generationRequest = request;
        return { text: "<p>Hello</p>" };
      },
    },
  };

  try {
    await generateEmailTemplate("Write a welcome email.", {
      selectedAssetPaths: ["images/slot/hero.png"],
      dataVariables: ["first_name"],
      selectedLinks: ["https://example.com/welcome"],
      scheduleSettings: {
        subject: "Welcome",
        scheduleType: "once",
        recipientCount: 2,
      },
    }, {
      generateContent: (message, context) =>
        generateEmailTemplateContent(message, context, mockAi),
    });

    assert.equal(generationRequest.model, "gemini-3.8-flash");
    assert.match(
      generationRequest.contents,
      /"image_path","img_src","images\/slot\/hero\.png"/,
    );
    assert.match(generationRequest.contents, /"data_variable","token","\{first_name\}"/);
    assert.doesNotMatch(generationRequest.contents, /example\.com|scheduleType|recipientCount|schedule settings/);
    assert.match(generationRequest.contents, /"Write a welcome email\."/);
    assert.match(generationRequest.contents, /No em dashes in the text content/);
  } finally {
    ENV.GEMINI_API_KEY = originalApiKey;
  }
});

test("Gemini rejects a missing client message instead of using a fallback description", async () => {
  let requestSent = false;
  const mockAi = {
    models: {
      generateContent: async () => {
        requestSent = true;
        return { text: "<p>Hello</p>" };
      },
    },
  };

  await assert.rejects(
    generateEmailTemplateContent(undefined, {}, mockAi),
    /email description is required/i,
  );
  assert.equal(requestSent, false);
});

test("Gemini generates without adding a context section when editor context is empty", async () => {
  let generationRequest;
  const mockAi = {
    models: {
      generateContent: async (request) => {
        generationRequest = request;
        return { text: "<p>Hello</p>" };
      },
    },
  };

  await generateEmailTemplateContent("Write a welcome email.", {
    selectedAssetPaths: [],
    dataVariables: [],
    selectedLinks: ["https://example.com/ignored"],
    scheduleSettings: { subject: "Ignored" },
  }, mockAi);
  assert.doesNotMatch(generationRequest.contents, /selected schedule settings and editor resources/);
  assert.doesNotMatch(generationRequest.contents, /category","name","value/);
});

test("Gemini credential and quota failures explain how to resolve the issue", async () => {
  const originalApiKey = ENV.GEMINI_API_KEY;
  ENV.GEMINI_API_KEY = "test-gemini-api-key";

  try {
    for (const [status, messagePattern] of [
      [403, /GEMINI_API_KEY.*Gemini API access/i],
      [429, /quota or rate limit/i],
      [404, /model is unavailable/i],
      [503, /experiencing high demand/i],
    ]) {
      const generateContent = async () => {
        throw Object.assign(new Error("Gemini API error"), { status });
      };

      await assert.rejects(
        generateEmailTemplate("Write a welcome email.", {}, { generateContent }),
        (error) => {
          assert.equal(error.code, "EMAIL_GENERATION_FAILED");
          assert.match(error.message, messagePattern);
          return true;
        },
      );
    }
  } finally {
    ENV.GEMINI_API_KEY = originalApiKey;
  }
});
