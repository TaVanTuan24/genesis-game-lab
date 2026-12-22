import { diag, type JsonEntry, type JsonNode, type ParseDiagnostic } from "./parse-json.js";
import { compareUtf16, joinPath } from "./pointer.js";
import type { ValidationError } from "./types.js";

const ID_RE = /^[a-z][a-z0-9_-]{0,31}$/;
const AUTHOR_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const TAG_RE = /^[a-z0-9-]{1,24}$/;
const COLOR_RE = /^#[0-9a-f]{6}$/;
const RANGE_RE =
  /^>=(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*) <(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

const FORBIDDEN_KEYS = new Set([
  "eval",
  "function",
  "script",
  "bytecode",
  "command",
  "shell",
  "callbackurl",
  "webhook",
  "url",
  "href",
  "endpoint",
  "path",
  "file",
  "filename",
  "filepath",
  "module",
  "require",
  "import",
  "exec",
  "spawn",
  "child_process",
]);

const CMP = new Set(["eq", "ne", "lt", "lte", "gt", "gte"]);

type FieldKind =
  | "tile"
  | "entity"
  | "event"
  | "resource"
  | "cmp"
  | "int"
  | "count"
  | "outcome"
  | "reason"
  | "x"
  | "y";

interface OpSpec {
  required: string[];
  optional: string[];
  fields: ReadonlyMap<string, FieldKind>;
}

function op(
  required: string[],
  optional: string[],
  fields: Record<string, FieldKind> = {},
): OpSpec {
  return { required, optional, fields: new Map(Object.entries(fields)) };
}

const TRIGGERS: ReadonlyMap<string, OpSpec> = new Map<string, OpSpec>([
  ["on_turn_start", op([], [])],
  ["on_player_move", op([], [])],
  ["on_player_enter_tile", op(["tileId"], [], { tileId: "tile" })],
  [
    "on_player_interact",
    op([], ["tileId", "entityTypeId"], {
      tileId: "tile",
      entityTypeId: "entity",
    }),
  ],
  ["on_entity_overlap", op(["entityTypeId"], [], { entityTypeId: "entity" })],
  ["on_event", op(["eventId"], [], { eventId: "event" })],
  ["on_turn_end", op([], [])],
]);

const CONDITIONS: ReadonlyMap<string, OpSpec> = new Map<string, OpSpec>([
  [
    "resource_cmp",
    op(["resourceId", "cmp", "value"], [], {
      resourceId: "resource",
      cmp: "cmp",
      value: "int",
    }),
  ],
  ["turn_cmp", op(["cmp", "value"], [], { cmp: "cmp", value: "int" })],
  ["player_on_tile", op(["tileId"], [], { tileId: "tile" })],
  [
    "entity_count_cmp",
    op(["entityTypeId", "cmp", "value"], [], {
      entityTypeId: "entity",
      cmp: "cmp",
      value: "int",
    }),
  ],
  ["player_adjacent_entity", op(["entityTypeId"], [], { entityTypeId: "entity" })],
  ["entity_at_player", op(["entityTypeId"], [], { entityTypeId: "entity" })],
]);

const EFFECTS: ReadonlyMap<string, OpSpec> = new Map<string, OpSpec>([
  ["modify_resource", op(["resourceId", "delta"], [], { resourceId: "resource", delta: "int" })],
  ["set_resource", op(["resourceId", "value"], [], { resourceId: "resource", value: "int" })],
  ["set_tile_at_player", op(["tileId"], [], { tileId: "tile" })],
  ["set_tile_at", op(["x", "y", "tileId"], [], { x: "x", y: "y", tileId: "tile" })],
  ["remove_entity_at_player", op(["entityTypeId"], [], { entityTypeId: "entity" })],
  [
    "spawn_entity_random_walkable",
    op(["entityTypeId", "count"], [], {
      entityTypeId: "entity",
      count: "count",
    }),
  ],
  ["move_entities_patrol", op(["entityTypeId"], [], { entityTypeId: "entity" })],
  ["emit_event", op(["eventId"], [], { eventId: "event" })],
  ["end_game", op(["outcome", "reason"], [], { outcome: "outcome", reason: "reason" })],
]);

interface KeyGroup {
  key: string;
  value: JsonNode;
  values: JsonNode[];
  extra: number;
  keyBad: ParseDiagnostic | null;
}

interface Ctx {
  diags: ValidationError[];
  tileWalk: Map<string, boolean>;
  entities: Set<string>;
  resources: Set<string>;
  events: Set<string>;
  rules: Set<string>;
  objectives: Set<string>;
  initialInstances: Set<string>;
  gridWidth?: number;
  gridHeight?: number;
  rows?: string[][];
  occupied: Map<string, string>;
}

function asciiLower(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    out += code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : value[i];
  }
  return out;
}

function isForbiddenKey(key: string): boolean {
  return FORBIDDEN_KEYS.has(asciiLower(key));
}

function isAsciiAlpha(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isSchemePunct(code: number): boolean {
  return code === 43 || code === 45 || code === 46;
}

const KNOWN_URI_SCHEMES = new Set([
  "http",
  "https",
  "ftp",
  "ftps",
  "file",
  "data",
  "mailto",
  "javascript",
  "vbscript",
  "tel",
  "sms",
  "urn",
  "ws",
  "wss",
  "blob",
  "about",
  "irc",
  "ssh",
  "git",
  "magnet",
  "geo",
  "sip",
  "sips",
  "xmpp",
  "ldap",
  "ldaps",
  "news",
  "nntp",
  "did",
]);

function isAsciiAlphaNum(code: number): boolean {
  return isAsciiAlpha(code) || (code >= 48 && code <= 57);
}

function hasEmbeddedUri(value: string): boolean {
  // Linear-time check for embedded URIs while allowing ordinary prose colons like "Final score: 42":
  // 1) Any <scheme>:// or <scheme>:<non-whitespace> anywhere in the string.
  // 2) Any known URI scheme (e.g. mailto:, urn:, https:, javascript:) even if empty-path or space-followed.
  // 3) Any alpha-started scheme containing '+' (e.g. custom+1:) even if empty-path.
  let colon = value.indexOf(":");
  while (colon !== -1) {
    const hasNonWsAfter = colon + 1 < value.length && !/\s/.test(value[colon + 1]!);
    if (value.startsWith("//", colon + 1) || hasNonWsAfter) {
      let pos = colon - 1;
      while (pos >= 0) {
        const code = value.charCodeAt(pos);
        if (isAsciiAlpha(code)) return true;
        if ((code >= 48 && code <= 57) || isSchemePunct(code)) {
          pos -= 1;
        } else {
          break;
        }
      }
    } else {
      let pos = colon - 1;
      let sawPlusToRight = false;
      while (pos >= 0) {
        const code = value.charCodeAt(pos);
        if (isAsciiAlpha(code)) {
          if (sawPlusToRight) return true;
          pos -= 1;
        } else if ((code >= 48 && code <= 57) || isSchemePunct(code)) {
          if (code === 43) sawPlusToRight = true;
          pos -= 1;
        } else {
          break;
        }
      }
      let alphaStart = colon;
      while (alphaStart > 0 && isAsciiAlpha(value.charCodeAt(alphaStart - 1))) {
        alphaStart -= 1;
      }
      if (
        alphaStart < colon &&
        (alphaStart === 0 || !isAsciiAlphaNum(value.charCodeAt(alphaStart - 1)))
      ) {
        const scheme = asciiLower(value.slice(alphaStart, colon));
        if (KNOWN_URI_SCHEMES.has(scheme)) return true;
      }
    }
    colon = value.indexOf(":", colon + 1);
  }
  return false;
}

function isForbiddenString(value: string): boolean {
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) return true;
  if (hasEmbeddedUri(value)) return true;
  if (value.includes("../")) return true;
  return value.startsWith("/") || value.startsWith("./") || value.startsWith("\\");
}

