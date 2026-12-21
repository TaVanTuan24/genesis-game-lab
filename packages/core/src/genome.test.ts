import { describe, expect, it } from "vitest";
import beaconRaw from "../../../docs/rfc/fixtures/genome-v0/01-beacon-relay.json?raw";
import emberRaw from "../../../docs/rfc/fixtures/genome-v0/02-ember-harvest.json?raw";
import clockworkRaw from "../../../docs/rfc/fixtures/genome-v0/03-clockwork-vault.json?raw";
import sporeRaw from "../../../docs/rfc/fixtures/genome-v0/04-spore-containment.json?raw";
import invalidRaw from "../../../docs/rfc/fixtures/genome-v0/invalid-01-validation-errors.json?raw";
import {
  canonicalizeBehavior,
  canonicalizeContent,
  computeBehaviorHash,
  computeContentHash,
  parseAndValidateGenomeV0,
  type GenomeV0,
  type ValidationError,
} from "./index.js";
import { utf8ByteLength, utf8Encode } from "./utf8.js";

const RAW = {
  "01-beacon-relay.json": beaconRaw,
  "02-ember-harvest.json": emberRaw,
  "03-clockwork-vault.json": clockworkRaw,
  "04-spore-containment.json": sporeRaw,
  "invalid-01-validation-errors.json": invalidRaw,
} as const;

const FIXTURES = [
  "01-beacon-relay.json",
  "02-ember-harvest.json",
  "03-clockwork-vault.json",
  "04-spore-containment.json",
] as const;

function load(name: keyof typeof RAW): string {
  return RAW[name];
}

function minimal(): Record<string, unknown> {
  return {
    schemaVersion: "0.1.0",
    engineVersionRange: ">=0.1.0 <0.2.0",
    meta: { title: "T", summary: "S" },
    grid: {
      width: 3,
      height: 3,
      rows: [
        ["floor", "floor", "floor"],
        ["floor", "floor", "floor"],
        ["floor", "floor", "floor"],
      ],
    },
    tiles: [{ id: "floor" }],
    entities: [] as unknown[],
    resources: [] as unknown[],
    events: [] as unknown[],
    rules: [] as unknown[],
    objectives: [] as unknown[],
    initial: { player: { x: 0, y: 0 }, entities: [] as unknown[] },
    simulation: { maxTurns: 10 },
  };
}

function parseText(text: string) {
  return parseAndValidateGenomeV0(text);
}

function parseValue(value: unknown) {
  return parseText(JSON.stringify(value));
}

function mustGenome(text: string): GenomeV0 {
  const result = parseText(text);
  expect(result.ok, JSON.stringify(result.ok ? [] : result.diagnostics, null, 2)).toBe(true);
  if (!result.ok) throw new Error("expected a valid genome");
  return result.genome;
}

function view(errors: readonly ValidationError[]) {
  return errors.map((error) => ({ code: error.code, path: error.path, message: error.message }));
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function reorderKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reorderKeys);
  if (value && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const keys = Object.keys(source).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
    const out: Record<string, unknown> = {};
    for (const key of keys) out[key] = reorderKeys(source[key]);
    return out;
  }
  return value;
}

function nest(depth: number, leaf: string): string {
  let text = leaf;
  for (let i = 0; i < depth; i++) text = `{"a":${text}}`;
  return text;
}

