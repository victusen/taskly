import assert from "node:assert/strict";
import { test } from "node:test";

import {
  normalizeApiEmailPayload,
  queueApiEmail,
} from "../services/apiEmailService.js";

test("connected mail accounts require a subject and valid payload recipients", () => {
  const result = normalizeApiEmailPayload({
    to: "first@example.com",
    from: "Bzade Team",
    subject: "Welcome",
    html: "<h1>Hello</h1><script>alert(1)</script>",
    metadata: { campaign: "welcome" },
  }, true);

  assert.equal(result.payload.to, "first@example.com");
  assert.equal(result.payload.from, "Bzade Team");
  assert.equal(result.requestedRecipientCount, 1);
  assert.match(result.payload.html, /<h1>Hello<\/h1>/);
  assert.doesNotMatch(result.payload.html, /script|alert/);
  assert.throws(
    () => normalizeApiEmailPayload({ to: "person@example.com", html: "<p>Hi</p>" }, true),
    { code: "INVALID_EMAIL_PAYLOAD" },
  );
  assert.throws(
    () => normalizeApiEmailPayload({ to: ["one@example.com", "two@example.com"], subject: "Hello", text: "Hi" }, true),
    { code: "INVALID_EMAIL_PAYLOAD" },
  );
  assert.throws(
    () => normalizeApiEmailPayload({ to: "not-an-email", subject: "Hello", text: "Hi" }, true),
    { code: "INVALID_EMAIL_PAYLOAD" },
  );
  assert.throws(
    () => normalizeApiEmailPayload({ to: " person@example.com ", subject: "Hello", text: "Hi" }, true),
    { code: "INVALID_EMAIL_PAYLOAD" },
  );
});

test("without a sender the API key ignores a valid payload to and queues delivery to the owner", () => {
  const result = normalizeApiEmailPayload({
    to: "not-used@example.com",
    subject: "Monthly update",
    html: "<p>Send this to the key owner</p>",
  }, false);

  assert.equal(result.requestedRecipientCount, 1);
  assert.equal(Object.hasOwn(result.payload, "to"), false);
  assert.equal(Object.hasOwn(result.payload, "from"), false);
  assert.equal(result.payload.subject, "Monthly update");
  assert.throws(
    () => normalizeApiEmailPayload({
      to: ["one@example.com", "two@example.com"],
      text: "Hi",
    }, false),
    { code: "INVALID_EMAIL_PAYLOAD" },
  );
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

test("rejects unsupported fields and subject header injection", () => {
  assert.throws(
    () => normalizeApiEmailPayload({ reply_to: "forged@example.com", to: "person@example.com", subject: "Hi", text: "Hello" }, true),
    { code: "INVALID_EMAIL_PAYLOAD" },
  );
  assert.throws(
    () => normalizeApiEmailPayload({ to: "person@example.com", subject: "Hello\r\nBcc: other@example.com", text: "Hi" }, true),
    { code: "INVALID_EMAIL_PAYLOAD" },
  );
});

test("accepts only a safe business display name for from, never an address", () => {
  for (const from of [
    "victor@bzade.app",
    "Bzade Team victor@bzade.app",
    "Acme\r\nBcc: other@example.com",
    "<b>Acme</b>",
    false,
    "a".repeat(101),
  ]) {
    assert.throws(
      () => normalizeApiEmailPayload({
        from,
        to: "person@example.com",
        subject: "Hello",
        text: "Welcome",
      }, true),
      { code: "INVALID_EMAIL_PAYLOAD" },
    );
  }
});

test("enforces the combined body-size limit", () => {
  assert.throws(
    () => normalizeApiEmailPayload({ text: "x".repeat(512 * 1024 + 1) }, false),
    { code: "EMAIL_BODY_TOO_LARGE" },
  );
});

test("rejects falsey non-string content and removes unsafe text control bytes", () => {
  assert.throws(
    () => normalizeApiEmailPayload({ html: false, text: "Hi" }, false),
    { code: "INVALID_EMAIL_PAYLOAD" },
  );
  assert.throws(
    () => normalizeApiEmailPayload({ html: null, text: "Hi" }, false),
    { code: "INVALID_EMAIL_PAYLOAD" },
  );
  assert.equal(normalizeApiEmailPayload({ text: "Hello\u0000\u0007" }, false).payload.text, "Hello");
});

test("queues owner-email sends without persisting the ignored recipient address", async () => {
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
    html: "<p>Send this to the key owner</p>",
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
