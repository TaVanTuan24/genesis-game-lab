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
      expect(multiResult.diagnostics).toHaveLength(1);
      expect(multiResult.diagnostics[0]?.code).toBe("E_SIZE_LIMIT");
      expect(multiResult.diagnostics[0]?.path).toBe("");
      expect(multiResult.diagnostics[0]?.message).toContain("65537");
      expect(multiResult.diagnostics[0]?.message).toContain("65536");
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
    wide.grid = {
      width: 2,
      height: 3,
      rows: [
        ["floor", "floor"],
        ["floor", "floor"],
        ["floor", "floor"],
      ],
    };
    const wideResult = parseValue(wide);
    expect(wideResult.ok).toBe(false);
    if (!wideResult.ok) {
      expect(wideResult.diagnostics).toHaveLength(1);
      expect(wideResult.diagnostics[0]).toMatchObject({
        code: "E_LIMIT_EXCEEDED",
        path: "/grid/width",
      });
    }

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

describe("regression and boundary coverage", () => {
  it("rejects prototype-inherited opcode names as E_UNKNOWN_OPCODE without throwing", () => {
    for (const opName of ["constructor", "toString", "__proto__"]) {
      const trig = minimal();
      trig.rules = [
        {
          id: "r1",
          trigger: { op: opName },
          effects: [{ op: "end_game", outcome: "win", reason: "ok" }],
        },
      ];
      const trigRes = parseValue(trig);
      expect(trigRes.ok, opName).toBe(false);
      if (!trigRes.ok) {
        expect(trigRes.diagnostics).toHaveLength(1);
        expect(trigRes.diagnostics[0]).toMatchObject({
          code: "E_UNKNOWN_OPCODE",
          path: "/rules/0/trigger/op",
        });
      }

      const eff = minimal();
      eff.rules = [
        {
          id: "r1",
          trigger: { op: "on_turn_start" },
          effects: [{ op: opName }],
        },
      ];
      const effRes = parseValue(eff);
      expect(effRes.ok, opName).toBe(false);
      if (!effRes.ok) {
        expect(effRes.diagnostics).toHaveLength(1);
        expect(effRes.diagnostics[0]).toMatchObject({
          code: "E_UNKNOWN_OPCODE",
          path: "/rules/0/effects/0/op",
        });
      }
    }
  });

  it("rejects unpaired high and low surrogates (escaped and raw)", () => {
    const base = JSON.stringify(minimal());
    for (const badTitle of ['"\\ud800"', '"\\udc00"', '"a\\ud800b"', `"${String.fromCharCode(0xd800)}"`, `"${String.fromCharCode(0xdc00)}"`]) {
      const res = parseText(base.replace('"title":"T"', `"title":${badTitle}`));
      expect(res.ok, badTitle).toBe(false);
      if (!res.ok) {
        expect(res.diagnostics).toHaveLength(1);
        expect(res.diagnostics[0]).toMatchObject({
          code: "E_INVALID_DEFAULT_OR_RANGE",
          path: "/meta/title",
        });
      }
    }
  });

  it("rejects ASCII and C1 control characters in strings", () => {
    const base = JSON.stringify(minimal());
    for (const bad of ['"\\u0007"', '"\\u007f"', '"\\u0080"', '"\\u0085"', '"\\u009f"']) {
      const res = parseText(base.replace('"title":"T"', `"title":${bad}`));
      expect(res.ok, bad).toBe(false);
      if (!res.ok) {
        expect(res.diagnostics).toHaveLength(1);
        expect(res.diagnostics[0]).toMatchObject({
          code: "E_INVALID_DEFAULT_OR_RANGE",
          path: "/meta/title",
        });
      }
    }
  });

  it("preserves key-order invariance when duplicate JSON keys have different values", () => {
    const base = JSON.stringify(minimal());
    const a = base.replace('"title":"T"', '"title":"OK","title":"/bad"');
    const b = base.replace('"title":"T"', '"title":"/bad","title":"OK"');
    const resA = parseText(a);
    const resB = parseText(b);
    expect(resA.ok).toBe(false);
    expect(resB.ok).toBe(false);
    if (!resA.ok && !resB.ok) {
      expect(view(resA.diagnostics)).toEqual(view(resB.diagnostics));
      expect(resA.diagnostics).toHaveLength(1);
      expect(resA.diagnostics[0]).toMatchObject({
        code: "E_DUPLICATE_ID",
        path: "/meta/title",
      });
    }
  });

  it("emits patrol /max diagnostics before /min in canonical UTF-16 order", () => {
    const doc = minimal();
    doc.entities = [{ id: "guard" }];
    (doc.initial as { entities: unknown[] }).entities = [
      {
        instanceId: "guard_1",
        entityTypeId: "guard",
        x: 1,
        y: 1,
        patrol: { axis: "x", dir: 1, min: -1, max: 5 },
      },
    ];
    const res = parseValue(doc);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      const paths = res.diagnostics.map((d) => d.path);
      const maxIdx = paths.indexOf("/initial/entities/0/patrol/max");
      const minIdx = paths.indexOf("/initial/entities/0/patrol/min");
      expect(maxIdx).toBeGreaterThanOrEqual(0);
      expect(minIdx).toBeGreaterThan(maxIdx);
    }
  });

  it("rejects embedded URLs in cosmetic prose", () => {
    const summaryUrl = minimal();
    (summaryUrl.meta as { summary: string }).summary = "See https://example.com for details";
    const sRes = parseValue(summaryUrl);
    expect(sRes.ok).toBe(false);
    if (!sRes.ok) {
      expect(sRes.diagnostics).toHaveLength(1);
      expect(sRes.diagnostics[0]).toMatchObject({
        code: "E_FORBIDDEN_CONSTRUCT",
        path: "/meta/summary",
      });
    }

    const tileUrl = minimal();
    (tileUrl.tiles as Array<Record<string, unknown>>)[0]!.displayName = "Visit http://example.test/x";
    const tRes = parseValue(tileUrl);
    expect(tRes.ok).toBe(false);
    if (!tRes.ok) {
      expect(tRes.diagnostics).toHaveLength(1);
      expect(tRes.diagnostics[0]).toMatchObject({
        code: "E_FORBIDDEN_CONSTRUCT",
        path: "/tiles/0/displayName",
      });
    }
  });

  it("validates set_tile_at.y bounds independently when x has the wrong JSON type", () => {
    const doc = minimal();
    doc.rules = [
      {
        id: "paint",
        trigger: { op: "on_turn_start" },
        effects: [{ op: "set_tile_at", x: "bad", y: 9, tileId: "floor" }],
      },
    ];
    const res = parseValue(doc);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.diagnostics).toHaveLength(2);
      expect(res.diagnostics[0]).toMatchObject({
        code: "E_INVALID_DEFAULT_OR_RANGE",
        path: "/rules/0/effects/0/x",
      });
      expect(res.diagnostics[0]?.message).toContain('"bad"');
      expect(res.diagnostics[1]).toMatchObject({
        code: "E_OUT_OF_BOUNDS",
        path: "/rules/0/effects/0/y",
      });
    }
  });

  it("reports E_MAX_DEPTH even inside scalar-typed fields like meta.title", () => {
    const doc = minimal();
    let arr: unknown = [];
    // root(1) -> meta(2) -> title(3) -> 10 more nested arrays => depth 13
    for (let i = 0; i < 10; i++) arr = [arr];
    (doc.meta as Record<string, unknown>).title = arr;
    const res = parseValue(doc);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.diagnostics.some((d) => d.code === "E_MAX_DEPTH" && d.path.startsWith("/meta/title/"))).toBe(true);
    }

    // Depth 12 inside meta.title should NOT produce E_MAX_DEPTH (only type error)
    let arr12: unknown = [];
    for (let i = 0; i < 9; i++) arr12 = [arr12];
    const doc12 = minimal();
    (doc12.meta as Record<string, unknown>).title = arr12;
    const res12 = parseValue(doc12);
    expect(res12.ok).toBe(false);
    if (!res12.ok) {
      expect(res12.diagnostics.some((d) => d.code === "E_MAX_DEPTH")).toBe(false);
    }
  });

  it("escapes ~ as ~0 and / as ~1 in RFC 6901 pointers", () => {
    const doc = minimal();
    doc["a~b/c"] = 1;
    const res = parseValue(doc);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.diagnostics).toHaveLength(1);
      expect(res.diagnostics[0]).toMatchObject({
        code: "E_UNKNOWN_FIELD",
        path: "/a~0b~1c",
      });
    }
  });

  it("validates end_game.reason printable ASCII bounds and names the offending value", () => {
    for (const badReason of ["", "café", "a".repeat(121)]) {
      const doc = minimal();
      doc.rules = [
        {
          id: "end",
          trigger: { op: "on_turn_start" },
          effects: [{ op: "end_game", outcome: "win", reason: badReason }],
        },
      ];
      const res = parseValue(doc);
      expect(res.ok, badReason).toBe(false);
      if (!res.ok) {
        expect(res.diagnostics).toHaveLength(1);
        expect(res.diagnostics[0]).toMatchObject({
          code: "E_INVALID_DEFAULT_OR_RANGE",
          path: "/rules/0/effects/0/reason",
        });
        expect(res.diagnostics[0]?.message).toContain(JSON.stringify(badReason));
      }
    }
  });

  it("enforces §1.2 numeric and range boundaries", () => {
    const makeGrid = (w: number, h: number) => ({
      width: w,
      height: h,
      rows: Array.from({ length: h }, () => Array.from({ length: w }, () => "floor")),
    });

    // 32x3 valid, 33x3 invalid
    const g32 = minimal();
    g32.grid = makeGrid(32, 3);
    expect(parseValue(g32).ok).toBe(true);
    const g33 = minimal();
    g33.grid = makeGrid(33, 3);
    expect(parseValue(g33).ok).toBe(false);

    // 16x32 = 512 cells valid; 19x27 = 513 cells invalid
    const g512 = minimal();
    g512.grid = makeGrid(32, 16);
    expect(parseValue(g512).ok).toBe(true);
    const g513 = minimal();
    g513.grid = makeGrid(27, 19);
    const r513 = parseValue(g513);
    expect(r513.ok).toBe(false);
    if (!r513.ok) {
      expect(r513.diagnostics).toEqual([
        expect.objectContaining({ code: "E_LIMIT_EXCEEDED", path: "/grid" }),
      ]);
    }

    // maxTurns 1000 vs 1001, maxEventsPerStep 64 vs 65
    const simOk = minimal();
    simOk.simulation = { maxTurns: 1000, maxEventsPerStep: 64 };
    expect(parseValue(simOk).ok).toBe(true);
    const simBad = minimal();
    simBad.simulation = { maxTurns: 1001, maxEventsPerStep: 65 };
    const simRes = parseValue(simBad);
    expect(simRes.ok).toBe(false);
    if (!simRes.ok) {
      expect(simRes.diagnostics.map((d) => [d.code, d.path])).toEqual([
        ["E_LIMIT_EXCEEDED", "/simulation/maxEventsPerStep"],
        ["E_LIMIT_EXCEEDED", "/simulation/maxTurns"],
      ]);
    }

    // priority -1000..1000
    const priOk = minimal();
    priOk.rules = [
      { id: "r1", priority: -1000, trigger: { op: "on_turn_start" }, effects: [{ op: "end_game", outcome: "win", reason: "a" }] },
      { id: "r2", priority: 1000, trigger: { op: "on_turn_start" }, effects: [{ op: "end_game", outcome: "win", reason: "b" }] },
    ];
    expect(parseValue(priOk).ok).toBe(true);
    const priBad = minimal();
    priBad.rules = [
      { id: "r1", priority: -1001, trigger: { op: "on_turn_start" }, effects: [{ op: "end_game", outcome: "win", reason: "a" }] },
      { id: "r2", priority: 1001, trigger: { op: "on_turn_start" }, effects: [{ op: "end_game", outcome: "win", reason: "b" }] },
    ];
    const priRes = parseValue(priBad);
    expect(priRes.ok).toBe(false);
    if (!priRes.ok) {
      expect(priRes.diagnostics.map((d) => [d.code, d.path])).toEqual([
        ["E_INVALID_DEFAULT_OR_RANGE", "/rules/0/priority"],
        ["E_INVALID_DEFAULT_OR_RANGE", "/rules/1/priority"],
      ]);
    }

    // resource min/max/initial
    const resBad = minimal();
    resBad.resources = [
      { id: "r1", min: 10, max: 5, initial: 7 },
      { id: "r2", min: 0, max: 5, initial: 6 },
    ];
    const resOut = parseValue(resBad);
    expect(resOut.ok).toBe(false);
    if (!resOut.ok) {
      expect(resOut.diagnostics.some((d) => d.code === "E_INVALID_DEFAULT_OR_RANGE" && d.path === "/resources/0/min")).toBe(true);
      expect(resOut.diagnostics.some((d) => d.code === "E_INVALID_DEFAULT_OR_RANGE" && d.path === "/resources/1/initial")).toBe(true);
    }

    // spawn_entity_random_walkable count 1..16
    const spOk = minimal();
    spOk.entities = [{ id: "e1" }];
    spOk.rules = [
      {
        id: "r1",
        trigger: { op: "on_turn_start" },
        effects: [
          { op: "spawn_entity_random_walkable", entityTypeId: "e1", count: 1 },
          { op: "spawn_entity_random_walkable", entityTypeId: "e1", count: 16 },
        ],
      },
    ];
    expect(parseValue(spOk).ok).toBe(true);
    const spBad = minimal();
    spBad.entities = [{ id: "e1" }];
    spBad.rules = [
      {
        id: "r1",
        trigger: { op: "on_turn_start" },
        effects: [
          { op: "spawn_entity_random_walkable", entityTypeId: "e1", count: 0 },
          { op: "spawn_entity_random_walkable", entityTypeId: "e1", count: 17 },
        ],
      },
    ];
    const spRes = parseValue(spBad);
    expect(spRes.ok).toBe(false);
    if (!spRes.ok) {
      expect(spRes.diagnostics.map((d) => [d.code, d.path])).toEqual([
        ["E_LIMIT_EXCEEDED", "/rules/0/effects/0/count"],
        ["E_LIMIT_EXCEEDED", "/rules/0/effects/1/count"],
      ]);
    }

    // equal engineVersionRange bounds
    const eqRange = minimal();
    eqRange.engineVersionRange = ">=0.1.0 <0.1.0";
    const eqRes = parseValue(eqRange);
    expect(eqRes.ok).toBe(false);
    if (!eqRes.ok) {
      expect(eqRes.diagnostics).toEqual([
        expect.objectContaining({ code: "E_SCHEMA_VERSION", path: "/engineVersionRange" }),
      ]);
    }
  });

  it("tests individual default omissions for contentHash vs behaviorHash and whole-row reordering", () => {
    const base = mustGenome(
      JSON.stringify({
        schemaVersion: "0.1.0",
        engineVersionRange: ">=0.1.0 <0.2.0",
        meta: { title: "D", summary: "S" },
        grid: {
          width: 3,
          height: 3,
          rows: [
            ["a", "b", "a"],
            ["b", "a", "b"],
            ["a", "a", "a"],
          ],
        },
        tiles: [{ id: "a", walkable: true }, { id: "b", walkable: true }],
        entities: [{ id: "e1", blocksPlayer: false }],
        resources: [{ id: "r1", initial: 0, min: -999999, max: 999999, clamp: true }],
        events: [],
        rules: [
          {
            id: "rule1",
            priority: 0,
            once: false,
            trigger: { op: "on_turn_start" },
            conditions: [],
            effects: [{ op: "end_game", outcome: "win", reason: "done" }],
          },
        ],
        objectives: [
          {
            id: "obj1",
            priority: 0,
            outcome: "win",
            conditions: [{ op: "turn_cmp", cmp: "gte", value: 1 }],
          },
        ],
        initial: { player: { x: 0, y: 0 }, entities: [] },
        simulation: {
          maxTurns: 10,
          maxEventsPerStep: 32,
          simultaneousOutcomePolicy: "lose_before_win",
          cascadeOverflowPolicy: "halt_cascade_and_record",
        },
      }),
    );

    const baseContent = computeContentHash(base);
    const baseBehavior = computeBehaviorHash(base);

    const omissions: Array<[string, (g: GenomeV0) => void]> = [
      ["tile.walkable", (g) => { delete g.tiles[0]!.walkable; }],
      ["entity.blocksPlayer", (g) => { delete g.entities[0]!.blocksPlayer; }],
      ["resource.min", (g) => { delete g.resources[0]!.min; }],
      ["resource.max", (g) => { delete g.resources[0]!.max; }],
      ["resource.clamp", (g) => { delete g.resources[0]!.clamp; }],
      ["rule.priority", (g) => { delete g.rules[0]!.priority; }],
      ["rule.once", (g) => { delete g.rules[0]!.once; }],
      ["rule.conditions", (g) => { delete g.rules[0]!.conditions; }],
      ["objective.priority", (g) => { delete g.objectives[0]!.priority; }],
      ["simulation.maxEventsPerStep", (g) => { delete g.simulation.maxEventsPerStep; }],
      ["simulation.simultaneousOutcomePolicy", (g) => { delete g.simulation.simultaneousOutcomePolicy; }],
      ["simulation.cascadeOverflowPolicy", (g) => { delete g.simulation.cascadeOverflowPolicy; }],
    ];

    for (const [label, omit] of omissions) {
      const copy = clone(base);
      omit(copy);
      expect(computeContentHash(copy), label).not.toBe(baseContent);
      expect(computeBehaviorHash(copy), label).toBe(baseBehavior);
    }

    // Whole-row reorder changes both contentHash and behaviorHash
    const swappedRows = clone(base);
    swappedRows.grid.rows = [base.grid.rows[1]!, base.grid.rows[0]!, base.grid.rows[2]!];
    expect(computeContentHash(swappedRows)).not.toBe(baseContent);
    expect(computeBehaviorHash(swappedRows)).not.toBe(baseBehavior);
  });

  it("canonicalizes behavior arrays in exact RFC sort directions", () => {
    const doc = mustGenome(
      JSON.stringify({
        schemaVersion: "0.1.0",
        engineVersionRange: ">=0.1.0 <0.2.0",
        meta: { title: "Sort", summary: "Verify exact order" },
        grid: {
          width: 3,
          height: 3,
          rows: [
            ["t_b", "t_a", "t_b"],
            ["t_a", "t_b", "t_a"],
            ["t_b", "t_a", "t_b"],
          ],
        },
        tiles: [{ id: "t_b" }, { id: "t_a" }],
        entities: [{ id: "e_b" }, { id: "e_a" }],
        resources: [
          { id: "r_b", initial: 0 },
          { id: "r_a", initial: 0 },
        ],
        events: [{ id: "ev_b" }, { id: "ev_a" }],
        rules: [
          {
            id: "rule_b",
            priority: 1,
            trigger: { op: "on_turn_start" },
            conditions: [
              { op: "player_on_tile", tileId: "t_a" },
              { op: "turn_cmp", cmp: "gte", value: 2 },
            ],
            effects: [{ op: "end_game", outcome: "win", reason: "b" }],
          },
          {
            id: "rule_a",
            priority: 1,
            trigger: { op: "on_turn_start" },
            effects: [{ op: "end_game", outcome: "win", reason: "a" }],
          },
          {
            id: "rule_high",
            priority: 5,
            trigger: { op: "on_turn_start" },
            effects: [{ op: "end_game", outcome: "win", reason: "h" }],
          },
        ],
        objectives: [
          {
            id: "obj_low",
            priority: -1,
            outcome: "lose",
            conditions: [{ op: "turn_cmp", cmp: "gte", value: 5 }],
          },
          {
            id: "obj_b",
            priority: 2,
            outcome: "win",
            conditions: [
              { op: "player_on_tile", tileId: "t_b" },
              { op: "turn_cmp", cmp: "gte", value: 1 },
            ],
          },
          {
            id: "obj_a",
            priority: 2,
            outcome: "win",
            conditions: [{ op: "turn_cmp", cmp: "gte", value: 1 }],
          },
        ],
        initial: {
          player: { x: 0, y: 0 },
          entities: [
            { instanceId: "inst_b", entityTypeId: "e_a", x: 1, y: 0 },
            { instanceId: "inst_a", entityTypeId: "e_b", x: 2, y: 0 },
          ],
        },
        simulation: { maxTurns: 10 },
      }),
    );

    const canonical = JSON.parse(canonicalizeBehavior(doc)) as {
      meta?: unknown;
      tiles: Array<{ id: string }>;
      entities: Array<{ id: string }>;
      resources: Array<{ id: string }>;
      events: Array<{ id: string }>;
      initial: { entities: Array<{ instanceId: string }> };
      rules: Array<{ id: string; conditions: Array<{ op: string }> }>;
      objectives: Array<{ id: string; conditions: Array<{ op: string }> }>;
    };

    expect(canonical.meta).toBeUndefined();
    expect(canonical.tiles.map((t) => t.id)).toEqual(["t_a", "t_b"]);
    expect(canonical.entities.map((e) => e.id)).toEqual(["e_a", "e_b"]);
    expect(canonical.resources.map((r) => r.id)).toEqual(["r_a", "r_b"]);
    expect(canonical.events.map((ev) => ev.id)).toEqual(["ev_a", "ev_b"]);
    expect(canonical.initial.entities.map((i) => i.instanceId)).toEqual(["inst_a", "inst_b"]);
    // Rules & objectives: descending priority, then ascending id
    expect(canonical.rules.map((r) => r.id)).toEqual(["rule_high", "rule_a", "rule_b"]);
    expect(canonical.objectives.map((o) => o.id)).toEqual(["obj_a", "obj_b", "obj_low"]);
    // Conditions: ascending UTF-16 JCS string ("{"op":"player_on_tile"..." < "{"cmp":"gte"...")
    // Wait: JCS sorts keys! {"op":"player_on_tile","tileId":"t_a"} vs {"cmp":"gte","op":"turn_cmp","value":2}
    // Since "cmp" < "op", turn_cmp's JCS starts with {"cmp":...} < {"op":...}!
    expect(canonical.rules[2]!.conditions.map((c) => c.op)).toEqual([
      "turn_cmp",
      "player_on_tile",
    ]);
    expect(canonical.objectives[1]!.conditions.map((c) => c.op)).toEqual([
      "turn_cmp",
      "player_on_tile",
    ]);
  });
});

