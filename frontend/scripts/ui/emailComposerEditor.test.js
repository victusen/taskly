import assert from "node:assert/strict";
import test from "node:test";
import {
  getNextTemplateVariableName,
  getTemplateGenerationRequest,
} from "./emailComposerEditor.js";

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

test("uses the textarea prompt for the first generated template", () => {
  assert.deepEqual(
    getTemplateGenerationRequest({ editorContent: "Write a welcome email." }),
    {
      description: "Write a welcome email.",
      currentTemplate: "",
    },
  );
});

test("regenerates a fresh alternative from the existing textarea template", () => {
  const template = "<p>Hello {{first_name}}</p>";
  const request = getTemplateGenerationRequest({
    editorContent: template,
    previousTemplate: template,
    editorContainsTemplate: true,
  });

  assert.equal(request.currentTemplate, template);
  assert.match(request.description, /fresh, distinct variation/i);
});

test("uses plain textarea text as a refinement prompt for the previous template", () => {
  const template = "<p>Hello {{first_name}}</p>";
  assert.deepEqual(
    getTemplateGenerationRequest({
      editorContent: "Make the greeting warmer.",
      previousTemplate: template,
    }),
    {
      description: "Make the greeting warmer.",
      currentTemplate: template,
    },
  );
});

test("uses text appended after the template as the refinement prompt", () => {
  const template = "<p>Hello {{first_name}}</p>";
  assert.deepEqual(
    getTemplateGenerationRequest({
      editorContent: `${template}\n\nMake the greeting warmer.`,
      previousTemplate: template,
      editorContainsTemplate: true,
    }),
    {
      description: "Make the greeting warmer.",
      currentTemplate: template,
    },
  );
});

test("regenerates from the previous template when the textarea prompt is empty", () => {
  const template = "<p>Hello {{first_name}}</p>";
  const request = getTemplateGenerationRequest({
    editorContent: " ",
    previousTemplate: template,
  });

  assert.equal(request.currentTemplate, template);
  assert.match(request.description, /fresh, distinct variation/i);
});
