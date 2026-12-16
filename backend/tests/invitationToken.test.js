import assert from "node:assert/strict";
import { test } from "node:test";

import { createInvitationToken, hashInvitationToken } from "../utils/invitationToken.js";

test("invitation token stores a fixed-length digest rather than the usable token", () => {
  const { token, tokenHash } = createInvitationToken();

  assert.match(token, /^[a-f0-9]{64}$/);
  assert.match(tokenHash, /^[a-f0-9]{64}$/);
  assert.notEqual(tokenHash, token);
  assert.equal(hashInvitationToken(token), tokenHash);
});

test("invitation tokens are unique", () => {
  const first = createInvitationToken();
  const second = createInvitationToken();

  assert.notEqual(first.token, second.token);
  assert.notEqual(first.tokenHash, second.tokenHash);
});
