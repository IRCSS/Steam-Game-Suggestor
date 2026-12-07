// Calendar dates (YYYY-MM-DD) in local time, for the release timeline. No time zones: a release
// date is a day, so parse/format by parts instead of Date.parse (which reads ISO dates as UTC).

export function toIsoDate(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** "2026-09-07" -> local midnight; null for anything else. */
export function parseIsoDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return toIsoDate(d) === value ? d : null; // rejects 2026-02-30
}

/** Same day `months` earlier, clamped to the month's end (May 31 - 3 months = Feb 28/29).
 * Mirrors backend/app/domain/timeline.py months_before. */
export function monthsBefore(d: Date, months: number): Date {
  const index = d.getFullYear() * 12 + d.getMonth() - months;
  const year = Math.floor(index / 12);
  const month = index - year * 12;
  const last = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(d.getDate(), last));
}

const DAY_MS = 86_400_000;

/** Axis ticks for [start, end]: weekly up to ~2 months, else month starts (thinned so there
 * are at most ~12). */
export function timeTicks(start: Date, end: Date): number[] {
  const spanDays = (end.getTime() - start.getTime()) / DAY_MS;
  const ticks: number[] = [];
  if (spanDays <= 62) {
    for (let t = new Date(start); t <= end; t = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 7)) {
      ticks.push(t.getTime());
    }
    return ticks;
  }
  const step = Math.max(1, Math.ceil(spanDays / 30.4 / 12));
  for (
    let t = new Date(start.getFullYear(), start.getMonth() + (start.getDate() > 1 ? 1 : 0), 1);
    t <= end;
    t = new Date(t.getFullYear(), t.getMonth() + step, 1)
  ) {
    ticks.push(t.getTime());
  }
  return ticks;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Sep 7" for short ranges, "Sep 2026" for month ticks. */
export function tickLabel(ms: number, spanDays: number): string {
  const d = new Date(ms);
  return spanDays <= 62 ? `${MONTHS[d.getMonth()]} ${d.getDate()}` : `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** "Sep 7, 2026" */
export function formatDay(value: string): string {
  const d = parseIsoDate(value);
  return d ? `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}` : value;
}
