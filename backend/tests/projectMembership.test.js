import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveProjectRole } from "../utils/projectMembership.js";

const OWNER_ID = "owner-user";
const MEMBER_ID = "member-user";
const PROJECT_ID = "project-1";

test("the strongest matching active workspace or project role applies", () => {
  const memberships = [
    { owner_user_id: OWNER_ID, user_id: MEMBER_ID, project_id: null, role: "admin" },
    { owner_user_id: OWNER_ID, user_id: MEMBER_ID, project_id: PROJECT_ID, role: "viewer" },
  ];

  assert.equal(resolveProjectRole(MEMBER_ID, OWNER_ID, PROJECT_ID, memberships), "admin");
});

test("project membership is limited to its project and removed rows grant no access", () => {
  const memberships = [
    { owner_user_id: OWNER_ID, user_id: MEMBER_ID, project_id: "another-project", role: "editor" },
    { owner_user_id: OWNER_ID, user_id: MEMBER_ID, project_id: PROJECT_ID, role: "admin", removed_at: "2025-01-01" },
  ];

  assert.equal(resolveProjectRole(MEMBER_ID, OWNER_ID, PROJECT_ID, memberships), null);
});

test("the project owner role cannot be overridden by memberships", () => {
  assert.equal(resolveProjectRole(OWNER_ID, OWNER_ID, PROJECT_ID, []), "owner");
});