function isIndexableId(id: string): boolean {
  if (id.startsWith("sys_") || id.startsWith("__")) return false;
  return ID_RE.test(id);
}

function isValidRange(value: string): boolean {
  const match = RANGE_RE.exec(value);
  if (!match) return false;
  const parts = match.slice(1, 7).map((part) => BigInt(part as string));
  for (let i = 0; i < 3; i++) {
    const lower = parts[i] as bigint;
    const upper = parts[i + 3] as bigint;
    if (lower < upper) return true;
    if (lower > upper) return false;
  }
  return false;
}

function describeNode(node: JsonNode): string {
  switch (node.t) {
    case "string": {
      const sample = node.value.length > 40 ? `${node.value.slice(0, 40)}...` : node.value;
      return `string ${JSON.stringify(sample)}`;
    }
    case "number":
      return `number ${node.value}`;
    case "bool":
      return `boolean ${node.value}`;
    case "null":
      return "null";
    case "array":
      return "array";
    case "object":
      return "object";
    case "error":
      return "invalid value";
  }
}

function push(ctx: Ctx, error: ValidationError): void {
  ctx.diags.push(error);
}

function pushParse(
  ctx: Ctx,
  error: { code: ValidationError["code"]; path: string; message: string },
): void {
  push(ctx, diag(error.code, error.path, error.message));
}

type PathSeg = { kind: "key"; key: string } | { kind: "index"; index: number };

interface DepthEntry {
  error: ValidationError;
  segs: PathSeg[];
}

function comparePathSegs(a: readonly PathSeg[], b: readonly PathSeg[]): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const sa = a[i]!;
    const sb = b[i]!;
    if (sa.kind !== sb.kind) return sa.kind === "index" ? -1 : 1;
    if (sa.kind === "index" && sb.kind === "index") {
      if (sa.index !== sb.index) return sa.index - sb.index;
      continue;
    }
    const cmp = compareUtf16((sa as { key: string }).key, (sb as { key: string }).key);
    if (cmp !== 0) return cmp;
  }
  return a.length - b.length;
}

function collectDepthEntries(node: JsonNode, segs: PathSeg[], out: DepthEntry[]): void {
  if (node.t === "error") {
    if (node.diagnostic.code === "E_MAX_DEPTH") {
      out.push({
        error: diag(node.diagnostic.code, node.diagnostic.path, node.diagnostic.message),
        segs: segs.slice(),
      });
    }
    return;
  }
  if (node.t === "array") {
    for (let i = 0; i < node.items.length; i++) {
      segs.push({ kind: "index", index: i });
      collectDepthEntries(node.items[i] as JsonNode, segs, out);
      segs.pop();
    }
    return;
  }
  if (node.t !== "object") return;
  const groups = groupEntries(node.entries);
  for (const key of [...groups.keys()].sort(compareUtf16)) {
    const group = groups.get(key) as KeyGroup;
    if (isForbiddenKey(key)) continue;
    segs.push({ kind: "key", key });
    if (group.extra > 0) {
      const dupEntries: DepthEntry[] = [];
      for (const val of group.values) collectDepthEntries(val, segs, dupEntries);
      dupEntries.sort((a, b) => comparePathSegs(a.segs, b.segs));
      for (const entry of dupEntries) out.push(entry);
    } else {
      collectDepthEntries(group.value, segs, out);
    }
    segs.pop();
  }
}

function collectDepthErrors(ctx: Ctx, node: JsonNode): void {
  const entries: DepthEntry[] = [];
  collectDepthEntries(node, [], entries);
  for (const entry of entries) push(ctx, entry.error);
}

function collectDuplicateDepthErrors(ctx: Ctx, group: KeyGroup): void {
  const dupEntries: DepthEntry[] = [];
  for (const val of group.values) collectDepthEntries(val, [], dupEntries);
  dupEntries.sort((a, b) => comparePathSegs(a.segs, b.segs));
  for (const entry of dupEntries) push(ctx, entry.error);
}

function typeError(ctx: Ctx, path: string, expected: string, node: JsonNode): void {
  push(
    ctx,
    diag("E_INVALID_DEFAULT_OR_RANGE", path, `Expected ${expected}, got ${describeNode(node)}.`),
  );
  if (node.t === "array" || node.t === "object") {
    collectDepthErrors(ctx, node);
  }
}

function rejectParse(ctx: Ctx, node: JsonNode): boolean {
  if (node.t !== "error") return false;
  pushParse(ctx, node.diagnostic);
  return true;
}

function uniqueMap(node: JsonNode): Map<string, JsonNode> {
  const map = new Map<string, JsonNode>();
  if (node.t !== "object") return map;
  const duplicated = new Set<string>();
  for (const entry of node.entries) {
    if (duplicated.has(entry.key)) continue;
    if (map.has(entry.key)) {
      map.delete(entry.key);
      duplicated.add(entry.key);
    } else {
      map.set(entry.key, entry.value);
    }
  }
  return map;
}

function readNumberField(node: JsonNode, key: string): number | null {
  const value = uniqueMap(node).get(key);
  return value && value.t === "number" ? value.value : null;
}

function groupEntries(entries: JsonEntry[]): Map<string, KeyGroup> {
  const groups = new Map<string, KeyGroup>();
  for (const entry of entries) {
    const existing = groups.get(entry.key);
    if (!existing) {
      groups.set(entry.key, {
        key: entry.key,
        value: entry.value,
        values: [entry.value],
        extra: 0,
        keyBad: entry.keyBad,
      });
    } else {
      existing.extra += 1;
      existing.values.push(entry.value);
      if (!existing.keyBad && entry.keyBad) existing.keyBad = entry.keyBad;
    }
  }
  return groups;
}

