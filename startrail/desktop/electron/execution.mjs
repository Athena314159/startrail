import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { sites } from './accounts.mjs';

const validTicket = (ticket) => typeof ticket === 'string' && /^[a-f0-9]{10}$/i.test(ticket);

// One durable slot per local profile, shared by both routes and all platforms.
// A timeout only changes what we display. Skydive may still be working.
export function createExecution(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, 'execution.sqlite'));
  db.exec(`
    PRAGMA busy_timeout=2000;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS execution (
      slot INTEGER PRIMARY KEY CHECK (slot=1),
      ticket TEXT NOT NULL, attempt TEXT NOT NULL,
      platform TEXT NOT NULL, route TEXT NOT NULL, startedAt INTEGER NOT NULL
    ) STRICT;
  `);
  const claim = db.prepare(`
    INSERT INTO execution(slot,ticket,attempt,platform,route,startedAt)
    VALUES(1,?,?,?,?,?) ON CONFLICT(slot) DO NOTHING
  `);
  const current = db.prepare('SELECT ticket,attempt,platform,route,startedAt FROM execution WHERE slot=1');
  const release = db.prepare('DELETE FROM execution WHERE slot=1 AND ticket=? AND attempt=?');
  return {
    claim(ticket, platform, route) {
      if (!validTicket(ticket) || !sites.has(platform) || !['mobile', 'web'].includes(route))
        return false;
      return claim.run(ticket, randomUUID(), platform, route, Date.now()).changes === 1;
    },
    status() {
      const row = current.get();
      return row ? { ...row, overdue: Date.now() - row.startedAt >= 120_000 } : null;
    },
    release(ticket, attempt) {
      // A fresh attempt may reuse the same ticket after a confirmed stop.
      if (!validTicket(ticket) || typeof attempt !== 'string') return false;
      return release.run(ticket, attempt).changes === 1;
    },
    close() {
      if (db.isOpen) db.close();
    },
  };
}