describe("codex round-2 regression coverage", () => {
  it("emits /patrol/max before /patrol/min even when /min is a type error and /max is out of bounds", () => {
    const doc = minimal();
    doc.entities = [{ id: "guard" }];
    (doc.initial as { entities: unknown[] }).entities = [
      {
        instanceId: "guard_1",
        entityTypeId: "guard",
        x: 1,
        y: 1,
        patrol: { axis: "x", dir: 1, min: "bad", max: 5 },
      },
    ];
    const res = parseValue(doc);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.diagnostics.map((d) => [d.code, d.path])).toEqual([
        ["E_OUT_OF_BOUNDS", "/initial/entities/0/patrol/max"],
        ["E_INVALID_DEFAULT_OR_RANGE", "/initial/entities/0/patrol/min"],
      ]);
    }
  });

  it("enforces placement coordinate ordering and x-suppression when patrol is on y", () => {
    const doc = minimal();
    doc.entities = [{ id: "guard" }];
    (doc.initial as { entities: unknown[] }).entities = [
      {
        instanceId: "guard_1",
        entityTypeId: "guard",
        x: -1,
        y: 0,
        patrol: { axis: "y", dir: 1, min: 1, max: 2 },
      },
    ];
    const res = parseValue(doc);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.diagnostics.map((d) => [d.code, d.path])).toEqual([
        ["E_OUT_OF_BOUNDS", "/initial/entities/0/x"],
      ]);
    }
  });

  it("reports both E_DUPLICATE_ID and E_FORBIDDEN_CONSTRUCT for duplicated forbidden keys", () => {
    const base = JSON.stringify(minimal());
    const dupForbidden = '{"eval":1,"eval":2,' + base.slice(1);
    const res = parseText(dupForbidden);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.diagnostics.map((d) => [d.code, d.path])).toEqual([
        ["E_DUPLICATE_ID", "/eval"],
        ["E_FORBIDDEN_CONSTRUCT", "/eval"],
      ]);
    }
  });

  it("reports E_MAX_DEPTH beneath unknown opcode siblings", () => {
    const doc = minimal();
    // root(1) -> rules(2) -> 0(3) -> trigger(4) -> payload(5) -> 8 more nested arrays => depth 13
    let arr: unknown = [];
    for (let i = 0; i < 8; i++) arr = [arr];
    doc.rules = [
      {
        id: "r1",
        trigger: { op: "unknown_trigger", payload: arr },
        effects: [{ op: "end_game", outcome: "win", reason: "ok" }],
      },
    ];
    const res = parseValue(doc);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.diagnostics.some((d) => d.code === "E_UNKNOWN_OPCODE" && d.path === "/rules/0/trigger/op")).toBe(true);
      expect(res.diagnostics.some((d) => d.code === "E_MAX_DEPTH" && d.path.startsWith("/rules/0/trigger/payload/"))).toBe(true);
    }
  });

  it("rejects embedded non-hierarchical URLs in cosmetic prose in linear time", () => {
    for (const prose of [
      "See data:text/plain,hello",
      "See mailto:help@example.invalid",
      "See javascript:alert(1)",
      "See file:/etc/passwd",
    ]) {
      const doc = minimal();
      (doc.meta as { summary: string }).summary = prose;
      const res = parseValue(doc);
      expect(res.ok, prose).toBe(false);
      if (!res.ok) {
        expect(res.diagnostics).toEqual([
          expect.objectContaining({ code: "E_FORBIDDEN_CONSTRUCT", path: "/meta/summary" }),
        ]);
      }
    }

    // Linear-time check on long alphabetic summary (no quadratic regex backtracking)
    const longDoc = minimal();
    (longDoc.meta as { summary: string }).summary = "a".repeat(32000);
    const t0 = Date.now();
    const longRes = parseValue(longDoc);
    const elapsed = Date.now() - t0;
    expect(longRes.ok).toBe(false);
    expect(elapsed).toBeLessThan(200);
  });

  it("rejects malformed UTF-8 byte sequences cleanly", () => {
    const res = parseAndValidateGenomeV0(new Uint8Array([0xff, 0xfe, 0x00]));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.diagnostics).toHaveLength(1);
      expect(res.diagnostics[0]).toMatchObject({
        code: "E_INVALID_DEFAULT_OR_RANGE",
        path: "",
      });
    }
  });
});