function emitKeyPreamble(ctx: Ctx, group: KeyGroup | undefined, path: string, key: string): boolean {
  if (!group) return false;
  if (group.keyBad) pushParse(ctx, group.keyBad);
  for (let i = 0; i < group.extra; i++) {
    push(ctx, diag("E_DUPLICATE_ID", path, `Duplicate key "${key}".`));
  }
  return group.extra > 0;
}

function asString(ctx: Ctx, node: JsonNode, path: string): string | null {
  if (rejectParse(ctx, node)) return null;
  if (node.t !== "string") {
    typeError(ctx, path, "a string", node);
    return null;
  }
  if (node.bad) {
    pushParse(ctx, node.bad);
    return null;
  }
  if (isForbiddenString(node.value)) {
    push(ctx, diag("E_FORBIDDEN_CONSTRUCT", path, `String "${node.value}" is forbidden.`));
    return null;
  }
  return node.value;
}

function readInt(ctx: Ctx, node: JsonNode, path: string): number | null {
  if (rejectParse(ctx, node)) return null;
  if (node.t !== "number") {
    typeError(ctx, path, "an integer", node);
    return null;
  }
  return node.value;
}

function asBool(ctx: Ctx, node: JsonNode, path: string): void {
  if (rejectParse(ctx, node)) return;
  if (node.t !== "bool") typeError(ctx, path, "a boolean", node);
}

function codePointLength(value: string): number {
  let count = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i += 1;
    }
    count += 1;
  }
  return count;
}

function checkText(
  ctx: Ctx,
  node: JsonNode,
  path: string,
  min: number,
  max: number,
  label: string,
  unit: "codepoints" | "utf16" = "codepoints",
): void {
  const value = asString(ctx, node, path);
  if (value === null) return;
  const len = unit === "utf16" ? value.length : codePointLength(value);
  if (len < min || len > max) {
    push(
      ctx,
      diag(
        "E_INVALID_DEFAULT_OR_RANGE",
        path,
        `${label} length ${len} is outside [${min}, ${max}].`,
      ),
    );
  }
}

function checkUserId(
  ctx: Ctx,
  node: JsonNode,
  path: string,
  seen: Set<string> | null,
): string | null {
  const value = asString(ctx, node, path);
  if (value === null) return null;
  if (value.startsWith("sys_") || value.startsWith("__")) {
    push(ctx, diag("E_RESERVED_ID", path, `Identifier "${value}" uses a reserved prefix.`));
    return null;
  }
  if (!ID_RE.test(value)) {
    push(ctx, diag("E_INVALID_ID", path, `Identifier "${value}" is not a valid id.`));
    return null;
  }
  if (seen) {
    if (seen.has(value)) {
      push(ctx, diag("E_DUPLICATE_ID", path, `Identifier "${value}" is duplicated.`));
      return null;
    }
    seen.add(value);
  }
  return value;
}

function checkRef(
  ctx: Ctx,
  node: JsonNode,
  path: string,
  registry: string,
  ids: { has(id: string): boolean },
): void {
  const value = asString(ctx, node, path);
  if (value === null) return;
  if (!ids.has(value)) {
    push(
      ctx,
      diag("E_BROKEN_REF", path, `Reference "${value}" does not resolve in ${registry}.`, {
        registry,
        id: value,
      }),
    );
  }
}

function boundOf(node: JsonNode, key: string, fallback: number): number | null {
  const groups = groupEntries(node.t === "object" ? node.entries : []);
  const group = groups.get(key);
  if (!group) return fallback;
  if (group.extra > 0) return null;
  return group.value.t === "number" ? group.value.value : null;
}

type FieldHandler = (key: string, value: JsonNode, path: string) => void;

function visitFields(
  ctx: Ctx,
  node: JsonNode,
  path: string,
  required: readonly string[],
  allowed: ReadonlySet<string>,
  onField: FieldHandler,
): void {
  const groups = groupEntries(node.t === "object" ? node.entries : []);
  const names = new Set<string>([...groups.keys(), ...required]);
  const ordered = [...names].sort(compareUtf16);
  for (const key of ordered) {
    const fieldPath = joinPath(path, key);
    const group = groups.get(key);
    const duplicated = emitKeyPreamble(ctx, group, fieldPath, key);
    if (!group) {
      push(ctx, diag("E_INVALID_DEFAULT_OR_RANGE", fieldPath, `Missing required field "${key}".`));
      continue;
    }
    if (isForbiddenKey(key)) {
      push(ctx, diag("E_FORBIDDEN_CONSTRUCT", fieldPath, `Key "${key}" is forbidden.`));
      continue;
    }
    if (duplicated) {
      collectDuplicateDepthErrors(ctx, group);
      continue;
    }
    if (!allowed.has(key)) {
      push(ctx, diag("E_UNKNOWN_FIELD", fieldPath, `Field "${key}" is not allowed.`));
      walkFree(ctx, group.value, fieldPath);
      continue;
    }
    onField(key, group.value, fieldPath);
  }
}

function walkFree(ctx: Ctx, node: JsonNode, path: string): void {
  if (node.t === "error") {
    pushParse(ctx, node.diagnostic);
    return;
  }
  if (node.t === "string") {
    if (node.bad) pushParse(ctx, node.bad);
    else if (isForbiddenString(node.value)) {
      push(ctx, diag("E_FORBIDDEN_CONSTRUCT", path, `String "${node.value}" is forbidden.`));
    }
    return;
  }
  if (node.t === "array") {
    for (let i = 0; i < node.items.length; i++) {
      walkFree(ctx, node.items[i] as JsonNode, `${path}/${i}`);
    }
    return;
  }
  if (node.t !== "object") return;
  const groups = groupEntries(node.entries);
  for (const key of [...groups.keys()].sort(compareUtf16)) {
    const fieldPath = joinPath(path, key);
    const group = groups.get(key) as KeyGroup;
    const duplicated = emitKeyPreamble(ctx, group, fieldPath, key);
    if (isForbiddenKey(key)) {
      push(ctx, diag("E_FORBIDDEN_CONSTRUCT", fieldPath, `Key "${key}" is forbidden.`));
      continue;
    }
    if (duplicated) {
      collectDuplicateDepthErrors(ctx, group);
      continue;
    }
    walkFree(ctx, group.value, fieldPath);
  }
}

function walkArray(
  ctx: Ctx,
  node: JsonNode,
  path: string,
  min: number,
  max: number,
  each: (item: JsonNode, path: string, index: number) => void,
): void {
  if (rejectParse(ctx, node)) return;
  if (node.t !== "array") {
    typeError(ctx, path, "an array", node);
    return;
  }
  if (node.items.length < min || node.items.length > max) {
    push(
      ctx,
      diag("E_LIMIT_EXCEEDED", path, `Count ${node.items.length} is outside [${min}, ${max}].`),
    );
  }
  for (let i = 0; i < node.items.length; i++) {
    each(node.items[i] as JsonNode, `${path}/${i}`, i);
  }
}

