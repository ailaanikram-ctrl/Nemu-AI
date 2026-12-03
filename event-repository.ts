import { newId } from '../utils/ids.ts';
import { nowIso } from '../utils/dates.ts';
import type { Result } from '../utils/results.ts';
import { eventSchema } from '../domain/schemas.ts';
import type { CalEvent } from '../domain/schemas.ts';
import type { Database } from '../storage/database.ts';
import { Repository } from './repository.ts';

export class EventRepository extends Repository<CalEvent> {
  constructor(db: Database, clock: () => string = nowIso) { super(db, { store: 'events', entity: 'event', schema: eventSchema, versioned: false }, clock); }
  createEvent(i: Pick<CalEvent, 'ownerId' | 'title' | 'startsAt' | 'endsAt'> & Partial<CalEvent>): Promise<Result<CalEvent>> {
    const at = this.clock();
    return this.create({ id: newId(), scope: 'personal', timezone: 'Asia/Kuching', mobility: 'fixed', source: 'manual', externalProvider: null, externalId: null, createdAt: at, updatedAt: at, ...i });
  }
}
