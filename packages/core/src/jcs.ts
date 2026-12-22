import { utf16cmp } from "./pointer.js";

function serializeString(value: string): string {
  const text = value.normalize("NFC");
  let out = '"';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0x22) out += '\\"';
    else if (code === 0x5c) out += "\\\\";
    else if (code === 0x08) out += "\\b";
    else if (code === 0x09) out += "\\t";
    else if (code === 0x0a) out += "\\n";
    else if (code === 0x0c) out += "\\f";
    else if (code === 0x0d) out += "\\r";
    else if (code < 0x20) out += `\\u${code.toString(16).padStart(4, "0")}`;
    else out += text[i]!;
  }
  return `${out}"`;
}

function serializeNumber(value: number): string {
  if (Object.is(value, -0)) return "0";
  return String(value);
}

export function jcsSerialize(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return serializeNumber(value);
  if (typeof value === "string") return serializeString(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => jcsSerialize(item)).join(",")}]`;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort(utf16cmp);
    return `{${keys
      .map((key) => `${serializeString(key)}:${jcsSerialize(record[key])}`)
      .join(",")}}`;
  }
  return "null";
}
