import { describe, expect, it } from "vitest";
import { zoomLogTicks } from "./chartTheme";

describe("zoomLogTicks", () => {
  it("uses 1-2-5 steps inside a narrow range", () => {
    expect(zoomLogTicks(1_500, 60_000)).toEqual([2_000, 5_000, 10_000, 20_000, 50_000]);
  });

  it("falls back to powers of ten over wide ranges", () => {
    expect(zoomLogTicks(1, 1e8)).toEqual([1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8]);
  });

  it("keeps the two ends when no step fits", () => {
    expect(zoomLogTicks(2_100, 4_900)).toEqual([2_100, 4_900]);
  });

  it("rejects empty or non-positive ranges", () => {
    expect(zoomLogTicks(0, 10)).toEqual([]);
    expect(zoomLogTicks(10, 10)).toEqual([]);
  });
});
