export type Expression =
  | { kind: "literal"; value: string | number | boolean | null }
  | { kind: "string"; source: string }
  | { kind: "name"; name: string }
  | { kind: "member"; base?: Expression; name: string }
  | { kind: "array"; items: Expression[] }
  | { kind: "index"; base: Expression; index: Expression }
  | { kind: "binary"; operator: string; left: Expression; right: Expression }
  | { kind: "conditional"; test: Expression; yes: Expression; no: Expression }
  | { kind: "closure"; parameters: string[]; body: Statement[] }
  | { kind: "call"; callee: Expression; args: Argument[] };

export type Argument = { label?: string; value: Expression };
export type Statement =
  | { kind: "expression"; value: Expression }
  | { kind: "bind"; name: string; value: Expression }
  | { kind: "return"; value?: Expression }
  | { kind: "if"; test: Expression; binding?: string; yes: Statement[]; no: Statement[] }
  | { kind: "guard"; test: Expression; failure: Statement[] };
export type Property = {
  name: string; attributes: string[]; isStatic: boolean; value?: Expression; body?: Statement[];
};
export type Declaration = {
  name: string; kind: "struct" | "class" | "enum" | "extension";
  properties: Property[]; methods: Map<string, { parameters: string[]; body: Statement[] }>;
};

const precedence = new Map([
  ["=", 1], ["+=", 1], ["-=", 1], ["?", 2], ["??", 3], ["==", 4], ["!=", 4],
  [">", 5], ["<", 5], [">=", 5], ["<=", 5], ["+", 6], ["-", 6], ["*", 7], ["/", 7],
]);
const modifiers = new Set(["private", "fileprivate", "public", "internal", "final", "static"]);
const identifier = /^[A-Za-z_$][\w$]*$/;
const tokenPattern = /\/\/[^\r\n]*|"(?:[^"\\]|\\.)*"|\\\.[A-Za-z_]\w*|\$?[A-Za-z_][\w$]*|\$\d+|\d+(?:\.\d+)?|\?\?|==|!=|>=|<=|\+=|-=|->|\r?\n|[^\S\r\n]+|[{}()\[\].,:?=!+\-*/<>@#]/gy;

function lex(source: string) {
  const scanner = new RegExp(tokenPattern);
  const tokens: string[] = [];
  let offset = 0;
  while (offset < source.length) {
    scanner.lastIndex = offset;
    const match = scanner.exec(source);
    if (!match) throw new Error("Unsupported Swift token near " + source.slice(offset, offset + 18));
    const token = match[0];
    offset = scanner.lastIndex;
    if (token.endsWith("\n")) tokens.push("\n");
    else if (token.trim() && !token.startsWith("//")) tokens.push(token);
  }
  return tokens;
}

class Parser {
  private cursor = 0;
  private depth = 0;
  constructor(private readonly tokens: string[]) {}
  private peek() { return this.tokens[this.cursor] ?? ""; }
  private take() {
    const value = this.peek();
    if (!value) throw new Error("Unexpected end of Swift source");
    this.cursor++;
    return value;
  }
  private eat(token: string) {
    if (this.peek() !== token) return false;
    this.cursor++;
    return true;
  }
  private need(token: string) {
    if (!this.eat(token)) throw new Error(`Expected '${token}' near '${this.peek()}'`);
  }
  private name() {
    const token = this.take();
    if (!identifier.test(token)) throw new Error(`Expected a Swift identifier near '${token}'`);
    return token;
  }
  private lines() { while (this.eat("\n")) { /* whitespace */ } }
  private until(stops: string[]) {
    const result: string[] = [];
    while (this.peek() && !stops.includes(this.peek())) result.push(this.take());
    return result;
  }
  private balanced(end: string) {
    let depth = 1;
    const start = end === ")" ? "(" : "{";
    while (depth) {
      const token = this.take();
      if (token === end) depth--;
      if (token === start) depth++;
    }
  }
  private attributes() {
    const names: string[] = [];
    let isStatic = false;
    while (this.peek() === "@" || modifiers.has(this.peek())) {
      if (this.eat("@")) {
        names.push(this.name());
        if (this.eat("(")) {
          if (this.peek() === "\\.dismiss") names.push(this.take());
          this.balanced(")");
        }
      } else {
        const modifier = this.take();
        isStatic ||= modifier === "static";
        if (this.eat("(")) this.balanced(")");
      }
      this.lines();
    }
    return { attributes: names, isStatic };
  }

  declarations(): Declaration[] {
    const result: Declaration[] = [];
    this.lines();
    while (this.peek()) {
      this.attributes();
      const kind = this.take();
      if (kind === "import") this.until(["\n"]);
      else if (kind === "#") {
        this.need("Preview");
        this.need("{");
        this.balanced("}");
      } else if (kind === "class" || kind === "struct" || kind === "enum" || kind === "extension") {
        const name = this.name();
        this.until(["{"]);
        this.need("{");
        const properties: Property[] = [];
        const methods: Declaration["methods"] = new Map();
        this.lines();
        while (!this.eat("}")) {
          const modifiers = this.attributes();
          const member = this.take();
          const memberName = this.name();
          if (member === "var" || member === "let") {
            if (this.eat(":")) this.until(["=", "{", "\n", "}"]);
            const value = this.eat("=") ? this.expression() : undefined;
            const body = this.peek() === "{" ? this.block() : undefined;
            properties.push({ name: memberName, ...modifiers, value, body });
          } else if (member === "func") {
            this.need("(");
            const parameters: string[] = [];
            while (!this.eat(")")) {
              const names = this.until([":"]);
              this.need(":");
              const parameter = names.at(-1);
              if (!parameter || !identifier.test(parameter)) throw new Error("Unsupported function parameter");
              parameters.push(parameter);
              this.until([",", ")"]);
              this.eat(",");
            }
            this.until(["{"]);
            methods.set(memberName, { parameters, body: this.block() });
          } else throw new Error(`Unsupported Swift member '${member}'`);
          this.lines();
        }
        result.push({ name, kind, properties, methods });
      } else throw new Error(`Unsupported Swift declaration '${kind}'`);
      this.lines();
    }
    return result;
  }

