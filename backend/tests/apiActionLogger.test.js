import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";

import { apiActionLogger, buildApiActionLog } from "../middleware/apiActionLogger.js";

const timestamp = new Date("2026-12-11T14:00:00.000Z");

test("logs authenticated API action context without query strings or request bodies", () => {
  const log = buildApiActionLog({
    method: "POST",
    path: "/api/schedules/generate-email",
    originalUrl: "/api/schedules/generate-email?token=private",
    requestId: "request-123",
    ip: "203.0.113.8",
    headers: { "cf-ipcountry": "NG" },
    user: { id: "user-123", email: "person@example.com" },
    body: { project_id: "project-123", prompt: "private template content" },
    query: {},
  }, 200, 12.6, timestamp);

  assert.deepEqual(log, {
    timestamp: timestamp.toISOString(),
    event: "api_action",
    request_id: "request-123",
    action: "email_template.generate",
    method: "POST",
    path: "/api/schedules/generate-email",
    page_location: null,
    outcome: "success",
    status_code: 200,
    result_code: null,
    duration_ms: 13,
    user_id: "user-123",
    user_email: "person@example.com",
    project_id: "project-123",
    schedule_id: null,
    connection_id: null,
    spreadsheet_id: null,
    connected_account_email: null,
    invitation_id: null,
    invitation_ids: null,
    membership_id: null,
    client_ip: "203.0.113.8",
    country: { code: "NG", name: "Nigeria", source: "cf-ipcountry" },
  });
});

test("logs invitation actions with project and membership IDs without exposing the token", () => {
  const log = buildApiActionLog({
    method: "DELETE",
    path: "/api/invitations/projects/project-123/members/membership-456",
    requestId: "request-456",
    auditContext: {
      action: "project.member.remove",
      projectId: "project-123",
      membershipId: "membership-456",
    },
    headers: {},
    params: { projectId: "project-123", membershipId: "membership-456" },
    body: { token: "secret-invitation-token" },
    query: {},
    user: { id: "owner-123", email: "owner@example.com" },
  }, 200, 4, timestamp);

  assert.equal(log.action, "project.member.remove");
  assert.equal(log.project_id, "project-123");
  assert.equal(log.membership_id, "membership-456");
  assert.doesNotMatch(JSON.stringify(log), /secret-invitation-token/);
});

test("logs unauthenticated failures and extracts schedule IDs from the request path", () => {
  const log = buildApiActionLog({
    method: "PATCH",
    path: "/api/schedules/schedule-123",
    headers: {},
    params: {},
    body: {},
    query: {},
  }, 401, 2, timestamp);

  assert.equal(log.action, "schedule.update");
  assert.equal(log.outcome, "failure");
  assert.equal(log.user_id, "unauthenticated");
  assert.equal(log.user_email, null);
  assert.equal(log.schedule_id, "schedule-123");
  assert.equal(log.spreadsheet_id, null);
  assert.equal(log.country, null);
  assert.equal(log.connected_account_email, null);
});

test("logs the page location without retaining URL query parameters", () => {
  const headerLog = buildApiActionLog({
    method: "GET",
    path: "/api/api-keys",
    headers: { "x-bzade-page-location": "/dashboard?openApiKeys=1" },
    params: {},
    body: {},
    query: {},
  }, 200, 3, timestamp);
  const refererLog = buildApiActionLog({
    method: "GET",
    path: "/api/projects",
    headers: { referer: "https://bzade.app/schedules?project=private-id" },
    params: {},
    body: {},
    query: {},
  }, 200, 3, timestamp);

  assert.equal(headerLog.page_location, "/dashboard");
  assert.equal(refererLog.page_location, "/schedules");
});

