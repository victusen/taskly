import {
  markGoogleSheetsRequiresReauth,
  markGoogleSheetsUsed,
  updateGoogleSheetsCredentials,
} from "./scheduleDatabaseService.js";
import { createGoogleOAuthClient } from "./googleOAuthService.js";
import { decryptJson } from "../utils/credentialCrypto.js";
import { LIMITS } from "./scheduleValidation.js";

export const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
export const MAX_SHEET_ROW = 1_000_000;
export const MAX_SHEET_RECIPIENTS = LIMITS.MAX_SHEET_RECIPIENTS;

const SPREADSHEET_ID_PATTERN = /^[A-Za-z0-9_-]{1,256}$/;
const COLUMN_PATTERN = /^[A-Z]{1,3}$/;

export class GoogleSheetsAccessError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function isSpreadsheetId(value) {
  return typeof value === "string" && SPREADSHEET_ID_PATTERN.test(value);
}

export async function createSpreadsheetWithHeaders(sheetsApi, title, headers) {
  const { data } = await sheetsApi.spreadsheets.create({
    requestBody: {
      properties: { title },
      sheets: [{
        properties: {
          title: "Recipients",
          gridProperties: { columnCount: Math.max(26, headers.length) },
        },
      }],
    },
    fields: "spreadsheetId,spreadsheetUrl,properties(title),sheets(properties(sheetId,title,index))",
  });
  const spreadsheetId = data?.spreadsheetId;
  const sheet = data?.sheets?.[0]?.properties;
  if (!isSpreadsheetId(spreadsheetId) || !Number.isSafeInteger(Number(sheet?.sheetId)) || !sheet?.title) {
    throw new GoogleSheetsAccessError(
      502,
      "GOOGLE_SHEET_CREATE_INCOMPLETE",
      "Google created a spreadsheet without returning its sheet details.",
    );
  }

  await sheetsApi.spreadsheets.values.update({
    spreadsheetId,
    range: "'Recipients'!A1",
    valueInputOption: "RAW",
    requestBody: { values: [headers.map((header) => header.trim())] },
  });

  return {
    id: spreadsheetId,
    name: data.properties?.title || title,
    url: data.spreadsheetUrl || null,
    sheet: { id: String(sheet.sheetId), title: sheet.title },
  };
}

export async function listAvailableSpreadsheets(driveApi, { search = "", pageToken = null } = {}) {
  const clauses = [
    "mimeType = 'application/vnd.google-apps.spreadsheet'",
    "trashed = false",
  ];
  const normalizedSearch = String(search || "").trim();
  if (normalizedSearch) {
    const escapedSearch = normalizedSearch.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    clauses.push(`name contains '${escapedSearch}'`);
  }

  const { data } = await driveApi.files.list({
    q: clauses.join(" and "),
    pageSize: 50,
    orderBy: "name",
    fields: "nextPageToken,files(id,name,modifiedTime,webViewLink)",
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
    ...(pageToken ? { pageToken } : {}),
  });
  if (!Array.isArray(data?.files)) {
    throw new GoogleSheetsAccessError(
      502,
      "GOOGLE_SHEETS_LIST_INVALID",
      "Google returned an invalid spreadsheet list.",
    );
  }

  const files = data.files.map((file) => {
    if (typeof file?.id !== "string" || !file.id || typeof file.name !== "string") {
      throw new GoogleSheetsAccessError(
        502,
        "GOOGLE_SHEETS_LIST_INVALID",
        "Google returned a spreadsheet without its required details.",
      );
    }
    return {
      id: file.id,
      name: file.name,
      modifiedTime: typeof file.modifiedTime === "string" ? file.modifiedTime : null,
      url: typeof file.webViewLink === "string" ? file.webViewLink : null,
    };
  });

  return {
    files,
    nextPageToken: typeof data.nextPageToken === "string" ? data.nextPageToken : null,
  };
}

export function isSheetRow(value) {
  return Number.isSafeInteger(Number(value)) && Number(value) >= 1 && Number(value) <= MAX_SHEET_ROW;
}

export function isColumnLetter(value) {
  if (typeof value !== "string" || !COLUMN_PATTERN.test(value)) return false;
  const index = [...value].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0);
  return index <= 16_384;
}

export function columnLetter(index) {
  let number = index + 1;
  let letter = "";
  while (number > 0) {
    const remainder = (number - 1) % 26;
    letter = String.fromCharCode(65 + remainder) + letter;
    number = Math.floor((number - 1) / 26);
  }
  return letter;
}