describe("codex round-3 regression coverage (B1, B2, B3)", () => {
  it("preserves E_MAX_DEPTH on duplicated keys in deterministic order (B1)", () => {
    const deep = "[[[[[[[[[]]]]]]]]]";
    const base = JSON.stringify(minimal());
    const rA = base.replace(
      '"rules":[]',
      `"rules":[{"id":"r1","trigger":{"op":"on_turn_start"},"effects":[{"op":"unknown_eff","payload":0,"payload":${deep}}]}]`,
    );
    const rB = base.replace(
      '"rules":[]',
      `"rules":[{"id":"r1","trigger":{"op":"on_turn_start"},"effects":[{"op":"unknown_eff","payload":${deep},"payload":0}]}]`,
    );
    const resA = parseText(rA);
    const resB = parseText(rB);
    expect(resA.ok).toBe(false);
    expect(resB.ok).toBe(false);
    if (!resA.ok && !resB.ok) {
      expect(view(resA.diagnostics)).toEqual(view(resB.diagnostics));
      expect(resA.diagnostics.some((d) => d.code === "E_UNKNOWN_OPCODE")).toBe(true);
      expect(resA.diagnostics.some((d) => d.code === "E_DUPLICATE_ID" && d.path === "/rules/0/effects/0/payload")).toBe(true);
      expect(resA.diagnostics.some((d) => d.code === "E_MAX_DEPTH" && d.path.startsWith("/rules/0/effects/0/payload/"))).toBe(true);
    }
  });

  it("rejects embedded URLs preceded by punctuation, with spaces after colon, and sms: (B2)", () => {
    for (const prose of [
      "...data:text/plain,hello",
      "...mailto:a@example.invalid",
      "...javascript:void(0)",
      "...file:/tmp/a",
      "See javascript: alert(1)",
      "See sms:+12345",
      "...https://example.com",
    ]) {
      const doc = minimal();
      (doc.meta as { summary: string }).summary = prose;
      const res = parseValue(doc);
      expect(res.ok, prose).toBe(false);
      if (!res.ok) {
        expect(res.diagnostics).toEqual([
          expect.objectContaining({ code: "E_FORBIDDEN_CONSTRUCT", path: "/meta/summary" }),
        ]);
      }
    }
  });

  it("does not hide stack conflict or impassable errors when patrol coordinate fails (B3)", () => {
    const stacked = minimal();
    stacked.entities = [{ id: "guard" }];
    (stacked.initial as { entities: unknown[] }).entities = [
      {
        instanceId: "guard_a",
        entityTypeId: "guard",
        x: 2,
        y: 1,
        patrol: { axis: "x", dir: 1, min: 0, max: 1 },
      },
      {
        instanceId: "guard_b",
        entityTypeId: "guard",
        x: 2,
        y: 1,
      },
    ];
    const stackRes = parseValue(stacked);
    expect(stackRes.ok).toBe(false);
    if (!stackRes.ok) {
      expect(stackRes.diagnostics.some((d) => d.code === "E_OUT_OF_BOUNDS" && d.path === "/initial/entities/0/x")).toBe(true);
      expect(stackRes.diagnostics.some((d) => d.code === "E_STACK_CONFLICT" && d.path === "/initial/entities/1")).toBe(true);
    }

    const wall = minimal();
    wall.tiles = [{ id: "floor" }, { id: "wall", walkable: false }];
    (wall.grid as { rows: string[][] }).rows[1]![0] = "wall";
    wall.entities = [{ id: "guard" }];
    (wall.initial as { entities: unknown[] }).entities = [
      {
        instanceId: "guard_a",
        entityTypeId: "guard",
        x: 0,
        y: 1,
        patrol: { axis: "x", dir: 1, min: 1, max: 2 },
      },
    ];
    const wallRes = parseValue(wall);
    expect(wallRes.ok).toBe(false);
    if (!wallRes.ok) {
      expect(wallRes.diagnostics.some((d) => d.code === "E_OUT_OF_BOUNDS" && d.path === "/initial/entities/0/x")).toBe(true);
      expect(wallRes.diagnostics.some((d) => d.code === "E_OUT_OF_BOUNDS" && d.details?.kind === "impassable" && d.path === "/initial/entities/0")).toBe(true);
    }
  });
});

