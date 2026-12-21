import { Injectable } from '@nestjs/common';

/** Open pages check in every 15 seconds; one missed check-in is forgiven. */
const SEEN_FOR = 35_000;
/** Ids come from the browser, so a flood of made-up ones must not fill the memory. */
const MAX_VIEWERS = 5_000;

/**
 * Who has the landing page open right now. Only random ids and times, in memory: nothing
 * about visitors is stored, and the database is never woken for it.
 */
@Injectable()
export class PresenceService {
  private readonly seen = new Map<string, number>();

  checkIn(id: string) {
    if (this.seen.has(id) || this.count().count < MAX_VIEWERS)
      this.seen.set(id, Date.now());
    return this.count();
  }

  count() {
    const since = Date.now() - SEEN_FOR;
    for (const [id, at] of this.seen) if (at <= since) this.seen.delete(id);
    return { count: this.seen.size };
  }
}
