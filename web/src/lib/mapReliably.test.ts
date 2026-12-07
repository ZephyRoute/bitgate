import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mapReliably } from "./mapReliably";

describe("mapReliably", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("keeps the input order and never exceeds the limit", async () => {
    let inFlight = 0;
    let peak = 0;
    const run = mapReliably([5, 1, 4, 2, 3], 2, async (n) => {
      peak = Math.max(peak, ++inFlight);
      await new Promise((r) => setTimeout(r, n * 10));
      inFlight--;
      return n * 2;
    });
    await vi.runAllTimersAsync();
    expect(await run).toEqual([10, 2, 8, 4, 6]);
    expect(peak).toBe(2);
  });

  it("returns an empty list without calling fn", async () => {
    const fn = vi.fn();
    expect(await mapReliably([], 6, fn)).toEqual([]);
    expect(fn).not.toHaveBeenCalled();
  });

  it("recovers an item that fails twice", async () => {
    const fn = vi.fn(async (n: number) => n);
    fn.mockRejectedValueOnce(new Error("429")).mockRejectedValueOnce(new Error("429"));
    const run = mapReliably([7], 6, fn);
    await vi.runAllTimersAsync();
    expect(await run).toEqual([7]);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("rejects instead of returning a partial list when an item keeps failing", async () => {
    const run = mapReliably([1, 2, 3], 6, async (n) => {
      if (n === 2) throw new Error("down");
      return n;
    });
    const rejected = expect(run).rejects.toThrow("down");
    await vi.runAllTimersAsync();
    await rejected;
  });
});
