// Possible-duplicate detection across English and Malay titles. Words only: no AI.
const STOP = new Set('a an the to of for on at in my our your and or with by from untuk dan yang di ke pada saya kita itu ini dengan'.split(' '));
const stem = (w: string) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
export const tokens = (s: string): string[] => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w && !STOP.has(w)).map(stem);
export interface DuplicateMatch { commitmentId: string; title: string; score: number; exact: boolean }
interface Existing { id: string; title: string; status: string; deletedAt: string | null }

export function findDuplicates(title: string, existing: Existing[], limit = 3): DuplicateMatch[] {
  const a = new Set(tokens(title)); if (!a.size) return [];
  const out: DuplicateMatch[] = [];
  for (const e of existing) {
    if (e.deletedAt || !['ready', 'active', 'waiting'].includes(e.status)) continue; // finished work is not a duplicate
    const b = new Set(tokens(e.title)); if (!b.size) continue;
    const inter = [...a].filter((x) => b.has(x)).length, score = inter / (a.size + b.size - inter);
    if (score >= 0.6) out.push({ commitmentId: e.id, title: e.title, score: Math.round(score * 100) / 100, exact: a.size === b.size && inter === a.size });
  }
  return out.sort((x, y) => y.score - x.score).slice(0, limit);
}
export const isBlockingDuplicate = (m: DuplicateMatch): boolean => m.exact || m.score >= 0.8;
