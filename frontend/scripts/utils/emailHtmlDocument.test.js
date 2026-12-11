import assert from "node:assert/strict";
import test from "node:test";
import { validateEmailHtml } from "./emailHtmlDocument.js";

test("accepts nested markup without requiring a doctype or html wrapper", () => {
  assert.deepEqual(validateEmailHtml("<div><p>Hello <strong>there</strong></p><img src='hero.png'></div>"), {
    valid: true,
    message: "",
  });
});

test("rejects unclosed and misnested tags with a useful correction", () => {
  assert.match(validateEmailHtml("<div><p>Hello</div>").message, /Close <p> before <\/div>/);
  assert.match(validateEmailHtml("<section>Missing close").message, /missing <\/section>/i);
  assert.match(validateEmailHtml("<p>Extra close</p></div>").message, /no matching opening <div>/i);
});

test("ignores tag-like content in comments, raw text, and quoted attributes", () => {
  assert.equal(validateEmailHtml(
    '<!doctype html><html><head><style>.x { content: "<p>"; }</style></head><body><!-- <b> --><div title=">"><p>Hello</p></div></body></html>',
  ).valid, true);
});
