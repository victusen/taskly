import assert from "node:assert/strict";
import { test } from "node:test";

import { shouldShowFreePlanBanner } from "../utils/freePlanBannerEligibility.js";

test("free-plan banner remains hidden until three calendar months after account creation", () => {
  const createdAt = "2026-01-15T12:00:00.000Z";

  assert.equal(shouldShowFreePlanBanner("free", createdAt, new Date("2026-04-15T11:59:59.999Z")), false);
  assert.equal(shouldShowFreePlanBanner("free", createdAt, new Date("2026-04-15T12:00:00.000Z")), true);
});

test("free-plan banner eligibility clamps month-end dates and excludes non-free plans", () => {
  const now = new Date("2026-04-30T12:00:00.000Z");

  assert.equal(shouldShowFreePlanBanner("free", "2026-01-31T12:00:00.000Z", now), true);
  for (const plan of ["paid", "business", "custom"]) {
    assert.equal(shouldShowFreePlanBanner(plan, "2025-01-01T00:00:00.000Z", now), false);
  }
});

test("free-plan banner stays hidden when the account creation date is missing or invalid", () => {
  const now = new Date("2026-05-01T00:00:00.000Z");

  assert.equal(shouldShowFreePlanBanner("free", null, now), false);
  assert.equal(shouldShowFreePlanBanner("free", "not-a-date", now), false);
});
