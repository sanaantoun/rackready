import type { ISODate } from "./types";

const DAY_MS = 86_400_000;

function toUTC(d: ISODate): number {
  const t = Date.parse(`${d}T00:00:00Z`);
  if (Number.isNaN(t)) throw new Error(`Invalid date "${d}", expected YYYY-MM-DD`);
  return t;
}

export function isISODate(d: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
}

export function addDays(d: ISODate, days: number): ISODate {
  return new Date(toUTC(d) + days * DAY_MS).toISOString().slice(0, 10);
}

/** b - a in whole days. */
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(b) - toUTC(a)) / DAY_MS);
}

export function maxDate(...dates: ISODate[]): ISODate {
  return dates.reduce((m, d) => (d > m ? d : m));
}