test("records failover metadata and emits an immediate request-arrival log", () => {
  const req = {
    method: "GET",
    path: "/api/account",
    originalUrl: "/api/account",
    hostname: "taskly.pxxl.click",
    ip: "203.0.113.8",
    headers: {
      "x-bzade-failover-reason": "http_503",
      "x-bzade-page-location": "/dashboard",
      "cf-ipcountry": "NG",
    },
    params: {},
    body: {},
    query: {},
  };
  const failoverLog = buildApiActionLog(req, 200, 3, timestamp);
  assert.deepEqual(failoverLog.failover, {
    from: "api.bzade.app",
    to: "taskly.pxxl.click",
    reason: "http_503",
  });

  const res = new EventEmitter();
  res.statusCode = 200;
  res.setHeader = () => {};
  const originalInfo = console.info;
  const entries = [];
  console.info = (entry) => entries.push(entry);
  try {
    apiActionLogger(req, res, () => {});
    assert.equal(entries.length, 1);
    assert.match(entries[0], /"event":"api_failover_received"/);
    assert.match(entries[0], /"client_ip":"203\.0\.113\.8"/);
    assert.match(entries[0], /"page_location":"\/dashboard"/);
    assert.match(entries[0], /"country":\{"code":"NG"/);
    res.emit("finish");
  } finally {
    console.info = originalInfo;
  }
  assert.equal(entries.length, 2);
});

test("ignores invalid failover reason headers", () => {
  const log = buildApiActionLog({
    method: "GET",
    path: "/api/account",
    headers: { "x-bzade-failover-reason": "http_503\n forged" },
    params: {},
    body: {},
    query: {},
  }, 200, 3, timestamp);

  assert.equal("failover" in log, false);
});

test("logs root and CORS preflight requests with IP and available location metadata", () => {
  const req = {
    method: "OPTIONS",
    path: "/api/account",
    originalUrl: "/api/account",
    hostname: "taskly.pxxl.click",
    ip: "203.0.113.8",
    headers: {
      origin: "https://bzade.app",
      "x-vercel-ip-country": "US",
    },
    params: {},
    body: {},
    query: {},
  };
  const res = new EventEmitter();
  res.statusCode = 204;
  res.setHeader = () => {};
  const originalInfo = console.info;
  const entries = [];
  console.info = (entry) => entries.push(entry);
  try {
    apiActionLogger(req, res, () => {});
    res.emit("finish");
  } finally {
    console.info = originalInfo;
  }

  assert.equal(entries.length, 1);
  assert.match(entries[0], /"method":"OPTIONS"/);
  assert.match(entries[0], /"path":"\/api\/account"/);
  assert.match(entries[0], /"client_ip":"203\.0\.113\.8"/);
  assert.match(entries[0], /"country":\{"code":"US","name":"United States","source":"x-vercel-ip-country"\}/);
  assert.match(entries[0], /"request_origin":"https:\/\/bzade\.app"/);

  const healthLog = buildApiActionLog({
    method: "GET",
    path: "/",
    ip: "203.0.113.9",
    headers: {},
  }, 200, 1, timestamp);
  assert.equal(healthLog.path, "/");
  assert.equal(healthLog.client_ip, "203.0.113.9");
});

test("logs requests that disconnect before finishing", () => {
  const req = {
    method: "GET",
    path: "/api/account",
    headers: {},
    ip: "203.0.113.8",
  };
  const res = new EventEmitter();
  res.statusCode = 200;
  res.writableFinished = false;
  res.setHeader = () => {};
  const originalInfo = console.info;
  const entries = [];
  console.info = (entry) => entries.push(entry);
  try {
    apiActionLogger(req, res, () => {});
    res.emit("close");
  } finally {
    console.info = originalInfo;
  }

  assert.equal(entries.length, 1);
  assert.match(entries[0], /"status_code":499/);
  assert.match(entries[0], /"result_code":"CLIENT_DISCONNECTED"/);
});

test("labels API key creation and retrieval without logging key material", () => {
  const createLog = buildApiActionLog({
    method: "POST",
    path: "/api/api-keys",
    headers: {},
    params: {},
    body: { api_name: "Production" },
    query: {},
    user: { id: "user-123" },
  }, 201, 4, timestamp);
  const listLog = buildApiActionLog({
    method: "GET",
    path: "/api/api-keys",
    headers: {},
    params: {},
    body: {},
    query: {},
    user: { id: "user-123" },
  }, 200, 3, timestamp);

  assert.equal(createLog.action, "api_key.create");
  assert.equal(listLog.action, "api_key.list");
  assert.doesNotMatch(JSON.stringify(createLog), /Production/);
});

test("uses action context supplied by OAuth callbacks", () => {
  const log = buildApiActionLog({
    method: "GET",
    path: "/api/email-connections/google/callback",
    auditContext: {
      action: "google_sheets.connect",
      outcome: "failure",
      resultCode: "missing_drive_scope",
      userId: "user-123",
      projectId: "project-123",
    },
    headers: {},
    params: {},
    body: {},
    query: {},
  }, 302, 8, timestamp);

  assert.equal(log.action, "google_sheets.connect");
  assert.equal(log.outcome, "failure");
  assert.equal(log.result_code, "missing_drive_scope");
  assert.equal(log.user_id, "user-123");
  assert.equal(log.project_id, "project-123");
});

test("captures created schedule IDs without logging response data", () => {
  const req = {
    method: "POST",
    path: "/api/schedules",
    originalUrl: "/api/schedules",
    ip: "203.0.113.8",
    headers: {},
    body: { project_id: "project-123" },
    params: {},
    query: {},
    user: { id: "user-123", email: "person@example.com" },
  };
  const res = new EventEmitter();
  res.statusCode = 201;
  res.setHeader = () => {};
  res.json = function sendJson(body) {
    this.emit("finish");
    return body;
  };

  const originalInfo = console.info;
  const entries = [];
  console.info = (entry) => entries.push(entry);
  try {
    apiActionLogger(req, res, () => {});
    res.json({
      success: true,
      data: { id: "schedule-123", subject: "private email content" },
    });
  } finally {
    console.info = originalInfo;
  }

  assert.equal(entries.length, 1);
  assert.match(entries[0], /"schedule_id":"schedule-123"/);
  assert.match(entries[0], /"project_id":"project-123"/);
  assert.doesNotMatch(entries[0], /private email content/);
});

test("captures a newly created project ID", () => {
  const req = {
    method: "POST",
    path: "/api/projects",
    originalUrl: "/api/projects",
    headers: {},
    body: {},
    params: {},
    query: {},
    user: { id: "user-123", email: "person@example.com" },
  };
  const res = new EventEmitter();
  res.statusCode = 201;
  res.setHeader = () => {};
  res.json = function sendJson(body) {
    this.emit("finish");
    return body;
  };

  const originalInfo = console.info;
  const entries = [];
  console.info = (entry) => entries.push(entry);
  try {
    apiActionLogger(req, res, () => {});
    res.json({ success: true, data: { id: "project-123" } });
  } finally {
    console.info = originalInfo;
  }

  assert.match(entries[0], /"project_id":"project-123"/);
});

test("records application-level failures by response code without logging messages", () => {
  const req = {
    method: "POST",
    path: "/api/email-assets/presign",
    originalUrl: "/api/email-assets/presign",
    headers: {},
    body: {},
    params: {},
    query: {},
  };
  const res = new EventEmitter();
  res.statusCode = 200;
  res.setHeader = () => {};
  res.json = function sendJson(body) {
    this.emit("finish");
    return body;
  };

  const originalInfo = console.info;
  const entries = [];
  console.info = (entry) => entries.push(entry);
  try {
    apiActionLogger(req, res, () => {});
    res.json({
      success: false,
      code: "R2_NOT_CONFIGURED",
      message: "do not log this response message",
    });
  } finally {
    console.info = originalInfo;
  }

  assert.match(entries[0], /"outcome":"failure"/);
  assert.match(entries[0], /"result_code":"R2_NOT_CONFIGURED"/);
  assert.doesNotMatch(entries[0], /do not log this response message/);
});
