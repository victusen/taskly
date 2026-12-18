import assert from "node:assert/strict";
import { test } from "node:test";

import {
  normalizeApiEmailPayload,
  queueApiEmail,
} from "../services/apiEmailService.js";

test("connected mail accounts require a subject and valid payload recipients", () => {
  const result = normalizeApiEmailPayload({
    to: [" first@example.com ", "second@example.com"],
    subject: "Welcome",
    html: "<h1>Hello</h1><script>alert(1)</script>",
    metadata: { campaign: "welcome" },
  }, true);

  assert.deepEqual(result.payload.to, ["first@example.com", "second@example.com"]);
  assert.equal(result.requestedRecipientCount, 2);
  assert.match(result.payload.html, /<h1>Hello<\/h1>/);
  assert.doesNotMatch(result.payload.html, /script|alert/);
  assert.throws(
    () => normalizeApiEmailPayload({ to: "person@example.com", html: "<p>Hi</p>" }, true),
    { code: "INVALID_EMAIL_PAYLOAD" },
  );
  assert.throws(
    () => normalizeApiEmailPayload({ to: "not-an-email", subject: "Hello", text: "Hi" }, true),
    { code: "INVALID_EMAIL_PAYLOAD" },
  );
});

test("without a sender the API key ignores payload to and queues an owner preview", () => {
  const result = normalizeApiEmailPayload({
    to: "not-used@example.com",
    subject: "Monthly update",
    html: "<p>Preview me</p>",
  }, false);

  assert.equal(result.requestedRecipientCount, 1);
  assert.equal(Object.hasOwn(result.payload, "to"), false);
  assert.equal(result.payload.subject, "Monthly update");
});

test("API email payloads reject empty content and non-object metadata", () => {
  assert.throws(
    () => normalizeApiEmailPayload({ html: "<script>unsafe</script>" }, false),
    { code: "INVALID_EMAIL_PAYLOAD" },
  );
  assert.throws(
    () => normalizeApiEmailPayload({ text: "Hello", metadata: ["not", "an", "object"] }, false),
    { code: "INVALID_EMAIL_PAYLOAD" },
  );
});

test("enforces the request recipient and combined body-size limits", () => {
  const tooManyRecipients = Array.from({ length: 3_002 }, (_, index) => `user${index}@example.com`);
  assert.throws(
    () => normalizeApiEmailPayload({ to: tooManyRecipients, subject: "Hello", text: "Hi" }, true),
    { code: "INVALID_EMAIL_PAYLOAD" },
  );
  assert.throws(
    () => normalizeApiEmailPayload({ text: "x".repeat(512 * 1024 + 1) }, false),
    { code: "EMAIL_BODY_TOO_LARGE" },
  );
});

test("queues owner-preview sends without persisting an ignored recipient address", async () => {
  let queued;
  const database = {
    async rpc(name, args) {
      assert.equal(name, "queue_api_email_delivery");
      queued = args;
      return {
        data: [{
          id: "delivery-1",
          due_at: args.p_due_at,
          status: "pending",
        }],
        error: null,
      };
    },
  };
  const before = Date.now();
  const delivery = await queueApiEmail({
    id: "key-1",
    user_id: "user-1",
    api_name: "Production",
    email_connection_id: null,
    send_delay_seconds: 60,
  }, {
    to: "not-used@example.com",
    html: "<p>Preview</p>",
  }, database);
  const scheduledAt = Date.parse(delivery.due_at);

  assert.equal(queued.p_api_key_id, "key-1");
  assert.equal(queued.p_email_connection_id, null);
  assert.equal(queued.p_requested_recipient_count, 1);
  assert.equal(queued.p_lifetime_recipient_limit, 3_001);
  assert.equal(Object.hasOwn(queued.p_payload, "to"), false);
  assert.ok(scheduledAt >= before + 60_000);
  assert.ok(scheduledAt <= Date.now() + 60_000);
});

test("returns a quota error when the account-wide lifetime allowance is exhausted", async () => {
  const database = {
    async rpc() {
      return { data: null, error: { message: "API_EMAIL_RECIPIENT_LIMIT" } };
    },
  };
  await assert.rejects(
    queueApiEmail({
      id: "key-1",
      user_id: "user-1",
      api_name: "Production",
      email_connection_id: null,
      send_delay_seconds: 0,
    }, { text: "Hello" }, database),
    (error) => error.code === "API_RECIPIENT_LIMIT_REACHED" && error.status === 429,
  );
});