function requireObject(
  ctx: Ctx,
  node: JsonNode,
  path: string,
): node is Extract<JsonNode, { t: "object" }> {
  if (rejectParse(ctx, node)) return false;
  if (node.t !== "object") {
    typeError(ctx, path, "an object", node);
    return false;
  }
  return true;
}

function walkCosmetics(ctx: Ctx, key: string, value: JsonNode, path: string): boolean {
  if (key === "displayName") {
    checkText(ctx, value, path, 1, 80, "displayName");
    return true;
  }
  if (key === "glyph") {
    checkText(ctx, value, path, 1, 4, "glyph", "utf16");
    return true;
  }
  if (key === "color") {
    const color = asString(ctx, value, path);
    if (color !== null && !COLOR_RE.test(color)) {
      push(ctx, diag("E_INVALID_DEFAULT_OR_RANGE", path, `Color "${color}" is not #rrggbb.`));
    }
    return true;
  }
  if (key === "description") {
    checkText(ctx, value, path, 1, 240, "description");
    return true;
  }
  return false;
}

const TILE_FIELDS = new Set(["id", "displayName", "glyph", "color", "description", "walkable"]);
const ENTITY_FIELDS = new Set([
  "id",
  "displayName",
  "glyph",
  "color",
  "description",
  "blocksPlayer",
]);
const RESOURCE_FIELDS = new Set([
  "id",
  "displayName",
  "glyph",
  "color",
  "description",
  "initial",
  "min",
  "max",
  "clamp",
]);
const EVENT_FIELDS = new Set(["id", "displayName", "description"]);
const RULE_FIELDS = new Set([
  "id",
  "displayName",
  "glyph",
  "color",
  "description",
  "priority",
  "once",
  "trigger",
  "conditions",
  "effects",
]);
const OBJECTIVE_FIELDS = new Set([
  "id",
  "displayName",
  "glyph",
  "color",
  "description",
  "priority",
  "outcome",
  "conditions",
]);

function walkTile(ctx: Ctx, node: JsonNode, path: string, seen: Set<string>): void {
  if (!requireObject(ctx, node, path)) return;
  visitFields(ctx, node, path, ["id"], TILE_FIELDS, (key, value, fieldPath) => {
    if (key === "id") checkUserId(ctx, value, fieldPath, seen);
    else if (key === "walkable") asBool(ctx, value, fieldPath);
    else walkCosmetics(ctx, key, value, fieldPath);
  });
}

function walkEntityDef(ctx: Ctx, node: JsonNode, path: string, seen: Set<string>): void {
  if (!requireObject(ctx, node, path)) return;
  visitFields(ctx, node, path, ["id"], ENTITY_FIELDS, (key, value, fieldPath) => {
    if (key === "id") checkUserId(ctx, value, fieldPath, seen);
    else if (key === "blocksPlayer") asBool(ctx, value, fieldPath);
    else walkCosmetics(ctx, key, value, fieldPath);
  });
}

function walkResource(ctx: Ctx, node: JsonNode, path: string, seen: Set<string>): void {
  if (!requireObject(ctx, node, path)) return;
  visitFields(ctx, node, path, ["id", "initial"], RESOURCE_FIELDS, (key, value, fieldPath) => {
    if (key === "id") checkUserId(ctx, value, fieldPath, seen);
    else if (key === "initial") {
      const initial = readInt(ctx, value, fieldPath);
      const min = boundOf(node, "min", -999999);
      const max = boundOf(node, "max", 999999);
      if (initial !== null && min !== null && max !== null && (initial < min || initial > max)) {
        push(
          ctx,
          diag(
            "E_INVALID_DEFAULT_OR_RANGE",
            fieldPath,
            `Resource initial ${initial} is outside [${min}, ${max}].`,
          ),
        );
      }
    } else if (key === "min" || key === "max") {
      const current = readInt(ctx, value, fieldPath);
      if (key === "min" && current !== null) {
        const max = boundOf(node, "max", 999999);
        if (max !== null && current > max) {
          push(
            ctx,
            diag(
              "E_INVALID_DEFAULT_OR_RANGE",
              fieldPath,
              `Resource min ${current} is greater than max ${max}.`,
            ),
          );
        }
      }
    } else if (key === "clamp") asBool(ctx, value, fieldPath);
    else walkCosmetics(ctx, key, value, fieldPath);
  });
}

function walkEvent(ctx: Ctx, node: JsonNode, path: string, seen: Set<string>): void {
  if (!requireObject(ctx, node, path)) return;
  visitFields(ctx, node, path, ["id"], EVENT_FIELDS, (key, value, fieldPath) => {
    if (key === "id") checkUserId(ctx, value, fieldPath, seen);
    else walkCosmetics(ctx, key, value, fieldPath);
  });
}

function walkCmp(ctx: Ctx, node: JsonNode, path: string): void {
  const value = asString(ctx, node, path);
  if (value !== null && !CMP.has(value)) {
    push(ctx, diag("E_INVALID_DEFAULT_OR_RANGE", path, `Comparison "${value}" is not allowed.`));
  }
}

function walkCount(ctx: Ctx, node: JsonNode, path: string): void {
  const value = readInt(ctx, node, path);
  if (value !== null && (value < 1 || value > 16)) {
    push(ctx, diag("E_LIMIT_EXCEEDED", path, `Value ${value} is outside [1, 16].`));
  }
}

function walkOutcome(ctx: Ctx, node: JsonNode, path: string): void {
  const value = asString(ctx, node, path);
  if (value !== null && value !== "win" && value !== "lose") {
    push(
      ctx,
      diag("E_INVALID_DEFAULT_OR_RANGE", path, `Outcome "${value}" is not "win" or "lose".`),
    );
  }
}

function walkReason(ctx: Ctx, node: JsonNode, path: string): void {
  const value = asString(ctx, node, path);
  if (value === null) return;
  let printable = value.length >= 1 && value.length <= 120;
  for (let i = 0; printable && i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code > 0x7e) printable = false;
  }
  if (!printable) {
    push(
      ctx,
      diag(
        "E_INVALID_DEFAULT_OR_RANGE",
        path,
        `Reason ${JSON.stringify(value)} must be 1 to 120 printable ASCII characters.`,
      ),
    );
  }
}

function coordLimit(ctx: Ctx, axis: "x" | "y"): number | undefined {
  const size = axis === "x" ? ctx.gridWidth : ctx.gridHeight;
  return size === undefined ? undefined : size - 1;
}

function walkAxisCoord(
  ctx: Ctx,
  node: JsonNode,
  path: string,
  axis: "x" | "y",
  skip: boolean,
): boolean {
  const value = readInt(ctx, node, path);
  if (value === null || skip) return false;
  const max = coordLimit(ctx, axis);
  if (max !== undefined && (value < 0 || value > max)) {
    push(ctx, diag("E_OUT_OF_BOUNDS", path, `Coordinate ${value} is outside [0, ${max}].`));
    return true;
  }
  return false;
}

