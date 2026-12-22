import { joinPath } from "./pointer.js";
import type { ValidationError } from "./types.js";

export type ParseDiagnostic = ValidationError;

export function diag(
  code: ValidationError["code"],
  path: string,
  message: string,
  details?: ValidationError["details"],
): ValidationError {
  return details ? { code, path, message, details } : { code, path, message };
}

export interface JsonEntry {
  key: string;
  value: JsonNode;
  keyBad: ParseDiagnostic | null;
}

export type JsonNode =
  | { t: "object"; entries: JsonEntry[]; path: string }
  | { t: "array"; items: JsonNode[]; path: string }
  | { t: "string"; value: string; path: string; bad?: ValidationError }
  | { t: "number"; value: number; path: string }
  | { t: "bool"; value: boolean; path: string }
  | { t: "null"; path: string }
  | { t: "error"; path: string; diagnostic: ValidationError };

export interface JsonParseResult {
  root: JsonNode;
  fatal: ValidationError | null;
}

function syntaxError(path: string, position: number): ValidationError {
  return {
    code: "E_INVALID_DEFAULT_OR_RANGE",
    path,
    message: `Invalid JSON syntax at position ${position}.`,
  };
}

function numberError(path: string, raw: string): ValidationError {
  return {
    code: "E_INVALID_DEFAULT_OR_RANGE",
    path,
    message: `Number "${raw}" is not an integer in [-999999, 999999] without an exponent or leading zero.`,
  };
}

function controlError(codePoint: number): ValidationError {
  const hex = codePoint.toString(16).toUpperCase().padStart(4, "0");
  return {
    code: "E_INVALID_DEFAULT_OR_RANGE",
    path: "",
    message: `String contains control character U+${hex}.`,
  };
}

function surrogateError(codePoint: number): ValidationError {
  const hex = codePoint.toString(16).toUpperCase().padStart(4, "0");
  return {
    code: "E_INVALID_DEFAULT_OR_RANGE",
    path: "",
    message: `String contains unpaired surrogate U+${hex}.`,
  };
}

function isControlCode(codePoint: number): boolean {
  return codePoint <= 0x1f || (codePoint >= 0x7f && codePoint <= 0x9f);
}

function depthError(path: string): ValidationError {
  return {
    code: "E_MAX_DEPTH",
    path,
    message: "Nesting depth exceeds 12.",
  };
}

function isAcceptableInteger(raw: string): boolean {
  const match = /^(-?)(0|[1-9][0-9]*)$/.exec(raw);
  if (!match) return false;
  const digits = match[2]!;
  if (digits.length > 6) return false;
  if (digits.length === 6 && digits > "999999") return false;
  return true;
}

class Parser {
  private index = 0;
  private fatal: ValidationError | null = null;

  constructor(private readonly text: string) {}

  parse(): JsonParseResult {
    this.skipWs();
    if (this.index >= this.text.length) {
      const root = this.fail("", this.index);
      return { root, fatal: this.fatal };
    }
    const root = this.parseValue("", 1);
    if (!this.fatal) {
      this.skipWs();
      if (this.index < this.text.length) this.fail("", this.index);
    }
    return { root, fatal: this.fatal };
  }

  private parseValue(path: string, level: number): JsonNode {
    if (this.fatal) return { t: "error", path, diagnostic: this.fatal };
    this.skipWs();
    if (this.index >= this.text.length) return this.fail(path, this.index);
    const ch = this.text[this.index]!;
    if (ch === "{" || ch === "[") {
      if (level >= 13) {
        const diagnostic = depthError(path);
        this.skipValue();
        if (this.fatal) return { t: "error", path, diagnostic: this.fatal };
        return { t: "error", path, diagnostic };
      }
      return ch === "{" ? this.parseObject(path, level) : this.parseArray(path, level);
    }
    if (ch === '"') return this.parseString(path);
    if (ch === "-" || this.isDigit(ch)) return this.parseNumber(path);
    if (this.consumeLiteral("true")) return { t: "bool", value: true, path };
    if (this.consumeLiteral("false")) return { t: "bool", value: false, path };
    if (this.consumeLiteral("null")) return { t: "null", path };
    return this.fail(path, this.index);
  }

  private parseObject(path: string, level: number): JsonNode {
    this.index += 1;
    const entries: JsonEntry[] = [];
    this.skipWs();
    if (this.text[this.index] === "}") {
      this.index += 1;
      return { t: "object", entries, path };
    }
    while (!this.fatal) {
      this.skipWs();
      if (this.text[this.index] !== '"') return this.fail(path, this.index);
      const parsed = this.parseStringContent();
      if (!parsed || this.fatal) return this.fail(path, this.index);
      this.skipWs();
      if (this.text[this.index] !== ":") return this.fail(path, this.index);
      this.index += 1;
      const keyPath = joinPath(path, parsed.value);
      const value = this.parseValue(keyPath, level + 1);
      entries.push({
        key: parsed.value,
        value,
        keyBad: parsed.bad ? { ...parsed.bad, path: keyPath } : null,
      });
      if (this.fatal) return { t: "object", entries, path };
      this.skipWs();
      if (this.text[this.index] === ",") {
        this.index += 1;
        this.skipWs();
        if (this.text[this.index] === "}") return this.fail(path, this.index);
        continue;
      }
      if (this.text[this.index] === "}") {
        this.index += 1;
        return { t: "object", entries, path };
      }
      return this.fail(path, this.index);
    }
    return { t: "error", path, diagnostic: this.fatal! };
  }

