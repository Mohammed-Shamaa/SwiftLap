import { parseSwiftExpression, parseSwiftProgram, parseSwiftPreview, type Declaration, type Expression, type Statement } from "./swift-web-syntax";

type Primitive = string | number | boolean | null;
type Value = Primitive | Value[] | Instance | TypeValue | EnumValue | Binding | Callable | WebView | { kind: "range"; start: number; end: number; inclusive: boolean } | { kind: "grid"; mode: string; size: number };
type Callable = (args: EvaluatedArgument[], key: string, dismiss?: () => void) => Value;
type EvaluatedArgument = { label?: string; value: Value };
type Scope = { values: Map<string, Value>; parent?: Scope; dismiss?: () => void };
type TypeValue = { kind: "type"; name: string };
type EnumValue = { kind: "enum"; name: string };
type Binding = { kind: "binding"; get: () => Value; set: (value: Value) => void };
type Instance = { kind: "instance"; name: string; scope: Scope };
type NavigationFrame = {
  stack: string;
  depth: number;
  destination?: (dismiss: () => void) => WebView[];
};

type StyleValue = Primitive | EnumValue;
export type WebView = {
  kind: "view";
  name: string;
  text?: string;
  asset?: string;
  symbol?: string;
  children: WebView[];
  settings: Map<string, StyleValue>;
  action?: () => void;
  input?: { value: string | boolean | number; update: (value: string | boolean | number) => void };
  focus?: { value: boolean; update: (focused: boolean) => void };
  options?: { title: string; value: string | number }[];
  dismiss?: () => void;
  message?: WebView[];
  remove?: () => void;
};

const stackAliases: Record<string, string> = { LazyVStack: "VStack", LazyHStack: "HStack", Group: "VStack" };
const primitives = new Set([...Object.keys(stackAliases), "ContentUnavailableView", "TabView", "Picker", "Slider", "Stepper", "ProgressView", "LazyVGrid", "NavigationLink", "List", "Form", "Section", "Text", "TextField", "SecureField", "Toggle", "Button", "Image", "VStack", "HStack", "ZStack", "ScrollView", "Spacer", "Divider", "Rectangle", "Color", "ToolbarItem", "Label", "EditButton"]);
const types = new Set(["String", "Int", "Double", "Float", "GridItem", "Decimal", "Color", "NumberFormatter", "NSDecimalNumber", "Locale", "RoundedRectangle", "UUID", "Array", "JSONEncoder", "JSONDecoder", "UserDefaults"]);
const colors: Record<string, string> = {
  white: "#fff", black: "#161421", clear: "transparent", primary: "#242135", gray: "#686779",
  green: "#198048", blue: "#006ee6", orange: "#bd4b00", red: "#c92a34", indigo: "#5145cd",
  secondary: "#686779", purple: "#8752c7", pink: "#cf3979", yellow: "#dbc228", mint: "#37ad95", teal: "#198d95", cyan: "#258caf", brown: "#8b664b",
};
const localState = new Set(["State", "StateObject", "FocusState"]);
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function kind<K extends string>(value: Value, name: K): value is Extract<Value, { kind: K }> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && "kind" in value && value.kind === name;
}

function scope(parent?: Scope, dismiss?: () => void): Scope {
  return { values: new Map(), parent, dismiss: dismiss ?? parent?.dismiss };
}

function owner(environment: Scope | undefined, name: string): Scope | undefined {
  for (let current = environment; current; current = current.parent) {
    if (current.values.has(name)) return current;
  }
}

function number(value: Value) {
  if (typeof value !== "number" && typeof value !== "string") throw new Error("Expected a number");
  const result = Number(value);
  if (!Number.isFinite(result) || Math.abs(result) > 1_000_000_000) throw new Error("Swift preview number is out of range");
  return result;
}

function label(value: Value): string {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (kind(value, "enum")) return value.name;
  if (Array.isArray(value)) return "[" + value.map((item) => item === null ? "nil" : label(item)).join(", ") + "]";
  if (value === null) return "";
  throw new Error("Expected a text value");
}

function view(name: string, children: WebView[] = []): WebView {
  return { kind: "view", name, children, settings: new Map() };
}

function views(value: Value): WebView[] {
  if (Array.isArray(value)) return value.flatMap(views);
  if (kind(value, "view")) return [value];
  if (value === null) return [];
  throw new Error("Expected a SwiftUI view");
}

function setting(value: Value): StyleValue {
  if (kind(value, "enum")) return value;
  if (value === null || typeof value === "number" || typeof value === "string" || typeof value === "boolean") return value;
  throw new Error("Unsupported SwiftUI setting");
}

function color(value: Value): string {
  if (kind(value, "view") && value.name === "Color") return label(value.settings.get("background") ?? null);
  const name = label(value);
  if (!kind(value, "enum")) return name;
  if (Object.hasOwn(colors, name)) return colors[name];
  throw new Error(`Unsupported color '${name}'`);
}

function evaluateArgs(args: EvaluatedArgument[]) {
  return {
    positional: args.filter((arg) => arg.label === undefined).map((arg) => arg.value),
    named: new Map(args.filter((arg) => arg.label !== undefined).map((arg) => [arg.label!, arg.value])),
  };
}

function call(value: Value, args: EvaluatedArgument[], key: string, dismiss?: () => void) {
  if (typeof value !== "function") throw new Error("Expected a supported Swift function");
  return value(args, key, dismiss);
}

function close(binding: Value): () => void {
  if (!kind(binding, "binding")) throw new Error("Expected a SwiftUI binding");
  return () => binding.set(binding.get() === true ? false : null);
}

export class SwiftWebRuntime {
  private readonly entryPreview?: Statement[];
  private readonly declarations = new Map<string, Declaration>();
  private readonly extensions = new Map<string, Declaration>();
  private readonly state = new Map<string, Value>();
  private readonly staticValues = new Map<string, Value>();
  private readonly global = scope();
  private readonly interpolations = new Map<string, Expression>();
  private readonly activeState = new Set<string>();
  private readonly consoleFunctions = new Map<string, { parameters: string[]; defaults?: (Expression | undefined)[]; body: Statement[] }>();
  private readonly navigationPaths = new Map<string, string[]>();
  private navigationFrame?: NavigationFrame;
  private consoleOutput: string[] = [];
  private budget = 35_000;
  private editing = false;
  private readonly defaults = new Map<string, string>();
  private readonly observers: { instance: Instance; property: string; body: Statement[]; snapshot: string }[] = [];

