// Inbox = unfinished decisions (blueprint 6.3). Framework-free view model; the screen only renders it.
import type { Capture } from '../../domain/schemas.ts';

export type InboxSectionId = 'captured' | 'interpreting' | 'needs_clarification' | 'ready_to_confirm' | 'possible_duplicate' | 'waiting_for_connection' | 'failed_safely';
export interface InboxItem { id: string; snippet: string; createdAt: string }
export interface InboxSection { id: InboxSectionId; label: string; hint: string; items: InboxItem[] }

const LABELS: Record<InboxSectionId, [string, string]> = {
  captured: ['Captured', 'Saved on this device.'], interpreting: ['Interpreting', 'Nemu is reading this.'],
  needs_clarification: ['Needs clarification', 'One quick question.'], ready_to_confirm: ['Ready to confirm', 'Nothing is saved until you confirm.'],
  possible_duplicate: ['Possible duplicate', 'This looks like something you already have.'], waiting_for_connection: ['Waiting for connection', 'Saved locally. Nemu can understand it later.'],
  failed_safely: ['Failed safely', 'Your original text is safe.'] };

export function buildInbox(captures: Capture[], duplicateIds: Set<string> = new Set()): InboxSection[] {
  const sections = (Object.keys(LABELS) as InboxSectionId[]).map((id) => ({ id, label: LABELS[id][0], hint: LABELS[id][1], items: [] as InboxItem[] }));
  const by = (id: InboxSectionId) => sections.find((s) => s.id === id)!;
  for (const c of [...captures].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (c.deletedAt || ['accepted', 'saved_as_reference', 'discarded'].includes(c.processingState)) continue; // finished decisions leave the Inbox
    const id: InboxSectionId = c.processingState === 'ready_to_confirm' && duplicateIds.has(c.id) ? 'possible_duplicate' : (c.processingState as InboxSectionId);
    by(id).items.push({ id: c.id, snippet: c.originalContent.replace(/\s+/g, ' ').slice(0, 80), createdAt: c.createdAt });
  }
  // TODO(Phase 6/7): waiting_for_connection is filled once AI/sync queues exist.
  return sections;
}
