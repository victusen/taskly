const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const OPERATION = /^[A-Za-z0-9_+\-*/().\s]+$/;
const PLACEHOLDER = /\{\{\{([^{}]*)\}\}\}|\{\{([^{}]*)\}\}/g;

function operationVariables(expression) {
  if (!OPERATION.test(expression) || !/[+\-*/]/.test(expression)) return [];
  return [...new Set(expression.match(/[A-Za-z_][A-Za-z0-9_]*/g) || [])];
}

function addOperation(expression, variables, operations) {
  const operands = operationVariables(expression);
  if (!OPERATION.test(expression) || !/[+\-*/]/.test(expression)) {
    throw new Error("Use triple braces for arithmetic, such as {{{amount * 2}}}.");
  }
  try {
    evaluateSheetOperation(expression, Object.fromEntries(operands.map((name) => [name, 1])));
  } catch {
    throw new Error("Use a valid arithmetic expression with numbers, mapped variables, and +, -, *, /, or parentheses.");
  }
  operands.forEach((operand) => variables.add(operand));
  operations.push({ expression, variables: operands });
}

function inspectTokens(parts, { legacySingleBraces = false } = {}) {
  const tokens = new Set();
  const variables = new Set();
  const operations = [];

  for (const part of parts) {
    const source = String(part || "");
    let remaining = source.replace(PLACEHOLDER, (placeholder, rawExpression, rawVariable) => {
      if (rawExpression !== undefined) {
        const expression = rawExpression.trim();
        tokens.add(`{{{${expression}}}}`);
        addOperation(expression, variables, operations);
      } else {
        const variable = rawVariable.trim();
        if (!VARIABLE_NAME.test(variable)) {
          throw new Error("Use {{variable_name}} for spreadsheet values.");
        }
        tokens.add(`{{${variable}}}`);
        variables.add(variable);
      }
      return " ".repeat(placeholder.length);
    });

    if (legacySingleBraces) {
      const mutable = remaining.split("");
      const legacyPlaceholders = [...remaining.matchAll(/\{([^{}]+)\}/g)];
      for (const match of legacyPlaceholders) {
        const start = match.index;
        const end = start + match[0].length;
        if (remaining[start - 1] === "{" || remaining[end] === "}") continue;
        const token = match[1].trim();
        if (VARIABLE_NAME.test(token)) {
          tokens.add(`{${token}}`);
          variables.add(token);
        } else if (operationVariables(token).length) {
          tokens.add(`{${token}}`);
          addOperation(token, variables, operations);
        }
        for (let index = start; index < end; index += 1) mutable[index] = " ";
      }
      remaining = mutable.join("");
    }

    if (remaining.includes("{{") || remaining.includes("}}")) {
      throw new Error("Use {{variable_name}} or {{{safe arithmetic}}} with matching braces.");
    }
  }

  return {
    tokens: [...tokens],
    variables: [...variables],
    operations,
  };
}

export function inspectTemplateVariables(...parts) {
  return inspectTokens(parts).variables;
}

export function inspectLegacyTemplateVariables(...parts) {
  return inspectTokens(parts, { legacySingleBraces: true }).variables;
}

export function evaluateSheetOperation(expression, values) {
  if (!OPERATION.test(expression)) throw new Error("This operation contains unsupported characters.");

  const tokens = expression.match(/[A-Za-z_][A-Za-z0-9_]*|\d+(?:\.\d+)?|[()+\-*/]/g) || [];
  if (tokens.join("") !== expression.replace(/\s+/g, "")) {
    throw new Error("This operation is not valid.");
  }

  let index = 0;
  const parsePrimary = () => {
    const token = tokens[index++];
    if (token === "(") {
      const value = parseExpression();
      if (tokens[index++] !== ")") throw new Error("This operation has mismatched parentheses.");
      return value;
    }
    if (token === "+" || token === "-") {
      const value = parsePrimary();
      return token === "-" ? -value : value;
    }
    const value = VARIABLE_NAME.test(token || "") ? Number(values[token]) : Number(token);
    if (!Number.isFinite(value)) throw new Error(`Add a numeric value for ${token || "this operation"}.`);
    return value;
  };
  const parseTerm = () => {
    let value = parsePrimary();
    while (tokens[index] === "*" || tokens[index] === "/") {
      const operator = tokens[index++];
      const right = parsePrimary();
      if (operator === "/" && right === 0) throw new Error("An operation cannot divide by zero.");
      value = operator === "*" ? value * right : value / right;
    }
    return value;
  };
  const parseExpression = () => {
    let value = parseTerm();
    while (tokens[index] === "+" || tokens[index] === "-") {
      const operator = tokens[index++];
      const right = parseTerm();
      value = operator === "+" ? value + right : value - right;
    }
    return value;
  };

  if (!tokens.length) throw new Error("Enter a valid operation.");
  const result = parseExpression();
  if (index !== tokens.length || !Number.isFinite(result)) throw new Error("This operation is not valid.");
  return result;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

export function renderSheetTemplate(template, values, { html = false, legacySingleBraces = false } = {}) {
  const tokenPattern = legacySingleBraces
    ? /\{\{\{([^{}]+)\}\}\}|\{\{([^{}]+)\}\}|\{([^{}]+)\}/g
    : /\{\{\{([^{}]+)\}\}\}|\{\{([^{}]+)\}\}/g;
  return String(template || "").replace(tokenPattern, (placeholder, rawExpression, rawVariable, legacyToken) => {
    if (legacySingleBraces && legacyToken !== undefined) {
      const legacy = legacyToken.trim();
      if (Object.hasOwn(values, legacy)) {
        const value = String(values[legacy] ?? "");
        return html ? escapeHtml(value) : value;
      }
      if (operationVariables(legacy).length) {
        const value = String(evaluateSheetOperation(legacy, values));
        return html ? escapeHtml(value) : value;
      }
      return placeholder;
    }
    if (rawVariable !== undefined) {
      const variable = rawVariable.trim();
      if (!Object.hasOwn(values, variable)) return placeholder;
      const value = String(values[variable] ?? "");
      return html ? escapeHtml(value) : value;
    }
    if (rawExpression !== undefined) {
      const expression = rawExpression.trim();
      const value = String(evaluateSheetOperation(expression, values));
      return html ? escapeHtml(value) : value;
    }
    return placeholder;
  });
}