  constructor(sources: string[], private readonly entry: string,
    private readonly storage?: { getItem: (key: string) => string | null; setItem: (key: string, value: string) => void }) {
    if (sources.length > 512 || sources.reduce((total, source) => total + source.length, 0) > 2 * 1024 * 1024) {
      throw new Error("Interactive previews support up to 512 Swift files and 2 MiB of Swift source.");
    }
    const programs = sources.map(source => parseSwiftProgram(source, false));
    const entryDeclaration = programs.flatMap(program => program.declarations).find(declaration => declaration.kind !== "extension" && declaration.name === entry);
    const needsArguments = entryDeclaration?.initializer
      ? entryDeclaration.initializer.parameters.some((_, index) => !entryDeclaration.initializer?.defaults?.[index])
      : entryDeclaration?.properties.some(property => !property.value && !property.body && !property.isStatic && property.attributes.length === 0);
    if (needsArguments) {
      const preview = programs.flatMap(program => program.previews).find(tokens => tokens.filter(token => token !== "\n")[1] === entry);
      if (preview) this.entryPreview = parseSwiftPreview(preview);
    }
    for (const program of programs) for (const [name, fn] of program.functions) {
      if (this.consoleFunctions.has(name)) throw new Error(`Duplicate Swift function '${name}'`);
      this.consoleFunctions.set(name, fn);
    }
    for (const declaration of programs.flatMap(program => program.declarations)) {
      const declarations = declaration.kind === "extension" ? this.extensions : this.declarations;
      const previous = declarations.get(declaration.name);
      if (previous && declaration.kind === "extension") {
        previous.properties.push(...declaration.properties);
        for (const [name, fn] of declaration.methods) {
          if (previous.methods.has(name)) throw new Error(`Duplicate extension method '${name}'`);
          previous.methods.set(name, fn);
        }
        continue;
      }
      if (previous) throw new Error(`Duplicate declaration '${declaration.name}'`);
      declarations.set(declaration.name, declaration);
    }
    for (const [name, extension] of this.extensions) {
      const declaration = this.declarations.get(name);
      if (declaration) {
        declaration.properties.push(...extension.properties);
        for (const [method, fn] of extension.methods) declaration.methods.set(method, fn);
      }
    }
  }

  runConsole(sources: string[], entry: string): string[] {
    if (sources.length > 256 || sources.reduce((total, source) => total + source.length, 0) > 512_000) {
      throw new Error("This Swift console run exceeds its source limit (256 files or 512 KiB of Swift code).");
    }
    this.consoleOutput = [];
    this.consoleFunctions.clear();
    this.global.values.clear();
    this.global.values.set("print", (args) => {
      if (this.consoleOutput.length < 200) this.consoleOutput.push(args.map(({ value }) => label(value)).join(" "));
      return null;
    });
    this.global.values.set("String", (args) => label(args[0]?.value ?? ""));
    this.global.values.set("Int", (args) => number(args[0]?.value ?? 0));
    this.global.values.set("abs", (args) => Math.abs(number(args[0]?.value ?? 0)));
    this.global.values.set("min", (args) => Math.min(...args.map(({ value }) => number(value))));
    this.global.values.set("max", (args) => Math.max(...args.map(({ value }) => number(value))));
    for (const source of sources) {
      const program = parseSwiftProgram(source, true);
      for (const declaration of program.declarations) {
        if (declaration.kind === "extension") continue;
        for (const [name, fn] of declaration.methods) this.consoleFunctions.set(name, fn);
      }
      for (const [name, fn] of program.functions) this.consoleFunctions.set(name, fn);
      for (const [i, statement] of program.statements.entries()) {
        this.budget = 35_000;
        const outcome = this.statements([statement], this.global, entry + "/" + i);
        if ("values" in outcome) for (const value of outcome.values) {
          if (this.consoleOutput.length < 200) this.consoleOutput.push(label(value));
        }
      }
    }
    return [...this.consoleOutput];
  }

