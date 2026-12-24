import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { authenticateApiKey } from "../services/apiKeyService.js";

function createAuthDatabase({ secretRecord, apiKey }) {
  const calls = [];
  return {
    calls,
    from(table) {
      return {
        select(columns) {
          calls.push(["select", table, columns]);
          return {
            eq(column, value) {
              calls.push(["eq", table, column, value]);
              return {
                maybeSingle: async () => ({
                  data: table === "api_key_secrets" ? secretRecord : apiKey,
                  error: null,
                }),
              };
            },
          };
        },
      };
    },
  };
}

test("authenticates a secret by its hash and rejects revoked keys", async () => {
  const secret = `bz_secret_${"a".repeat(43)}`;
  const secretRecord = { api_key_id: "key-1" };
  const apiKey = {
    id: "key-1",
    user_id: "user-1",
    status: "active",
    send_delay_seconds: 30,
    email_connection_id: null,
  };
  const database = createAuthDatabase({ secretRecord, apiKey });

  assert.deepEqual(await authenticateApiKey(secret, database), apiKey);
  assert.equal(
    database.calls.find(([type, table]) => type === "eq" && table === "api_key_secrets")[3],
    createHash("sha256").update(secret).digest("hex"),
  );
  const legacySecret = `tsk_secret_${"c".repeat(43)}`;
  assert.deepEqual(await authenticateApiKey(legacySecret, createAuthDatabase({ secretRecord, apiKey })), apiKey);
  assert.equal(await authenticateApiKey(`tsk_secret_${"b".repeat(43)}`, createAuthDatabase({
    secretRecord: null,
    apiKey,
  })), null);
  assert.equal(await authenticateApiKey(secret, createAuthDatabase({
    secretRecord,
    apiKey: { ...apiKey, status: "revoked" },
  })), null);
});

test("rejects malformed secrets before querying storage", async () => {
  const database = createAuthDatabase({ secretRecord: null, apiKey: null });
  assert.equal(await authenticateApiKey("not-an-api-key", database), null);
  assert.deepEqual(database.calls, []);
});
