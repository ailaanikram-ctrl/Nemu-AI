const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const newId = (): string => crypto.randomUUID();
/** Same inputs always give the same UUID-shaped id, so a retried write is idempotent instead of duplicated. */
export function deriveId(...parts: string[]): string {
  let h1 = 0xcbf29ce484222325n, h2 = 0x84222325cbf29ce4n; const P = 0x100000001b3n, M = (1n << 64n) - 1n;
  for (const b of new TextEncoder().encode(parts.join('\u0000'))) { h1 = ((h1 ^ BigInt(b)) * P) & M; h2 = ((h2 ^ BigInt(b + 31)) * (P + 2n)) & M; }
  const x = h1.toString(16).padStart(16, '0') + h2.toString(16).padStart(16, '0');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-4${x.slice(13, 16)}-${'89ab'[parseInt(x[16], 16) % 4]}${x.slice(17, 20)}-${x.slice(20, 32)}`;
}
export const isUuid = (s: unknown): s is string => typeof s === 'string' && UUID.test(s);
