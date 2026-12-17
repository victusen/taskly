import assert from "node:assert/strict";
import test from "node:test";

import {
  buildNewScheduleNotificationEmail,
  sendNewScheduleNotification,
} from "../services/scheduleNotificationEmailService.js";
import { BZADE_NOTIFICATION_EMAIL } from "../services/verificationCodeEmailService.js";

const schedule = {
  name: "Welcome <script>alert(1)</script>",
  project_id: "project-123",
  schedule_type: "recurring",
  schedule_rule: { every: "week" },
  created_at: "2026-12-11T10:00:00.000Z",
  next_run_at: "2026-12-18T10:00:00.000Z",
  config: {
    subject: "Hello & welcome",
    recipients: ["recipient@example.com"],
  },
};

test("new schedule notification includes schedule details and escapes user content", () => {
  const message = buildNewScheduleNotificationEmail({
    schedule,
    user: {
      email: "owner@example.com",
      user_metadata: { full_name: "Ada Lovelace" },
    },
  });

  assert.equal(message.subject, "Bzade has a new schedule");
  assert.match(message.html, /Welcome &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(message.html, /Hello &amp; welcome/);
  assert.match(message.html, /project-123/);
  assert.match(message.html, /Ada Lovelace/);
  assert.match(message.html, /owner@example\.com/);
  assert.match(message.html, /Repeating \(week\)/);
  assert.match(message.html, /December 18, 2026 at 10:00 AM UTC/);
  assert.match(message.html, /1 direct recipient/);
  assert.match(message.html, /December 11, 2026 at 10:00 AM UTC/);
  assert.doesNotMatch(message.html, /<script>alert/);
  assert.doesNotMatch(message.html, /recipient@example\.com/);
});

test("new schedule notification identifies spreadsheet recipients without exposing spreadsheet data", () => {
  const message = buildNewScheduleNotificationEmail({
    schedule: {
      ...schedule,
      config: {
        spreadsheet: { spreadsheet_id: "private-sheet-id" },
        recipients: [],
      },
    },
    user: {},
  });

  assert.match(message.html, /Google Sheets/);
  assert.doesNotMatch(message.html, /private-sheet-id/);
  assert.match(message.html, /Not connected/);
  assert.match(message.html, /Not provided/);
});

test("new schedule notification sends HTML through the Bzade company mailer", async () => {
  let sentMessage;
  await sendNewScheduleNotification({
    schedule: { ...schedule, name: "Weekly update" },
    user: { email: "owner@example.com" },
  }, {
    sendEmail: async (message) => { sentMessage = message; },
  });

  assert.equal(sentMessage.recipient, BZADE_NOTIFICATION_EMAIL);
  assert.equal(sentMessage.subject, "Bzade has a new schedule");
  assert.equal(sentMessage.bodyType, "html");
  assert.match(sentMessage.body, /Weekly update/);
});

test("new schedule notification rejects a missing name or invalid creation timestamp", () => {
  assert.throws(
    () => buildNewScheduleNotificationEmail({
      schedule: { ...schedule, name: " " },
      user: {},
    }),
    /schedule name is required/,
  );
  assert.throws(
    () => buildNewScheduleNotificationEmail({
      schedule: { ...schedule, created_at: "not-a-date" },
      user: {},
    }),
    /invalid creation timestamp/,
  );
});
