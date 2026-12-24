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

test("mailbox verification messages put the code first and keep only the essential copy", () => {
  const raw = buildVerificationCodeMessage({
    emailAddress: "hello@example.com",
    code: "123456",
  });
  const message = Buffer.from(raw, "base64url").toString("utf8");

  assert.match(message, /^From: "no-reply" <usenvictor599@gmail\.com>\r\n/m);
  assert.match(message, /^To: hello@example\.com\r\n/m);
  assert.match(message, /^Reply-To: Victor@bzade\.app\r\n/m);
  assert.match(message, /^Subject: \[Bzade\] Your Custom Email Verification Code\r\n/m);
  assert.match(message, /^Content-Type: multipart\/alternative; boundary="bzade-[a-f0-9]+"\r\n/m);
  assert.match(message, /Content-Type: text\/plain; charset=UTF-8/);
  assert.match(message, /Content-Type: text\/html; charset=UTF-8/);
  assert.match(message, /\r\n\r\n123456\r?\n\r?\nis your verification code for connecting your mailbox to Bzade\./);
  assert.match(message, /font-size: 32px; font-weight: 700; letter-spacing: 4px/);
  assert.match(message, /<strong><code>123456<\/code><\/strong>/);
  assert.match(message, /If you did not request this code, you can ignore this email\./);
  assert.match(message, /Thanks for using Bzade\./);
  assert.doesNotMatch(message, /Hello|You requested to connect|The Bzade Team/);
  assert.doesNotMatch(message, /password may be compromised|unrecognized device/i);
});

test("mailbox verification HTML escapes the displayed code", () => {
  const raw = buildVerificationCodeMessage({
    emailAddress: "hello@example.com",
    code: "<123>",
  });
  const message = Buffer.from(raw, "base64url").toString("utf8");

  assert.match(message, /<code>&lt;123&gt;<\/code>/);
});
