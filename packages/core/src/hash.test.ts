import { describe, expect, it } from "vitest";
import { jcsSerialize, sha256Hex } from "./index.js";

describe("sha256Hex", () => {
  it("matches NIST empty, abc, and 448-bit multi-block vectors", () => {
    expect(sha256Hex("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
    expect(
      sha256Hex(
        "abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu",
      ),
    ).toBe("cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1");
  });

  it("hashes raw bytes the same as the equivalent ASCII string", () => {
    const bytes = new Uint8Array([97, 98, 99]);
    expect(sha256Hex(bytes)).toBe(sha256Hex("abc"));
  });
});

describe("jcsSerialize", () => {
  it("sorts keys, preserves arrays, and does not escape solidus", () => {
    expect(jcsSerialize({ b: 1, a: "x/y" })).toBe('{"a":"x/y","b":1}');
    expect(jcsSerialize([3, { z: true, a: null }])).toBe('[3,{"a":null,"z":true}]');
  });

  it("escapes controls and quotes without escaping ordinary unicode", () => {
    expect(jcsSerialize('a"b\\c\n\u0001')).toBe('"a\\"b\\\\c\\n\\u0001"');
    expect(jcsSerialize("caf\u00e9")).toBe('"caf\u00e9"');
    expect(jcsSerialize("cafe\u0301")).toBe('"caf\u00e9"');
  });
});