describe("codex round-4 regression coverage", () => {
  it("preserves multiplicity and numeric array index order for duplicate-key E_MAX_DEPTH", () => {
    const deep = "[[[[[[[[[[[[]]]]]]]]]]]]"; // depth 12 inside meta (level 2) => hits depth 13
    const base = JSON.stringify(minimal());
    const bothDeep = base.replace(
      '"meta":{"title":"T","summary":"S"}',
      `"meta":${deep},"meta":${deep}`,
    );
    const bothRes = parseText(bothDeep);
    expect(bothRes.ok).toBe(false);
    if (!bothRes.ok) {
      const depthDiags = bothRes.diagnostics.filter((d) => d.code === "E_MAX_DEPTH");
      expect(depthDiags).toHaveLength(2);
    }

    // Array indices 2 and 10 under duplicate meta key: index 2 must precede index 10
    const deep11 = "[[[[[[[[[[[]]]]]]]]]]]";
    const arrWith2 = `[0,0,${deep11}]`;
    const arrWith10 = `[0,0,0,0,0,0,0,0,0,0,${deep11}]`;
    const permA = base.replace(
      '"meta":{"title":"T","summary":"S"}',
      `"meta":${arrWith10},"meta":${arrWith2}`,
    );
    const permB = base.replace(
      '"meta":{"title":"T","summary":"S"}',
      `"meta":${arrWith2},"meta":${arrWith10}`,
    );
    const resA = parseText(permA);
    const resB = parseText(permB);
    expect(resA.ok).toBe(false);
    expect(resB.ok).toBe(false);
    if (!resA.ok && !resB.ok) {
      expect(view(resA.diagnostics)).toEqual(view(resB.diagnostics));
      const depthPaths = resA.diagnostics.filter((d) => d.code === "E_MAX_DEPTH").map((d) => d.path);
      expect(depthPaths).toHaveLength(2);
      expect(depthPaths[0]?.startsWith("/meta/2/")).toBe(true);
      expect(depthPaths[1]?.startsWith("/meta/10/")).toBe(true);
    }
  });

  it("rejects punctuation-adjacent embedded URLs after prose or digits", () => {
    for (const prose of [
      "Read more...mailto:a@example.invalid",
      "Try this...javascript: alert(1)",
      "See 1...https://example.invalid",
      "See 1...custom+v2://example.invalid",
    ]) {
      const doc = minimal();
      (doc.meta as { summary: string }).summary = prose;
      const res = parseValue(doc);
      expect(res.ok, prose).toBe(false);
      if (!res.ok) {
        expect(res.diagnostics).toEqual([
          expect.objectContaining({ code: "E_FORBIDDEN_CONSTRUCT", path: "/meta/summary" }),
        ]);
      }
    }
  });
});

