import assert from "node:assert/strict";
import { test } from "node:test";

import { buildInvitationEmail } from "../services/invitationEmailService.js";

test("project invitation email uses the requested subject and role-specific sender", () => {
  const message = buildInvitationEmail({
    invitation: {
      scope: "project",
      role: "editor",
      personal_note: "Welcome aboard!",
    },
    inviterEmail: "owner@example.com",
    projectName: "Summer Campaign",
    token: "a".repeat(64),
  });

  assert.equal(message.subject, "Summer Campaign has invited you to work with them");
  assert.equal(message.fromName, "Editor invite to Bzade");
  assert.match(message.body, /Summer Campaign/);
  assert.match(message.body, /Welcome aboard!/);
  assert.match(message.acceptUrl, /\/invitation\?token=/);
});

test("invitation email escapes untrusted HTML and uses workspace wording without a project", () => {
  const message = buildInvitationEmail({
    invitation: {
      scope: "account",
      role: "admin",
      personal_note: "<img src=x onerror=alert(1)>",
    },
    inviterEmail: "owner@example.com",
    token: "b".repeat(64),
  });

  assert.equal(message.subject, "Your Bzade workspace has invited you to work with them");
  assert.match(message.body, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(message.body, /<img src=x onerror=alert\(1\)>/);
});
