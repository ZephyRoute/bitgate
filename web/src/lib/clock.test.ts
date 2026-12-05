import { afterEach, describe, expect, it } from "vitest";
import { chainNow, chainOffset, setChainTime } from "./clock";

afterEach(() => setChainTime(Math.floor(Date.now() / 1000)));

describe("chain clock", () => {
  it("ignores the few seconds a ledger close time trails real time", () => {
    setChainTime(1_000_000 - 6, 1_000_000_000);
    expect(chainOffset()).toBe(0);
  });

  it("corrects a computer clock that runs ahead of the ledger", () => {
    // The computer says 1,000,000 s; the ledger closed at 999,880 s: two minutes fast.
    setChainTime(999_880, 1_000_000_000);
    expect(chainOffset()).toBe(-120);
    expect(chainNow()).toBe(Math.floor(Date.now() / 1000) - 120);
  });

  it("corrects a clock that runs behind and ignores invalid close times", () => {
    setChainTime(1_000_300, 1_000_000_000);
    expect(chainOffset()).toBe(300);
    setChainTime(Number.NaN, 1_000_000_000);
    expect(chainOffset()).toBe(300);
  });
});
