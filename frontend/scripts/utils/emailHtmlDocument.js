export const EMAIL_HTML_DOCUMENT_ERROR =
  "Fix the HTML tag structure before saving. Every opening tag needs a matching closing tag in the correct order.";

const VOID_ELEMENTS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
  "meta", "param", "source", "track", "wbr",
]);
const RAW_TEXT_ELEMENTS = new Set(["script", "style", "textarea", "title"]);

function findTagEnd(source, start) {
  let quote = "";
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote) quote = "";
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === ">") {
      return index;
    }
  }
  return -1;
}

function findRawTextClose(source, tagName, start) {
  const lowerSource = source.toLowerCase();
  const closingPrefix = `</${tagName}`;
  let index = start;
  while ((index = lowerSource.indexOf(closingPrefix, index)) !== -1) {
    const boundary = source[index + closingPrefix.length];
    if (!boundary || boundary === ">" || /\s/.test(boundary)) return index;
    index += closingPrefix.length;
  }
  return -1;
}

export function validateEmailHtml(value) {
  const source = String(value ?? "").trim();
  if (!source) return { valid: false, message: "Write the email content before saving." };

  const openElements = [];
  let cursor = 0;
  while (cursor < source.length) {
    const rawTextTag = openElements[openElements.length - 1];
    if (RAW_TEXT_ELEMENTS.has(rawTextTag)) {
      const closingIndex = findRawTextClose(source, rawTextTag, cursor);
      if (closingIndex === -1) {
        return { valid: false, message: `Add the missing </${rawTextTag}> closing tag.` };
      }
      cursor = closingIndex;
    }

    const openIndex = source.indexOf("<", cursor);
    if (openIndex === -1) break;
    if (source.startsWith("<!--", openIndex)) {
      const commentEnd = source.indexOf("-->", openIndex + 4);
      if (commentEnd === -1) return { valid: false, message: "Close the HTML comment with -->." };
      cursor = commentEnd + 3;
      continue;
    }

    const nextCharacter = source[openIndex + 1];
    if (nextCharacter === "!" || nextCharacter === "?") {
      const declarationEnd = findTagEnd(source, openIndex + 2);
      if (declarationEnd === -1) return { valid: false, message: "Close the HTML declaration with >." };
      cursor = declarationEnd + 1;
      continue;
    }

    let nameStart = openIndex + 1;
    let isClosing = false;
    if (source[nameStart] === "/") {
      isClosing = true;
      nameStart += 1;
    }
    if (!/[A-Za-z]/.test(source[nameStart] || "")) {
      cursor = openIndex + 1;
      continue;
    }

    let nameEnd = nameStart + 1;
    while (/[A-Za-z0-9:-]/.test(source[nameEnd] || "")) nameEnd += 1;
    const tagName = source.slice(nameStart, nameEnd).toLowerCase();
    const tagEnd = findTagEnd(source, nameEnd);
    if (tagEnd === -1) return { valid: false, message: `Complete the opening <${tagName}> tag.` };

    if (isClosing) {
      const openTag = openElements.pop();
      if (openTag !== tagName) {
        if (openTag) openElements.push(openTag);
        const detail = openTag
          ? `Close <${openTag}> before </${tagName}>.`
          : `There is no matching opening <${tagName}> tag.`;
        return { valid: false, message: detail };
      }
    } else {
      let lastCharacter = tagEnd - 1;
      while (lastCharacter >= nameEnd && /\s/.test(source[lastCharacter])) lastCharacter -= 1;
      const selfClosing = source[lastCharacter] === "/";
      if (!selfClosing && !VOID_ELEMENTS.has(tagName)) openElements.push(tagName);
    }
    cursor = tagEnd + 1;
  }

  if (openElements.length) {
    return {
      valid: false,
      message: `Add the missing </${openElements[openElements.length - 1]}> closing tag.`,
    };
  }
  return { valid: true, message: "" };
}
