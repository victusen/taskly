import test from "node:test";
import assert from "node:assert/strict";
import { fetchWithBackendFailover } from "./failoverFetch.js";

const PRIMARY = "https://api.example.test";
const BACKUP = "https://backup.example.test";

function response(status, body = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async json() {
      return body;
    },
  };
}

test("retries safe reads on the backup after a primary server error", async () => {
  const calls = [];
  let backupReason;
  let notifiedReason;
  const result = await fetchWithBackendFailover(
    "/api/account",
    {},
    {
      primaryUrl: PRIMARY,
      backupUrl: BACKUP,
      onFailover: (reason) => {
        notifiedReason = reason;
      },
      fetchImpl: async (url, options = {}) => {
        calls.push(url);
        if (url.startsWith(BACKUP)) {
          backupReason = options.headers.get("X-Bzade-Failover-Reason");
        }
        return url.startsWith(PRIMARY)
          ? response(503)
          : response(200, { account: true });
      },
    },
  );

  assert.deepEqual(calls, [
    `${PRIMARY}/api/account`,
    `${BACKUP}/api/account`,
  ]);
  assert.equal(result.status, 200);
  assert.equal(backupReason, "http_503");
  assert.equal(notifiedReason, "http_503");
});

test("retries safe reads after a primary network failure", async () => {
  const calls = [];
  const result = await fetchWithBackendFailover(
    "/api/account",
    {},
    {
      primaryUrl: PRIMARY,
      backupUrl: BACKUP,
      fetchImpl: async (url) => {
        calls.push(url);
        if (url.startsWith(PRIMARY)) throw new TypeError("network unavailable");
        return response(200);
      },
    },
  );

  assert.deepEqual(calls, [
    `${PRIMARY}/api/account`,
    `${BACKUP}/api/account`,
  ]);
  assert.equal(result.status, 200);
});

test("routes writes to backup only when the primary health check fails", async () => {
  const calls = [];
  let backupReason;
  const result = await fetchWithBackendFailover(
    "/api/schedules",
    { method: "POST", body: "{}" },
    {
      primaryUrl: PRIMARY,
      backupUrl: BACKUP,
      fetchImpl: async (url, options = {}) => {
        calls.push(url);
        if (url.startsWith(BACKUP)) {
          backupReason = options.headers.get("X-Bzade-Failover-Reason");
        }
        return url === `${PRIMARY}/`
          ? response(503)
          : response(201);
      },
    },
  );

  assert.deepEqual(calls, [
    `${PRIMARY}/`,
    `${BACKUP}/api/schedules`,
  ]);
  assert.equal(result.status, 201);
  assert.equal(backupReason, "health_http_503");
});

test("does not resend writes after an unhealthy primary responds to the request", async () => {
  const calls = [];
  const result = await fetchWithBackendFailover(
    "/api/schedules",
    { method: "POST", body: "{}" },
    {
      primaryUrl: PRIMARY,
      backupUrl: BACKUP,
      fetchImpl: async (url) => {
        calls.push(url);
        return url === `${PRIMARY}/`
          ? response(200)
          : response(503);
      },
    },
  );

  assert.deepEqual(calls, [
    `${PRIMARY}/`,
    `${PRIMARY}/api/schedules`,
  ]);
  assert.equal(result.status, 503);
});

test("does not fail over on ordinary client errors", async () => {
  const calls = [];
  const result = await fetchWithBackendFailover(
    "/api/account",
    {},
    {
      primaryUrl: PRIMARY,
      backupUrl: BACKUP,
      fetchImpl: async (url) => {
        calls.push(url);
        return response(404);
      },
    },
  );

  assert.deepEqual(calls, [`${PRIMARY}/api/account`]);
  assert.equal(result.status, 404);
});
