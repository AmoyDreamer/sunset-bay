import type { SQLInputValue } from 'node:sqlite';
import type { PlayerRow } from '../../apps/worker/worker.ts';
interface Operation {
  select: boolean;
  all(): { results: PlayerRow[] };
  run(): { meta: { changes: number } };
}
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
export function database() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../../drizzle/0000_players.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../../drizzle/0001_city.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../../drizzle/0002_presence.sql', import.meta.url), 'utf8'));
  return {
    prepare(q: string) {
      const stmt = db.prepare(q);
      return {
        bind(...args: SQLInputValue[]) {
          return {
            select: q.startsWith('SELECT'),
            run() {
              return { meta: { changes: Number(stmt.run(...args).changes) } };
            },
            all<T = PlayerRow>() {
              return { results: stmt.all(...args) as unknown as T[] };
            },
          };
        },
      };
    },
    batch(ops: Operation[]) {
      db.exec('BEGIN');
      try {
        const result = ops.map((op) => (op.select ? op.all() : op.run()));
        db.exec('COMMIT');
        return result;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}
