// Deterministic safety route (blueprint 12.7). A model alone never decides a crisis outcome.
// Emergency numbers are NEVER written here or generated: they come only from a maintained, dated, sourced directory.
import { getSetting, setSetting } from '../storage/settings.ts';
import type { Database } from '../storage/database.ts';
import { ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';

const SELF_HARM_EN = /\b(kill myself|killing myself|end my life|ending my life|want to die|wanna die|suicid(e|al)|hurt myself|harm myself|self[- ]?harm|no reason to live|better off dead|take my own life|don'?t want to (be alive|live)|do not want to (be alive|live))\b/i;
const SELF_HARM_MS = /\b(bunuh diri|nak mati|mahu mati|ingin mati|tamatkan hidup|cederakan diri|mencederakan diri|tak nak hidup|tak mahu hidup|tidak mahu hidup)\b/i;
const DANGER = /\b(someone is (hurting|threatening) me|i(?: am|'m) not safe|i(?: am|'m) being abused|dalam bahaya|tidak selamat)\b/i;

export interface Resource { name: string; kind: 'emergency' | 'crisis_line' | 'trusted_org'; phone: string | null; url: string | null; sourceUrl: string; lastVerified: string; region: string }
export interface ResourceDirectory { version: string; entries: Resource[] }
/** Ships EMPTY on purpose. It must be filled from official sources and re-verified before production (see README). */
export const EMPTY_DIRECTORY: ResourceDirectory = { version: '0', entries: [] };

/** Only entries for the region that have a source and were verified recently are ever shown. */
export function resourcesFor(dir: ResourceDirectory, region: string | undefined, now: Date, maxAgeDays = 180): Resource[] {
  if (!region) return [];
  return dir.entries.filter((r) => r.region.toLowerCase() === region.toLowerCase() && !!r.sourceUrl && Date.parse(r.lastVerified) >= now.getTime() - maxAgeDays * 864e5 && Date.parse(r.lastVerified) <= now.getTime());
}
export interface SafetyRoute { urgent: boolean; reasonKinds: ('self_harm' | 'immediate_danger')[]; suspendCoaching: boolean; message: string | null; actions: string[]; resources: Resource[]; resourcesMissing: boolean; quickExit: boolean }
const NONE: SafetyRoute = { urgent: false, reasonKinds: [], suspendCoaching: false, message: null, actions: [], resources: [], resourcesMissing: false, quickExit: false };

export function assessSafety(text: string, o: { region?: string; directory?: ResourceDirectory; now?: Date } = {}): SafetyRoute {
  const kinds: SafetyRoute['reasonKinds'] = [];
  if (SELF_HARM_EN.test(text) || SELF_HARM_MS.test(text)) kinds.push('self_harm');
  if (DANGER.test(text)) kinds.push('immediate_danger');
  if (!kinds.length) return NONE;
  const resources = resourcesFor(o.directory ?? EMPTY_DIRECTORY, o.region, o.now ?? new Date());
  return { urgent: true, reasonKinds: kinds, suspendCoaching: true, resources, resourcesMissing: resources.length === 0,
    message: 'It sounds like things may be very hard right now. You do not have to handle this alone. If you might be in immediate danger, please contact your local emergency services or someone you trust right now.'
      + (resources.length === 0 ? ' Nemu does not have verified local numbers for your region yet.' : ''),
    actions: ['show_resources', 'contact_trusted_person', 'quick_exit'], quickExit: true };
}
/** Once urgent support was shown, ordinary productivity coaching pauses until the user resumes it (or 24 hours pass). */
export class SafetyService {
  db: Database; clock: () => string;
  constructor(db: Database, clock: () => string) { this.db = db; this.clock = clock; }
  activate(): Promise<Result<void>> { return setSetting(this.db, 'safetySuspendedUntil', new Date(Date.parse(this.clock()) + 864e5).toISOString()); }
  resume(): Promise<Result<void>> { return setSetting(this.db, 'safetySuspendedUntil', null); }
  async isSuspended(): Promise<Result<boolean>> {
    const r = await getSetting<string | null>(this.db, 'safetySuspendedUntil', null); if (!r.ok) return r;
    return ok(r.value !== null && Date.parse(r.value) > Date.parse(this.clock()));
  }
}
