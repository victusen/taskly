import sanitizeHtml from "sanitize-html";
import postcss from "postcss";
import { randomUUID } from "node:crypto";

/*
 * Cleans the HTML that the email editor produces, before it is stored or sent.
 * Only the tags and attributes listed here survive. Everything else is removed:
 * script, iframe, form, event attributes such as onclick, and javascript: links.
 */

const SAFE_STYLE_VALUE = /^(?!.*url\s*\()(?!.*expression\s*\()[#a-z0-9 ,.%()\-'""]+$/i;

const SAFE_STYLES = {
  color: [SAFE_STYLE_VALUE],
  "background-color": [SAFE_STYLE_VALUE],
  "font-size": [SAFE_STYLE_VALUE],
  "font-weight": [SAFE_STYLE_VALUE],
  "font-family": [SAFE_STYLE_VALUE],
  "text-align": [SAFE_STYLE_VALUE],
  "text-decoration": [SAFE_STYLE_VALUE],
  "line-height": [SAFE_STYLE_VALUE],
  padding: [SAFE_STYLE_VALUE],
  margin: [SAFE_STYLE_VALUE],
  width: [SAFE_STYLE_VALUE],
  height: [SAFE_STYLE_VALUE],
  border: [SAFE_STYLE_VALUE],
  "border-radius": [SAFE_STYLE_VALUE],
  display: [SAFE_STYLE_VALUE],
  "flex-direction": [SAFE_STYLE_VALUE],
  "justify-content": [SAFE_STYLE_VALUE],
  "align-items": [SAFE_STYLE_VALUE],
  gap: [SAFE_STYLE_VALUE],
  "max-width": [SAFE_STYLE_VALUE],
  "min-width": [SAFE_STYLE_VALUE],
  "vertical-align": [SAFE_STYLE_VALUE],
  "border-collapse": [SAFE_STYLE_VALUE],
  "border-spacing": [SAFE_STYLE_VALUE],
  "table-layout": [SAFE_STYLE_VALUE],
  "word-break": [SAFE_STYLE_VALUE],
  "overflow-wrap": [SAFE_STYLE_VALUE],
  "white-space": [SAFE_STYLE_VALUE],
};

const SAFE_CSS_PROPERTIES = new Set(Object.keys(SAFE_STYLES));
const SAFE_CSS_SELECTOR_PART = /^(?:[a-z][a-z0-9-]*|\.[a-z][a-z0-9_-]*|[a-z][a-z0-9-]*\.[a-z][a-z0-9_-]*)$/i;
const SAFE_MEDIA_QUERY = /^(?:(?:only\s+)?(?:screen|all)\s+and\s+)?\((?:max|min)-width\s*:\s*\d{1,4}(?:px|em|rem)\)$/i;

function isSafeSelector(selector) {
  return selector.split(",").every((group) =>
    group.trim().split(/\s+/).every((part) => SAFE_CSS_SELECTOR_PART.test(part))
  );
}

function sanitizeCssRules(container) {
  for (const node of [...(container.nodes || [])]) {
    if (node.type === "atrule") {
      if (node.name.toLowerCase() !== "media" ||
          !node.params.split(",").every((query) => SAFE_MEDIA_QUERY.test(query.trim()))) {
        node.remove();
        continue;
      }
      sanitizeCssRules(node);
      if (!node.nodes?.length) node.remove();
      continue;
    }

    if (node.type !== "rule" || !isSafeSelector(node.selector)) {
      node.remove();
      continue;
    }

    for (const declaration of [...(node.nodes || [])]) {
      if (
        declaration.type !== "decl" ||
        !SAFE_CSS_PROPERTIES.has(declaration.prop.toLowerCase()) ||
        !SAFE_STYLE_VALUE.test(declaration.value.trim())
      ) {
        declaration.remove();
      }
    }
    if (!node.nodes?.length) node.remove();
  }
}

function sanitizeStylesheet(css) {
  try {
    const root = postcss.parse(css);
    sanitizeCssRules(root);
    return root.toString().trim();
  } catch (error) {
    if (error?.name === "CssSyntaxError") return "";
    throw error;
  }
}

function extractSafeStyleBlocks(source) {
  const styles = new Map();
  const sanitizedSource = source
    .replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi, (_block, css) => {
      const safeCss = sanitizeStylesheet(css);
      if (!safeCss) return "";
      const placeholder = `TASKLYSAFEEMAILSTYLE${randomUUID().replaceAll("-", "")}END`;
      styles.set(placeholder, `<style>${safeCss}</style>`);
      return placeholder;
    })
    .replace(/<style\b[^>]*>[\s\S]*$/gi, "");
  return { sanitizedSource, styles };
}

const OPTIONS = {
  allowedTags: [
    "html", "body", "div", "span", "p", "br", "hr", "center",
    "h1", "h2", "h3", "h4", "strong", "b", "em", "i", "u",
    "ul", "ol", "li", "a", "img",
    "table", "thead", "tbody", "tr", "td", "th",
  ],
  allowedAttributes: {
    a: ["href", "target", "rel", "style"],
    img: ["src", "alt", "width", "height", "style"],
    "*": ["style", "class", "align", "valign", "width", "height", "bgcolor", "border", "cellpadding", "cellspacing"],
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesByTag: {},
  allowProtocolRelative: false,
  allowedStyles: { "*": SAFE_STYLES },
  nonTextTags: ["script", "style", "textarea", "option", "noscript", "iframe", "object", "embed"],
  transformTags: {
    /* Every link opens in a new tab and does not pass the referrer or window handle on. */
    a: (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, target: "_blank", rel: "noopener noreferrer" },
    }),
  },
};

export function cleanEmailHtml(raw) {
  const source = String(raw ?? "").trim();
  const isFullHtmlDocument = /^<!doctype\s+html\s*>\s*<html(?:\s|>)/i.test(source);
  const { sanitizedSource, styles } = extractSafeStyleBlocks(source);
  let cleaned = sanitizeHtml(sanitizedSource, OPTIONS).trim();
  for (const [placeholder, styleBlock] of styles) {
    cleaned = cleaned.replace(placeholder, styleBlock);
  }
  return isFullHtmlDocument && /^<html(?:\s|>)/i.test(cleaned)
    ? `<!DOCTYPE html>${cleaned}`
    : cleaned;
}

/* Plain text bodies: remove NUL bytes and outer spaces. */
export function cleanPlainText(raw) {
  return String(raw ?? "").replace(/\u0000/g, "").trim();
}