import assert from "node:assert/strict";
import { test } from "node:test";

import { requireJsonContentType } from "../middleware/requireJsonContentType.js";

function createResponse() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test("requires application/json and gives a helpful error when the header is missing", () => {
  const response = createResponse();
  const request = {
    is: () => null,
    get: () => undefined,
  };
  let nextCalled = false;

  requireJsonContentType(request, response, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(response.statusCode, 415);
  assert.equal(response.body.code, "UNSUPPORTED_CONTENT_TYPE");
  assert.match(response.body.message, /header is required/i);
  assert.match(response.body.message, /application\/json/);
});

test("rejects non-JSON content types and allows JSON with charset parameters", () => {
  const unsupportedResponse = createResponse();
  requireJsonContentType({
    is: () => false,
    get: () => "text/plain",
  }, unsupportedResponse, () => {
    assert.fail("Unsupported content type must not reach the API handler.");
  });
  assert.equal(unsupportedResponse.statusCode, 415);
  assert.match(unsupportedResponse.body.message, /accepts application\/json only/i);

  const acceptedResponse = createResponse();
  let nextCalled = false;
  requireJsonContentType({
    is: (type) => type === "application/json",
    get: () => "application/json; charset=utf-8",
  }, acceptedResponse, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
  assert.equal(acceptedResponse.statusCode, null);
});
