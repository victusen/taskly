import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import {
  assertUserApiKey,
  createUserApiKey,
  listUserApiKeys,
  normalizeApiKeyName,
  normalizeSendDelay,
  setUserApiKeyEmailConnection,
} from "../services/apiKeyService.js";

function createDatabase({ key = { id: "key-1", api_name: "Test", public_key: "bz_pub_1", status: "active", send_delay_seconds: 300, successful_recipient_count: 7 }, errors = {} } = {}) {
  const calls = [];
  const database = {
    from(table) {
      calls.push(["from", table]);
      return {
        select(columns) {
          calls.push(["select", columns]);
          return {
            eq(column, value) {
              calls.push(["eq", column, value]);
              return {
                order(column, options) {
                  calls.push(["order", column, options]);
                  return Promise.resolve({ data: errors.list ? null : [key], error: errors.list });
                },
              };
            },
          };
        },
        insert(values) {
          calls.push(["insert", table, values]);
          if (table === "api_keys") {
            return {
              select(columns) {
                calls.push(["select", columns]);
                return {
                  single: async () => ({ data: errors.key ? null : key, error: errors.key }),
                };
              },
            };
          }
          return Promise.resolve({ error: errors.secret });
        },
        delete() {
          calls.push(["delete", table]);
          return {
            eq(column, value) {
              calls.push(["eq", column, value]);
              return {
                eq: async (secondColumn, secondValue) => {
                  calls.push(["eq", secondColumn, secondValue]);
                  return { error: errors.cleanup };
                },
              };
            },
          };
        },
      };
    },
  };
  return { database, calls };
}

test("normalizes API key names and rejects blank or oversized names", () => {
  assert.equal(normalizeApiKeyName("  Production app  "), "Production app");
  assert.throws(() => normalizeApiKeyName("  "), /Enter a name/);
  assert.throws(() => normalizeApiKeyName("Production\r\nBcc: other@example.com"), /Enter a name/);
  assert.throws(() => normalizeApiKeyName("x".repeat(101)), /between 1 and 100/);
});

test("lists only the signed-in user's key metadata", async () => {
  const { database, calls } = createDatabase();
  const apiKeys = await listUserApiKeys("user-1", database);

  assert.equal(apiKeys.length, 1);
  assert.deepEqual(calls, [
    ["from", "api_keys"],
    ["select", "id, api_name, public_key, status, created_at, last_used_at, send_delay_seconds, email_connection_id, successful_recipient_count"],
    ["eq", "user_id", "user-1"],
    ["order", "created_at", { ascending: false }],
  ]);
});

test("validates delay choices and rejects over-limit durations without exposing limits", () => {
  assert.equal(normalizeSendDelay(0, "second"), 0);
  assert.equal(normalizeSendDelay(3600, "second"), 3600);
  assert.equal(normalizeSendDelay(60, "minute"), 3600);
  assert.equal(normalizeSendDelay(744, "hour"), 2678400);
  assert.equal(normalizeSendDelay(185, "day"), 15984000);
  for (const [value, unit] of [[3601, "second"], [61, "minute"], [745, "hour"], [186, "day"]]) {
    assert.throws(
      () => normalizeSendDelay(value, unit),
      (error) => error.code === "INVALID_SEND_DELAY"
        && !/\d/.test(error.message)
        && /choose a shorter delay/i.test(error.message),
    );
  }
  assert.throws(() => normalizeSendDelay(1.5, "minute"), /valid delay/);
  assert.throws(() => normalizeSendDelay(1, "toString"), /valid delay/);
});

test("creates a random key pair and stores the configured delay and private secret hash", async () => {
  const { database, calls } = createDatabase();
  const apiKey = await createUserApiKey("user-1", {
    api_name: "  Production app ",
    send_delay_value: 5,
    send_delay_unit: "minute",
  }, database);
  const keyInsert = calls.find(([type, table]) => type === "insert" && table === "api_keys")[2];
  const secretInsert = calls.find(([type, table]) => type === "insert" && table === "api_key_secrets")[2];

  assert.match(apiKey.secret, /^bz_secret_[A-Za-z0-9_-]{43}$/);
  assert.equal(keyInsert.api_name, "Production app");
  assert.equal(keyInsert.user_id, "user-1");
  assert.equal(keyInsert.send_delay_seconds, 300);
  assert.match(keyInsert.public_key, /^bz_pub_[a-f0-9]{24}$/);
  assert.equal(secretInsert.api_key_id, apiKey.id);
  assert.equal(secretInsert.secret_hash, createHash("sha256").update(apiKey.secret).digest("hex"));
  assert.equal(JSON.stringify(secretInsert).includes(apiKey.secret), false);
});