export async function getGoogleSheetsClient(connection) {
  let credentials;
  try {
    credentials = decryptJson(connection.credentials);
  } catch (error) {
    if (/BZADE_CREDENTIAL_ENCRYPTION_KEY/.test(error.message || "")) throw error;
    await markGoogleSheetsRequiresReauth(connection);
    throw new GoogleSheetsAccessError(
      409,
      "GOOGLE_REAUTH_REQUIRED",
      "Reconnect this Google Sheets account to restore spreadsheet access.",
    );
  }
  const grantedScopes = new Set(String(
    credentials.scope || connection.connection_config?.scopes?.join(" ") || "",
  ).split(/\s+/).filter(Boolean));

  if (!grantedScopes.has(DRIVE_FILE_SCOPE)) {
    await markGoogleSheetsRequiresReauth(connection);
    throw new GoogleSheetsAccessError(
      409,
      "GOOGLE_REAUTH_REQUIRED",
      "Reconnect this Google Sheets account and approve Google Drive file access.",
    );
  }
  if (!credentials.refresh_token) {
    await markGoogleSheetsRequiresReauth(connection);
    throw new GoogleSheetsAccessError(
      409,
      "GOOGLE_REAUTH_REQUIRED",
      "Reconnect this Google Sheets account to restore spreadsheet access.",
    );
  }

  const client = createGoogleOAuthClient();
  client.setCredentials(credentials);

  if (!credentials.access_token || Number(credentials.expiry_date || 0) <= Date.now() + 60_000) {
    let refreshed;
    try {
      ({ credentials: refreshed } = await client.refreshAccessToken());
    } catch (error) {
      if (
        error?.response?.data?.error === "invalid_grant" ||
        String(error?.message || "").toLowerCase().includes("invalid_grant")
      ) {
        await markGoogleSheetsRequiresReauth(connection);
        throw new GoogleSheetsAccessError(
          409,
          "GOOGLE_REAUTH_REQUIRED",
          "Google Sheets access has expired. Reconnect this Google account and try again.",
        );
      }
      throw error;
    }

    const nextCredentials = {
      ...credentials,
      ...refreshed,
      refresh_token: refreshed.refresh_token || credentials.refresh_token,
      scope: refreshed.scope || credentials.scope,
    };
    await updateGoogleSheetsCredentials(connection, nextCredentials);
    client.setCredentials(nextCredentials);
  }

  await markGoogleSheetsUsed(connection).catch((error) => {
    console.warn("[GOOGLE SHEETS] Could not update last_used_at:", error.message);
  });
  return client;
}

export function normalizeGoogleSheetsError(error) {
  if (error instanceof GoogleSheetsAccessError) return error;
  const status = Number(error?.response?.status || error?.status);
  const apiErrors = error?.response?.data?.error?.errors;
  const reasons = Array.isArray(apiErrors) ? apiErrors.map((item) => item.reason) : [];
  const denied = status === 404 || reasons.some((reason) => [
    "insufficientPermissions",
    "permissionDenied",
    "notFound",
    "forbidden",
  ].includes(reason));
  if (!denied) return error;

  const accessError = new GoogleSheetsAccessError(
    409,
    "SHEET_ACCESS_DENIED",
    "This Google Sheets account cannot access the selected spreadsheet. Share it with the connected Google account, then try again.",
  );
  accessError.permanent = true;
  return accessError;
}

export async function getSheetMetadata(sheetsApi, spreadsheetId, sheetId) {
  const { data } = await sheetsApi.spreadsheets.get({
    spreadsheetId,
    fields: "sheets(properties(sheetId,title,index))",
  });
  const sheet = (data.sheets || []).find(
    ({ properties }) => Number(properties?.sheetId) === Number(sheetId),
  );
  if (!sheet?.properties?.title) {
    const error = new GoogleSheetsAccessError(404, "SHEET_NOT_FOUND", "That sheet tab is no longer available.");
    error.permanent = true;
    throw error;
  }
  return sheet.properties;
}

const quoteSheetTitle = (title) => `'${String(title).replace(/'/g, "''")}'`;

function columnRange(title, column, startRow, endRow) {
  return `${quoteSheetTitle(title)}!${column}${startRow}:${column}${endRow || ""}`;
}

export async function getSpreadsheetColumns(sheetsApi, spreadsheetId, sheetId, headerRow) {
  const sheet = await getSheetMetadata(sheetsApi, spreadsheetId, sheetId);
  const { data } = await sheetsApi.spreadsheets.values.get({
    spreadsheetId,
    range: `${quoteSheetTitle(sheet.title)}!${headerRow}:${headerRow}`,
    majorDimension: "ROWS",
  });
  const headers = data.values?.[0] || [];
  return headers.map((header, index) => {
    const letter = columnLetter(index);
    const value = String(header ?? "").trim();
    return {
      letter,
      header: value || `Column ${letter}`,
    };
  });
}

export async function readSpreadsheetRecipients(sheetsApi, spreadsheetId, plan) {
  const sheet = await getSheetMetadata(sheetsApi, spreadsheetId, plan.sheet.id);
  const columns = [...new Set([plan.emailColumn, ...Object.values(plan.variableColumns || {})])];
  if (columns.some((column) => !isColumnLetter(column))) {
    throw new GoogleSheetsAccessError(400, "INVALID_COLUMN", "The spreadsheet column selection is invalid.");
  }

  const ranges = columns.map((column) =>
    columnRange(sheet.title, column, plan.startRow, plan.endRow),
  );
  const { data } = await sheetsApi.spreadsheets.values.batchGet({
    spreadsheetId,
    ranges,
    majorDimension: "ROWS",
  });
  const valueRanges = data.valueRanges || [];
  const valuesByColumn = new Map(columns.map((column, index) => [
    column,
    valueRanges[index]?.values || [],
  ]));
  const emailValues = valuesByColumn.get(plan.emailColumn) || [];
  const requestedRowCount = plan.endRow
    ? plan.endRow - plan.startRow + 1
    : emailValues.length;
  const recipients = [];

  for (let offset = 0; offset < requestedRowCount; offset += 1) {
    const email = String(emailValues[offset]?.[0] ?? "").trim().toLowerCase();
    if (!email) continue;

    recipients.push({
      rowNumber: plan.startRow + offset,
      email,
      values: Object.fromEntries(
        Object.entries(plan.variableColumns || {}).map(([name, column]) => [
          name,
          String(valuesByColumn.get(column)?.[offset]?.[0] ?? ""),
        ]),
      ),
    });

    if (recipients.length > MAX_SHEET_RECIPIENTS) {
      const error = new GoogleSheetsAccessError(
        400,
        "SHEET_RECIPIENT_LIMIT",
        `This range contains more than ${MAX_SHEET_RECIPIENTS} recipients. Narrow the selected rows and try again.`,
      );
      error.permanent = true;
      throw error;
    }
  }

  return recipients;
}
