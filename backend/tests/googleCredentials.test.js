import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, test } from "node:test";

import {
  decryptJson,
  encryptJson,
  hashVerificationCode,
  verifyVerificationCode,
} from "../utils/credentialCrypto.js";
import { createGoogleAuthorizationUrl } from "../services/googleOAuthService.js";

const TEST_KEY = "0123456789abcdef".repeat(4);
const TEST_ENV = [
  "BZADE_CREDENTIAL_ENCRYPTION_KEY",
  "TASKLY_CREDENTIAL_ENCRYPTION_KEY",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REDIRECT_URI",
];
const previousEnvironment = new Map();

beforeEach(() => {
  for (const name of TEST_ENV) previousEnvironment.set(name, process.env[name]);
  process.env.BZADE_CREDENTIAL_ENCRYPTION_KEY = TEST_KEY;
  process.env.TASKLY_CREDENTIAL_ENCRYPTION_KEY = "";
  process.env.GOOGLE_CLIENT_ID = "test-client-id";
  process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";
  process.env.GOOGLE_REDIRECT_URI = "https://example.test/google/callback";
});

afterEach(() => {
  for (const name of TEST_ENV) {
    const previous = previousEnvironment.get(name);
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  }
  previousEnvironment.clear();
});

test("Google OAuth credentials round-trip through authenticated encryption", () => {
  const credentials = {
    access_token: "access-token",
    refresh_token: "refresh-token",
    expiry_date: 1_800_000_000_000,
    scope: "https://www.googleapis.com/auth/gmail.send",
    token_type: "Bearer",
  };

  assert.deepEqual(decryptJson(encryptJson(credentials)), credentials);
});

test("credential decryption rejects a modified authentication tag", () => {
  const encrypted = encryptJson({ refresh_token: "refresh-token" });
  const tag = Buffer.from(encrypted.authTag, "base64");
  tag[0] ^= 1;
  encrypted.authTag = tag.toString("base64");

  assert.throws(() => decryptJson(encrypted));
});

test("verification codes use a keyed digest rather than a plain six-digit hash", () => {
  const hash = hashVerificationCode("123456");

  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.notEqual(hash, createHash("sha256").update("123456").digest("hex"));
  assert.notEqual(hash, hashVerificationCode("654321"));
  assert.equal(verifyVerificationCode("123456", hash), true);
  assert.equal(verifyVerificationCode("654321", hash), false);
  assert.equal(verifyVerificationCode("123456", "malformed"), false);
});

test("Google Sheets OAuth is independent of Gmail and prompts for account selection", () => {
  const authorizationUrl = new URL(createGoogleAuthorizationUrl("test-state", { purpose: "database" }));
  const scopes = new Set(authorizationUrl.searchParams.get("scope").split(" "));

  assert.equal(authorizationUrl.searchParams.get("access_type"), "offline");
  assert.equal(authorizationUrl.searchParams.get("prompt"), "select_account consent");
  assert.ok(!scopes.has("https://www.googleapis.com/auth/gmail.send"));
  assert.ok(scopes.has("https://www.googleapis.com/auth/drive.file"));
  assert.ok(!scopes.has("profile"));
  assert.equal(scopes.size, 3);
});

test("Gmail OAuth does not request Sheets or Drive permissions", () => {
  const authorizationUrl = new URL(createGoogleAuthorizationUrl("test-state", { purpose: "mail" }));
  const scopes = new Set(authorizationUrl.searchParams.get("scope").split(" "));

  assert.ok(scopes.has("https://www.googleapis.com/auth/gmail.send"));
  assert.ok(!scopes.has("https://www.googleapis.com/auth/drive.file"));
  assert.ok(!scopes.has("profile"));
});