test("defaults missing delay options to immediate for existing API clients", async () => {
  const { database, calls } = createDatabase();
  await createUserApiKey("user-1", { api_name: "Production app" }, database);
  const keyInsert = calls.find(([type, table]) => type === "insert" && table === "api_keys")[2];

  assert.equal(keyInsert.send_delay_seconds, 0);
});

test("does not treat an explicitly null delay as immediate", async () => {
  const { database, calls } = createDatabase();
  await assert.rejects(
    createUserApiKey("user-1", {
      api_name: "Production app",
      send_delay_value: null,
      send_delay_unit: "second",
    }, database),
    (error) => error.code === "INVALID_SEND_DELAY",
  );
  assert.equal(calls.some(([type]) => type === "insert"), false);
});

test("removes the key record if its secret hash cannot be stored", async () => {
  const secretError = new Error("secret storage failed");
  const { database, calls } = createDatabase({ errors: { secret: secretError } });

  await assert.rejects(
    createUserApiKey("user-1", { api_name: "Production app" }, database),
    secretError,
  );
  assert.ok(calls.some(([type, table]) => type === "delete" && table === "api_keys"));
});

test("links only active mail accounts belonging to the API key owner", async () => {
  const key = { id: "00000000-0000-4000-8000-000000000001" };
  const connection = {
    id: "00000000-0000-4000-8000-000000000002",
    project_id: "00000000-0000-4000-8000-000000000003",
    connection_type: "smtp",
    status: "active",
  };
  const calls = [];
  const database = {
    from(table) {
      const query = {
        select(columns) {
          calls.push(["select", table, columns]);
          return query;
        },
        update(values) {
          calls.push(["update", table, values]);
          return query;
        },
        eq(column, value) {
          calls.push(["eq", table, column, value]);
          return query;
        },
        async maybeSingle() {
          if (table === "api_keys") return { data: key, error: null };
          if (table === "email_connections") return { data: connection, error: null };
          return { data: null, error: null };
        },
        async single() {
          return { data: { id: key.id, email_connection_id: connection.id }, error: null };
        },
      };
      return query;
    },
  };

  await assert.rejects(
    setUserApiKeyEmailConnection("user-1", key.id, connection.id, database),
    (error) => error.code === "INVALID_EMAIL_CONNECTION",
  );
  assert.equal(calls.some(([type]) => type === "update"), false);

  const ownerDatabase = {
    ...database,
    from(table) {
      if (table !== "projects") return database.from(table);
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() { return { data: { id: connection.project_id }, error: null }; },
      };
    },
  };
  const linked = await setUserApiKeyEmailConnection("user-1", key.id, connection.id, ownerDatabase);
  assert.deepEqual(linked, { id: key.id, email_connection_id: connection.id });
});

test("requires API keys to belong to the authenticated user before OAuth linking", async () => {
  const apiKeyId = "00000000-0000-4000-8000-000000000001";
  const filters = {};
  const calls = [];
  const database = {
    from(table) {
      assert.equal(table, "api_keys");
      const query = {
        select(columns) {
          calls.push(["select", columns]);
          return query;
        },
        eq(column, value) {
          filters[column] = value;
          calls.push(["eq", column, value]);
          return query;
        },
        async maybeSingle() {
          return {
            data: filters.user_id === "owner-1" ? { id: apiKeyId } : null,
            error: null,
          };
        },
      };
      return query;
    },
  };

  assert.deepEqual(await assertUserApiKey("owner-1", apiKeyId, database), { id: apiKeyId });
  await assert.rejects(
    assertUserApiKey("owner-2", apiKeyId, database),
    (error) => error.code === "API_KEY_NOT_FOUND",
  );
  await assert.rejects(
    assertUserApiKey("owner-1", "not-a-uuid", database),
    (error) => error.code === "INVALID_API_KEY",
  );
  assert.deepEqual(calls.slice(0, 3), [
    ["select", "id"],
    ["eq", "id", apiKeyId],
    ["eq", "user_id", "owner-1"],
  ]);
});