function walkKind(
  ctx: Ctx,
  kind: FieldKind,
  node: JsonNode,
  path: string,
  xState: { outOfBounds: boolean },
): void {
  switch (kind) {
    case "tile":
      checkRef(ctx, node, path, "tiles", ctx.tileWalk);
      return;
    case "entity":
      checkRef(ctx, node, path, "entities", ctx.entities);
      return;
    case "event":
      checkRef(ctx, node, path, "events", ctx.events);
      return;
    case "resource":
      checkRef(ctx, node, path, "resources", ctx.resources);
      return;
    case "cmp":
      walkCmp(ctx, node, path);
      return;
    case "int":
      readInt(ctx, node, path);
      return;
    case "count":
      walkCount(ctx, node, path);
      return;
    case "outcome":
      walkOutcome(ctx, node, path);
      return;
    case "reason":
      walkReason(ctx, node, path);
      return;
    case "x":
      if (walkAxisCoord(ctx, node, path, "x", false)) xState.outOfBounds = true;
      return;
    case "y":
      walkAxisCoord(ctx, node, path, "y", xState.outOfBounds);
      return;
  }
}

function walkOpcode(
  ctx: Ctx,
  node: JsonNode,
  path: string,
  slot: "trigger" | "condition" | "effect",
): void {
  if (!requireObject(ctx, node, path)) return;
  const groups = groupEntries(node.entries);
  const opPath = joinPath(path, "op");
  const opGroup = groups.get("op");
  const opDuplicated = emitKeyPreamble(ctx, opGroup, opPath, "op");
  const table = slot === "trigger" ? TRIGGERS : slot === "condition" ? CONDITIONS : EFFECTS;
  const allowlist = slot === "effect" ? "effect" : slot;
  let spec: OpSpec | null = null;
  let opName: string | null = null;
  if (!opGroup) {
    push(ctx, diag("E_INVALID_DEFAULT_OR_RANGE", opPath, 'Missing required field "op".'));
  } else if (opDuplicated) {
    collectDuplicateDepthErrors(ctx, opGroup);
  } else {
    const name = asString(ctx, opGroup.value, opPath);
    if (name !== null) {
      opName = name;
      const found = table.get(name);
      if (!found) {
        push(
          ctx,
          diag("E_UNKNOWN_OPCODE", opPath, `Opcode "${name}" is not in the ${allowlist} allowlist.`),
        );
      } else {
        spec = found;
      }
    }
  }

  if (!spec) {
    const keys = [...groups.keys()].filter((key) => key !== "op").sort(compareUtf16);
    for (const key of keys) {
      const fieldPath = joinPath(path, key);
      const group = groups.get(key) as KeyGroup;
      const duplicated = emitKeyPreamble(ctx, group, fieldPath, key);
      if (isForbiddenKey(key)) {
        push(ctx, diag("E_FORBIDDEN_CONSTRUCT", fieldPath, `Key "${key}" is forbidden.`));
        continue;
      }
      if (duplicated) {
      collectDuplicateDepthErrors(ctx, group);
      continue;
    }
      collectDepthErrors(ctx, group.value);
    }
    return;
  }

  const allowed = new Set(["op", ...spec.required, ...spec.optional]);
  const names = new Set<string>([...groups.keys(), ...spec.required]);
  names.delete("op");
  const xState = { outOfBounds: false };
  for (const key of [...names].sort(compareUtf16)) {
    const fieldPath = joinPath(path, key);
    const group = groups.get(key);
    const duplicated = emitKeyPreamble(ctx, group, fieldPath, key);
    if (!group) {
      push(ctx, diag("E_INVALID_DEFAULT_OR_RANGE", fieldPath, `Missing required field "${key}".`));
      continue;
    }
    if (isForbiddenKey(key)) {
      push(ctx, diag("E_FORBIDDEN_CONSTRUCT", fieldPath, `Key "${key}" is forbidden.`));
      continue;
    }
    if (duplicated) {
      collectDuplicateDepthErrors(ctx, group);
      continue;
    }
    if (!allowed.has(key)) {
      push(ctx, diag("E_UNKNOWN_FIELD", fieldPath, `Field "${key}" is not allowed.`));
      walkFree(ctx, group.value, fieldPath);
      continue;
    }
    const kind = spec.fields.get(key);
    if (kind) walkKind(ctx, kind, group.value, fieldPath, xState);
  }
  if (
    slot === "trigger" &&
    opName === "on_player_interact" &&
    groups.has("tileId") &&
    groups.has("entityTypeId")
  ) {
    push(
      ctx,
      diag(
        "E_INVALID_DEFAULT_OR_RANGE",
        path,
        'Trigger "on_player_interact" must not set both "tileId" and "entityTypeId".',
      ),
    );
  }
}

function walkPriority(ctx: Ctx, node: JsonNode, path: string): void {
  const value = readInt(ctx, node, path);
  if (value !== null && (value < -1000 || value > 1000)) {
    push(
      ctx,
      diag("E_INVALID_DEFAULT_OR_RANGE", path, `Value ${value} is outside [-1000, 1000].`),
    );
  }
}

function walkRule(ctx: Ctx, node: JsonNode, path: string, seen: Set<string>): void {
  if (!requireObject(ctx, node, path)) return;
  visitFields(ctx, node, path, ["id", "trigger", "effects"], RULE_FIELDS, (key, value, fieldPath) => {
    if (key === "id") checkUserId(ctx, value, fieldPath, seen);
    else if (key === "trigger") walkOpcode(ctx, value, fieldPath, "trigger");
    else if (key === "effects") {
      walkArray(ctx, value, fieldPath, 1, 16, (item, itemPath) => {
        walkOpcode(ctx, item, itemPath, "effect");
      });
    } else if (key === "conditions") {
      walkArray(ctx, value, fieldPath, 0, 8, (item, itemPath) => {
        walkOpcode(ctx, item, itemPath, "condition");
      });
    } else if (key === "priority") walkPriority(ctx, value, fieldPath);
    else if (key === "once") asBool(ctx, value, fieldPath);
    else walkCosmetics(ctx, key, value, fieldPath);
  });
}

function walkObjective(ctx: Ctx, node: JsonNode, path: string, seen: Set<string>): void {
  if (!requireObject(ctx, node, path)) return;
  visitFields(
    ctx,
    node,
    path,
    ["id", "outcome", "conditions"],
    OBJECTIVE_FIELDS,
    (key, value, fieldPath) => {
      if (key === "id") checkUserId(ctx, value, fieldPath, seen);
      else if (key === "outcome") walkOutcome(ctx, value, fieldPath);
      else if (key === "conditions") {
        walkArray(ctx, value, fieldPath, 1, 8, (item, itemPath) => {
          walkOpcode(ctx, item, itemPath, "condition");
        });
      } else if (key === "priority") walkPriority(ctx, value, fieldPath);
      else walkCosmetics(ctx, key, value, fieldPath);
    },
  );
}