describe("genome v0 fixtures", () => {
  it("accepts the four valid fixtures and returns 64-hex hashes", () => {
    for (const name of FIXTURES) {
      const result = parseText(load(name));
      expect(result.ok, name).toBe(true);
      if (!result.ok) continue;
      expect(result.diagnostics).toEqual([]);
      expect(computeContentHash(result.genome)).toMatch(/^[0-9a-f]{64}$/);
      expect(computeBehaviorHash(result.genome)).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("reports the invalid fixture's five errors in canonical order", () => {
    const result = parseText(load("invalid-01-validation-errors.json"));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(view(result.diagnostics)).toEqual([
      {
        code: "E_FORBIDDEN_CONSTRUCT",
        path: "/callbackUrl",
        message: 'Key "callbackUrl" is forbidden.',
      },
      {
        code: "E_RESERVED_ID",
        path: "/entities/0/id",
        message: 'Identifier "sys_guard" uses a reserved prefix.',
      },
      {
        code: "E_OUT_OF_BOUNDS",
        path: "/initial/player/x",
        message: "Coordinate -1 is outside [0, 2].",
      },
      {
        code: "E_UNKNOWN_OPCODE",
        path: "/rules/0/effects/0/op",
        message: 'Opcode "exec_shell" is not in the effect allowlist.',
      },
      {
        code: "E_BROKEN_REF",
        path: "/rules/0/effects/1/resourceId",
        message: 'Reference "missing_res" does not resolve in resources.',
      },
    ]);
  });

  it("keeps validity and diagnostics stable when root and nested keys are reordered", () => {
    for (const name of FIXTURES) {
      const original = mustGenome(load(name));
      const reordered = mustGenome(JSON.stringify(reorderKeys(JSON.parse(load(name)))));
      expect(computeContentHash(reordered)).toBe(computeContentHash(original));
      expect(computeBehaviorHash(reordered)).toBe(computeBehaviorHash(original));
    }
    const invalid = parseText(load("invalid-01-validation-errors.json"));
    const invalidReordered = parseText(
      JSON.stringify(reorderKeys(JSON.parse(load("invalid-01-validation-errors.json")))),
    );
    expect(invalid.ok).toBe(false);
    expect(invalidReordered.ok).toBe(false);
    if (!invalid.ok && !invalidReordered.ok) {
      expect(view(invalidReordered.diagnostics)).toEqual(view(invalid.diagnostics));
    }
  });

  it("resolves tile references whether grid or tiles is written first", () => {
    for (const name of FIXTURES) {
      const value = JSON.parse(load(name)) as Record<string, unknown>;
      const tilesFirst: Record<string, unknown> = { tiles: value.tiles };
      for (const key of Object.keys(value)) {
        if (key !== "tiles") tilesFirst[key] = value[key];
      }
      const gridFirst: Record<string, unknown> = { grid: value.grid };
      for (const key of Object.keys(value)) {
        if (key !== "grid") gridFirst[key] = value[key];
      }
      expect(parseValue(tilesFirst).ok, name).toBe(true);
      expect(parseValue(gridFirst).ok, name).toBe(true);
    }
  });
});

describe("parser boundaries", () => {
  it("accepts exactly 65536 UTF-8 bytes and rejects 65537", () => {
    const body = JSON.stringify(minimal());
    const pad = 65536 - utf8ByteLength(body);
    expect(pad).toBeGreaterThan(0);
    const exact = body + " ".repeat(pad);
    expect(utf8ByteLength(exact)).toBe(65536);
    expect(parseText(exact).ok).toBe(true);
    expect(parseAndValidateGenomeV0(utf8Encode(exact)).ok).toBe(true);

    const ascii = body + " ".repeat(pad + 1);
    const asciiResult = parseText(ascii);
    expect(asciiResult.ok).toBe(false);
    if (!asciiResult.ok) {
      expect(asciiResult.diagnostics).toHaveLength(1);
      expect(asciiResult.diagnostics[0]?.code).toBe("E_SIZE_LIMIT");
      expect(asciiResult.diagnostics[0]?.path).toBe("");
    }

    const multi = "é".repeat(32768) + "x";
    expect(utf8ByteLength(multi)).toBe(65537);
    const multiResult = parseText(multi);
    expect(multiResult.ok).toBe(false);
    if (!multiResult.ok) {
      expect(view(multiResult.diagnostics)).toEqual([
        {
          code: "E_SIZE_LIMIT",
          path: "",
          message: multiResult.diagnostics[0]?.message,
        },
      ]);
      expect(multiResult.diagnostics).toHaveLength(1);
    }
    const bytes = new Uint8Array(65537);
    bytes.fill(0x20);
    const byteResult = parseAndValidateGenomeV0(bytes);
    expect(byteResult.ok).toBe(false);
    if (!byteResult.ok) {
      expect(byteResult.diagnostics).toHaveLength(1);
      expect(byteResult.diagnostics[0]?.code).toBe("E_SIZE_LIMIT");
      expect(byteResult.diagnostics[0]?.path).toBe("");
    }
  });

  it("rejects a leading BOM", () => {
    const body = JSON.stringify(minimal());
    const text = parseText(`\uFEFF${body}`);
    expect(text.ok).toBe(false);
    if (!text.ok) {
      expect(text.diagnostics[0]?.code).toBe("E_INVALID_DEFAULT_OR_RANGE");
      expect(text.diagnostics[0]?.path).toBe("");
    }
    const encoded = utf8Encode(body);
    const bom = new Uint8Array(encoded.length + 3);
    bom[0] = 0xef;
    bom[1] = 0xbb;
    bom[2] = 0xbf;
    bom.set(encoded, 3);
    const binary = parseAndValidateGenomeV0(bom);
    expect(binary.ok).toBe(false);
    if (!binary.ok) {
      expect(binary.diagnostics[0]?.code).toBe("E_INVALID_DEFAULT_OR_RANGE");
      expect(binary.diagnostics[0]?.path).toBe("");
    }
  });

  it("accepts nesting depth 12 and stops at depth 13", () => {
    const shallow = parseText(nest(12, "1"));
    expect(shallow.ok).toBe(false);
    if (!shallow.ok) {
      expect(shallow.diagnostics.some((error) => error.code === "E_MAX_DEPTH")).toBe(false);
    }
    const leaf = '{"eval":"../secret","n":1.5}';
    const deep = parseText(nest(13, leaf));
    expect(deep.ok).toBe(false);
    if (!deep.ok) {
      const pointer = "/a/a/a/a/a/a/a/a/a/a/a/a";
      expect(deep.diagnostics.some((error) => error.code === "E_MAX_DEPTH" && error.path === pointer)).toBe(
        true,
      );
      expect(deep.diagnostics.some((error) => error.path.startsWith(`${pointer}/`))).toBe(false);
      expect(deep.diagnostics.some((error) => error.message.includes("secret") || error.message.includes("1.5"))).toBe(
        false,
      );
    }
  });

  it("detects duplicate keys, including unicode escapes, before information loss", () => {
    const root = parseText(
      '{"tiles":[],"engineVersionRange":">=0.1.0 <0.2.0","engineVersionRange":">=9.9.9 <9.9.10"}',
    );
    expect(root.ok).toBe(false);
    if (!root.ok) {
      expect(root.diagnostics[0]).toMatchObject({
        code: "E_DUPLICATE_ID",
        path: "/engineVersionRange",
      });
      expect(root.diagnostics[1]?.path).toBe("/entities");
    }

    const nested = parseText('{"m":{"b":1,"id":"keep","\\u0069d":"drop"},"a":1}');
    expect(nested.ok).toBe(false);
    if (!nested.ok) {
      expect(nested.diagnostics.some((error) => error.code === "E_DUPLICATE_ID" && error.path === "/m/id")).toBe(
        true,
      );
      const dupAt = nested.diagnostics.findIndex((error) => error.path === "/m/id");
      const later = nested.diagnostics.findIndex((error) => error.path === "/meta");
      expect(dupAt).toBeGreaterThanOrEqual(0);
      expect(later).toBeGreaterThan(dupAt);
    }

    const emoji = "\u{1F600}";
    const surrogate = parseText(`{"${emoji}":1,"\\uD83D\\uDE00":2}`);
    expect(surrogate.ok).toBe(false);
    if (!surrogate.ok) {
      expect(
        surrogate.diagnostics.some((error) => error.code === "E_DUPLICATE_ID" && error.path === `/${emoji}`),
      ).toBe(true);
    }
  });

  it("rejects malformed JSON without throwing", () => {
    for (const sample of ["", "{", "}", "[", "1e", '{"a"', "[1,]", "tru", "'x'", '{"a":1,}']) {
      expect(() => parseText(sample)).not.toThrow();
      const result = parseText(sample);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.diagnostics[0]?.code).toBe("E_INVALID_DEFAULT_OR_RANGE");
    }
  });

  it("rejects non-integers at their pointers", () => {
    const base = JSON.stringify(minimal());
    for (const token of ["1.5", "1e2", "01", "-01"]) {
      const result = parseText(base.replace('"width":3', `"width":${token}`));
      expect(result.ok, token).toBe(false);
      if (!result.ok) {
        expect(result.diagnostics.some((error) => error.code === "E_INVALID_DEFAULT_OR_RANGE" && error.path === "/grid/width")).toBe(
          true,
        );
      }
    }
  });
});

describe("static validation", () => {
  it("accepts a minimal genome", () => {
    expect(parseValue(minimal()).ok).toBe(true);
  });

  it("rejects schema and engine-range failures", () => {
    const badSchema = minimal();
    badSchema.schemaVersion = "0.2.0";
    const schema = parseValue(badSchema);
    expect(schema.ok).toBe(false);
    if (!schema.ok) {
      expect(schema.diagnostics.some((error) => error.code === "E_SCHEMA_VERSION" && error.path === "/schemaVersion")).toBe(
        true,
      );
    }
    const badRange = minimal();
    badRange.engineVersionRange = ">=0.2.0 <0.1.0";
    const descending = parseValue(badRange);
    expect(descending.ok).toBe(false);
    if (!descending.ok) {
      expect(descending.diagnostics.some((error) => error.code === "E_SCHEMA_VERSION")).toBe(true);
    }
    const leading = minimal();
    leading.engineVersionRange = ">=01.0.0 <2.0.0";
    expect(parseValue(leading).ok).toBe(false);
  });

  it("rejects forbidden keys without scanning their values, and forbidden strings", () => {
    const hidden = parseText('{"EVAL":{"op":"exec_shell","n":1.5},"schemaVersion":"0.1.0"}');
    expect(hidden.ok).toBe(false);
    if (!hidden.ok) {
      expect(hidden.diagnostics.some((error) => error.code === "E_FORBIDDEN_CONSTRUCT" && error.path === "/EVAL")).toBe(
        true,
      );
      expect(hidden.diagnostics.some((error) => error.code === "E_UNKNOWN_OPCODE" || error.message.includes("1.5"))).toBe(
        false,
      );
    }
    const titled = minimal();
    (titled.meta as { title: string }).title = "http://example.test/hook";
    const uri = parseValue(titled);
    expect(uri.ok).toBe(false);
    if (!uri.ok) {
      expect(uri.diagnostics.some((error) => error.code === "E_FORBIDDEN_CONSTRUCT" && error.path === "/meta/title")).toBe(
        true,
      );
    }
    for (const sample of ["../secret", "/etc/passwd", "./rel", "\\windows"]) {
      const doc = minimal();
      (doc.meta as { summary: string }).summary = sample;
      const result = parseValue(doc);
      expect(result.ok, sample).toBe(false);
      if (!result.ok) {
        expect(result.diagnostics.some((error) => error.code === "E_FORBIDDEN_CONSTRUCT" && error.path === "/meta/summary")).toBe(
          true,
        );
      }
    }
  });

  it("rejects unknown fields, unknown opcodes, and a missing op", () => {
    const extra = minimal();
    extra.extra = 1;
    const unknown = parseValue(extra);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.diagnostics.some((error) => error.code === "E_UNKNOWN_FIELD" && error.path === "/extra")).toBe(true);
    }

    const doc = minimal();
    doc.rules = [
      {
        id: "r",
        trigger: { op: "on_turn_start" },
        effects: [{ op: "exec_shell", note: "../x", script: "rm" }],
      },
    ];
    const opcode = parseValue(doc);
    expect(opcode.ok).toBe(false);
    if (!opcode.ok) {
      expect(opcode.diagnostics.some((error) => error.code === "E_UNKNOWN_OPCODE")).toBe(true);
      expect(opcode.diagnostics.some((error) => error.code === "E_FORBIDDEN_CONSTRUCT" && error.path.endsWith("/script"))).toBe(
        true,
      );
      expect(opcode.diagnostics.some((error) => error.path.endsWith("/note"))).toBe(false);
    }

    const missing = minimal();
    missing.rules = [{ id: "r", trigger: { delta: 1 }, effects: [{ op: "modify_resource", delta: 1 }] }];
    const result = parseValue(missing);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.diagnostics.some((error) => error.code === "E_INVALID_DEFAULT_OR_RANGE" && error.path.endsWith("/op"))).toBe(
        true,
      );
    }
  });

  it("rejects limit, id, duplicate, and reference failures", () => {
    const wide = minimal();
    (wide.grid as { width: number }).width = 2;
    expect(parseValue(wide).ok).toBe(false);

    const emptyTiles = minimal();
    emptyTiles.tiles = [];
    const tiles = parseValue(emptyTiles);
    expect(tiles.ok).toBe(false);
    if (!tiles.ok) expect(tiles.diagnostics.some((error) => error.code === "E_LIMIT_EXCEEDED")).toBe(true);

    const turns = minimal();
    (turns.simulation as { maxTurns: number }).maxTurns = 1001;
    const turnResult = parseValue(turns);
    expect(turnResult.ok).toBe(false);
    if (!turnResult.ok) expect(turnResult.diagnostics.some((error) => error.code === "E_LIMIT_EXCEEDED")).toBe(true);

    const reserved = minimal();
    (reserved.tiles as { id: string }[])[0] = { id: "sys_core" };
    const reservedResult = parseValue(reserved);
    expect(reservedResult.ok).toBe(false);
    if (!reservedResult.ok) {
      expect(reservedResult.diagnostics.some((error) => error.code === "E_RESERVED_ID")).toBe(true);
      expect(reservedResult.diagnostics.some((error) => error.code === "E_INVALID_ID" && error.message.includes("sys_core"))).toBe(
        false,
      );
    }

    const invalidCase = minimal();
    (invalidCase.tiles as { id: string }[])[0] = { id: "Sys_core" };
    const invalidId = parseValue(invalidCase);
    expect(invalidId.ok).toBe(false);
    if (!invalidId.ok) expect(invalidId.diagnostics.some((error) => error.code === "E_INVALID_ID")).toBe(true);

    const hidden = minimal();
    (hidden.tiles as { id: string }[])[0] = { id: "__core" };
    const hiddenId = parseValue(hidden);
    expect(hiddenId.ok).toBe(false);
    if (!hiddenId.ok) expect(hiddenId.diagnostics.some((error) => error.code === "E_RESERVED_ID")).toBe(true);

    const legal = minimal();
    (legal.tiles as { id: string }[])[0] = { id: "system" };
    (legal.grid as { rows: string[][] }).rows = [
      ["system", "system", "system"],
      ["system", "system", "system"],
      ["system", "system", "system"],
    ];
    expect(parseValue(legal).ok).toBe(true);

    const dup = minimal();
    dup.tiles = [{ id: "floor" }, { id: "floor" }];
    const dupResult = parseValue(dup);
    expect(dupResult.ok).toBe(false);
    if (!dupResult.ok) expect(dupResult.diagnostics.some((error) => error.code === "E_DUPLICATE_ID")).toBe(true);

    const tags = minimal();
    (tags.meta as { tags: string[] }).tags = ["a", "a"];
    const tagResult = parseValue(tags);
    expect(tagResult.ok).toBe(false);
    if (!tagResult.ok) {
      expect(tagResult.diagnostics.some((error) => error.code === "E_DUPLICATE_ID" && error.path === "/meta/tags/1")).toBe(
        true,
      );
    }

    const broken = minimal();
    (broken.grid as { rows: string[][] }).rows[0][0] = "missing";
    const brokenResult = parseValue(broken);
    expect(brokenResult.ok).toBe(false);
    if (!brokenResult.ok) {
      expect(
        brokenResult.diagnostics.some((error) => error.code === "E_BROKEN_REF" && error.path === "/grid/rows/0/0"),
      ).toBe(true);
    }
  });

  it("checks coordinates, shape, impassable cells, patrol, stacking, and set_tile_at", () => {
    const shape = minimal();
    (shape.grid as { height: number }).height = 4;
    const shapeResult = parseValue(shape);
    expect(shapeResult.ok).toBe(false);
    if (!shapeResult.ok) {
      expect(shapeResult.diagnostics.some((error) => error.code === "E_OUT_OF_BOUNDS" && error.details?.kind === "shape")).toBe(
        true,
      );
    }

    const blocked = minimal();
    blocked.tiles = [{ id: "floor", walkable: false }];
    const blockedResult = parseValue(blocked);
    expect(blockedResult.ok).toBe(false);
    if (!blockedResult.ok) {
      expect(
        blockedResult.diagnostics.some(
          (error) => error.code === "E_OUT_OF_BOUNDS" && error.details?.kind === "impassable",
        ),
      ).toBe(true);
    }

    const firstWins = minimal();
    firstWins.tiles = [
      { id: "floor", walkable: false },
      { id: "floor", walkable: true },
    ];
    const kept = parseValue(firstWins);
    expect(kept.ok).toBe(false);
    if (!kept.ok) {
      const impassable = kept.diagnostics.findIndex((error) => error.details?.kind === "impassable");
      const duplicate = kept.diagnostics.findIndex((error) => error.code === "E_DUPLICATE_ID");
      expect(impassable).toBeGreaterThanOrEqual(0);
      expect(duplicate).toBeGreaterThan(impassable);
    }

    const shared = minimal();
    shared.entities = [{ id: "pawn" }];
    (shared.initial as { entities: unknown[] }).entities = [
      { instanceId: "pawn_1", entityTypeId: "pawn", x: 0, y: 0 },
    ];
    expect(parseValue(shared).ok).toBe(true);

    const stacked = minimal();
    stacked.entities = [{ id: "pawn" }, { id: "rook" }];
    (stacked.initial as { entities: unknown[] }).entities = [
      { instanceId: "pawn_1", entityTypeId: "pawn", x: 1, y: 1 },
      { instanceId: "rook_1", entityTypeId: "rook", x: 1, y: 1 },
    ];
    const stack = parseValue(stacked);
    expect(stack.ok).toBe(false);
    if (!stack.ok) expect(stack.diagnostics.some((error) => error.code === "E_STACK_CONFLICT")).toBe(true);

    const patrol = minimal();
    patrol.entities = [{ id: "guard" }];
    (patrol.initial as { entities: unknown[] }).entities = [
      {
        instanceId: "guard_1",
        entityTypeId: "guard",
        x: 0,
        y: 1,
        patrol: { axis: "x", dir: 1, min: 1, max: 2 },
      },
    ];
    const patrolResult = parseValue(patrol);
    expect(patrolResult.ok).toBe(false);
    if (!patrolResult.ok) {
      expect(patrolResult.diagnostics.some((error) => error.code === "E_OUT_OF_BOUNDS" && error.path.endsWith("/x"))).toBe(
        true,
      );
    }

    const outside = minimal();
    outside.rules = [
      {
        id: "paint",
        trigger: { op: "on_turn_start" },
        effects: [{ op: "set_tile_at", x: -1, y: 9, tileId: "floor" }],
      },
    ];
    const placed = parseValue(outside);
    expect(placed.ok).toBe(false);
    if (!placed.ok) {
      expect(placed.diagnostics.some((error) => error.code === "E_OUT_OF_BOUNDS" && error.path.endsWith("/x"))).toBe(true);
      expect(placed.diagnostics.some((error) => error.path.endsWith("/y"))).toBe(false);
    }
  });

  it("rejects on_player_interact with both filters and an event glyph", () => {
    const both = minimal();
    both.entities = [{ id: "pawn" }];
    both.rules = [
      {
        id: "touch",
        trigger: { op: "on_player_interact", tileId: "floor", entityTypeId: "pawn" },
        effects: [{ op: "end_game", outcome: "win", reason: "ok" }],
      },
    ];
    const result = parseValue(both);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.diagnostics.some((error) => error.message.includes("on_player_interact"))).toBe(true);
    }

    const glyph = minimal();
    glyph.events = [{ id: "ping", glyph: "!" }];
    const event = parseValue(glyph);
    expect(event.ok).toBe(false);
    if (!event.ok) {
      expect(event.diagnostics.some((error) => error.code === "E_UNKNOWN_FIELD" && error.path === "/events/0/glyph")).toBe(
        true,
      );
    }
  });
});