  private parseArray(path: string, level: number): JsonNode {
    this.index += 1;
    const items: JsonNode[] = [];
    this.skipWs();
    if (this.text[this.index] === "]") {
      this.index += 1;
      return { t: "array", items, path };
    }
    let itemIndex = 0;
    while (!this.fatal) {
      const item = this.parseValue(`${path}/${itemIndex}`, level + 1);
      items.push(item);
      itemIndex += 1;
      if (this.fatal) return { t: "array", items, path };
      this.skipWs();
      if (this.text[this.index] === ",") {
        this.index += 1;
        this.skipWs();
        if (this.text[this.index] === "]") return this.fail(path, this.index);
        continue;
      }
      if (this.text[this.index] === "]") {
        this.index += 1;
        return { t: "array", items, path };
      }
      return this.fail(path, this.index);
    }
    return { t: "error", path, diagnostic: this.fatal! };
  }

  private parseString(path: string): JsonNode {
    const parsed = this.parseStringContent();
    if (!parsed || this.fatal) return this.fail(path, this.index);
    if (parsed.bad) {
      return { t: "string", value: parsed.value, path, bad: { ...parsed.bad, path } };
    }
    return { t: "string", value: parsed.value, path };
  }

  private parseStringContent(): { value: string; bad?: ValidationError } | null {
    this.index += 1;
    let value = "";
    let bad: ValidationError | undefined;
    const markControl = (codePoint: number): void => {
      if (!bad) bad = controlError(codePoint);
    };
    const markSurrogate = (codePoint: number): void => {
      if (!bad) bad = surrogateError(codePoint);
    };
    while (this.index < this.text.length) {
      const code = this.text.charCodeAt(this.index);
      if (code === 0x22) {
        this.index += 1;
        return { value, bad };
      }
      if (code === 0x5c) {
        this.index += 1;
        if (this.index >= this.text.length) {
          this.fail("", this.index);
          return null;
        }
        const escaped = this.text[this.index]!;
        if (escaped === '"' || escaped === "\\" || escaped === "/") {
          value += escaped;
          this.index += 1;
          continue;
        }
        if (escaped === "b") {
          value += "\b";
          markControl(0x08);
          this.index += 1;
          continue;
        }
        if (escaped === "f") {
          value += "\f";
          markControl(0x0c);
          this.index += 1;
          continue;
        }
        if (escaped === "n") {
          value += "\n";
          markControl(0x0a);
          this.index += 1;
          continue;
        }
        if (escaped === "r") {
          value += "\r";
          markControl(0x0d);
          this.index += 1;
          continue;
        }
        if (escaped === "t") {
          value += "\t";
          markControl(0x09);
          this.index += 1;
          continue;
        }
        if (escaped === "u") {
          this.index += 1;
          const codePoint = this.readHex4();
          if (codePoint === null) {
            this.fail("", this.index);
            return null;
          }
          if (codePoint >= 0xd800 && codePoint <= 0xdbff) {
            if (this.text.startsWith("\\u", this.index)) {
              const saved = this.index;
              this.index += 2;
              const low = this.readHex4();
              if (low !== null && low >= 0xdc00 && low <= 0xdfff) {
                value += String.fromCharCode(codePoint, low);
                continue;
              }
              this.index = saved;
            }
            markSurrogate(codePoint);
            value += String.fromCharCode(codePoint);
            continue;
          }
          if (codePoint >= 0xdc00 && codePoint <= 0xdfff) {
            markSurrogate(codePoint);
            value += String.fromCharCode(codePoint);
            continue;
          }
          if (isControlCode(codePoint)) markControl(codePoint);
          value += String.fromCharCode(codePoint);
          continue;
        }
        this.fail("", this.index);
        return null;
      }
      if (code >= 0xd800 && code <= 0xdbff) {
        const next = this.index + 1 < this.text.length ? this.text.charCodeAt(this.index + 1) : -1;
        if (next >= 0xdc00 && next <= 0xdfff) {
          value += this.text.slice(this.index, this.index + 2);
          this.index += 2;
          continue;
        }
        markSurrogate(code);
        value += this.text[this.index]!;
        this.index += 1;
        continue;
      }
      if (code >= 0xdc00 && code <= 0xdfff) {
        markSurrogate(code);
        value += this.text[this.index]!;
        this.index += 1;
        continue;
      }
      if (isControlCode(code)) {
        markControl(code);
        value += this.text[this.index]!;
        this.index += 1;
        continue;
      }
      value += this.text[this.index]!;
      this.index += 1;
    }
    this.fail("", this.index);
    return null;
  }

