// Orchestrates the capture flow: save raw -> interpret -> (clarify) -> preview -> confirm. AI is optional and never trusted.
import { err, ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { DEFAULT_TZ, isValidDate, nowIso, zonedIso } from '../utils/dates.ts';
import { interpretationSchema } from '../domain/schemas.ts';
import type { Capture, Rec } from '../domain/schemas.ts';
import type { Database } from '../storage/database.ts';
import { Repository } from '../repositories/repository.ts';
import { CaptureRepository } from '../repositories/capture-repository.ts';
import { CommitmentRepository } from '../repositories/commitment-repository.ts';
import { interpretOffline } from './offline-interpreter.ts';
import { validateAiPayload, fact } from './types.ts';
import type { Candidate, Clarification, InterpretationResult } from './types.ts';
import { findDuplicates, isBlockingDuplicate } from './duplicate-detector.ts';
import type { DuplicateMatch } from './duplicate-detector.ts';
import { confirmCapture } from './capture-confirmation.ts';
import type { Selection } from './capture-confirmation.ts';

export type AiInterpreter = (text: string, ctx: { now: Date; tz: string }) => Promise<unknown>;
export interface CaptureServiceDeps { db: Database; clock?: () => string; ai?: AiInterpreter; tz?: string }

export class CaptureService {
  db: Database; clock: () => string; ai?: AiInterpreter; tz: string;
  captures: CaptureRepository; commitments: CommitmentRepository; interps: Repository<Rec & { id: string }>;
  constructor(d: CaptureServiceDeps) {
    this.db = d.db; this.clock = d.clock ?? nowIso; this.ai = d.ai; this.tz = d.tz ?? DEFAULT_TZ;
    this.captures = new CaptureRepository(d.db, this.clock); this.commitments = new CommitmentRepository(d.db, this.clock);
    this.interps = new Repository(d.db, { store: 'interpretations', entity: 'interpretation', schema: interpretationSchema as never, versioned: false }, this.clock);
  }
  /** Step 1-2: the raw text is on the device before anything else happens. */
  capture(input: { ownerId: string; sourceType?: Capture['sourceType']; text: string; language?: string }) {
    return this.captures.saveRaw({ ownerId: input.ownerId, sourceType: input.sourceType ?? 'text', originalContent: input.text, originalLanguage: input.language });
  }

  /** Steps 3-6. Any AI failure or invalid AI output falls back to the offline result: the capture is never lost. */
  async interpret(captureId: string, opts: { useAi?: boolean; now?: Date } = {}): Promise<Result<{ interpretation: Rec; usedAi: boolean; aiFailed: boolean }>> {
    const cur = await this.captures.get(captureId); if (!cur.ok) return cur; if (!cur.value) return err('not_found', `capture ${captureId} was not found`);
    const cap = cur.value;
    if (cap.processingState === 'captured' || cap.processingState === 'failed_safely') { const t = await this.captures.transition(captureId, 'interpreting'); if (!t.ok) return t; }
    else if (cap.processingState !== 'interpreting') return err('invalid_state', `A capture that is ${cap.processingState} cannot be interpreted again.`);
    const now = opts.now ?? new Date(this.clock());
    let result: InterpretationResult = interpretOffline(cap.originalContent, { now, tz: this.tz }), engine: 'offline' | 'ai' = 'offline', aiFailed = false;
    if (opts.useAi && this.ai) {
      try {
        const raw = await this.ai(cap.originalContent, { now, tz: this.tz }), bad = validateAiPayload(raw);
        if (bad) aiFailed = true; else { const r = raw as { candidates: Candidate[]; clarifications?: Clarification[] }; result = { candidates: r.candidates, clarifications: r.clarifications ?? [], unknowns: [] }; engine = 'ai'; }
      } catch { aiFailed = true; } // expected: network or provider failure. Offline result stands.
    }
    const prev = await this.interps.get(captureId); if (!prev.ok) return prev;
    const at = this.clock(), version = ((prev.value?.version as number | undefined) ?? 0) + 1;
    const body = { id: captureId, captureId, version, engine, candidates: result.candidates, clarifications: result.clarifications, unknowns: result.unknowns, createdAt: (prev.value?.createdAt as string | undefined) ?? at, updatedAt: at };
    const saved = prev.value ? await this.interps.update(captureId, body) : await this.interps.create(body);
    if (!saved.ok) return saved;
    const t = await this.captures.transition(captureId, result.clarifications.length ? 'needs_clarification' : 'ready_to_confirm', version); if (!t.ok) return t;
    return ok({ interpretation: saved.value, usedAi: engine === 'ai', aiFailed });
  }

  /** The user answers the open question. Their answer is a confirmed fact, never an AI guess. */
  async resolveClarification(captureId: string, a: { candidateIndex: number; deadlineDate: string; hour?: number; minute?: number }): Promise<Result<Rec>> {
    if (!isValidDate(a.deadlineDate)) return err('validation_failed', 'That is not a real date.');
    const i = await this.interps.get(captureId); if (!i.ok) return i; if (!i.value) return err('not_found', 'Nothing to clarify for this capture.');
    const cands = structuredClone(i.value.candidates) as Candidate[], c = cands[a.candidateIndex];
    if (!c) return err('bad_selection', 'That item does not exist.');
    c.deadlineDate = fact(a.deadlineDate, 'confirmed', 'user answer');
    if (a.hour !== undefined) c.deadlineAt = fact(zonedIso(a.deadlineDate, a.hour, a.minute ?? 0, this.tz), 'confirmed', 'user answer');
    const left = (i.value.clarifications as Clarification[]).filter((q) => q.candidateIndex !== a.candidateIndex);
    const u = await this.interps.update(captureId, { candidates: cands, clarifications: left }); if (!u.ok) return u;
    if (!left.length) { const t = await this.captures.transition(captureId, 'ready_to_confirm'); if (!t.ok) return t; }
    return u;
  }
  async preview(captureId: string): Promise<Result<{ capture: Capture; interpretation: Rec; duplicates: Record<number, DuplicateMatch[]> }>> {
    const [c, i, all] = await Promise.all([this.captures.get(captureId), this.interps.get(captureId), this.commitments.list()]);
    if (!c.ok) return c; if (!i.ok) return i; if (!all.ok) return all;
    if (!c.value || !i.value) return err('not_found', 'Nothing to preview yet.');
    const duplicates: Record<number, DuplicateMatch[]> = {};
    (i.value.candidates as Candidate[]).forEach((cand, n) => { if (['commitment', 'waiting_item'].includes(cand.type)) { const d = findDuplicates(cand.title.value, all.value); if (d.length) duplicates[n] = d; } });
    return ok({ capture: c.value, interpretation: i.value, duplicates });
  }
  confirm(captureId: string, selections: Selection[]) { return confirmCapture({ db: this.db, clock: this.clock }, captureId, selections); }
  /** "Reject AI interpretation": the raw capture is kept, marked discarded. */
  discard(captureId: string) { return this.captures.transition(captureId, 'discarded'); }
  saveAsReference(captureId: string) { return this.captures.transition(captureId, 'saved_as_reference'); }
  /** Capture ids whose preview contains a blocking duplicate (for the Inbox "Possible duplicate" section). */
  async duplicateCaptureIds(): Promise<Result<Set<string>>> {
    const caps = await this.captures.list(); if (!caps.ok) return caps;
    const out = new Set<string>();
    for (const c of caps.value.filter((x) => x.processingState === 'ready_to_confirm')) {
      const p = await this.preview(c.id); if (p.ok && Object.values(p.value.duplicates).some((m) => m.some(isBlockingDuplicate))) out.add(c.id);
    }
    return ok(out);
  }
}