  private block() {
    this.need("{");
    return this.statements();
  }
  private statements(): Statement[] {
    const result: Statement[] = [];
    this.lines();
    while (!this.eat("}")) {
      if (this.eat("let") || this.eat("var")) {
        const name = this.name();
        if (this.eat(":")) this.until(["="]);
        this.need("=");
        result.push({ kind: "bind", name, value: this.expression() });
      } else if (this.eat("return")) {
        result.push({ kind: "return", value: ["\n", "}"].includes(this.peek()) ? undefined : this.expression() });
      } else if (this.eat("if")) {
        const binding = this.eat("let") ? this.name() : undefined;
        if (binding) this.need("=");
        const test = this.expression(1, false);
        const yes = this.block();
        const no = this.eat("else") ? this.block() : [];
        result.push({ kind: "if", test, binding, yes, no });
      } else if (this.eat("guard")) {
        const test = this.expression(1, false);
        this.need("else");
        result.push({ kind: "guard", test, failure: this.block() });
      } else result.push({ kind: "expression", value: this.expression() });
      this.lines();
    }
    return result;
  }

  private closure(): Expression {
    this.need("{");
    const parameters: string[] = [];
    const start = this.cursor;
    while (identifier.test(this.peek())) {
      parameters.push(this.name());
      if (!this.eat(",")) break;
    }
    if (!this.eat("in")) {
      this.cursor = start;
      parameters.length = 0;
    }
    return { kind: "closure", parameters, body: this.statements() };
  }
  private commaList<T>(end: string, read: () => T): T[] {
    const result: T[] = [];
    this.lines();
    while (!this.eat(end)) {
      result.push(read());
      this.lines();
      if (!this.eat(",")) {
        this.need(end);
        break;
      }
      this.lines();
    }
    return result;
  }
  private argument(): Argument {
    const label = this.tokens[this.cursor + 1] === ":" ? this.name() : undefined;
    if (label) this.need(":");
    return { label, value: this.expression() };
  }
  private atom(): Expression {
    const token = this.peek();
    if (token === "{") return this.closure();
    this.take();
    if (token === ".") return { kind: "member", name: this.name() };
    if (token === "[") return { kind: "array", items: this.commaList("]", () => this.expression()) };
    if (token.startsWith('"')) return { kind: "string", source: token.slice(1, -1) };
    if (token.startsWith("\\.")) return { kind: "name", name: token.slice(2) };
    if (/^\d/.test(token)) return { kind: "literal", value: Number(token) };
    if (token === "true" || token === "false" || token === "nil") {
      return { kind: "literal", value: token === "nil" ? null : token === "true" };
    }
    if (identifier.test(token)) return { kind: "name", name: token };
    throw new Error(`Unsupported Swift expression near '${token}'`);
  }
  expression(min = 1, trailing = true): Expression {
    if (++this.depth > 64) throw new Error("Swift expression is too deeply nested");
    try {
      let left = this.atom();
      while (this.peek()) {
        const beforeNewlines = this.cursor;
        if (this.peek() === "\n") {
          this.lines();
          if (this.peek() !== ".") { this.cursor = beforeNewlines; break; }
        }
        if (this.peek() === "?" && this.tokens[this.cursor + 1] === ".") this.take();
        if (this.eat(".")) left = { kind: "member", base: left, name: this.name() };
        else if (this.eat("[")) {
          const index = this.expression();
          this.need("]");
          left = { kind: "index", base: left, index };
        } else if (this.eat("!")) continue;
        else if (this.peek() === "(" || trailing && this.peek() === "{") {
          const args = this.eat("(") ? this.commaList(")", () => this.argument()) : [];
          if (trailing && this.peek() === "{") {
            args.push({ value: this.closure() });
            while (identifier.test(this.peek()) && this.tokens[this.cursor + 1] === ":" && this.tokens[this.cursor + 2] === "{") {
              const label = this.name();
              this.need(":");
              args.push({ label, value: this.closure() });
            }
          }
          left = { kind: "call", callee: left, args };
        } else {
          const power = precedence.get(this.peek());
          if (power === undefined || power < min) break;
          const operator = this.take();
          if (operator === "?") {
            const yes = this.expression();
            this.need(":");
            left = { kind: "conditional", test: left, yes, no: this.expression(power, trailing) };
          } else left = { kind: "binary", operator, left, right: this.expression(power + (power === 1 ? 0 : 1), trailing) };
        }
      }
      return left;
    } finally {
      this.depth--;
    }
  }
}

export function parseSwiftDeclarations(sources: string[]) {
  return sources.flatMap((source) => new Parser(lex(source)).declarations());
}

export function parseSwiftExpression(source: string) {
  return new Parser(lex(source)).expression();
}