  private parseNumber(path: string): JsonNode {
    const start = this.index;
    if (this.text[this.index] === "-") this.index += 1;
    if (!this.isDigit(this.text[this.index])) return this.fail(path, start);
    while (this.isDigit(this.text[this.index])) this.index += 1;
    if (this.text[this.index] === ".") {
      this.index += 1;
      if (!this.isDigit(this.text[this.index])) return this.fail(path, start);
      while (this.isDigit(this.text[this.index])) this.index += 1;
    }
    const exponent = this.text[this.index];
    if (exponent === "e" || exponent === "E") {
      this.index += 1;
      const sign = this.text[this.index];
      if (sign === "+" || sign === "-") this.index += 1;
      if (!this.isDigit(this.text[this.index])) return this.fail(path, start);
      while (this.isDigit(this.text[this.index])) this.index += 1;
    }
    const raw = this.text.slice(start, this.index);
    if (!isAcceptableInteger(raw)) {
      return { t: "error", path, diagnostic: numberError(path, raw) };
    }
    const numeric = Number(raw);
    return { t: "number", value: Object.is(numeric, -0) ? 0 : numeric, path };
  }

  private skipValue(): void {
    if (this.fatal) return;
    this.skipWs();
    const ch = this.text[this.index];
    if (ch === "{") {
      this.skipContainer("{", "}");
      return;
    }
    if (ch === "[") {
      this.skipContainer("[", "]");
      return;
    }
    if (ch === '"') {
      this.skipString();
      return;
    }
    if (ch === "-" || this.isDigit(ch)) {
      this.parseNumber("");
      return;
    }
    if (
      this.consumeLiteral("true") ||
      this.consumeLiteral("false") ||
      this.consumeLiteral("null")
    ) {
      return;
    }
    this.fail("", this.index);
  }

  private skipContainer(open: string, close: string): void {
    this.index += 1;
    let depth = 1;
    while (this.index < this.text.length && depth > 0) {
      const ch = this.text[this.index]!;
      if (ch === '"') {
        this.skipString();
        if (this.fatal) return;
        continue;
      }
      if (ch === open) depth += 1;
      else if (ch === close) depth -= 1;
      this.index += 1;
    }
    if (depth !== 0) this.fail("", this.index);
  }

  private skipString(): void {
    const parsed = this.parseStringContent();
    if (!parsed) this.fail("", this.index);
  }

  private readHex4(): number | null {
    if (this.index + 4 > this.text.length) return null;
    let value = 0;
    for (let k = 0; k < 4; k++) {
      const hex = this.text.charCodeAt(this.index + k);
      let digit: number;
      if (hex >= 48 && hex <= 57) digit = hex - 48;
      else if (hex >= 97 && hex <= 102) digit = hex - 87;
      else if (hex >= 65 && hex <= 70) digit = hex - 55;
      else return null;
      value = (value << 4) | digit;
    }
    this.index += 4;
    return value;
  }

  private consumeLiteral(literal: string): boolean {
    if (!this.text.startsWith(literal, this.index)) return false;
    const next = this.text[this.index + literal.length];
    if (next !== undefined && /[A-Za-z0-9_]/.test(next)) return false;
    this.index += literal.length;
    return true;
  }

  private skipWs(): void {
    while (this.index < this.text.length) {
      const code = this.text.charCodeAt(this.index);
      if (code === 32 || code === 9 || code === 10 || code === 13) this.index += 1;
      else break;
    }
  }

  private isDigit(ch: string | undefined): boolean {
    if (!ch) return false;
    const code = ch.charCodeAt(0);
    return code >= 48 && code <= 57;
  }

  private fail(path: string, position: number): JsonNode {
    if (!this.fatal) this.fatal = syntaxError(path, position);
    return { t: "error", path, diagnostic: this.fatal };
  }
}

export function parseJson(text: string): JsonParseResult {
  return new Parser(text).parse();
}

export function nodeToJson(node: JsonNode): unknown {
  switch (node.t) {
    case "string":
      return node.value;
    case "number":
      return node.value;
    case "bool":
      return node.value;
    case "null":
      return null;
    case "array":
      return node.items.map((item) => nodeToJson(item));
    case "object": {
      const out: Record<string, unknown> = {};
      for (const entry of node.entries) {
        if (Object.hasOwn(out, entry.key)) continue;
        Object.defineProperty(out, entry.key, {
          value: nodeToJson(entry.value),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return out;
    }
    case "error":
      throw new Error("invalid JSON node");
  }
}

export function toPlain(node: JsonNode): unknown {
  return nodeToJson(node);
}
