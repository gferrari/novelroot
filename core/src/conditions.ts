/**
 * Safe condition language for the NovelRoot runtime.
 *
 * This is deliberately not JavaScript: no functions, property access,
 * assignment, side effects or arbitrary code. It only reads a typed variable
 * catalog and returns a boolean.
 */

export type ConditionType = "boolean" | "number" | "string";
export type ConditionValue = boolean | number | string;

export type ConditionExpression =
  | { kind: "literal"; value: ConditionValue }
  | { kind: "identifier"; name: string }
  | { kind: "not"; operand: ConditionExpression }
  | {
      kind: "binary";
      operator: "&&" | "||" | "==" | "!=" | ">=" | ">" | "<=" | "<";
      left: ConditionExpression;
      right: ConditionExpression;
    };

export type ConditionCatalog = Record<string, ConditionType>;

export type ConditionProblem = {
  code: "conditionSyntax" | "unknownVariable" | "conditionType";
  message: string;
};

export type ConditionAnalysis = {
  expression: ConditionExpression;
  type: ConditionType;
  identifiers: string[];
  problems: ConditionProblem[];
};

type TokenType =
  | "number"
  | "string"
  | "identifier"
  | "boolean"
  | "operator"
  | "leftParen"
  | "rightParen"
  | "end";

type Token = {
  type: TokenType;
  value: string;
  position: number;
};

const IDENTIFIER = /^[a-z][a-z0-9_]*$/;
const OPERATORS = ["&&", "||", "==", "!=", ">=", "<=", ">", "<", "!"] as const;

function conditionError(message: string, position?: number): Error {
  return new Error(position === undefined ? message : `${message} (posición ${position + 1})`);
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;

  while (index < source.length) {
    const char = source[index];
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }

    if (char === "(") {
      tokens.push({ type: "leftParen", value: char, position: index });
      index += 1;
      continue;
    }
    if (char === ")") {
      tokens.push({ type: "rightParen", value: char, position: index });
      index += 1;
      continue;
    }

    if (char === '"' || char === "'") {
      const quote = char;
      const start = index;
      index += 1;
      let value = "";
      let closed = false;
      while (index < source.length) {
        const current = source[index];
        if (current === "\\") {
          const next = source[index + 1];
          if (next === undefined) break;
          value += next === "n" ? "\n" : next;
          index += 2;
          continue;
        }
        if (current === quote) {
          index += 1;
          closed = true;
          break;
        }
        if (current === "\n" || current === "\r") {
          throw conditionError("La cadena no puede contener saltos de línea", start);
        }
        value += current;
        index += 1;
      }
      if (!closed) throw conditionError("Falta cerrar la cadena", start);
      tokens.push({ type: "string", value, position: start });
      continue;
    }

    if (/[0-9]/.test(char) || (char === "-" && /[0-9]/.test(source[index + 1] ?? ""))) {
      const start = index;
      if (source[index] === "-") index += 1;
      while (index < source.length && /[0-9]/.test(source[index])) index += 1;
      if (source[index] === ".") {
        index += 1;
        while (index < source.length && /[0-9]/.test(source[index])) index += 1;
      }
      const value = source.slice(start, index);
      if (!Number.isFinite(Number(value))) {
        throw conditionError("Número inválido", start);
      }
      tokens.push({ type: "number", value, position: start });
      continue;
    }

    if (/[A-Za-z_]/.test(char)) {
      const start = index;
      while (index < source.length && /[A-Za-z0-9_]/.test(source[index])) index += 1;
      const value = source.slice(start, index);
      if (!IDENTIFIER.test(value)) {
        throw conditionError(
          `Identificador inválido «${value}». Usá minúsculas, números y guiones bajos.`,
          start,
        );
      }
      if (value === "true" || value === "false") {
        tokens.push({ type: "boolean", value, position: start });
      } else {
        tokens.push({ type: "identifier", value, position: start });
      }
      continue;
    }

    const operator = OPERATORS.find((candidate) => source.startsWith(candidate, index));
    if (operator) {
      tokens.push({ type: "operator", value: operator, position: index });
      index += operator.length;
      continue;
    }

    throw conditionError(`Carácter no permitido «${char}»`, index);
  }

  tokens.push({ type: "end", value: "", position: source.length });
  return tokens;
}