function walkRows(
  ctx: Ctx,
  node: JsonNode,
  path: string,
  width: number | null,
  height: number | null,
): void {
  if (rejectParse(ctx, node)) return;
  if (node.t !== "array") {
    typeError(ctx, path, "an array", node);
    return;
  }
  if (height !== null && node.items.length !== height) {
    push(
      ctx,
      diag(
        "E_OUT_OF_BOUNDS",
        path,
        `Row count ${node.items.length} does not equal height ${height}.`,
        { kind: "shape" },
      ),
    );
  }
  const table: string[][] = [];
  for (let y = 0; y < node.items.length; y++) {
    const row = node.items[y] as JsonNode;
    const rowPath = `${path}/${y}`;
    if (rejectParse(ctx, row)) {
      table.push([]);
      continue;
    }
    if (row.t !== "array") {
      typeError(ctx, rowPath, "an array", row);
      table.push([]);
      continue;
    }
    if (width !== null && row.items.length !== width) {
      push(
        ctx,
        diag(
          "E_OUT_OF_BOUNDS",
          rowPath,
          `Row length ${row.items.length} does not equal width ${width}.`,
          { kind: "shape" },
        ),
      );
    }
    const cells: string[] = [];
    for (let x = 0; x < row.items.length; x++) {
      const cell = row.items[x] as JsonNode;
      const cellPath = `${rowPath}/${x}`;
      const id = asString(ctx, cell, cellPath);
      if (id === null) {
        cells.push("");
        continue;
      }
      cells.push(id);
      if (!ctx.tileWalk.has(id)) {
        push(
          ctx,
          diag("E_BROKEN_REF", cellPath, `Reference "${id}" does not resolve in tiles.`, {
            registry: "tiles",
            id,
          }),
        );
      }
    }
    table.push(cells);
  }
  ctx.rows = table;
}

function walkGrid(ctx: Ctx, node: JsonNode, path: string): void {
  if (!requireObject(ctx, node, path)) return;
  let width: number | null = null;
  let height: number | null = null;
  visitFields(
    ctx,
    node,
    path,
    ["width", "height", "rows"],
    new Set(["width", "height", "rows"]),
    (key, value, fieldPath) => {
      if (key === "width" || key === "height") {
        const size = readInt(ctx, value, fieldPath);
        if (size === null) return;
        if (size < 3 || size > 32) {
          push(ctx, diag("E_LIMIT_EXCEEDED", fieldPath, `Value ${size} is outside [3, 32].`));
        }
        if (key === "width") width = size;
        else height = size;
      } else {
        walkRows(
          ctx,
          value,
          fieldPath,
          readNumberField(node, "width"),
          readNumberField(node, "height"),
        );
      }
    },
  );
  if (
    width !== null &&
    height !== null &&
    width >= 3 &&
    width <= 32 &&
    height >= 3 &&
    height <= 32 &&
    width * height > 512
  ) {
    push(ctx, diag("E_LIMIT_EXCEEDED", path, `Cell count ${width * height} exceeds 512.`));
  }
  if (width !== null && width >= 3 && width <= 32) ctx.gridWidth = width;
  if (height !== null && height >= 3 && height <= 32) ctx.gridHeight = height;
}

function walkMeta(ctx: Ctx, node: JsonNode, path: string): void {
  if (!requireObject(ctx, node, path)) return;
  visitFields(
    ctx,
    node,
    path,
    ["title", "summary"],
    new Set(["title", "summary", "author", "tags"]),
    (key, value, fieldPath) => {
      if (key === "title") checkText(ctx, value, fieldPath, 1, 80, "title");
      else if (key === "summary") checkText(ctx, value, fieldPath, 1, 400, "summary");
      else if (key === "author") {
        const author = asString(ctx, value, fieldPath);
        if (author !== null && !AUTHOR_RE.test(author)) {
          push(
            ctx,
            diag("E_INVALID_DEFAULT_OR_RANGE", fieldPath, `Author "${author}" is not valid.`),
          );
        }
      } else {
        walkTags(ctx, value, fieldPath);
      }
    },
  );
}

function walkTags(ctx: Ctx, node: JsonNode, path: string): void {
  if (rejectParse(ctx, node)) return;
  if (node.t !== "array") {
    typeError(ctx, path, "an array", node);
    return;
  }
  if (node.items.length > 8) {
    push(
      ctx,
      diag("E_LIMIT_EXCEEDED", path, `Count ${node.items.length} is outside [0, 8].`),
    );
  }
  const seen = new Set<string>();
  for (let i = 0; i < node.items.length; i++) {
    const tagPath = `${path}/${i}`;
    const tag = asString(ctx, node.items[i] as JsonNode, tagPath);
    if (tag === null) continue;
    if (!TAG_RE.test(tag)) {
      push(ctx, diag("E_INVALID_DEFAULT_OR_RANGE", tagPath, `Tag "${tag}" is not valid.`));
      continue;
    }
    if (seen.has(tag)) {
      push(ctx, diag("E_DUPLICATE_ID", tagPath, `Tag "${tag}" is duplicated.`));
    } else {
      seen.add(tag);
    }
  }
}

function impassable(ctx: Ctx, x: number, y: number): boolean {
  const row = ctx.rows?.[y];
  if (!row || x < 0 || x >= row.length) return false;
  const id = row[x];
  return id !== undefined && ctx.tileWalk.get(id) === false;
}

function walkPlayer(ctx: Ctx, node: JsonNode, path: string): void {
  if (!requireObject(ctx, node, path)) return;
  let x: number | undefined;
  let y: number | undefined;
  let skipY = false;
  visitFields(ctx, node, path, ["x", "y"], new Set(["x", "y"]), (key, value, fieldPath) => {
    if (key === "x") {
      const coord = readInt(ctx, value, fieldPath);
      if (coord === null) return;
      const max = coordLimit(ctx, "x");
      if (max !== undefined && (coord < 0 || coord > max)) {
        push(ctx, diag("E_OUT_OF_BOUNDS", fieldPath, `Coordinate ${coord} is outside [0, ${max}].`));
        skipY = true;
        return;
      }
      x = coord;
    } else {
      const coord = readInt(ctx, value, fieldPath);
      if (coord === null || skipY) return;
      const max = coordLimit(ctx, "y");
      if (max !== undefined && (coord < 0 || coord > max)) {
        push(ctx, diag("E_OUT_OF_BOUNDS", fieldPath, `Coordinate ${coord} is outside [0, ${max}].`));
        return;
      }
      y = coord;
    }
  });
  if (
    x === undefined ||
    y === undefined ||
    ctx.gridWidth === undefined ||
    ctx.gridHeight === undefined
  ) {
    return;
  }
  if (impassable(ctx, x, y)) {
    push(
      ctx,
      diag("E_OUT_OF_BOUNDS", path, `Cell (${x}, ${y}) is impassable.`, { kind: "impassable" }),
    );
  }
}