  render(): WebView {
    this.budget = 35_000;
    this.activeState.clear();
    const result = view("Root", views(this.entryPreview ? this.run(this.entryPreview, this.global, "preview") : this.construct(this.entry, [], "root")));
    for (const key of this.state.keys()) {
      if (!this.activeState.has(key)) this.state.delete(key);
    }
    return result;
  }
  perform(action: () => void) {
    this.budget = 35_000;
    action();
    for (const observer of this.observers) {
      const current = JSON.stringify(this.encode(this.read(observer.instance.scope, observer.property)));
      if (current !== observer.snapshot) {
        observer.snapshot = current;
        this.run(observer.body, observer.instance.scope, "observer/" + observer.property);
      }
    }
  }
  private step() {
    if (--this.budget < 0) throw new Error("The interactive Swift preview exceeded its execution limit");
  }
  private read(environment: Scope, name: string): Value {
    const existing = owner(environment, name);
    if (existing) {
      const value = existing.values.get(name)!;
      return kind(value, "binding") ? value.get() : value;
    }
    if (name.startsWith("$")) {
      const target = owner(environment, name.slice(1))?.values.get(name.slice(1)) ?? null;
      if (kind(target, "binding")) return target;
    }
    if (types.has(name) || this.declarations.has(name)) return { kind: "type", name };
    if (this.consoleFunctions.has(name)) return (args, key) => {
      const fn = this.consoleFunctions.get(name)!;
      const local = scope(this.global);
      fn.parameters.forEach((param, index) => local.values.set(param,
        args.find(arg => arg.label === param)?.value ?? args[index]?.value ??
        (fn.defaults?.[index] ? this.evaluate(fn.defaults[index]!, local, key + "/default") : null)));
      const outcome = this.statements(fn.body, local, key);
      return "returned" in outcome ? outcome.returned : outcome.values.at(-1) ?? null;
    };
    if (primitives.has(name) || name === "ForEach" || name === "NavigationStack" || name === "NavigationView") {
      return (args, key) => this.component(name, args, key);
    }
    throw new Error(`Unsupported Swift identifier '${name}'`);
  }
  private makeClosure(expression: Extract<Expression, { kind: "closure" }>, environment: Scope): Callable {
    return (args, key, dismiss) => {
      const local = scope(environment, dismiss);
      args.forEach(({ value }, index) => {
        local.values.set(`$${index}`, value);
        const param = expression.parameters[index];
        if (param) local.values.set(param, value);
      });
      return this.run(expression.body, local, key);
    };
  }
  private run(statements: Statement[], environment: Scope, key: string): Value {
    const result = this.statements(statements, environment, key);
    if ("returned" in result) return result.returned;
    return result.values.length === 1 ? result.values[0] : result.values;
  }
  private statements(statements: Statement[], environment: Scope, key: string): { returned: Value } | { values: Value[] } {
    const values: Value[] = [];
    for (const [index, statement] of statements.entries()) {
      const location = `${key}/${index}`;
      this.step();
      switch (statement.kind) {
        case "expression": {
          const value = this.evaluate(statement.value, environment, location);
          if (value !== null) values.push(value);
          break;
        }
        case "bind":
          environment.values.set(statement.name, this.evaluate(statement.value, environment, location));
          break;
        case "return":
          return { returned: statement.value ? this.evaluate(statement.value, environment, location) : null };
        case "guard":
          if (!this.evaluate(statement.test, environment, location)) return this.statements(statement.failure, environment, location);
          break;
        case "for": {
          const iterable = this.evaluate(statement.iterable, environment, location);
          const items = Array.isArray(iterable) ? iterable : kind(iterable, "range")
            ? Array.from({ length: Math.min(Math.max(0, iterable.end - iterable.start + (iterable.inclusive ? 1 : 0)), 1000) }, (_, index) => iterable.start + index)
            : null;
          if (!items || items.length > 1000) throw new Error("Console loops support arrays and ranges up to 1,000 values.");
          for (const [itemIndex, item] of items.entries()) {
            this.step();
            const local = scope(environment);
            local.values.set(statement.name, item);
            const result = this.statements(statement.body, local, location + "/" + itemIndex);
            if ("returned" in result) return result;
            values.push(...result.values);
          }
          break;
        }
        case "while": {
          let iteration = 0;
          while (this.evaluate(statement.test, environment, location) && iteration++ < 1000) {
            this.step();
            const result = this.statements(statement.body, environment, location + "/" + iteration);
            if ("returned" in result) return result;
            values.push(...result.values);
          }
          if (iteration >= 1000) throw new Error("Console loop reached the 1,000 iteration limit.");
          break;
        }
        case "if": {
          const value = this.evaluate(statement.test, environment, location);
          const local = scope(environment);
          if (statement.binding && value !== null) local.values.set(statement.binding, value);
          const truth = statement.binding ? value !== null : Boolean(value);
          const branch = this.statements(truth ? statement.yes : statement.no, local, location);
          if ("returned" in branch) return branch;
          values.push(...branch.values);
          break;
        }
      }
    }
    return { values };
  }

