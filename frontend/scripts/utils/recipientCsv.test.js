import assert from "node:assert/strict";
import test from "node:test";

import { parseRecipientCsv } from "./recipientCsv.js";

test("reads email addresses from a named column and handles quoted CSV fields", () => {
  const recipients = parseRecipientCsv(
    '\uFEFFEmail Address,Full Name\r\nada@example.com,"Ada, Lovelace"\r\n"GRACE@example.com","Grace ""Amazing"" Hopper"\r\n',
  );

  assert.deepEqual(recipients, ["ada@example.com", "grace@example.com"]);
});

test("reads and deduplicates addresses from a headerless CSV", () => {
  assert.deepEqual(
    parseRecipientCsv("ada@example.com\r\ngrace@example.com\r\nADA@example.com\r\n"),
    ["ada@example.com", "grace@example.com"],
  );
});

test("rejects malformed, ambiguous, or invalid recipient CSV data", () => {
  assert.throws(() => parseRecipientCsv('"email@example.com'), /unclosed quoted field/);
  assert.throws(
    () => parseRecipientCsv("ada@example.com,backup@example.com"),
    /multiple possible email columns/,
  );
  assert.throws(
    () => parseRecipientCsv("Email\nnot-an-email"),
    /invalid email address/,
  );
});