describe("codex round-5 regression coverage", () => {
  it("orders numeric object keys by UTF-16 ('10' before '2') under duplicate-key depth errors", () => {
    const deep11 = "[[[[[[[[[[[]]]]]]]]]]]";
    const base = JSON.stringify(minimal());
    const obj = `{"2":${deep11},"10":${deep11}}`;
    const text = base.replace('"meta":{"title":"T","summary":"S"}', `"meta":${obj},"meta":${obj}`);
    const res = parseText(text);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      const depthPaths = res.diagnostics.filter((d) => d.code === "E_MAX_DEPTH").map((d) => d.path);
      expect(depthPaths).toHaveLength(4);
      expect(depthPaths[0]?.startsWith("/meta/10/")).toBe(true);
      expect(depthPaths[1]?.startsWith("/meta/10/")).toBe(true);
      expect(depthPaths[2]?.startsWith("/meta/2/")).toBe(true);
      expect(depthPaths[3]?.startsWith("/meta/2/")).toBe(true);
    }
  });

  it("rejects embedded URLs with consecutive scheme punctuation like custom++2://", () => {
    for (const prose of [
      "See custom++2://example.invalid",
      "See 1...custom++2://example.invalid",
    ]) {
      const doc = minimal();
      (doc.meta as { summary: string }).summary = prose;
      const res = parseValue(doc);
      expect(res.ok, prose).toBe(false);
      if (!res.ok) {
        expect(res.diagnostics).toEqual([
          expect.objectContaining({ code: "E_FORBIDDEN_CONSTRUCT", path: "/meta/summary" }),
        ]);
      }
    }
  });
});

