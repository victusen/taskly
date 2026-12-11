import assert from "node:assert/strict";
import { test } from "node:test";

import { buildRawMessage, createRecipientMessages } from "../services/sendService.js";
import { buildVerificationCodeMessage } from "../services/verificationCodeEmailService.js";

test("manual schedule recipients become individual messages with repeated copy recipients", () => {
  const messages = createRecipientMessages({
    recipients: ["ada@example.com", "grace@example.com"],
    cc: ["team@example.com"],
    bcc: ["archive@example.com"],
    subject: "Hello",
    body: "Welcome",
    body_type: "text",
  });

  assert.deepEqual(messages.map((message) => message.recipients), [
    ["ada@example.com"],
    ["grace@example.com"],
  ]);
  assert.deepEqual(messages[0].cc, ["team@example.com"]);
  assert.deepEqual(messages[1].bcc, ["archive@example.com"]);
});

test("Gmail raw messages contain From and To plus only populated Cc and Bcc headers", () => {
  const raw = buildRawMessage({
    from: "sender@example.com",
    recipients: ["customer@example.com"],
    cc: ["team@example.com"],
    subject: "Hello",
    body: "Welcome",
    bodyType: "text",
  });
  const message = Buffer.from(raw, "base64url").toString("utf8");

  assert.match(message, /^From: sender@example\.com\r\n/m);
  assert.match(message, /^To: customer@example\.com\r\n/m);
  assert.match(message, /^Cc: team@example\.com\r\n/m);
  assert.doesNotMatch(message, /^Bcc:/m);

  const withBcc = buildRawMessage({
    from: "sender@example.com",
    recipients: ["customer@example.com"],
    bcc: ["archive@example.com"],
    subject: "Hello",
    body: "Welcome",
    bodyType: "text",
  });
  assert.match(Buffer.from(withBcc, "base64url").toString("utf8"), /^Bcc: archive@example\.com\r\n/m);
});

test("Gmail raw messages support HTML notification bodies", () => {
  const raw = buildRawMessage({
    from: "sender@example.com",
    recipients: ["owner@example.com"],
    subject: "New project",
    body: "<h1>A project was created</h1>",
    bodyType: "html",
  });
  const message = Buffer.from(raw, "base64url").toString("utf8");

  assert.match(message, /^Content-Type: text\/html; charset=UTF-8\r\n/m);
  assert.match(message, /<h1>A project was created<\/h1>$/);
});

test("mailbox verification messages identify Bzade and include the one-time code", () => {
  const raw = buildVerificationCodeMessage({
    emailAddress: "hello@example.com",
    userName: "Ada Lovelace",
    code: "123456",
  });
  const message = Buffer.from(raw, "base64url").toString("utf8");

  assert.match(message, /^From: "no-reply" <usenvictor599@gmail\.com>\r\n/m);
  assert.match(message, /^To: hello@example\.com\r\n/m);
  assert.match(message, /^Reply-To: Victor@bzade\.app\r\n/m);
  assert.match(message, /^Subject: \[Bzade\] Confirm Your Custom Email Domain\r\n/m);
  assert.match(message, /Verification code:\r?\n\r?\n123456/);
  assert.doesNotMatch(message, /password may be compromised|unrecognized device/i);
});
