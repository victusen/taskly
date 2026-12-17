import assert from "node:assert/strict";
import { test } from "node:test";

import { LIMITS, validateScheduleInput } from "../services/scheduleValidation.js";
import {
  inspectLegacyTemplateVariables,
  inspectTemplateVariables,
  renderSheetTemplate,
} from "../services/sheetTemplate.js";

const now = new Date("2025-01-01T00:00:00.000Z");
const validPayload = () => ({
  project_id: "11111111-1111-4111-8111-111111111111",
  email_connection_id: "22222222-2222-4222-8222-222222222222",
  name: "January update",
  schedule_type: "one_time",
  scheduled_for: "2025-01-02T09:00:00",
  config: {
    recipients: [],
    subject: "Hello {{first_name}}",
    body: "<p>Your balance is {{{balance + 5}}}</p>",
    body_type: "html",
    spreadsheet: {
      connection_id: "33333333-3333-4333-8333-333333333333",
      file: { id: "spreadsheet_123", name: "Clients" },
      sheet: { id: "0", title: "Sheet1" },
      headerRow: 1,
      startRow: 2,
      endRow: null,
      emailColumn: "A",
      variableColumns: { first_name: "B", balance: "C" },
    },
  },
});

test("valid spreadsheet schedules preserve selected columns and allow 500 recipients", () => {
  const result = validateScheduleInput(validPayload(), now);

  assert.deepEqual(result.config.recipients, []);
  assert.equal(result.config.spreadsheet.emailColumn, "A");
  assert.deepEqual(result.config.spreadsheet.variableColumns, {
    first_name: "B",
    balance: "C",
  });
  assert.equal(result.config.spreadsheet.endRow, null);
  assert.deepEqual(result.config.recipient_source, {
    type: "database",
    provider: "google_sheets",
    connection_id: "33333333-3333-4333-8333-333333333333",
  });
});

test("spreadsheet schedules require an independent Google Sheets connection", () => {
  const payload = validPayload();
  delete payload.config.spreadsheet.connection_id;
  assert.throws(
    () => validateScheduleInput(payload, now),
    (error) => Boolean(error.fieldErrors.spreadsheet),
  );
});

test("spreadsheet schedules require mappings for every template variable", () => {
  const payload = validPayload();
  delete payload.config.spreadsheet.variableColumns.balance;

  assert.throws(
    () => validateScheduleInput(payload, now),
    (error) => Boolean(error.fieldErrors.spreadsheet),
  );
});

test("new schedules do not interpret single-brace text as variables", () => {
  const payload = validPayload();
  payload.config.subject = "Hello {first_name}";
  payload.config.body = "<p>Your balance is {balance + 5}</p>";
  assert.throws(
    () => validateScheduleInput(payload, now),
    (error) => /Use each selected variable/.test(error.fieldErrors.spreadsheet),
  );
});

test("version 1 schedules retain legacy placeholder rendering", () => {
  const payload = validPayload();
  payload.config.spreadsheet.version = 1;
  payload.config.subject = "Hello {first_name}";
  payload.config.body = "<p>Your balance is {balance + 5}</p>";
  const result = validateScheduleInput(payload, now);
  assert.equal(result.config.spreadsheet.version, 1);
  assert.equal(
    renderSheetTemplate("{first_name}: {balance + 5}", {
      first_name: "Ada",
      balance: "7",
    }, { legacySingleBraces: true }),
    "Ada: 12",
  );
});

test("spreadsheet schedules preserve normalized Cc and Bcc recipients", () => {
  const payload = validPayload();
  payload.config.cc = ["  Team@Example.com "];
  payload.config.bcc = [" archive@example.com "];

  const result = validateScheduleInput(payload, now);

  assert.deepEqual(result.config.cc, ["team@example.com"]);
  assert.deepEqual(result.config.bcc, ["archive@example.com"]);
});

test("copy recipients reject duplicates, overlap, and excess addresses", () => {
  const duplicate = validPayload();
  duplicate.config.cc = ["team@example.com", "TEAM@example.com"];
  assert.throws(() => validateScheduleInput(duplicate, now), (error) => Boolean(error.fieldErrors.cc));

  const overlap = validPayload();
  delete overlap.config.spreadsheet;
  overlap.config.recipients = ["team@example.com"];
  overlap.config.cc = ["team@example.com"];
  assert.throws(() => validateScheduleInput(overlap, now), (error) => Boolean(error.fieldErrors.cc));

  const tooMany = validPayload();
  tooMany.config.bcc = Array.from(
    { length: LIMITS.MAX_COPY_RECIPIENTS + 1 },
    (_, index) => `person${index}@example.com`,
  );
  assert.throws(() => validateScheduleInput(tooMany, now), (error) => Boolean(error.fieldErrors.cc));
});

test("spreadsheet schedules reject mixed direct recipients, oversized ranges, and send-now", () => {
  const mixed = validPayload();
  mixed.config.recipients = ["person@example.com"];
  assert.throws(() => validateScheduleInput(mixed, now), (error) => Boolean(error.fieldErrors.recipients));

  const oversized = validPayload();
  oversized.config.spreadsheet.endRow = LIMITS.MAX_SHEET_RECIPIENTS + 2;
  assert.throws(() => validateScheduleInput(oversized, now), (error) => Boolean(error.fieldErrors.spreadsheet));

  const immediate = validPayload();
  immediate.schedule_type = "immediate";
  delete immediate.scheduled_for;
  assert.throws(() => validateScheduleInput(immediate, now), (error) => Boolean(error.fieldErrors.spreadsheet));
  const readyToSend = validateScheduleInput(immediate, now, { allowImmediateSpreadsheet: true });
  assert.deepEqual(readyToSend.config.recipients, []);
  assert.deepEqual(readyToSend.config.recipient_source, {
    type: "database",
    provider: "google_sheets",
    connection_id: "33333333-3333-4333-8333-333333333333",
  });
});

test("spreadsheet substitutions escape HTML values and evaluate arithmetic safely", () => {
  assert.equal(
    renderSheetTemplate("<p>{{first_name}}: {{{balance + 5}}}</p>", {
      first_name: "<script>",
      balance: "7",
    }, { html: true }),
    "<p>&lt;script&gt;: 12</p>",
  );
  assert.throws(
    () => renderSheetTemplate("{{{balance / 0}}}", { balance: "7" }),
    /divide by zero/,
  );
  assert.equal(
    renderSheetTemplate("{first_name} {{first_name}} {{{(balance + 5) * 2}}}", {
      first_name: "Ada",
      balance: "7",
    }),
    "{first_name} Ada 24",
  );
});

test("template inspection only recognizes double and triple brace syntax", () => {
  assert.deepEqual(
    inspectTemplateVariables("{literal} {{first_name}} {{{balance * 2}}}"),
    ["first_name", "balance"],
  );
  assert.deepEqual(inspectLegacyTemplateVariables("{first_name}"), ["first_name"]);
  assert.throws(
    () => inspectTemplateVariables("{{{amount + fetch(1)}}}"),
    /valid arithmetic expression/,
  );
  assert.throws(
    () => inspectTemplateVariables("{{{amount + process.env.value}}}"),
    /unsupported characters|valid arithmetic expression/,
  );
});