describe("codex round-6 regression coverage", () => {
  it("maintains strict transitive ordering across mixed array-index and object-key duplicates", () => {
    const deep11 = "[[[[[[[[[[[]]]]]]]]]]]";
    const base = JSON.stringify(minimal());
    const idx2 = `[0,0,${deep11}]`;
    const idx10 = `[0,0,0,0,0,0,0,0,0,0,${deep11}]`;
    const key15 = `{"15":${deep11}}`;

    const permA = base.replace(
      '"meta":{"title":"T","summary":"S"}',
      `"meta":${idx10},"meta":${key15},"meta":${idx2}`,
    );
    const permB = base.replace(
      '"meta":{"title":"T","summary":"S"}',
      `"meta":${idx2},"meta":${idx10},"meta":${key15}`,
    );
    const permC = base.replace(
      '"meta":{"title":"T","summary":"S"}',
      `"meta":${key15},"meta":${idx2},"meta":${idx10}`,
    );

    const resA = parseText(permA);
    const resB = parseText(permB);
    const resC = parseText(permC);
    expect(resA.ok).toBe(false);
    expect(resB.ok).toBe(false);
    expect(resC.ok).toBe(false);
    if (!resA.ok && !resB.ok && !resC.ok) {
      expect(view(resA.diagnostics)).toEqual(view(resB.diagnostics));
      expect(view(resB.diagnostics)).toEqual(view(resC.diagnostics));
      const depthPaths = resA.diagnostics.filter((d) => d.code === "E_MAX_DEPTH").map((d) => d.path);
      expect(depthPaths).toHaveLength(3);
      expect(depthPaths[0]?.startsWith("/meta/2/")).toBe(true);
      expect(depthPaths[1]?.startsWith("/meta/10/")).toBe(true);
      expect(depthPaths[2]?.startsWith("/meta/15/")).toBe(true);
    }
  });

  it("rejects arbitrary embedded non-hierarchical URI schemes like news: and did:", () => {
    for (const prose of ["See news:comp.lang.javascript", "See did:example:123", "See mailto:", "See urn:", "See https: example", "See custom+1:"]) {
      const doc = minimal();
      (doc.meta as { summary: string }).summary = prose;
      const res = parseValue(doc);
      expect(res.ok, prose).toBe(false);
      if (!res.ok) {
        expect(res.diagnostics).toEqual([
          expect.objectContaining({ code: "E_FORBIDDEN_CONSTRUCT", path: "/meta/summary" }),
        ]);
      }
    }
  });
});