interface PatrolBounds {
  axis: "x" | "y";
  min: number;
  max: number;
}

function walkPatrol(ctx: Ctx, node: JsonNode, path: string): PatrolBounds | null {
  if (!requireObject(ctx, node, path)) return null;
  let axis: "x" | "y" | null = null;
  let min: number | null = null;
  let max: number | null = null;
  visitFields(
    ctx,
    node,
    path,
    ["axis", "dir", "min", "max"],
    new Set(["axis", "dir", "min", "max"]),
    (key, value, fieldPath) => {
      if (key === "axis") {
        const name = asString(ctx, value, fieldPath);
        if (name === "x" || name === "y") axis = name;
        else if (name !== null) {
          push(
            ctx,
            diag("E_INVALID_DEFAULT_OR_RANGE", fieldPath, `Axis "${name}" is not "x" or "y".`),
          );
        }
      } else if (key === "dir") {
        const dir = readInt(ctx, value, fieldPath);
        if (dir !== null && dir !== 1 && dir !== -1) {
          push(
            ctx,
            diag("E_INVALID_DEFAULT_OR_RANGE", fieldPath, `Direction ${dir} is not 1 or -1.`),
          );
        }
      } else if (key === "max") {
        max = readInt(ctx, value, fieldPath);
        const limit = axis ? (axis === "x" ? ctx.gridWidth : ctx.gridHeight) : undefined;
        if (max !== null && limit !== undefined && (max < 0 || max > limit - 1)) {
          push(
            ctx,
            diag("E_OUT_OF_BOUNDS", fieldPath, `Coordinate ${max} is outside [0, ${limit - 1}].`),
          );
        }
      } else {
        min = readInt(ctx, value, fieldPath);
        const limit = axis ? (axis === "x" ? ctx.gridWidth : ctx.gridHeight) : undefined;
        if (min !== null && limit !== undefined && (min < 0 || min > limit - 1)) {
          push(
            ctx,
            diag("E_OUT_OF_BOUNDS", fieldPath, `Coordinate ${min} is outside [0, ${limit - 1}].`),
          );
        }
        if (min !== null && max !== null && min > max) {
          push(
            ctx,
            diag(
              "E_INVALID_DEFAULT_OR_RANGE",
              fieldPath,
              `Patrol min ${min} is greater than max ${max}.`,
            ),
          );
        }
      }
    },
  );
  if (!axis || min === null || max === null || min > max) return null;
  return { axis, min, max };
}

function walkPlacement(ctx: Ctx, node: JsonNode, path: string, seen: Set<string>): void {
  if (!requireObject(ctx, node, path)) return;
  let label = "entity";
  let x: number | undefined;
  let y: number | undefined;
  let skipY = false;
  let patrol: PatrolBounds | null = null;
  visitFields(
    ctx,
    node,
    path,
    ["instanceId", "entityTypeId", "x", "y"],
    new Set(["instanceId", "entityTypeId", "x", "y", "patrol"]),
    (key, value, fieldPath) => {
      if (key === "instanceId") {
        const raw = value.t === "string" ? value.value : null;
        if (raw !== null) label = raw;
        checkUserId(ctx, value, fieldPath, seen);
      } else if (key === "entityTypeId") {
        checkRef(ctx, value, fieldPath, "entities", ctx.entities);
      } else if (key === "x") {
        const coord = readInt(ctx, value, fieldPath);
        if (coord === null) return;
        const max = coordLimit(ctx, "x");
        if (max !== undefined && (coord < 0 || coord > max)) {
          push(ctx, diag("E_OUT_OF_BOUNDS", fieldPath, `Coordinate ${coord} is outside [0, ${max}].`));
          skipY = true;
          return;
        }
        if (patrol && patrol.axis === "x" && (coord < patrol.min || coord > patrol.max)) {
          push(
            ctx,
            diag("E_OUT_OF_BOUNDS", fieldPath, `Coordinate ${coord} is outside [${patrol.min}, ${patrol.max}].`),
          );
        }
        x = coord;
      } else if (key === "y") {
        const coord = readInt(ctx, value, fieldPath);
        if (coord === null || skipY) return;
        const max = coordLimit(ctx, "y");
        if (max !== undefined && (coord < 0 || coord > max)) {
          push(ctx, diag("E_OUT_OF_BOUNDS", fieldPath, `Coordinate ${coord} is outside [0, ${max}].`));
          return;
        }
        if (patrol && patrol.axis === "y" && (coord < patrol.min || coord > patrol.max)) {
          push(
            ctx,
            diag("E_OUT_OF_BOUNDS", fieldPath, `Coordinate ${coord} is outside [${patrol.min}, ${patrol.max}].`),
          );
        }
        y = coord;
      } else {
        patrol = walkPatrol(ctx, value, fieldPath);
      }
    },
  );
  if (
    x === undefined ||
    y === undefined ||
    ctx.gridWidth === undefined ||
    ctx.gridHeight === undefined
  ) {
    return;
  }
  if (impassable(ctx, x, y)) {
    push(
      ctx,
      diag("E_OUT_OF_BOUNDS", path, `Cell (${x}, ${y}) is impassable.`, { kind: "impassable" }),
    );
  }
  const cell = `${x},${y}`;
  const previous = ctx.occupied.get(cell);
  if (previous !== undefined) {
    push(
      ctx,
      diag("E_STACK_CONFLICT", path, `Entities "${previous}" and "${label}" share cell (${x}, ${y}).`),
    );
  } else {
    ctx.occupied.set(cell, label);
  }
}

function walkInitial(ctx: Ctx, node: JsonNode, path: string): void {
  if (!requireObject(ctx, node, path)) return;
  const seen = new Set<string>();
  ctx.occupied = new Map();
  visitFields(
    ctx,
    node,
    path,
    ["player", "entities"],
    new Set(["player", "entities"]),
    (key, value, fieldPath) => {
      if (key === "player") walkPlayer(ctx, value, fieldPath);
      else {
        walkArray(ctx, value, fieldPath, 0, 64, (item, itemPath) => {
          walkPlacement(ctx, item, itemPath, seen);
        });
      }
    },
  );
}

