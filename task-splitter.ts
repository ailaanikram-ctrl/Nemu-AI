/** Split only when useful: small tasks stay in one block; big ones use the preferred block length. Never below the minimum session. */
export function splitMinutes(total: number, preferred: number, min: number): number[] {
  if (total <= 0) return [];
  if (total <= Math.ceil(preferred * 1.5)) return [Math.max(total, min)];
  const n = Math.floor(total / preferred), rem = total - n * preferred, chunks = Array<number>(n).fill(preferred);
  if (rem > 0) { if (rem >= min) chunks.push(rem); else chunks[n - 1] += rem; }
  return chunks;
}
