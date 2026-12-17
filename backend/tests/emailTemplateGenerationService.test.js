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

test("email cleaning preserves safe responsive CSS and removes unsafe CSS", () => {
  const html = cleanEmailHtml(`
    <style>
      @import url("https://example.com/unsafe.css");
      .mobile-stack { display: block; width: 100%; background-image: url("https://example.com/image.png"); }
      @media screen and (max-width: 600px) {
        .mobile-stack { padding: 12px; }
      }
      @media (max-width: 600px) {
        .unsafe { behavior: url("bad"); }
      }
    </style>
    <table class="mobile-stack"><tr><td>Hello</td></tr></table>
  `);

  assert.match(html, /<style>/);
  assert.match(html, /@media screen and \(max-width: 600px\)/);
  assert.match(html, /\.mobile-stack\s*\{\s*display:\s*block;\s*width:\s*100%;/);
  assert.match(html, /padding:\s*12px/);
  assert.match(html, /class="mobile-stack"/);
  assert.doesNotMatch(html, /@import|url\(|background-image|behavior/i);
  assert.match(cleanEmailHtml(html), /@media screen and \(max-width: 600px\)/);
});

test("email cleaning preserves simple inline SVG icons and removes unsafe SVG content", () => {
  const html = cleanEmailHtml(
    '<p>Welcome <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 2 3 21h18Z" fill="none" stroke="currentColor" stroke-width="2" onclick="alert(1)"/><script>alert(1)</script><foreignObject><p>unsafe</p></foreignObject></svg></p>',
  );

  assert.match(html, /<svg[^>]*viewbox="0 0 24 24"/);
  assert.match(html, /<path[^>]*d="M12 2 3 21h18Z"/);
  assert.match(html, /stroke-width="2"/);
  assert.doesNotMatch(html, /onclick|script|foreignObject|unsafe/i);
});

test("template context keeps only image paths and available data variables", () => {
  assert.deepEqual(validateTemplateContext({
    selectedAssetPaths: ["images/hero.png"],
    selectedAssetNames: ["hero.png"],
    dataVariables: ["first_name"],
    selectedLinks: ["https://example.com/welcome"],
    scheduleSettings: { subject: "Welcome", recipientCount: 2 },
  }), {
    selectedAssetPaths: ["images/hero.png"],
    selectedAssetNames: ["hero.png"],
    dataVariables: ["first_name"],
  });
});

test("missing template context is optional and empty context produces no CSV", () => {
  const emptyContext = {
    selectedAssetPaths: [],
    selectedAssetNames: [],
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

test("Gemini receives the brief and selected resources in its generation request", async () => {
  const originalApiKey = ENV.GEMINI_API_KEY;
  let generationRequest;
  ENV.GEMINI_API_KEY = "test-gemini-api-key";
  const mockAi = {
    models: {
      generateContent: async (request) => {
        generationRequest = request;
        return { text: '<p>Hello {{first_name}}</p><img src="images/slot/hero.png" alt="hero">' };
      },
    },
  };

  try {
    await generateEmailTemplate("Write a welcome email.", {
      selectedAssetPaths: ["images/slot/hero.png"],
      selectedAssetNames: ["hero.png"],
      dataVariables: ["first_name"],
      selectedLinks: ["https://example.com/welcome"],
      scheduleSettings: {
        subject: "Welcome",
        scheduleType: "once",
        recipientCount: 2,
      },
    }, {
      currentTemplate: "<html><body><p>Old template</p></body></html>",
      generateContent: (message, context, currentTemplate) =>
        generateEmailTemplateContent(message, context, mockAi, currentTemplate),
    });

    assert.equal(generationRequest.model, "gemini-3.5-flash-lite");
    const promptData = JSON.parse(generationRequest.contents);
    assert.match(promptData.selectedResourcesCsv, /"image_path","img_src","images\/slot\/hero\.png"/);
    assert.match(promptData.selectedResourcesCsv, /"image_name","file_name","hero\.png"/);
    assert.match(promptData.selectedResourcesCsv, /"data_variable","token","{{first_name}}"/);
    assert.equal(promptData.clientBrief, "Write a welcome email.");
    assert.equal(promptData.existingTemplate, "<html><body><p>Old template</p></body></html>");
    assert.doesNotMatch(generationRequest.contents, /example\.com|scheduleType|recipientCount|schedule settings/);
    assert.match(generationRequest.config.systemInstruction, /use every selected name at least once/i);
    assert.match(generationRequest.config.systemInstruction, /Use \{\{first_name\}\} for a direct value/);
    assert.match(generationRequest.config.systemInstruction, /restricted arithmetic grammar only/);
    assert.match(generationRequest.config.systemInstruction, /Do not mention the editor or hosting platform/i);
    assert.match(generationRequest.config.systemInstruction, /Return only a clean HTML fragment/i);
    assert.match(generationRequest.config.systemInstruction, /REFERENCE-INFORMED VISUAL PRINCIPLES/i);
    assert.match(generationRequest.config.systemInstruction, /Do not default to a narrow white card/i);
    assert.match(generationRequest.config.systemInstruction, /Give important phrases, names, dates, benefits, and action labels selective font weight/i);
    assert.match(generationRequest.config.systemInstruction, /clearly distinguishable color with adequate contrast and an underline/i);
    assert.match(generationRequest.config.systemInstruction, /On desktop, provide balanced outer and inner padding; on mobile, reduce horizontal padding/i);
    assert.match(generationRequest.config.systemInstruction, /Never copy a reference email's wording, distinctive composition, brand identity/i);
    assert.match(generationRequest.config.systemInstruction, /A style block is allowed only for responsive progressive enhancement/i);
    assert.match(generationRequest.config.systemInstruction, /Do not use em dashes in recipient-facing copy/i);
    assert.match(generationRequest.config.systemInstruction, /svg, g, path, circle, rect, line, polyline, polygon/);
    assert.match(generationRequest.config.systemInstruction, /Inline SVG icons are allowed/i);
    assert.doesNotMatch(generationRequest.config.systemInstruction, /Bzade|Boundless/i);
  } finally {
    ENV.GEMINI_API_KEY = originalApiKey;
  }
});

test("generated templates must use only the selected spreadsheet tokens", async () => {
  const originalApiKey = ENV.GEMINI_API_KEY;
  ENV.GEMINI_API_KEY = "test-gemini-api-key";
  try {
    const result = await generateEmailTemplate("Write a welcome email.", {
      dataVariables: ["first_name"],
    }, { generateContent: async () => "<p>Hello {{first_name}}</p>" });
    assert.equal(result.html, "<p>Hello {{first_name}}</p>");

    await assert.rejects(
      generateEmailTemplate("Write a welcome email.", {
        dataVariables: ["first_name"],
      }, { generateContent: async () => "<p>Hello</p>" }),
      {
        code: "EMAIL_TEMPLATE_VARIABLES_MISMATCH",
        message: /missing \{\{first_name\}\}/,
      },
    );
    await assert.rejects(
      generateEmailTemplate("Write a welcome email.", {
        dataVariables: ["first_name"],
      }, { generateContent: async () => "<p>Hello {{{amount + fetch(1)}}}</p>" }),
      {
        code: "EMAIL_TEMPLATE_VARIABLES_MISMATCH",
        message: /safe arithmetic/,
      },
    );
    await assert.rejects(
      generateEmailTemplate("Write a welcome email.", {
        dataVariables: ["first_name"],
      }, { generateContent: async () => "<p>Hello {{last_name}}</p>" }),
      {
        code: "EMAIL_TEMPLATE_VARIABLES_MISMATCH",
        message: /unselected \{\{last_name\}\}/,
      },
    );
  } finally {
    ENV.GEMINI_API_KEY = originalApiKey;
  }
});

test("generated templates must use selected image paths and cannot invent relative image sources", async () => {
  const originalApiKey = ENV.GEMINI_API_KEY;
  ENV.GEMINI_API_KEY = "test-gemini-api-key";
  const context = {
    selectedAssetPaths: ["images/slot/hero.png"],
    selectedAssetNames: ["hero.png"],
  };
  try {
    const result = await generateEmailTemplate("Write a welcome email.", context, {
      generateContent: async () => '<img src="images/slot/hero.png" alt="Hero">',
    });
    assert.match(result.html, /src="images\/slot\/hero\.png"/);

    await assert.rejects(
      generateEmailTemplate("Write a welcome email.", context, {
        generateContent: async () => '<img src="images/other.png" alt="Hero">',
      }),
      {
        code: "EMAIL_TEMPLATE_IMAGES_MISMATCH",
        message: /selected images must each be used exactly once/,
      },
    );
    await assert.rejects(
      generateEmailTemplate("Write a welcome email.", {}, {
        generateContent: async () => '<img src="images/not-selected.png" alt="Hero">',
      }),
      {
        code: "EMAIL_TEMPLATE_IMAGES_MISMATCH",
        message: /image source was not selected/,
      },
    );
  } finally {
    ENV.GEMINI_API_KEY = originalApiKey;
  }
});

test("generated templates may use only links from the brief or existing template", async () => {
  const originalApiKey = ENV.GEMINI_API_KEY;
  ENV.GEMINI_API_KEY = "test-gemini-api-key";
  try {
    const result = await generateEmailTemplate(
      "Invite readers to visit https://example.com/welcome.",
      {},
      { generateContent: async () => '<a href="https://example.com/welcome">Read more</a>' },
    );
    assert.match(result.html, /href="https:\/\/example\.com\/welcome"/);

    await assert.rejects(
      generateEmailTemplate("Write a welcome email.", {}, {
        generateContent: async () => '<a href="https://example.com">Read more</a>',
      }),
      {
        code: "EMAIL_TEMPLATE_LINKS_MISMATCH",
        message: /link that was not provided/,
      },
    );
  } finally {
    ENV.GEMINI_API_KEY = originalApiKey;
  }
});

test("template refinement must stay within the supported payload size", async () => {
  await assert.rejects(
    generateEmailTemplate("Make it more concise.", {}, {
      currentTemplate: "x".repeat(100_001),
      generateContent: async () => "<p>Updated</p>",
    }),
    { code: "EMAIL_CURRENT_TEMPLATE_INVALID" },
  );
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