class ConditionParser {
  private index = 0;
  private readonly tokens: readonly Token[];

  constructor(tokens: readonly Token[]) {
    this.tokens = tokens;
  }

  parse(): ConditionExpression {
    const expression = this.parseOr();
    if (this.peek().type !== "end") {
      throw conditionError("Sobra texto en la condición", this.peek().position);
    }
    return expression;
  }

  private peek(): Token {
    return this.tokens[this.index];
  }

  private consume(type?: TokenType, value?: string): Token {
    const token = this.peek();
    if (type && token.type !== type) throw conditionError("Se esperaba otro token", token.position);
    if (value && token.value !== value) throw conditionError("Se esperaba otro operador", token.position);
    this.index += 1;
    return token;
  }

  private parseOr(): ConditionExpression {
    let left = this.parseAnd();
    while (this.peek().type === "operator" && this.peek().value === "||") {
      this.consume("operator", "||");
      left = { kind: "binary", operator: "||", left, right: this.parseAnd() };
    }
    return left;
  }

  private parseAnd(): ConditionExpression {
    let left = this.parseEquality();
    while (this.peek().type === "operator" && this.peek().value === "&&") {
      this.consume("operator", "&&");
      left = { kind: "binary", operator: "&&", left, right: this.parseEquality() };
    }
    return left;
  }

  private parseEquality(): ConditionExpression {
    let left = this.parseComparison();
    while (
      this.peek().type === "operator" &&
      (this.peek().value === "==" || this.peek().value === "!=")
    ) {
      const operator = this.consume("operator").value as "==" | "!=";
      left = { kind: "binary", operator, left, right: this.parseComparison() };
    }
    return left;
  }

  private parseComparison(): ConditionExpression {
    let left = this.parseUnary();
    while (
      this.peek().type === "operator" &&
      [">=", ">", "<=", "<"].includes(this.peek().value)
    ) {
      const operator = this.consume("operator").value as ">=" | ">" | "<=" | "<";
      left = { kind: "binary", operator, left, right: this.parseUnary() };
    }
    return left;
  }

