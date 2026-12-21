function utf8Width(codePoint: number): number {
  if (codePoint < 0x80) return 1;
  if (codePoint < 0x800) return 2;
  if (codePoint < 0x10000) return 3;
  return 4;
}

function forEachCodePoint(text: string, visit: (codePoint: number) => void): void {
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }
    visit(code);
  }
}

export function utf8ByteLength(text: string): number {
  let size = 0;
  forEachCodePoint(text, (codePoint) => {
    size += utf8Width(codePoint);
  });
  return size;
}

export function utf8Encode(text: string): Uint8Array {
  const bytes = new Uint8Array(utf8ByteLength(text));
  let offset = 0;
  forEachCodePoint(text, (codePoint) => {
    if (codePoint < 0x80) {
      bytes[offset++] = codePoint;
    } else if (codePoint < 0x800) {
      bytes[offset++] = 0xc0 | (codePoint >> 6);
      bytes[offset++] = 0x80 | (codePoint & 0x3f);
    } else if (codePoint < 0x10000) {
      bytes[offset++] = 0xe0 | (codePoint >> 12);
      bytes[offset++] = 0x80 | ((codePoint >> 6) & 0x3f);
      bytes[offset++] = 0x80 | (codePoint & 0x3f);
    } else {
      bytes[offset++] = 0xf0 | (codePoint >> 18);
      bytes[offset++] = 0x80 | ((codePoint >> 12) & 0x3f);
      bytes[offset++] = 0x80 | ((codePoint >> 6) & 0x3f);
      bytes[offset++] = 0x80 | (codePoint & 0x3f);
    }
  });
  return bytes;
}

export function utf8Decode(
  bytes: Uint8Array,
): { ok: true; text: string } | { ok: false } {
  const parts: string[] = [];
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i]!;
    if (b0 < 0x80) {
      parts.push(String.fromCharCode(b0));
      i += 1;
      continue;
    }
    if (b0 < 0xc2 || b0 > 0xf4) return { ok: false };
    let need = 1;
    let min = 0x80;
    let code = 0;
    if (b0 < 0xe0) {
      need = 1;
      code = b0 & 0x1f;
      min = 0x80;
    } else if (b0 < 0xf0) {
      need = 2;
      code = b0 & 0x0f;
      min = 0x800;
    } else {
      need = 3;
      code = b0 & 0x07;
      min = 0x10000;
    }
    if (i + need >= bytes.length) return { ok: false };
    for (let k = 1; k <= need; k++) {
      const bx = bytes[i + k]!;
      if ((bx & 0xc0) !== 0x80) return { ok: false };
      code = (code << 6) | (bx & 0x3f);
    }
    if (code < min || code > 0x10ffff) return { ok: false };
    if (code >= 0xd800 && code <= 0xdfff) return { ok: false };
    parts.push(String.fromCodePoint(code));
    i += need + 1;
  }
  return { ok: true, text: parts.join("") };
}
