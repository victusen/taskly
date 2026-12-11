import assert from "node:assert/strict";
import test from "node:test";
import { getNextTemplateVariableName } from "./emailComposerEditor.js";

test("starts variable numbering at name1", () => {
  assert.equal(getNextTemplateVariableName(""), "{{name1}}");
});

test("uses the next number when prior variables exist", () => {
  assert.equal(
    getNextTemplateVariableName("<p>{{name1}}</p><p>{{name2}}</p>"),
    "{{name3}}",
  );
});

test("uses the first unused number when variables are not sequential", () => {
  assert.equal(
    getNextTemplateVariableName("<p>{{name1}}</p><p>{{name3}}</p>"),
    "{{name2}}",
  );
});

test("only treats complete variable tokens as already used", () => {
  assert.equal(getNextTemplateVariableName("<p>{{name10}}</p>"), "{{name1}}");
});

test("avoids reusing an existing legacy variable name", () => {
  assert.equal(getNextTemplateVariableName("<p>{name1}</p>"), "{{name2}}");
});