function walkSimulation(ctx: Ctx, node: JsonNode, path: string): void {
  if (!requireObject(ctx, node, path)) return;
  const allowed = new Set([
    "maxTurns",
    "maxEventsPerStep",
    "simultaneousOutcomePolicy",
    "cascadeOverflowPolicy",
  ]);
  visitFields(ctx, node, path, ["maxTurns"], allowed, (key, value, fieldPath) => {
    if (key === "maxTurns" || key === "maxEventsPerStep") {
      const number = readInt(ctx, value, fieldPath);
      const max = key === "maxTurns" ? 1000 : 64;
      if (number !== null && (number < 1 || number > max)) {
        push(ctx, diag("E_LIMIT_EXCEEDED", fieldPath, `Value ${number} is outside [1, ${max}].`));
      }
    } else if (key === "simultaneousOutcomePolicy") {
      const policy = asString(ctx, value, fieldPath);
      if (
        policy !== null &&
        policy !== "lose_before_win" &&
        policy !== "win_before_lose" &&
        policy !== "draw"
      ) {
        push(ctx, diag("E_INVALID_DEFAULT_OR_RANGE", fieldPath, `Policy "${policy}" is not allowed.`));
      }
    } else {
      const policy = asString(ctx, value, fieldPath);
      if (policy !== null && policy !== "halt_cascade_and_record") {
        push(ctx, diag("E_INVALID_DEFAULT_OR_RANGE", fieldPath, `Policy "${policy}" is not allowed.`));
      }
    }
  });
}

const ROOT_FIELDS = [
  "schemaVersion",
  "engineVersionRange",
  "meta",
  "grid",
  "tiles",
  "entities",
  "resources",
  "events",
  "rules",
  "objectives",
  "simulation",
  "initial",
] as const;

const ROOT_ALLOWED = new Set<string>(ROOT_FIELDS);

function indexIdList(
  node: JsonNode | undefined,
  field: string,
  add: (id: string, fields: Map<string, JsonNode>) => void,
): void {
  if (!node || node.t !== "array") return;
  const seen = new Set<string>();
  for (const item of node.items) {
    if (item.t !== "object") continue;
    const fields = uniqueMap(item);
    const idNode = fields.get(field);
    if (!idNode || idNode.t !== "string" || idNode.bad) continue;
    const id = idNode.value;
    if (!isIndexableId(id) || seen.has(id)) continue;
    seen.add(id);
    add(id, fields);
  }
}

function indexRegistries(root: JsonNode, ctx: Ctx): void {
  if (root.t !== "object") return;
  const fields = uniqueMap(root);
  indexIdList(fields.get("tiles"), "id", (id, tile) => {
    const walkable = tile.get("walkable");
    ctx.tileWalk.set(id, walkable && walkable.t === "bool" ? walkable.value : true);
  });
  indexIdList(fields.get("entities"), "id", (id) => {
    ctx.entities.add(id);
  });
  indexIdList(fields.get("resources"), "id", (id) => {
    ctx.resources.add(id);
  });
  indexIdList(fields.get("events"), "id", (id) => {
    ctx.events.add(id);
  });
  indexIdList(fields.get("rules"), "id", (id) => {
    ctx.rules.add(id);
  });
  indexIdList(fields.get("objectives"), "id", (id) => {
    ctx.objectives.add(id);
  });
  const initial = fields.get("initial");
  if (initial && initial.t === "object") {
    indexIdList(uniqueMap(initial).get("entities"), "instanceId", (id) => {
      ctx.initialInstances.add(id);
    });
  }
}

export function validateGenome(root: JsonNode): ValidationError[] {
  const ctx: Ctx = {
    diags: [],
    tileWalk: new Map(),
    entities: new Set(),
    resources: new Set(),
    events: new Set(),
    rules: new Set(),
    objectives: new Set(),
    initialInstances: new Set(),
    occupied: new Map(),
  };
  if (root.t === "error") {
    pushParse(ctx, root.diagnostic);
    return ctx.diags;
  }
  if (root.t !== "object") {
    typeError(ctx, "", "an object", root);
    return ctx.diags;
  }
  // Pass 1 indexes all 7 registries and tile walkability. It emits nothing.
  indexRegistries(root, ctx);
  const tileSeen = new Set<string>();
  const entitySeen = new Set<string>();
  const resourceSeen = new Set<string>();
  const eventSeen = new Set<string>();
  const ruleSeen = new Set<string>();
  const objectiveSeen = new Set<string>();
  visitFields(ctx, root, "", ROOT_FIELDS, ROOT_ALLOWED, (key, value, path) => {
    switch (key) {
      case "schemaVersion": {
        // Precedence (RFC sections 1.1 and 1.7): a present schemaVersion that parsed
        // cleanly but has the wrong JSON type or an unsupported value is
        // E_SCHEMA_VERSION. Parse errors on the value (bad string, non-integer
        // number, depth overflow) and forbidden strings keep their own codes.
        if (rejectParse(ctx, value)) break;
        if (value.t === "string") {
          const version = asString(ctx, value, path);
          if (version !== null && version !== "0.1.0") {
            push(
              ctx,
              diag("E_SCHEMA_VERSION", path, `Schema version "${version}" is not "0.1.0".`),
            );
          }
          break;
        }
        push(
          ctx,
          diag(
            "E_SCHEMA_VERSION",
            path,
            `Schema version must be the string "0.1.0", got ${describeNode(value)}.`,
          ),
        );
        if (value.t === "array" || value.t === "object") collectDepthErrors(ctx, value);
        break;
      }
      case "engineVersionRange": {
        const range = asString(ctx, value, path);
        if (range !== null && !isValidRange(range)) {
          push(
            ctx,
            diag(
              "E_SCHEMA_VERSION",
              path,
              `Engine version range "${range}" is not a valid v0 range.`,
            ),
          );
        }
        break;
      }
      case "meta":
        walkMeta(ctx, value, path);
        break;
      case "grid":
        walkGrid(ctx, value, path);
        break;
      case "tiles":
        walkArray(ctx, value, path, 1, 32, (item, itemPath) =>
          walkTile(ctx, item, itemPath, tileSeen),
        );
        break;
      case "entities":
        walkArray(ctx, value, path, 0, 32, (item, itemPath) =>
          walkEntityDef(ctx, item, itemPath, entitySeen),
        );
        break;
      case "resources":
        walkArray(ctx, value, path, 0, 16, (item, itemPath) =>
          walkResource(ctx, item, itemPath, resourceSeen),
        );
        break;
      case "events":
        walkArray(ctx, value, path, 0, 32, (item, itemPath) =>
          walkEvent(ctx, item, itemPath, eventSeen),
        );
        break;
      case "rules":
        walkArray(ctx, value, path, 0, 64, (item, itemPath) =>
          walkRule(ctx, item, itemPath, ruleSeen),
        );
        break;
      case "objectives":
        walkArray(ctx, value, path, 0, 16, (item, itemPath) => {
          walkObjective(ctx, item, itemPath, objectiveSeen);
        });
        break;
      case "simulation":
        walkSimulation(ctx, value, path);
        break;
      case "initial":
        walkInitial(ctx, value, path);
        break;
      default:
        break;
    }
  });
  return ctx.diags;
}
