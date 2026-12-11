import assert from "node:assert/strict";
import test from "node:test";

import {
  evaluateSheetOperation,
  inspectLegacyTemplateVariables,
  inspectTemplateVariables,
} from "./scheduleSheets.js";

test("inspects double-brace variables and triple-brace arithmetic", () => {
  const inspection = inspectTemplateVariables(
    "{literal} {{first_name}} {{{(balance + 5) * 2}}}",
  );
  assert.deepEqual(inspection.variables, ["first_name", "balance"]);
  assert.deepEqual(inspection.operations, [{
    expression: "(balance + 5) * 2",
    variables: ["balance"],
  }]);
});

test("only legacy version 1 inspection recognizes single-brace placeholders", () => {
  assert.deepEqual(inspectTemplateVariables("{first_name}").variables, []);
  assert.deepEqual(inspectLegacyTemplateVariables("{first_name}").variables, ["first_name"]);
});

test("arithmetic supports only the safe numeric grammar", () => {
  assert.equal(evaluateSheetOperation("(balance + 5) * 2", { balance: "7" }), 24);
  assert.throws(
    () => inspectTemplateVariables("{{{balance + fetch(1)}}}"),
    /valid arithmetic/,
  );
  assert.throws(
    () => inspectTemplateVariables("{{{balance + process.env.value}}}"),
    /valid arithmetic/,
  );
});
