import assert from "node:assert/strict";
import { test } from "node:test";

import { loadUserPaymentHistory } from "../routes/accountRoute.js";

function createPaymentsDatabase({ data, error }) {
  const calls = [];
  const query = {
    from(table) {
      calls.push(["from", table]);
      return this;
    },
    select(columns) {
      calls.push(["select", columns]);
      return this;
    },
    eq(column, value) {
      calls.push(["eq", column, value]);
      return this;
    },
    order(column, options) {
      calls.push(["order", column, options]);
      return this;
    },
    limit(count) {
      calls.push(["limit", count]);
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve({ data, error }).then(resolve, reject);
    },
  };
  return { database: query, calls };
}

test("loads only the signed-in user's recent payment statuses and resolution dates", async () => {
  const userId = "user-123";
  const record = {
    status: "succeeded",
    resolved_at: "2026-12-10T12:00:00.000Z",
    created_at: "2026-12-09T12:00:00.000Z",
    amount: 2999,
    reference: "private-reference",
  };
  const { database, calls } = createPaymentsDatabase({ data: [record] });

  const payments = await loadUserPaymentHistory(userId, database);

  assert.deepEqual(payments, [{
    status: "succeeded",
    resolved_at: "2026-12-10T12:00:00.000Z",
    created_at: "2026-12-09T12:00:00.000Z",
  }]);
  assert.deepEqual(calls, [
    ["from", "payments"],
    ["select", "status, resolved_at, created_at"],
    ["eq", "user_id", userId],
    ["order", "resolved_at", { ascending: false, nullsFirst: false }],
    ["limit", 50],
  ]);
});

test("surfaces payment-history database errors instead of returning fake records", async () => {
  const databaseError = new Error("Database unavailable");
  const { database } = createPaymentsDatabase({ data: null, error: databaseError });

  await assert.rejects(loadUserPaymentHistory("user-123", database), databaseError);
});

test("rejects malformed payment-history query results", async () => {
  const { database } = createPaymentsDatabase({ data: { status: "succeeded" } });

  await assert.rejects(
    loadUserPaymentHistory("user-123", database),
    /invalid payment history result/,
  );
});
