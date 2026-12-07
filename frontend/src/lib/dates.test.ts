import { describe, expect, it } from "vitest";
import { formatDay, monthsBefore, parseIsoDate, tickLabel, timeTicks, toIsoDate } from "./dates";

describe("release timeline dates", () => {
  it("parses and formats calendar days without time-zone shifts", () => {
    const d = parseIsoDate("2026-09-07");
    expect(d && toIsoDate(d)).toBe("2026-09-07");
    expect(parseIsoDate("2026-02-30")).toBeNull();
    expect(parseIsoDate("")).toBeNull();
    expect(formatDay("2026-09-07")).toBe("Sep 7, 2026");
  });

  it("defaults to the same day three months back, clamped like the backend", () => {
    expect(toIsoDate(monthsBefore(new Date(2026, 11, 7), 3))).toBe("2026-09-07");
    expect(toIsoDate(monthsBefore(new Date(2026, 4, 31), 3))).toBe("2026-02-28");
    expect(toIsoDate(monthsBefore(new Date(2026, 1, 15), 3))).toBe("2025-11-15");
  });

  it("uses weekly ticks for short ranges and month starts for long ones", () => {
    const weekly = timeTicks(new Date(2026, 10, 7), new Date(2026, 11, 7));
    expect(weekly.map((t) => tickLabel(t, 30))).toEqual(["Nov 7", "Nov 14", "Nov 21", "Nov 28", "Dec 5"]);
    const monthly = timeTicks(new Date(2026, 8, 7), new Date(2026, 11, 7));
    expect(monthly.map((t) => tickLabel(t, 91))).toEqual(["Oct 2026", "Nov 2026", "Dec 2026"]);
    const year = timeTicks(new Date(2025, 11, 7), new Date(2026, 11, 7));
    expect(year.length).toBeLessThanOrEqual(12);
  });
});
