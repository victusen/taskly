import assert from "node:assert/strict";
import test from "node:test";

import {
  buildNewProjectNotificationEmail,
  sendNewProjectNotification,
} from "../services/projectNotificationEmailService.js";
import { BZADE_NOTIFICATION_EMAIL } from "../services/verificationCodeEmailService.js";

const project = {
  project_name: "Launch <script>alert(1)</script>",
  business_name: "North & South",
  created_at: "2026-12-11T10:00:00.000Z",
};

test("new project notification includes the owner, project details, and UTC creation time", () => {
  const message = buildNewProjectNotificationEmail({
    project,
    user: {
      email: "owner@example.com",
      user_metadata: { full_name: "Ada Lovelace" },
    },
  });

  assert.equal(message.subject, "Bzade has a new project 🥰");
  assert.match(message.html, /Launch &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(message.html, /North &amp; South/);
  assert.match(message.html, /Ada Lovelace/);
  assert.match(message.html, /owner@example\.com/);
  assert.match(message.html, /December 11, 2026 at 10:00 AM UTC/);
  assert.match(message.html, /datetime="2026-12-11T10:00:00\.000Z"/);
  assert.doesNotMatch(message.html, /<script>alert/);
});

test("new project notification identifies an unconnected account email", () => {
  const message = buildNewProjectNotificationEmail({
    project: { ...project, project_name: "Project", business_name: "" },
    user: { user_metadata: { first_name: "Grace" } },
  });

  assert.match(message.html, /Not connected/);
  assert.match(message.html, /Grace/);
  assert.match(message.html, /Not provided/);
});

test("new project notification sends HTML through the Bzade company mailer", async () => {
  let sentMessage;
  await sendNewProjectNotification({
    project: { ...project, project_name: "Project" },
    user: { email: "owner@example.com", user_metadata: { name: "Ada" } },
  }, {
    sendEmail: async (message) => { sentMessage = message; },
  });

  assert.equal(sentMessage.recipient, BZADE_NOTIFICATION_EMAIL);
  assert.equal(sentMessage.subject, "Bzade has a new project 🥰");
  assert.equal(sentMessage.bodyType, "html");
  assert.match(sentMessage.body, /Project/);
});

test("new project notification rejects a missing project name or invalid creation time", () => {
  assert.throws(
    () => buildNewProjectNotificationEmail({
      project: { ...project, project_name: " " },
      user: {},
    }),
    /project name is required/,
  );
  assert.throws(
    () => buildNewProjectNotificationEmail({
      project: { ...project, created_at: "not-a-date" },
      user: {},
    }),
    /invalid creation timestamp/,
  );
});