describe("unicode cosmetic length boundaries", () => {
  it("counts Unicode code points for title, summary, displayName, description and UTF-16 code units for glyph", () => {
    const okDoc = minimal();
    (okDoc.meta as Record<string, unknown>).title = "😀".repeat(80);
    (okDoc.meta as Record<string, unknown>).summary = "😀".repeat(400);
    (okDoc.tiles as Array<Record<string, unknown>>)[0] = {
      id: "floor",
      displayName: "😀".repeat(80),
      description: "😀".repeat(240),
      glyph: "😀😀", // 4 UTF-16 code units (exact max)
    };
    expect(parseValue(okDoc).ok).toBe(true);

    const badDoc = minimal();
    (badDoc.meta as Record<string, unknown>).title = "😀".repeat(81);
    (badDoc.meta as Record<string, unknown>).summary = "😀".repeat(401);
    (badDoc.tiles as Array<Record<string, unknown>>)[0] = {
      id: "floor",
      displayName: "😀".repeat(81),
      description: "😀".repeat(241),
      glyph: "😀😀😀", // 6 UTF-16 code units (> 4)
    };
    const badRes = parseValue(badDoc);
    expect(badRes.ok).toBe(false);
    if (!badRes.ok) {
      expect(badRes.diagnostics.map((d) => [d.code, d.path])).toEqual([
        ["E_INVALID_DEFAULT_OR_RANGE", "/meta/summary"],
        ["E_INVALID_DEFAULT_OR_RANGE", "/meta/title"],
        ["E_INVALID_DEFAULT_OR_RANGE", "/tiles/0/description"],
        ["E_INVALID_DEFAULT_OR_RANGE", "/tiles/0/displayName"],
        ["E_INVALID_DEFAULT_OR_RANGE", "/tiles/0/glyph"],
      ]);
    }
  });

  it("allows ordinary prose colons such as end_game.reason 'Final score: 42'", () => {
    const doc = minimal();
    doc.rules = [
      {
        id: "finish",
        trigger: { op: "on_turn_start" },
        effects: [{ op: "end_game", outcome: "win", reason: "Final score: 42" }],
      },
    ];
    (doc.meta as { summary: string }).summary = "Reach the exit: collect all beacons.";
    expect(parseValue(doc).ok).toBe(true);

    const nbspDoc = minimal();
    (nbspDoc.meta as { summary: string }).summary = "Final score:\u00a042";
    expect(parseValue(nbspDoc).ok).toBe(true);

    const plusDoc = minimal();
    plusDoc.rules = [
      {
        id: "heal",
        trigger: { op: "on_turn_start" },
        effects: [{ op: "end_game", outcome: "win", reason: "Bonus +HP: restore health." }],
      },
    ];
    expect(parseValue(plusDoc).ok).toBe(true);
  });
});

