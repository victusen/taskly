import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildScheduleFailureEmail,
  classifyScheduleFailure,
} from "../services/scheduleFailureEmailTemplates.js";

test("schedule failure templates distinguish Gmail and SMTP authentication failures", () => {
  assert.equal(classifyScheduleFailure({
    connectionType: "oauth2",
    code: "GMAIL_REVOKED",
  }), "gmail_access");
  assert.equal(classifyScheduleFailure({
    connectionType: "smtp",
    error: "Invalid login: 535 authentication failed",
  }), "smtp_authentication");
  assert.equal(classifyScheduleFailure({
    connectionType: "smtp",
    error: "Connection timed out",
  }), "smtp_connection");
});

test("schedule failure email names the project, schedule, and configured sender in plain text", () => {
  const result = buildScheduleFailureEmail({
    schedule: {
      id: "schedule-1",
      name: "Monthly update",
      config: { sender_name: "Sam from Acme" },
    },
    project: { project_name: "Acme", user_id: "user-1" },
    connection: {
      connection_type: "smtp",
      email_address: "updates@example.com",
    },
    error: "Connection timed out",
    occurredAt: new Date("2026-01-02T03:04:05.000Z"),
  });

  assert.equal(result.category, "smtp_connection");
  assert.match(result.subject, /Monthly update/);
  assert.match(result.body, /Project: Acme/);
  assert.match(result.body, /Schedule: Monthly update/);
  assert.match(result.body, /Sender: Sam from Acme <updates@example.com>/);
  assert.match(result.body, /secure connection/);
  assert.doesNotMatch(result.body, /<html|<body/i);
});

test("schedule failure email identifies partial delivery without exposing recipient details", () => {
  const result = buildScheduleFailureEmail({
    schedule: { name: "Newsletter", config: {} },
    project: { project_name: "Example" },
    connection: { connection_type: "oauth2", email_address: "team@example.com" },
    error: "recipient@example.org: rejected",
    partialDelivery: true,
  });

  assert.equal(result.category, "partial");
  assert.match(result.body, /Partial delivery/);
  assert.doesNotMatch(result.body, /recipient@example\.org/);
});
