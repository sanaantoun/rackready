import { DatabaseSync } from "node:sqlite";
import type { Sql } from "../../src/db/repo";

/** Adapter from node:sqlite to the agent's this.sql tagged template. */
export function memorySql(): Sql {
  const db = new DatabaseSync(":memory:");
  return ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const stmt = db.prepare(strings.join("?"));
    return /^\s*(SELECT|WITH)/i.test(strings[0]) ? stmt.all(...(values as never[])) : (stmt.run(...(values as never[])), []);
  }) as Sql;
}
