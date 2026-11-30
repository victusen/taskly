import assert from "node:assert/strict";
import { test } from "node:test";

import {
  normalizeSmtpDomainRequest,
  normalizeVerificationCoordinates,
} from "../utils/smtpDomainValidation.js";

const projectId = "11111111-1111-4111-8111-111111111111";

test("SMTP domain requests normalize the verified mailbox and derive its domain", () => {
  assert.deepEqual(normalizeSmtpDomainRequest({
    projectId,
    senderEmail: "  Sales@Example.COM  ",
    acceptedTerms: true,
  }), {
    projectId,
    provider: null,
    emailAddress: "sales@example.com",
    domain: "example.com",
  });
});

test("SMTP domain requests preserve only the supported provider preset", () => {
  assert.equal(normalizeSmtpDomainRequest({
    projectId,
    senderEmail: "sales@example.com",
    acceptedTerms: true,
    provider: "yahoo",
  }).provider, "yahoo");
  assert.throws(
    () => normalizeSmtpDomainRequest({
      projectId,
      senderEmail: "sales@example.com",
      acceptedTerms: true,
      provider: "unknown",
    }),
    { code: "INVALID_PROVIDER" },
  );
});

test("SMTP domain requests require a valid mailbox, project, and explicit consent", () => {
  for (const senderEmail of [
    "nope",
    "a@b.c",
    "victor@example.com\r\nBcc:attacker@example.com",
    "victor@example.com,attacker@example.com",
    "victor@@example.com",
    "victor@example..com",
  ]) {
    assert.throws(
      () => normalizeSmtpDomainRequest({ projectId, senderEmail, acceptedTerms: true }),
      { code: "INVALID_SENDER_EMAIL" },
      `Expected ${JSON.stringify(senderEmail)} to be rejected`,
    );
  }
  assert.throws(
    () => normalizeSmtpDomainRequest({ projectId: "not-a-project", senderEmail: "a@example.com", acceptedTerms: true }),
    { code: "INVALID_PROJECT" },
  );
  assert.throws(
    () => normalizeSmtpDomainRequest({ projectId, senderEmail: "a@example.com", acceptedTerms: false }),
    { code: "TERMS_NOT_ACCEPTED" },
  );
});

test("verification coordinates require a valid project, connection, and six-digit code", () => {
  assert.deepEqual(normalizeVerificationCoordinates({
    projectId,
    connectionId: "22222222-2222-4222-8222-222222222222",
    code: "123456",
  }), {
    projectId,
    connectionId: "22222222-2222-4222-8222-222222222222",
    code: "123456",
  });
  assert.throws(
    () => normalizeVerificationCoordinates({ projectId, connectionId: "bad-id", code: "123456" }),
    { code: "INVALID_CONNECTION" },
  );
  assert.throws(
    () => normalizeVerificationCoordinates({
      projectId,
      connectionId: "22222222-2222-4222-8222-222222222222",
      code: "12345x",
    }),
    { code: "INVALID_CODE" },
  );
});
