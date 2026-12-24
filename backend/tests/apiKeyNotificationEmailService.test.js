import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildApiKeyCreatedEmail,
  sendApiKeyCreatedEmail,
} from "../services/apiKeyNotificationEmailService.js";

test("builds the API-key notice with clear owner-delivery and account-connection behavior", () => {
  const email = buildApiKeyCreatedEmail({
    apiName: '<Production "mailer">',
    userName: "Ada",
  });

  assert.equal(email.subject, "[Bzade] API key successfully created. Connect a mailing account");
  assert.match(email.text, /to` value in the API request is ignored for delivery/);
  assert.match(email.text, /recipient address in `to` on your behalf/);
  assert.match(email.text, /connect Gmail or your custom email inbox/);
  assert.match(email.html, /&lt;Production &quot;mailer&quot;&gt;/);
});

test("sends the API-key notice with Bzade Team as the visible sender", async () => {
  let sendOptions;
  await sendApiKeyCreatedEmail({
    recipient: "owner@example.com",
    apiName: "Production mailer",
    userName: "Ada",
  }, {
    sendEmail: async (options) => {
      sendOptions = options;
    },
  });

  assert.equal(sendOptions.recipient, "owner@example.com");
  assert.equal(sendOptions.fromName, "Bzade Team");
  assert.equal(sendOptions.bodyType, "html");
  assert.equal(sendOptions.subject, "[Bzade] API key successfully created. Connect a mailing account");
});
