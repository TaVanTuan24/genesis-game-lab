export function utf16cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export const compareUtf16 = utf16cmp;

export function escapePointer(token: string): string {
  return token.replace(/~/g, "~0").replace(/\//g, "~1");
}

export function joinPath(parent: string, token: string): string {
  return `${parent}/${escapePointer(token)}`;
}
