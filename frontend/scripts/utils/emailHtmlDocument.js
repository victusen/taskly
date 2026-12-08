export const EMAIL_HTML_DOCUMENT_ERROR =
  "Template must start with <!doctype html> and include an <html> element.";

export function isFullEmailHtmlDocument(value) {
  const source = String(value ?? "").trimStart();
  if (!/^<!doctype\s+html\s*>\s*<html(?:\s|>)/i.test(source)) return false;

  const document = new DOMParser().parseFromString(source, "text/html");
  return document.doctype?.name.toLowerCase() === "html"
    && document.documentElement?.localName === "html";
}
