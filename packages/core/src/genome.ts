import { jcsSerialize } from "./jcs.js";
import { diag, parseJson, toPlain } from "./parse-json.js";
import { compareUtf16 } from "./pointer.js";
import { sha256Hex } from "./sha256.js";
import type { GenomeV0, GenomeValidationResult, ValidationError } from "./types.js";
import { utf8ByteLength, utf8Decode } from "./utf8.js";
import { validateGenome } from "./validate.js";

const COSMETIC = new Set(["displayName", "glyph", "color", "description"]);

function sizeError(bytes: number): ValidationError {
  return diag("E_SIZE_LIMIT", "", `Document UTF-8 byte size ${bytes} exceeds 65536.`);
}

function bomError(): ValidationError {
  return diag("E_INVALID_DEFAULT_OR_RANGE", "", "JSON must not start with a UTF-8 BOM.");
}

function fail(diagnostics: ValidationError[]): GenomeValidationResult {
  return { ok: false, diagnostics };
}

function hasByteBom(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
}

export function parseAndValidateGenomeV0(input: string | Uint8Array): GenomeValidationResult {
  try {
    let text: string;
    if (typeof input !== "string") {
      if (input.byteLength > 65536) return fail([sizeError(input.byteLength)]);
      if (hasByteBom(input)) return fail([bomError()]);
      const decoded = utf8Decode(input);
      if (!decoded.ok) {
        return fail([diag("E_INVALID_DEFAULT_OR_RANGE", "", "Input is not valid UTF-8.")]);
      }
      text = decoded.text;
    } else {
      const bytes = utf8ByteLength(input);
      if (bytes > 65536) return fail([sizeError(bytes)]);
      if (input.charCodeAt(0) === 0xfeff) return fail([bomError()]);
      text = input;
    }
    const parsed = parseJson(text);
    if (parsed.fatal || !parsed.root) {
      return fail([
        parsed.fatal ?? diag("E_INVALID_DEFAULT_OR_RANGE", "", "Invalid JSON syntax."),
      ]);
    }
    const diagnostics = validateGenome(parsed.root);
    if (diagnostics.length > 0) return fail(diagnostics);
    return {
      ok: true,
      genome: toPlain(parsed.root) as GenomeV0,
      diagnostics: [],
    };
  } catch {
    return fail([diag("E_INVALID_DEFAULT_OR_RANGE", "", "Invalid JSON syntax.")]);
  }
}

function cloneJson(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(cloneJson);
  const out: Record<string, unknown> = {};
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    Object.defineProperty(out, key, {
      value: cloneJson(record[key]),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

function stripCosmetics(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) stripCosmetics(item);
    return;
  }
  if (!value || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (COSMETIC.has(key)) delete record[key];
    else stripCosmetics(record[key]);
  }
}

interface IdRecord {
  id: string;
}

interface RuleRecord extends IdRecord {
  priority?: number;
  once?: boolean;
  conditions?: unknown[];
  effects?: unknown[];
}

interface ObjectiveRecord extends IdRecord {
  priority?: number;
  conditions?: unknown[];
}

interface BehaviorDoc {
  tiles: Array<IdRecord & { walkable?: boolean }>;
  entities: Array<IdRecord & { blocksPlayer?: boolean }>;
  resources: Array<IdRecord & { min?: number; max?: number; clamp?: boolean }>;
  events: IdRecord[];
  rules: RuleRecord[];
  objectives: ObjectiveRecord[];
  initial: { entities: Array<{ instanceId: string }> };
  simulation: {
    maxEventsPerStep?: number;
    simultaneousOutcomePolicy?: string;
    cascadeOverflowPolicy?: string;
  };
  meta?: unknown;
}

function byId(a: IdRecord, b: IdRecord): number {
  return compareUtf16(a.id, b.id);
}

function byPriorityThenId(a: RuleRecord, b: RuleRecord): number {
  return (b.priority ?? 0) - (a.priority ?? 0) || compareUtf16(a.id, b.id);
}

function byConditionText(a: unknown, b: unknown): number {
  return compareUtf16(jcsSerialize(a), jcsSerialize(b));
}

export function canonicalizeContent(genome: GenomeV0): string {
  return jcsSerialize(cloneJson(genome));
}

export function canonicalizeBehavior(genome: GenomeV0): string {
  const copy = cloneJson(genome) as BehaviorDoc;
  delete copy.meta;
  stripCosmetics(copy);
  for (const tile of copy.tiles) {
    if (tile.walkable === undefined) tile.walkable = true;
  }
  for (const entity of copy.entities) {
    if (entity.blocksPlayer === undefined) entity.blocksPlayer = false;
  }
  for (const resource of copy.resources) {
    if (resource.min === undefined) resource.min = -999999;
    if (resource.max === undefined) resource.max = 999999;
    if (resource.clamp === undefined) resource.clamp = true;
  }
  for (const rule of copy.rules) {
    if (rule.priority === undefined) rule.priority = 0;
    if (rule.once === undefined) rule.once = false;
    if (rule.conditions === undefined) rule.conditions = [];
    rule.conditions.sort(byConditionText);
  }
  for (const objective of copy.objectives) {
    if (objective.priority === undefined) objective.priority = 0;
    objective.conditions?.sort(byConditionText);
  }
  if (copy.simulation.maxEventsPerStep === undefined) copy.simulation.maxEventsPerStep = 32;
  if (copy.simulation.simultaneousOutcomePolicy === undefined) {
    copy.simulation.simultaneousOutcomePolicy = "lose_before_win";
  }
  if (copy.simulation.cascadeOverflowPolicy === undefined) {
    copy.simulation.cascadeOverflowPolicy = "halt_cascade_and_record";
  }
  copy.tiles.sort(byId);
  copy.entities.sort(byId);
  copy.resources.sort(byId);
  copy.events.sort(byId);
  copy.initial.entities.sort((a, b) => compareUtf16(a.instanceId, b.instanceId));
  copy.rules.sort(byPriorityThenId);
  copy.objectives.sort(byPriorityThenId);
  return jcsSerialize(copy);
}

export function computeContentHash(genome: GenomeV0): string {
  return sha256Hex(canonicalizeContent(genome));
}

export function computeBehaviorHash(genome: GenomeV0): string {
  return sha256Hex(canonicalizeBehavior(genome));
}