  private evaluate(expression: Expression, environment: Scope, key: string): Value {
    this.step();
    switch (expression.kind) {
      case "literal": return expression.value;
      case "try":
        try { return this.evaluate(expression.value, environment, key); } catch { return null; }
      case "string": return expression.source.replace(/\\\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g, (_, source: string) => {
        let parsed = this.interpolations.get(source);
        if (!parsed) {
          parsed = parseSwiftExpression(source);
          this.interpolations.set(source, parsed);
        }
        return label(this.evaluate(parsed, environment, key));
      }).replace(/\\(["\\n])/g, (_, char: string) => char === "n" ? "\n" : char);
      case "name": return this.read(environment, expression.name);
      case "array": return expression.items.map((item) => this.evaluate(item, environment, key));
      case "member": return expression.base
        ? this.member(this.evaluate(expression.base, environment, key), expression.name, environment, key)
        : { kind: "enum", name: expression.name };
      case "index": {
        const array = this.evaluate(expression.base, environment, key);
        if (kind(array, "binding")) {
          const index = number(this.evaluate(expression.index, environment, key));
          return { kind: "binding", get: () => {
            const values = array.get();
            if (!Array.isArray(values)) throw new Error("Expected a Swift array binding");
            return values[index] ?? null;
          }, set: (value) => {
            const values = array.get();
            if (!Array.isArray(values)) throw new Error("Expected a Swift array binding");
            values[index] = value;
            array.set(values);
          } };
        }
        if (!Array.isArray(array)) throw new Error("Expected a Swift array");
        return array[number(this.evaluate(expression.index, environment, key))] ?? null;
      }
      case "conditional": return this.evaluate(
        this.evaluate(expression.test, environment, key) ? expression.yes : expression.no, environment, key);
      case "closure": return this.makeClosure(expression, environment);
      case "binary": return this.binary(expression, environment, key);
      case "call": {
        if (expression.callee.kind === "member" && expression.callee.base && expression.callee.name === "toggle") {
          const binding = this.reference(expression.callee.base, environment, key);
          if (typeof binding.get() !== "boolean") throw new Error("Toggle requires a Boolean property");
          binding.set(!binding.get());
          return null;
        }
        const target = this.evaluate(expression.callee, environment, key + "/callee");
        const lazyDestination = expression.callee.kind === "name" && expression.callee.name === "NavigationLink";
        const args = expression.args.map(({ label, value }, i) => ({ label, value:
          lazyDestination && label === "destination"
            ? ((_args, callKey, dismiss) => this.evaluate(value, scope(environment, dismiss), callKey)) as Callable
            : this.evaluate(value, environment, `${key}/arg${i}`) }));
        if (kind(target, "type")) return this.construct(target.name, args, key, environment.dismiss);
        if (kind(target, "enum")) {
          if (target.name === "currency") {
            const format = scope();
            format.values.set("code", args.find(arg => arg.label === "code")?.value ?? "USD");
            return { kind: "instance", name: "CurrencyFormat", scope: format };
          }
          if (target.name === "height" || target.name === "system") return args.map(({ value }) => value);
          if (["flexible", "fixed", "adaptive"].includes(target.name)) return {
            kind: "grid", mode: target.name, size: number(args.find(arg => arg.label === "minimum")?.value ?? args[0]?.value ?? 0),
          };
          throw new Error(`Unsupported Swift member call '.${target.name}'`);
        }
        return call(target, args, key, environment.dismiss);
      }
    }
  }

  private reference(expression: Expression, environment: Scope, key: string): Binding {
    let target: Scope | undefined;
    let name: string;
    if (expression.kind === "name") {
      name = expression.name;
      target = owner(environment, name);
    } else if (expression.kind === "member" && expression.base) {
      name = expression.name;
      const instance = this.evaluate(expression.base, environment, key);
      if (kind(instance, "instance")) target = instance.scope;
    } else throw new Error("Unsupported Swift assignment");
    if (!target) throw new Error(`Unknown assignment target '${name}'`);
    const current = target;
    const binding = current.values.get(name) ?? null;
    if (kind(binding, "binding")) return binding;
    return { kind: "binding", get: () => current.values.get(name) ?? null, set: (value) => { current.values.set(name, value); } };
  }

  private binary(expression: Extract<Expression, { kind: "binary" }>, environment: Scope, key: string): Value {
    const { operator, left, right } = expression;
    if (operator === "=" || operator === "+=" || operator === "-=") {
      const target = this.reference(left, environment, key);
      const value = this.evaluate(right, environment, key);
      target.set(operator === "=" ? value : number(target.get()) + (operator === "+=" ? 1 : -1) * number(value));
      return null;
    }
    const lhs = this.evaluate(left, environment, key);
    if (operator === "??") return lhs ?? this.evaluate(right, environment, key);
    if (operator === "&&") return Boolean(lhs) && Boolean(this.evaluate(right, environment, key));
    if (operator === "||") return Boolean(lhs) || Boolean(this.evaluate(right, environment, key));
    const rhs = this.evaluate(right, environment, key);
    switch (operator) {
      case "==": return lhs === rhs;
      case "!=": return lhs !== rhs;
      case "+": return typeof lhs === "string" && typeof rhs === "string" ? lhs + rhs : number(lhs) + number(rhs);
      case "-": return number(lhs) - number(rhs);
      case "*": return number(lhs) * number(rhs);
      case "/": return number(number(lhs) / number(rhs));
      case ">": return number(lhs) > number(rhs);
      case "<": return number(lhs) < number(rhs);
      case ">=": return number(lhs) >= number(rhs);
      case "<=": return number(lhs) <= number(rhs);
      case "%": return number(lhs) % number(rhs);
      case "...": return { kind: "range", start: number(lhs), end: number(rhs), inclusive: true };
      case "..<": return { kind: "range", start: number(lhs), end: number(rhs), inclusive: false };
      default: throw new Error(`Unsupported Swift operator '${operator}'`);
    }
  }

  private construct(name: string, args: EvaluatedArgument[], key: string, dismiss?: () => void): Value {
    const { positional, named } = evaluateArgs(args);
    switch (name) {
      case "String": return label(positional[0] ?? "");
      case "Int": return Math.trunc(number(positional[0] ?? 0));
      case "Double":
      case "Float": return number(positional[0] ?? 0);
      case "GridItem": return positional[0] ?? { kind: "grid", mode: "flexible", size: 0 };
      case "Color":
        if (named.has("red")) return `rgb(${["red", "green", "blue"].map((c) => Math.round(255 * Math.max(0, Math.min(1, number(named.get(c) ?? 0))))).join(" ")})`;
        return this.component(name, args, key);
      case "Decimal": return number(named.get("string") ?? positional[0] ?? 0);
      case "NSDecimalNumber": return number(named.get("decimal") ?? 0);
      case "Locale": return label(named.get("identifier") ?? "en_US");
      case "RoundedRectangle": return number(named.get("cornerRadius") ?? 0);
      case "NumberFormatter": return { kind: "instance", name, scope: scope() };
      case "UUID": return crypto.randomUUID();
      case "Array": return positional[0] ?? [];
      case "JSONEncoder": return { kind: "instance", name, scope: scope() };
      case "JSONDecoder": return { kind: "instance", name, scope: scope() };
    }
    const declaration = this.declarations.get(name);
    if (!declaration) throw new Error(`Unsupported Swift type '${name}'`);
    const body = declaration.properties.find((property) => property.name === "body")?.body;
    const environment = scope(this.global, dismiss);
    const instance: Instance = { kind: "instance", name, scope: environment };
    environment.values.set("self", instance);
    let parameterIndex = 0;
    for (const property of declaration.properties) {
      if (property.isStatic || property.body) continue;
      const { name: field, attributes, value } = property;
      const initial = () => named.has(field) ? named.get(field)!
        : attributes.includes("\\.dismiss") ? (() => { dismiss?.(); return null; }) as Callable
          : value ? this.evaluate(value, environment, key + "/" + field) : attributes.includes("FocusState") ? false : positional[parameterIndex++] ?? null;
      if (attributes.some((attribute) => localState.has(attribute))) {
        const location = JSON.stringify([key, name, field]);
        this.activeState.add(location);
        if (!this.state.has(location)) this.state.set(location, initial());
        environment.values.set(field, { kind: "binding", get: () => this.state.get(location) ?? null,
          set: (update) => { this.state.set(location, update); } });
      } else environment.values.set(field, initial());
    }
    for (const property of declaration.properties) {
      if (property.body && !property.isStatic && property.name !== "body") {
        environment.values.set(property.name, { kind: "binding",
          get: () => this.run(property.body!, environment, key + "/" + property.name),
          set: () => { throw new Error("Cannot assign a computed Swift property"); } });
      }
    }
    for (const [method, definition] of declaration.methods) {
      environment.values.set(method, this.makeClosure({ kind: "closure", ...definition }, environment));
    }
    if (declaration.initializer) {
      const initializer = declaration.initializer;
      const local = scope(environment);
      initializer.parameters.forEach((parameter, index) => local.values.set(parameter,
        named.get(parameter) ?? positional[index] ?? (initializer.defaults?.[index]
          ? this.evaluate(initializer.defaults[index]!, environment, key + "/default/" + parameter) : null)));
      this.run(initializer.body, local, key + "/init");
    }
    for (const property of declaration.properties) {
      if (property.observer) this.observers.push({ instance, property: property.name, body: property.observer,
        snapshot: JSON.stringify(this.encode(this.read(environment, property.name))) });
    }
    return body ? this.run(body, environment, key + "/body") : instance;
  }

  private encode(value: Value): unknown {
    this.step();
    if (Array.isArray(value)) return value.map((item) => this.encode(item));
    if (kind(value, "instance")) return Object.fromEntries(
      (this.declarations.get(value.name)?.properties ?? []).filter((property) => !property.isStatic && !property.body)
        .map((property) => [property.name, this.encode(this.read(value.scope, property.name))]));
    if (value === null || ["string", "boolean", "number"].includes(typeof value)) return value;
    throw new Error("Unsupported Codable value");
  }

  private decode(value: unknown, type: Value, key: string): Value {
    this.step();
    if (Array.isArray(value)) return value.map((item, index) => this.decode(item, Array.isArray(type) ? type[0] : null, key + "/" + index));
    if (value !== null && typeof value === "object" && kind(type, "type") && this.declarations.has(type.name)) {
      return this.construct(type.name, Object.entries(value).map(([label, item]) => ({ label, value: this.decode(item, null, key + "/" + label) })), key);
    }
    if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number") return value;
    throw new Error("Unsupported decoded Swift value");
  }

  private member(value: Value, name: string, environment: Scope, key: string): Value {
    if (value === null) return null;
    if (kind(value, "binding")) {
      const instance = value.get();
      if (!kind(instance, "instance")) throw new Error("Expected a Swift object binding");
      return this.reference({ kind: "member", base: { kind: "name", name: "self" }, name }, instance.scope, key);
    }
    if (kind(value, "view")) return (args, callKey) => {
      const method = this.extensions.get("View")?.methods.get(name);
      if (method) {
        const local = scope(this.global);
        local.values.set("self", value);
        method.parameters.forEach((parameter, index) => local.values.set(parameter,
          args.find(arg => arg.label === parameter)?.value ?? args[index]?.value ??
          (method.defaults?.[index] ? this.evaluate(method.defaults[index]!, local, callKey) : null)));
        return this.run(method.body, local, callKey + "/extension/" + name);
      }
      return this.modifier(value, name, args, callKey);
    };
    if (kind(value, "enum") || typeof value === "string" && value.startsWith("rgb(")) {
      if (name === "opacity" || name === "ignoresSafeArea") return () => value;
    }
    if (kind(value, "type")) {
      if (value.name === "Locale" && name === "current") return { kind: "instance", name: "PreviewLocale", scope: scope() };
      if (value.name === "UserDefaults" && name === "standard") return { kind: "instance", name: "UserDefaults", scope: scope() };
      if (name === "self") return value;
      if (value.name === "Decimal" && name === "zero") return 0;
      if (value.name === "Color" && Object.hasOwn(colors, name)) {
        const result = view("Color");
        result.settings.set("background", colors[name]);
        return result;
      }
      const property = this.declarations.get(value.name)?.properties.find((item) => item.name === name && item.isStatic);
      if (property?.value) {
        const id = value.name + "." + name;
        if (!this.staticValues.has(id)) this.staticValues.set(id, this.evaluate(property.value, this.global, "static/" + id));
        return this.staticValues.get(id)!;
      }
    }
    if (kind(value, "instance")) {
      if (value.name === "PreviewLocale" && name === "currency") return { kind: "instance", name: "PreviewCurrency", scope: scope() };
      if (value.name === "PreviewCurrency" && name === "identifier") return "USD";
      if (value.name === "JSONEncoder" && name === "encode") return (args) => JSON.stringify(this.encode(args[0]?.value ?? null));
      if (value.name === "JSONDecoder" && name === "decode") return (args, key) => {
        const { positional, named } = evaluateArgs(args);
        return this.decode(JSON.parse(label(named.get("from") ?? null)), positional[0] ?? null, key);
      };
      if (value.name === "UserDefaults" && name === "data") return (args) => {
        const key = label(evaluateArgs(args).named.get("forKey") ?? null);
        return this.storage ? this.storage.getItem(key) : this.defaults.get(key) ?? null;
      };
      if (value.name === "UserDefaults" && name === "set") return (args) => {
        const { positional, named } = evaluateArgs(args);
        const key = label(named.get("forKey") ?? null);
        const data = label(positional[0] ?? null);
        if (this.storage) this.storage.setItem(key, data);
        else this.defaults.set(key, data);
        return null;
      };
      if (value.name === "NumberFormatter" && name === "string") return (args) => currency.format(number(args[0]?.value ?? 0));
      if (value.scope.values.has(name)) return this.read(value.scope, name);
    }
    if (typeof value === "number") {
      const extension = this.extensions.get("Decimal")?.properties.find((property) => property.name === name);
      if (extension?.body) {
        const local = scope(environment);
        local.values.set("self", value);
        return this.run(extension.body, local, key + "/" + name);
      }
    }
    if (Array.isArray(value)) return this.arrayMember(value, name);
    if (typeof value === "string") {
      if (name === "count") return [...value].length;
      if (name === "isEmpty") return value.length === 0;
      if (name === "lowercased") return () => value.toLowerCase();
      if (name === "uppercased") return () => value.toUpperCase();
      if (name === "contains" || name === "localizedCaseInsensitiveContains") return args => {
        const search = label(args[0]?.value ?? "");
        return name === "contains" ? value.includes(search) : value.toLowerCase().includes(search.toLowerCase());
      };
    }
    if (typeof value === "boolean" && name === "toggle") throw new Error("Toggle requires a mutable Swift property");
    throw new Error(`Unsupported Swift property '${name}'`);
  }

  private arrayMember(array: Value[], name: string): Value {
    if (name === "self") return array;
    if (name === "count") return array.length;
    if (name === "enumerated") return () => array.map((element, offset) => {
      const local = scope();
      local.values.set("offset", offset);
      local.values.set("element", element);
      return { kind: "instance", name: "EnumeratedElement", scope: local };
    });
    if (name === "remove") return (args) => {
      const offsets = evaluateArgs(args).named.get("atOffsets");
      if (!Array.isArray(offsets)) throw new Error("Expected array deletion offsets");
      for (const offset of [...new Set(offsets.map(number))].sort((a, b) => b - a)) {
        if (Number.isInteger(offset) && offset >= 0 && offset < array.length) array.splice(offset, 1);
      }
      return null;
    };
    if (name === "isEmpty") return array.length === 0;
    if (name === "map") return (args, key) => array.map((value, index) => call(args[0]?.value ?? null, [{ value }], key + "/map" + index));
    if (name === "filter") return (args, key) => array.filter((value, index) => Boolean(call(args[0]?.value ?? null, [{ value }], key + "/filter" + index)));
    if (name === "reversed") return () => [...array].reverse();
    if (name === "prefix" || name === "suffix") return args => {
      const count = Math.max(0, Math.trunc(number(args[0]?.value ?? 0)));
      return name === "prefix" ? array.slice(0, count) : count ? array.slice(-count) : [];
    };
    if (name === "sorted") return (args, key) => [...array].sort((a, b) => {
      if (typeof args[0]?.value === "function") return call(args[0].value, [{ value: a }, { value: b }], key) ? -1
        : call(args[0].value, [{ value: b }, { value: a }], key) ? 1 : 0;
      return typeof a === "number" && typeof b === "number" ? a - b : label(a).localeCompare(label(b));
    });
    if (name === "append") return (args) => {
      if (array.length >= 256) throw new Error("The Swift array exceeds its preview limit");
      array.push(args[0]?.value ?? null);
      return null;
    };
    if (name === "first" || name === "firstIndex") return (args, key) => {
      const index = array.findIndex((value) => Boolean(call(args[0]?.value ?? null, [{ value }], key)));
      return index === -1 ? null : name === "first" ? array[index] : index;
    };
    if (name === "reduce") return (args, key) => array.reduce<Value>((sum, value) =>
      call(args[1]?.value ?? null, [{ value: sum }, { value }], key), args[0]?.value ?? null);
    throw new Error(`Unsupported Swift array property '${name}'`);
  }

  private navigationPage(stack: string, depth: number, content: () => WebView[]): WebView {
    const frame: NavigationFrame = { stack, depth };
    const parent = this.navigationFrame;
    this.navigationFrame = frame;
    let page: WebView;
    try {
      page = view("Root", content());
    } finally {
      this.navigationFrame = parent;
    }
    const container = view("navigationDestination", [page]);
    if (frame.destination && depth < 12) {
      const dismiss = () => this.navigationPaths.set(stack, (this.navigationPaths.get(stack) ?? []).slice(0, depth));
      const destination = frame.destination;
      container.children.push(this.navigationPage(stack, depth + 1, () => destination(dismiss)));
      container.dismiss = dismiss;
    } else if ((this.navigationPaths.get(stack)?.length ?? 0) > depth) {
      this.navigationPaths.set(stack, (this.navigationPaths.get(stack) ?? []).slice(0, depth));
    }
    return container;
  }

  private component(name: string, args: EvaluatedArgument[], key: string): Value {
    const { positional, named } = evaluateArgs(args);
    if (name === "ContentUnavailableView") {
      const result = view(name);
      result.text = label(positional[0] ?? "");
      result.symbol = named.has("systemImage") ? label(named.get("systemImage")!) : undefined;
      if (named.has("description")) result.children = views(named.get("description")!);
      return result;
    }
    if (name === "TabView" || name === "Picker") {
      const content = positional.find(value => typeof value === "function");
      const flatten = (node: WebView): WebView[] => node.name === "ForEach" ? node.children.flatMap(flatten) : [node];
      const children = views(call(content ?? null, [], key + "/children")).flatMap(flatten);
      const result = view(name, children);
      const text = (node: WebView): string => node.text ?? node.children.map(text).join(" ");
      result.text = typeof positional[0] === "string" ? positional[0] : name;
      result.options = children.map((child, index) => {
        const tag = child.settings.get("tag") ?? index;
        if (typeof tag !== "string" && typeof tag !== "number") throw new Error(name + " supports String or numeric selection tags.");
        return { title: label(child.settings.get("tabTitle") ?? text(child)), value: tag };
      });
      const location = JSON.stringify([key, name, "selection"]);
      this.activeState.add(location);
      if (!this.state.has(location)) this.state.set(location, result.options[0]?.value ?? 0);
      const binding = named.get("selection") ?? { kind: "binding", get: () => this.state.get(location) ?? 0,
        set: (update: Value) => { this.state.set(location, update); } };
      if (!kind(binding, "binding")) throw new Error(name + " requires a selection binding.");
      const value = binding.get();
      if (typeof value !== "string" && typeof value !== "number") throw new Error(name + " selection must be String or numeric.");
      result.input = { value, update: update => {
        if (!result.options?.some(option => option.value === update)) throw new Error("Invalid " + name + " selection.");
        binding.set(update);
      } };
      return result;
    }
    if (name === "NavigationStack" || name === "NavigationView") {
      return this.navigationPage(key, 0, () => views(call(positional[0] ?? null, [], key + "/stack")));
    }
    if (name === "ForEach") {
      const collection = positional[0] ?? null;
      let array: Value[] | undefined;
      if (Array.isArray(collection)) array = collection;
      if (kind(collection, "range")) {
        const { start, end, inclusive } = collection;
        const count = end - start + Number(inclusive);
        if (Number.isSafeInteger(start) && Number.isSafeInteger(end) && end >= start && count <= 256) {
          array = Array.from({ length: count }, (_, index) => start + index);
        }
      }
      if (!array || array.length > 256) throw new Error("ForEach supports up to 256 array items or integer range values.");
      return view("ForEach", array.flatMap((value, index) => views(call(positional[1] ?? null,
        kind(value, "instance") && value.name === "EnumeratedElement"
          ? [{ value: this.read(value.scope, "offset") }, { value: this.read(value.scope, "element") }] : [{ value }], `${key}/item${index}`)).map(child => {
            if (!child.settings.has("tag") && (typeof value === "string" || typeof value === "number")) child.settings.set("tag", value);
            return child;
          })));
    }
    const result = view(stackAliases[name] ?? name);
    for (const field of ["spacing", "alignment", "placement"]) {
      if (named.has(field)) result.settings.set(field, setting(named.get(field)!));
    }
    if (name === "Slider" || name === "Stepper") {
      const binding = named.get("value") ?? null;
      if (!kind(binding, "binding") || typeof binding.get() !== "number") throw new Error(name + " requires a numeric value binding.");
      const range = named.get("in") ?? null;
      const min = kind(range, "range") ? range.start : name === "Slider" ? 0 : -1_000_000_000;
      const max = kind(range, "range") ? range.end : name === "Slider" ? 1 : 1_000_000_000;
      const step = named.has("step") ? number(named.get("step")!) : name === "Stepper" ? 1 : 0;
      if (min > max || step < 0 || name === "Stepper" && step === 0) throw new Error("Invalid " + name + " range or step.");
      result.text = typeof positional[0] === "string" ? positional[0] : name;
      const content = positional.find(value => typeof value === "function");
      if (content) result.children = views(call(content, [], key + "/label"));
      for (const [field, value] of Object.entries({ min, max, step })) result.settings.set(field, value);
      result.input = { value: number(binding.get()), update: update => {
        let next = Math.max(min, Math.min(max, number(update)));
        if (step && name === "Slider") next = Math.max(min, Math.min(max, min + Math.round((next - min) / step) * step));
        binding.set(Number(next.toFixed(8)));
      } };
    }
    else if (name === "ProgressView") {
      result.text = typeof positional[0] === "string" ? positional[0] : "Progress";
      if (named.has("value") && named.get("value") !== null) {
        const total = number(named.get("total") ?? 1);
        result.settings.set("progress", total > 0 ? Math.max(0, Math.min(1, number(named.get("value")!) / total)) : 0);
      }
    }
    else if (name === "LazyVGrid") {
      const columns = named.get("columns");
      if (!Array.isArray(columns) || !columns.length || columns.length > 12) throw new Error("LazyVGrid supports 1 to 12 GridItems.");
      const track = (column: Value) => kind(column, "grid") && column.mode === "fixed"
        ? Math.max(1, Math.min(800, column.size)) + "px" : "minmax(0, 1fr)";
      const first = columns[0];
      result.settings.set("gridColumns", columns.length === 1 && kind(first, "grid") && first.mode === "adaptive"
        ? `repeat(auto-fit, minmax(min(100%, ${Math.max(1, Math.min(800, first.size))}px), 1fr))` : columns.map(track).join(" "));
      result.children = views(call(positional.find(value => typeof value === "function") ?? null, [], key + "/children"));
    }
    else if (name === "Text") {
      const value = positional[0] ?? "";
      const format = named.get("format") ?? null;
      result.text = kind(format, "enum") && format.name === "percent" ? label(value) + "%"
        : kind(format, "instance") && format.name === "CurrencyFormat"
          ? new Intl.NumberFormat("en-US", { style: "currency", currency: label(format.scope.values.get("code") ?? "USD") }).format(number(value))
          : label(value);
    }
    else if (name === "Label") result.children = [{ ...view("Text"), text: label(positional[0] ?? "") }];
    else if (name === "EditButton") {
      result.name = "Button";
      result.children = [{ ...view("Text"), text: this.editing ? "Done" : "Edit" }];
      result.action = () => { this.editing = !this.editing; };
    }
    else if (name === "Toggle" || name === "TextField" || name === "SecureField") {
      const numeric = name === "TextField" && named.has("value");
      const binding = named.get(name === "Toggle" ? "isOn" : numeric ? "value" : "text") ?? null;
      if (!kind(binding, "binding")) throw new Error(name + " requires a binding.");
      const value = binding.get();
      if (name === "Toggle" ? typeof value !== "boolean" : numeric ? typeof value !== "number" : typeof value !== "string") {
        throw new Error(name + " has an incompatible binding.");
      }
      result.text = label(positional[0] ?? "");
      result.input = { value: value as string | boolean | number, update: (update) => {
        if (numeric) {
          const parsed = String(update).trim();
          if (parsed === "") binding.set(0);
          else if (/^-?\d*(?:\.\d*)?$/.test(parsed) && Number.isFinite(Number(parsed))) binding.set(number(parsed));
        } else binding.set(update);
      } };
    }
    else if (name === "Image") {
      if (named.has("systemName")) result.symbol = label(named.get("systemName")!);
      else result.asset = label(positional[0] ?? "");
    } else if (name === "ScrollView") {
      const axis = positional[0] ?? null;
      if (kind(axis, "enum") && axis.name === "horizontal") result.settings.set("axis", "horizontal");
      const content = positional.find((value) => typeof value === "function") ?? null;
      result.children = views(call(content, [], key + "/children"));
    } else if (name === "NavigationLink") {
      const frame = this.navigationFrame;
      const destination = named.get("destination") ?? (typeof positional[0] === "string" ? positional[1] : positional[0]);
      if (!frame || !destination) throw new Error("NavigationLink needs a destination inside a NavigationStack.");
      const linkLabel = named.get("label") ?? (named.has("destination") && typeof positional[0] === "function" ? positional[0] : undefined);
      result.children = typeof linkLabel === "function" ? views(call(linkLabel, [], key + "/label"))
        : [{ ...view("Text"), text: label(positional[0] ?? "Open") }];
      result.action = () => {
        if (frame.depth < 12) {
          const path = this.navigationPaths.get(frame.stack) ?? [];
          this.navigationPaths.set(frame.stack, [...path.slice(0, frame.depth), key]);
        }
      };
      if (this.navigationPaths.get(frame.stack)?.[frame.depth] === key) {
        frame.destination = (dismiss) => views(typeof destination === "function"
          ? call(destination, [], key + "/destination", dismiss) : destination);
      }
    } else if (name === "Button") {
      const action = named.get("action") ?? (named.has("label") ? positional[0] : positional[1]);
      const content = named.get("label") ?? (named.has("action") ? positional[0] : undefined);
      result.action = () => { call(action ?? null, [], key + "/action"); };
      result.children = content ? views(call(content, [], key + "/label")) : [
        { ...view("Text"), text: label(positional[0] ?? "") },
      ];
    } else if (typeof positional[0] === "function") result.children = views(call(positional[0], [], key + "/children"));
    if (name === "Section" && typeof positional[0] === "string" && typeof positional[1] === "function") {
      result.text = positional[0];
      result.children = views(call(positional[1], [], key + "/children"));
    }
    return result;
  }

  private modifier(node: WebView, name: string, args: EvaluatedArgument[], key: string): Value {
    const { positional, named } = evaluateArgs(args);
    const first = positional[0] ?? null;
    if (name === "pickerStyle" && node.name === "Picker" && kind(first, "enum") && first.name === "navigationLink") {
      const frame = this.navigationFrame;
      if (!frame) throw new Error("Navigation picker requires NavigationStack");
      node.name = "NavigationPicker";
      node.action = () => {
        const path = this.navigationPaths.get(frame.stack) ?? [];
        this.navigationPaths.set(frame.stack, [...path.slice(0, frame.depth), key]);
      };
      if (this.navigationPaths.get(frame.stack)?.[frame.depth] === key) frame.destination = () => {
        const list = view("List", (node.options ?? []).map(option => {
          const button = view("Button", [{ ...view("Text"), text: option.title }]);
          button.settings.set("selected", node.input?.value === option.value);
          button.action = () => node.input?.update(option.value);
          return button;
        }));
        const root = view("Root", [list]);
        root.settings.set("navigationTitle", node.text ?? "Select");
        return [root];
      };
      return node;
    }
    if (name === "focused") {
      if (!kind(first, "binding")) throw new Error("focused requires a focus binding");
      node.focus = { value: first.get() === true, update: value => first.set(value) };
      return node;
    }
    const field = (value: Value) => node.settings.set(name, setting(value));
    if (name === "swipeActions") {
      const result = view("swipeActions", [node, ...views(call(first, [], key + "/actions"))]);
      result.settings.set("edge", setting(named.get("edge") ?? { kind: "enum", name: "trailing" }));
      return result;
    }
    if (name === "onDelete") {
      const action = named.get("perform") ?? first;
      node.children = node.children.map((row, index) => ({ ...view("EditableRow", [row]),
        remove: this.editing ? () => { call(action, [{ value: [index] }], key + "/delete"); } : undefined }));
      return node;
    }
    if (name === "sheet" || name === "navigationDestination" || name === "alert") {
      const binding = named.get("item") ?? named.get("isPresented") ?? null;
      const dismiss = close(binding);
      const result = view(name, [node]);
      if (!kind(binding, "binding") || !binding.get()) return result;
      const content = positional.find((value) => typeof value === "function") ?? null;
      const args = named.has("item") ? [{ value: binding.get() }] : [];
      const child = views(call(content, args, key + "/presentation", dismiss));
      result.children.push(...child);
      result.dismiss = dismiss;
      if (name === "alert") {
        result.text = label(first);
        result.message = named.has("message") ? views(call(named.get("message")!, [], key + "/message")) : [];
      }
      return result;
    }
    switch (name) {
      case "keyboardType": field(first); break;
      case "tag": field(first); break;
      case "tabItem": {
        const title = (node: WebView): string => node.text ?? node.children.map(title).join(" ");
        node.settings.set("tabTitle", views(call(first, [], key + "/tabItem")).map(title).join(" "));
        break;
      }
      case "pickerStyle": field(first); break;
      case "bold": node.settings.set("fontWeight", "bold"); break;
      case "opacity": node.settings.set("opacity", Math.max(0, Math.min(1, number(first)))); break;
      case "padding":
        node.settings.set(`padding:${kind(first, "enum") ? first.name : "all"}`,
          number(kind(first, "enum") ? positional[1] ?? 16 : first ?? 16));
        break;
      case "frame":
        for (const [key, value] of named) node.settings.set(key, setting(value));
        break;
      case "font":
        if (Array.isArray(first)) {
          node.settings.set("fontSize", number(first[0] ?? 16));
          if (first.length > 1) node.settings.set("fontWeight", setting(first[1]));
        } else field(first);
        break;
      case "foregroundStyle":
      case "foregroundColor":
      case "background":
      case "fill":
      case "tint":
        node.settings.set(name === "fill" ? "background" : name === "foregroundColor" ? "foregroundStyle" : name, color(first));
        break;
      case "clipShape":
      case "cornerRadius": node.settings.set("cornerRadius", number(first)); break;
      case "resizable": node.settings.set("objectFit", "fill"); break;
      case "scaledToFill": node.settings.set("objectFit", "cover"); break;
      case "scaledToFit": node.settings.set("objectFit", "contain"); break;
      case "toolbar":
        if (typeof first === "function") node.children.unshift(view("Toolbar", views(call(first, [], key + "/toolbar"))));
        break;
      case "presentationDetents":
        if (Array.isArray(first) && Array.isArray(first[0])) node.settings.set("minHeight", number(first[0][0] ?? 0));
        break;
      case "presentationCornerRadius": node.settings.set("cornerRadius", number(first)); break;
      case "fontWeight":
      case "disabled":
      case "accessibilityLabel":
      case "navigationTitle":
      case "navigationBarBackButtonHidden":
      case "lineLimit":
      case "presentationDragIndicator": field(first); break;
      case "navigationBarTitle": node.settings.set("navigationTitle", setting(first)); break;
      case "buttonStyle":
      case "ignoresSafeArea":
      case "minimumScaleFactor":
      case "contentShape":
      case "monospacedDigit": break;
      default: throw new Error(`Unsupported SwiftUI modifier '.${name}'`);
    }
    return node;
  }
}
