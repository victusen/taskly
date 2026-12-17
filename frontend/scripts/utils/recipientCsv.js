const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]{1,64}@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const EMAIL_HEADER_PATTERN = /^(?:(?:to|recipient) )?e ?mail(?: address(?:es)?|s)?$/;

function parseCsvRows(source) {
  const text = String(source).replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  let quoteClosed = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (inQuotes) {
      if (character !== '"') {
        field += character;
      } else if (text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        inQuotes = false;
        quoteClosed = true;
      }
      continue;
    }

    if (quoteClosed) {
      if (character === ",") {
        row.push(field);
        field = "";
        quoteClosed = false;
      } else if (character === "\r" || character === "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
        quoteClosed = false;
        if (character === "\r" && text[index + 1] === "\n") index += 1;
      } else if (!/\s/.test(character)) {
        throw new Error("The CSV file has invalid quote formatting.");
      }
      continue;
    }

    if (character === '"') {
      if (field.length) throw new Error("The CSV file has invalid quote formatting.");
      inQuotes = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\r" || character === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      if (character === "\r" && text[index + 1] === "\n") index += 1;
    } else {
      field += character;
    }
  }

  if (inQuotes) throw new Error("The CSV file has an unclosed quoted field.");
  if (row.length || field || quoteClosed) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function normalizeHeader(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function isEmailAddress(value) {
  return EMAIL_PATTERN.test(value);
}

function uniqueAddresses(values) {
  const addresses = [];
  const seen = new Set();
  for (const value of values) {
    const address = String(value || "").trim().toLowerCase();
    if (!address) continue;
    if (!isEmailAddress(address)) {
      throw new Error("The CSV contains an invalid email address.");
    }
    if (!seen.has(address)) {
      seen.add(address);
      addresses.push(address);
    }
  }
  if (!addresses.length) throw new Error("No email addresses were found in the CSV.");
  return addresses;
}

export function parseRecipientCsv(source) {
  const rows = parseCsvRows(source);
  if (!rows.length) throw new Error("The CSV file is empty.");

  const emailColumn = rows[0].findIndex((value) =>
    EMAIL_HEADER_PATTERN.test(normalizeHeader(value)),
  );
  if (emailColumn >= 0) {
    return uniqueAddresses(rows.slice(1).map((row) => row[emailColumn]));
  }

  const columnCount = rows.reduce((maximum, currentRow) => Math.max(maximum, currentRow.length), 0);
  const columnCounts = Array.from({ length: columnCount }, () => 0);
  rows.forEach((currentRow) => {
    currentRow.forEach((value, index) => {
      if (isEmailAddress(String(value || "").trim())) columnCounts[index] += 1;
    });
  });
  const bestCount = columnCounts.reduce((maximum, count) => Math.max(maximum, count), 0);
  if (!bestCount) throw new Error("No email addresses were found in the CSV.");
  const matchingColumns = columnCounts
    .map((count, index) => count === bestCount ? index : -1)
    .filter((index) => index >= 0);
  if (matchingColumns.length > 1) {
    throw new Error("The CSV has multiple possible email columns. Add an Email header and try again.");
  }

  const emailValues = rows.map((row) => row[matchingColumns[0]] || "")
    .filter((value) => isEmailAddress(String(value).trim()));
  return uniqueAddresses(emailValues);
}
