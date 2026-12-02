import assert from "node:assert/strict";
import test from "node:test";
import { nextScheduleCopyName } from "./scheduleCopyName.js";

test("starts a copied schedule at one when only the original exists", () => {
  assert.equal(
    nextScheduleCopyName(
      { name: "Quarterly update" },
      [{ name: "Quarterly update" }],
    ),
    "1-Quarterly update",
  );
});

test("increments the prefix for another copy of the same original", () => {
  assert.equal(
    nextScheduleCopyName(
      { name: "Quarterly update" },
      [
        { name: "Quarterly update" },
        { name: "1-Quarterly update" },
        { name: "2-Quarterly update" },
      ],
    ),
    "3-Quarterly update",
  );
});

test("increments when copying an already numbered schedule", () => {
  assert.equal(
    nextScheduleCopyName(
      { name: "1-Quarterly update" },
      [{ name: "Quarterly update" }, { name: "1-Quarterly update" }],
    ),
    "2-Quarterly update",
  );
});

test("matches copy names without regard to case", () => {
  assert.equal(
    nextScheduleCopyName(
      { name: "Quarterly update" },
      [{ name: "quarterly update" }, { name: "1-QUARTERLY UPDATE" }],
    ),
    "2-Quarterly update",
  );
});