describe("M1-001 R1: schemaVersion precedence and documented URI policy", () => {
  function beaconWith(versionJson: string | null): string {
    const beacon = JSON.parse(load("01-beacon-relay.json")) as Record<string, unknown>;
    if (versionJson === null) {
      delete beacon.schemaVersion;
      return JSON.stringify(beacon);
    }
    beacon.schemaVersion = "@@PLACEHOLDER@@";
    return JSON.stringify(beacon).replace('"@@PLACEHOLDER@@"', versionJson);
  }

  function codes(text: string): Array<[string, string]> {
    const result = parseText(text);
    if (result.ok) return [];
    return result.diagnostics.map((d) => [d.code, d.path]);
  }

  it("reports E_SCHEMA_VERSION for a present schemaVersion with the wrong JSON type", () => {
    for (const versionJson of ["42", "null", "{}", "[]", "true", "false"]) {
      expect(codes(beaconWith(versionJson)), "Beacon Relay " + versionJson).toEqual([
        ["E_SCHEMA_VERSION", "/schemaVersion"],
      ]);
      const doc = minimal();
      const text = JSON.stringify({ ...doc, schemaVersion: "@@PLACEHOLDER@@" }).replace(
        '"@@PLACEHOLDER@@"',
        versionJson,
      );
      expect(codes(text), "minimal " + versionJson).toEqual([["E_SCHEMA_VERSION", "/schemaVersion"]]);
    }
  });

  it("reports E_SCHEMA_VERSION for unsupported schemaVersion strings", () => {
    for (const version of ["0.2.0", "1.0.0", "", "0.1.1", "0.1.0 "]) {
      expect(codes(beaconWith(JSON.stringify(version))), version).toEqual([
        ["E_SCHEMA_VERSION", "/schemaVersion"],
      ]);
    }
  });

  it("accepts schemaVersion '0.1.0' and reports a missing schemaVersion as a missing required field", () => {
    expect(parseText(beaconWith('"0.1.0"')).ok).toBe(true);
    expect(codes(beaconWith(null))).toEqual([["E_INVALID_DEFAULT_OR_RANGE", "/schemaVersion"]]);
  });

  it("keeps parse-error and forbidden-construct diagnostics on schemaVersion", () => {
    expect(codes(beaconWith("1.5"))).toEqual([["E_INVALID_DEFAULT_OR_RANGE", "/schemaVersion"]]);
    expect(codes(beaconWith('"a\\u0001b"'))).toEqual([["E_INVALID_DEFAULT_OR_RANGE", "/schemaVersion"]]);
    expect(codes(beaconWith('"https://example.com"'))).toEqual([
      ["E_FORBIDDEN_CONSTRUCT", "/schemaVersion"],
    ]);
    expect(codes(beaconWith('"/etc"'))).toEqual([["E_FORBIDDEN_CONSTRUCT", "/schemaVersion"]]);
    const deep = '{"a":' + '{"b":'.repeat(13) + "1" + "}".repeat(14);
    const deepCodes = codes(beaconWith(deep));
    expect(deepCodes[0]).toEqual(["E_SCHEMA_VERSION", "/schemaVersion"]);
    expect(deepCodes.slice(1).map((c) => c[0])).toEqual(["E_MAX_DEPTH"]);
    expect(deepCodes[1]?.[1].startsWith("/schemaVersion/")).toBe(true);
  });

  it("reports E_SCHEMA_VERSION plus E_MAX_DEPTH for an over-depth array in schemaVersion", () => {
    const deep = "[".repeat(14) + "1" + "]".repeat(14);
    const deepCodes = codes(beaconWith(deep));
    expect(deepCodes[0]).toEqual(["E_SCHEMA_VERSION", "/schemaVersion"]);
    expect(deepCodes.slice(1).map((c) => c[0])).toEqual(["E_MAX_DEPTH"]);
    expect(deepCodes[1]?.[1].startsWith("/schemaVersion/")).toBe(true);
  });

  function summaryCodes(summary: string): Array<[string, string]> {
    const doc = minimal();
    (doc.meta as { summary: string }).summary = summary;
    return codes(JSON.stringify(doc));
  }

  it("rejects the documented embedded-URI forms", () => {
    const rejected = [
      "https://example.com/hook",
      "sftp:",
      "mailto:",
      "Note: remember this",
      "See about:blank",
      "See ftp://host",
      "See mailto:",
      "See https: example",
      "See data:",
      "See javascript: alert(1)",
      "custom+1:",
      "See custom+1:",
      "See 1abc+2:",
      "See ...abc+2:",
    ];
    for (const sample of rejected) {
      expect(summaryCodes(sample), sample).toEqual([["E_FORBIDDEN_CONSTRUCT", "/meta/summary"]]);
    }
  });

  it("accepts ordinary prose colons under the documented embedded-URI heuristic", () => {
    const accepted = [
      "Final score: 42",
      "Bonus +HP: restore health.",
      "Reach the exit: collect all beacons.",
      "See sftp:",
      "See webcal:",
      "See custom-1:",
      "Chapter 2: intro",
      "Level 3: done",
      "Time 10:30",
      "Final score:\uFEFF42",
      "Final score:\u00a042",
    ];
    for (const sample of accepted) {
      expect(summaryCodes(sample), sample).toEqual([]);
    }
  });
});
