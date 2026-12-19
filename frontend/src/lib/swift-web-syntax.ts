export type Expression =
  | { kind: "literal"; value: string | number | boolean | null }
  | { kind: "string"; source: string }
  | { kind: "try"; value: Expression }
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
  | { kind: "for"; name: string; iterable: Expression; body: Statement[] }
  | { kind: "while"; test: Expression; body: Statement[] }
  | { kind: "guard"; test: Expression; failure: Statement[] };
export type Property = {
  name: string; attributes: string[]; isStatic: boolean; value?: Expression; body?: Statement[]; observer?: Statement[];
};
export type Declaration = {
  name: string; kind: "struct" | "class" | "enum" | "extension";
  properties: Property[]; methods: Map<string, SwiftFunction>; isMain: boolean; initializer?: SwiftFunction;
};
type SwiftFunction = { parameters: string[]; defaults?: (Expression | undefined)[]; body: Statement[] };
export type SwiftProgram = {
  previews: string[][];
  declarations: Declaration[];
  functions: Map<string, SwiftFunction>;
  statements: Statement[];
};

const precedence = new Map([
  ["=", 1], ["+=", 1], ["-=", 1], ["?", 2], ["||", 3], ["&&", 4], ["??", 5], ["==", 6], ["!=", 6],
  [">", 7], ["<", 7], [">=", 7], ["<=", 7], ["...", 8], ["..<", 8],
  ["+", 9], ["-", 9], ["*", 10], ["/", 10], ["%", 10],
]);
const modifiers = new Set(["private", "fileprivate", "public", "internal", "final", "static", "mutating"]);
const identifier = /^[A-Za-z_$][\w$]*$/;
const tokenPattern = /\/\/[^\r\n]*|\/[\*][\s\S]*?\*\/|"(?:[^"\\]|\\.)*"|\\\.[A-Za-z_]\w*|\$?[A-Za-z_][\w$]*|\$\d+|\d+(?:\.\d+)?|\.\.\.|\.\.<|\?\?|&&|\|\||==|!=|>=|<=|\+=|-=|->|\r?\n|[^\S\r\n]+|[{}()\[\].,:;?=!+\-*/%<>@#]/gy;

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
    if (token.startsWith("/*")) {
      if (token.includes("\n")) tokens.push("\n");
    } else if (token.endsWith("\n") || token === ";") tokens.push("\n");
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

  private functionBody(): SwiftFunction {
    this.need("(");
    const parameters: string[] = [];
    const defaults: (Expression | undefined)[] = [];
    while (!this.eat(")")) {
      const names = this.until([":"]);
      this.need(":");
      const parameter = names.at(-1);
      if (!parameter || !identifier.test(parameter)) throw new Error("Unsupported function parameter");
      parameters.push(parameter);
      this.until(["=", ",", ")"]);
      defaults.push(this.eat("=") ? this.expression() : undefined);
      this.eat(",");
    }
    this.until(["{"]);
    return { parameters, defaults, body: this.block() };
  }

  program(allowStatements: boolean): SwiftProgram {
    const result: SwiftProgram = { declarations: [], functions: new Map(), statements: [], previews: [] };
    this.lines();
    while (this.peek()) {
      const start = this.cursor;
      const annotations = this.attributes();
      const kind = this.take();
      if (kind === "import") this.until(["\n"]);
      else if (kind === "protocol") {
        this.until(["{", "\n"]);
        if (this.eat("\n")) continue;
        this.need("{");
        this.balanced("}");
      }
      else if (kind === "func") {
        const name = this.name();
        if (result.functions.has(name)) throw new Error(`Duplicate Swift function '${name}'`);
        result.functions.set(name, this.functionBody());
      }
      else if (kind === "#") {
        this.need("Preview");
        const start = this.cursor;
        this.need("{");
        this.balanced("}");
        result.previews.push(this.tokens.slice(start, this.cursor));
      } else if (kind === "class" || kind === "struct" || kind === "enum" || kind === "extension") {
        const name = this.name();
        this.until(["{", "\n"]);
        if (this.peek() === "\n") {
          this.lines();
          if (this.peek() !== "{") continue;
        }
        this.need("{");
        const properties: Property[] = [];
        const methods: Declaration["methods"] = new Map();
        let initializer: SwiftFunction | undefined;
        this.lines();
        while (!this.eat("}")) {
          const modifiers = this.attributes();
          const member = this.take();
          if (member === "init") {
            initializer = this.functionBody();
            this.lines();
            continue;
          }
          const memberName = this.name();
          if (member === "var" || member === "let") {
            if (this.eat(":")) this.until(["=", "{", "\n", "}"]);
            const value = this.eat("=") ? this.expression() : undefined;
            let body: Statement[] | undefined;
            let observer: Statement[] | undefined;
            if (this.peek() === "{") {
              const start = this.cursor;
              this.take();
              this.lines();
              if (this.eat("didSet")) {
                observer = this.block();
                this.lines();
                this.need("}");
              } else {
                this.cursor = start;
                body = this.block();
              }
            }
            properties.push({ name: memberName, ...modifiers, value, body, observer });
          } else if (member === "func") {
            methods.set(memberName, this.functionBody());
          } else if (member === "case") {
            this.until(["\n", "}"]);
          } else throw new Error(`Unsupported Swift member '${member}'`);
          this.lines();
        }
        result.declarations.push({ name, kind, properties, methods, initializer, isMain: annotations.attributes.includes("main") });
      } else if (kind === "typealias") {
        this.until(["\n"]);
      } else if (allowStatements && annotations.attributes.length === 0) {
        this.cursor = start;
        result.statements.push(this.statement());
      } else throw new Error(`Unsupported Swift declaration '${kind}'`);
      this.lines();
    }
    return result;
  }

  previewBody() { return this.block(); }
  private block() {
    this.need("{");
    return this.statements();
  }
  private statements(): Statement[] {
    const result: Statement[] = [];
    this.lines();
    while (!this.eat("}")) {
      result.push(this.statement());
      this.lines();
    }
    return result;
  }

  private statement(): Statement {
      if (this.eat("let") || this.eat("var")) {
        const name = this.name();
        if (this.eat(":")) this.until(["="]);
        this.need("=");
        return { kind: "bind", name, value: this.expression() };
      } else if (this.eat("return")) {
        return { kind: "return", value: ["", "\n", "}"].includes(this.peek()) ? undefined : this.expression() };
      } else if (this.eat("for")) {
        const name = this.name();
        this.need("in");
        const iterable = this.expression(1, false);
        return { kind: "for", name, iterable, body: this.block() };
      } else if (this.eat("while")) {
        const test = this.expression(1, false);
        return { kind: "while", test, body: this.block() };
      } else if (this.eat("if")) {
        const binding = this.eat("let") ? this.name() : undefined;
        if (binding) this.need("=");
        const test = this.expression(1, false);
        const yes = this.block();
        const no = this.eat("else") ? this.block() : [];
        return { kind: "if", test, binding, yes, no };
      } else if (this.eat("guard")) {
        const test = this.expression(1, false);
        this.need("else");
        return { kind: "guard", test, failure: this.block() };
      } else if (this.eat("print")) {
        const args = this.eat("(") ? this.commaList(")", () => this.argument()) : [];
        return { kind: "expression", value: { kind: "call", callee: { kind: "name", name: "print" }, args } };
      }
      return { kind: "expression", value: this.expression() };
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
    if (token === "try") {
      this.take();
      this.need("?");
      return { kind: "try", value: this.expression(11, false) };
    }
    if (token === "{") return this.closure();
    this.take();
    if (token === "(") {
      const value = this.expression();
      this.need(")");
      return value;
    }
    if (token === ".") return { kind: "member", name: this.name() };
    if (token === "[") return { kind: "array", items: this.commaList("]", () => this.expression()) };
    if (token.startsWith('"')) return { kind: "string", source: token.slice(1, -1) };
    if (token.startsWith("\\.")) return { kind: "member", name: token.slice(2) };
    if (/^\d/.test(token)) return { kind: "literal", value: Number(token) };
    if (token === "-") return { kind: "binary", operator: "-", left: { kind: "literal", value: 0 }, right: this.expression(11) };
    if (token === "!") return { kind: "binary", operator: "==", left: this.expression(11), right: { kind: "literal", value: false } };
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

export function parseSwiftProgram(source: string, allowStatements: boolean) {
  return new Parser(lex(source)).program(allowStatements);
}

export function parseSwiftDeclarations(sources: string[]) {
  return sources.flatMap((source) => parseSwiftProgram(source, false).declarations);
}

export function parseSwiftExpression(source: string) {
  return new Parser(lex(source)).expression();
}

export function parseSwiftPreview(tokens: string[]) {
  return new Parser(tokens).previewBody();
}
