import assert from "node:assert/strict";
import { test } from "node:test";

import {
  sanitizeGeneratedEmailHtml,
  validateEmailDescription,
} from "../services/emailTemplateGenerationService.js";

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