  private parseUnary(): ConditionExpression {
    if (this.peek().type === "operator" && this.peek().value === "!") {
      this.consume("operator", "!");
      return { kind: "not", operand: this.parseUnary() };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): ConditionExpression {
    const token = this.peek();
    if (token.type === "leftParen") {
      this.consume("leftParen");
      const expression = this.parseOr();
      this.consume("rightParen");
      return expression;
    }
    if (token.type === "boolean") {
      this.consume("boolean");
      return { kind: "literal", value: token.value === "true" };
    }
    if (token.type === "number") {
      this.consume("number");
      return { kind: "literal", value: Number(token.value) };
    }
    if (token.type === "string") {
      this.consume("string");
      return { kind: "literal", value: token.value };
    }
    if (token.type === "identifier") {
      this.consume("identifier");
      return { kind: "identifier", name: token.value };
    }
    throw conditionError("Falta un valor en la condición", token.position);
  }
}

export function parseCondition(source: string): ConditionExpression {
  if (!source.trim()) throw conditionError("La condición está vacía");
  return new ConditionParser(tokenize(source)).parse();
}

export function conditionIdentifiers(expression: ConditionExpression): string[] {
  const names = new Set<string>();
  const visit = (node: ConditionExpression): void => {
    if (node.kind === "identifier") names.add(node.name);
    else if (node.kind === "not") visit(node.operand);
    else if (node.kind === "binary") {
      visit(node.left);
      visit(node.right);
    }
  };
  visit(expression);
  return [...names];
}

function typeOf(expression: ConditionExpression, catalog: ConditionCatalog): ConditionType {
  if (expression.kind === "literal") {
    if (typeof expression.value === "boolean") return "boolean";
    if (typeof expression.value === "number") return "number";
    return "string";
  }
  if (expression.kind === "identifier") {
    const type = catalog[expression.name];
    if (!type) throw new TypeError(`unknown:${expression.name}`);
    return type;
  }
  if (expression.kind === "not") {
    const type = typeOf(expression.operand, catalog);
    if (type !== "boolean") throw new TypeError(`type:! requiere booleano, recibió ${type}`);
    return "boolean";
  }
  const left = typeOf(expression.left, catalog);
  const right = typeOf(expression.right, catalog);
  if (expression.operator === "&&" || expression.operator === "||") {
    if (left !== "boolean" || right !== "boolean") {
      throw new TypeError(`type:${expression.operator} requiere booleanos, recibió ${left} y ${right}`);
    }
    return "boolean";
  }
  if (expression.operator === "==" || expression.operator === "!=") {
    if (left !== right) {
      throw new TypeError(`type:${expression.operator} no puede comparar ${left} con ${right}`);
    }
    return "boolean";
  }
  if (left !== "number" || right !== "number") {
    throw new TypeError(`type:${expression.operator} requiere números, recibió ${left} y ${right}`);
  }
  return "boolean";
}

export function analyzeCondition(
  source: string,
  catalog: ConditionCatalog,
): ConditionAnalysis {
  const expression = parseCondition(source);
  const problems: ConditionProblem[] = [];
  let type: ConditionType = "boolean";
  try {
    type = typeOf(expression, catalog);
    if (type !== "boolean") {
      problems.push({
        code: "conditionType",
        message: `La condición debe ser booleana, no ${type}.`,
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.startsWith("unknown:")) {
      const name = message.slice("unknown:".length);
      problems.push({
        code: "unknownVariable",
        message: `La variable «${name}» no está declarada.`,
      });
      type = "boolean";
    } else if (message.startsWith("type:")) {
      problems.push({ code: "conditionType", message: message.slice(5) });
    } else {
      problems.push({ code: "conditionSyntax", message });
    }
  }
  return {
    expression,
    type,
    identifiers: conditionIdentifiers(expression),
    problems,
  };
}

export function validateCondition(
  source: string,
  catalog: ConditionCatalog,
): ConditionProblem[] {
  try {
    return analyzeCondition(source, catalog).problems;
  } catch (error) {
    return [{ code: "conditionSyntax", message: error instanceof Error ? error.message : String(error) }];
  }
}

export function evaluateCondition(
  expression: ConditionExpression,
  resolve: (name: string) => ConditionValue,
): ConditionValue {
  switch (expression.kind) {
    case "literal":
      return expression.value;
    case "identifier":
      return resolve(expression.name);
    case "not":
      return !Boolean(evaluateCondition(expression.operand, resolve));
    case "binary": {
      if (expression.operator === "&&") {
        return Boolean(evaluateCondition(expression.left, resolve)) &&
          Boolean(evaluateCondition(expression.right, resolve));
      }
      if (expression.operator === "||") {
        return Boolean(evaluateCondition(expression.left, resolve)) ||
          Boolean(evaluateCondition(expression.right, resolve));
      }
      const left = evaluateCondition(expression.left, resolve);
      const right = evaluateCondition(expression.right, resolve);
      switch (expression.operator) {
        case "==":
          return left === right;
        case "!=":
          return left !== right;
        case ">":
          return Number(left) > Number(right);
        case ">=":
          return Number(left) >= Number(right);
        case "<":
          return Number(left) < Number(right);
        case "<=":
          return Number(left) <= Number(right);
      }
    }
  }
}

/** A condition used by `unless:` is evaluated and negated without changing the source. */
export function evaluateUnless(
  expression: ConditionExpression,
  resolve: (name: string) => ConditionValue,
): boolean {
  return !Boolean(evaluateCondition(expression, resolve));
}

export function conditionType(
  expression: ConditionExpression,
  catalog: ConditionCatalog,
): ConditionType {
  return typeOf(expression, catalog);
}