describe("canonicalization and dual hashing", () => {
  function genome(name: keyof typeof RAW): GenomeV0 {
    return mustGenome(load(name));
  }

  it("ignores key order for both hashes and does not mutate the genome", () => {
    const beacon = genome("01-beacon-relay.json");
    const before = JSON.stringify(beacon);
    const content = computeContentHash(beacon);
    const behavior = computeBehaviorHash(beacon);
    expect(JSON.stringify(beacon)).toBe(before);
    const reordered = mustGenome(JSON.stringify(reorderKeys(beacon)));
    expect(computeContentHash(reordered)).toBe(content);
    expect(computeBehaviorHash(reordered)).toBe(behavior);
    expect(canonicalizeContent(beacon)).toBe(canonicalizeContent(reordered));
    expect(canonicalizeBehavior(beacon)).toBe(canonicalizeBehavior(reordered));
  });

  it("treats cosmetics as content-only", () => {
    const beacon = genome("01-beacon-relay.json");
    const content = computeContentHash(beacon);
    const behavior = computeBehaviorHash(beacon);
    const cases: Array<(copy: GenomeV0) => void> = [
      (copy) => {
        copy.meta.title = "Renamed";
      },
      (copy) => {
        copy.meta.summary = "A different summary.";
      },
      (copy) => {
        copy.tiles[0]!.displayName = "Renamed";
      },
      (copy) => {
        copy.tiles[0]!.glyph = "Q";
      },
      (copy) => {
        copy.tiles[0]!.color = "#010203";
      },
      (copy) => {
        copy.tiles[0]!.description = "Changed prose.";
      },
    ];
    for (const change of cases) {
      const copy = clone(beacon);
      change(copy);
      expect(computeContentHash(copy)).not.toBe(content);
      expect(computeBehaviorHash(copy)).toBe(behavior);
    }
  });

  it("treats explicit defaults as content-only", () => {
    const beacon = genome("01-beacon-relay.json");
    const content = computeContentHash(beacon);
    const behavior = computeBehaviorHash(beacon);
    const omitted = clone(beacon);
    delete omitted.rules[0]!.priority;
    delete omitted.rules[0]!.once;
    delete omitted.rules[0]!.conditions;
    delete omitted.tiles[0]!.walkable;
    delete omitted.objectives[0]!.priority;
    delete omitted.simulation.maxEventsPerStep;
    delete omitted.simulation.simultaneousOutcomePolicy;
    delete omitted.simulation.cascadeOverflowPolicy;
    expect(computeContentHash(omitted)).not.toBe(content);
    expect(computeBehaviorHash(omitted)).toBe(behavior);
  });

  it("treats registry, condition, and rule declaration order as content-only", () => {
    const beacon = genome("01-beacon-relay.json");
    const tiles = clone(beacon);
    const first = tiles.tiles[0]!;
    const second = tiles.tiles[1]!;
    tiles.tiles[0] = second;
    tiles.tiles[1] = first;
    expect(computeContentHash(tiles)).not.toBe(computeContentHash(beacon));
    expect(computeBehaviorHash(tiles)).toBe(computeBehaviorHash(beacon));

    const vault = genome("03-clockwork-vault.json");
    const conditions = clone(vault);
    const objective = conditions.objectives.find((item) => item.id === "unlock_vault");
    expect(objective).toBeDefined();
    const [left, right] = objective!.conditions;
    objective!.conditions = [right!, left!];
    expect(computeContentHash(conditions)).not.toBe(computeContentHash(vault));
    expect(computeBehaviorHash(conditions)).toBe(computeBehaviorHash(vault));

    const ember = genome("02-ember-harvest.json");
    const samePriority = clone(ember);
    const [ruleA, ruleB] = samePriority.rules;
    samePriority.rules = [ruleB!, ruleA!];
    expect(computeContentHash(samePriority)).not.toBe(computeContentHash(ember));
    expect(computeBehaviorHash(samePriority)).toBe(computeBehaviorHash(ember));

    const spore = genome("04-spore-containment.json");
    const differentPriority = clone(spore);
    const spawn = differentPriority.rules.findIndex((rule) => rule.id === "scan_to_spawn");
    const assess = differentPriority.rules.findIndex((rule) => rule.id === "scan_to_assess");
    const spawnRule = differentPriority.rules[spawn]!;
    differentPriority.rules[spawn] = differentPriority.rules[assess]!;
    differentPriority.rules[assess] = spawnRule;
    expect(computeContentHash(differentPriority)).not.toBe(computeContentHash(spore));
    expect(computeBehaviorHash(differentPriority)).toBe(computeBehaviorHash(spore));
  });

  it("changes both hashes for behavioral edits", () => {
    const beacon = genome("01-beacon-relay.json");
    const content = computeContentHash(beacon);
    const behavior = computeBehaviorHash(beacon);

    const effects = clone(beacon);
    const [effectA, effectB] = effects.rules[0]!.effects;
    effects.rules[0]!.effects = [effectB!, effectA!];
    expect(computeContentHash(effects)).not.toBe(content);
    expect(computeBehaviorHash(effects)).not.toBe(behavior);

    const walk = clone(beacon);
    walk.tiles[0]!.walkable = false;
    expect(computeContentHash(walk)).not.toBe(content);
    expect(computeBehaviorHash(walk)).not.toBe(behavior);

    const rows = clone(beacon);
    const left = rows.grid.rows[1]![0]!;
    rows.grid.rows[1]![0] = rows.grid.rows[1]![1]!;
    rows.grid.rows[1]![1] = left;
    expect(computeContentHash(rows)).not.toBe(content);
    expect(computeBehaviorHash(rows)).not.toBe(behavior);

    const priority = clone(beacon);
    priority.rules[0]!.priority = 5;
    expect(computeContentHash(priority)).not.toBe(content);
    expect(computeBehaviorHash(priority)).not.toBe(behavior);

    const renamed = clone(beacon);
    renamed.rules[0]!.id = "light_other";
    expect(computeContentHash(renamed)).not.toBe(content);
    expect(computeBehaviorHash(renamed)).not.toBe(behavior);
  });

  it("normalizes unicode to NFC before the content hash", () => {
    const beacon = genome("01-beacon-relay.json");
    const composed = clone(beacon);
    const decomposed = clone(beacon);
    composed.meta.title = "Caf\u00e9";
    decomposed.meta.title = "Cafe\u0301";
    expect(computeContentHash(composed)).toBe(computeContentHash(decomposed));
    expect(canonicalizeContent(composed)).toBe(canonicalizeContent(decomposed));
  });
});
