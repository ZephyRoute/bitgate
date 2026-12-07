import { describe, expect, it } from "vitest";
import { MAX_LIGHT_CLIENT_LAG, isLightClientStale, lagAllowsReservation, lightClientLag } from "./lightClient";

describe("lightClientLag", () => {
  it("is unknown until both tips are known", () => {
    expect(lightClientLag(null, 300_000)).toBeNull();
    expect(lightClientLag(300_000, null)).toBeNull();
  });

  it("counts the blocks the light client trails signet", () => {
    expect(lightClientLag(299_998, 300_000)).toBe(2);
  });

  it("never goes below zero when the light client reads a newer tip first", () => {
    expect(lightClientLag(300_001, 300_000)).toBe(0);
  });
});

describe("isLightClientStale", () => {
  it("does not pause reservations while the lag is unknown", () => {
    expect(isLightClientStale(null)).toBe(false);
  });

  it("allows reservations up to the maximum lag", () => {
    expect(isLightClientStale(MAX_LIGHT_CLIENT_LAG)).toBe(false);
  });

  it("pauses reservations past the maximum lag", () => {
    expect(isLightClientStale(MAX_LIGHT_CLIENT_LAG + 1)).toBe(true);
    expect(isLightClientStale(2_192)).toBe(true);
  });
});

describe("lagAllowsReservation", () => {
  it("allows a known lag up to the limit", () => {
    expect(lagAllowsReservation(0)).toBe(true);
    expect(lagAllowsReservation(MAX_LIGHT_CLIENT_LAG)).toBe(true);
  });

  it("blocks a large lag and fails closed while a tip is unknown", () => {
    expect(lagAllowsReservation(MAX_LIGHT_CLIENT_LAG + 1)).toBe(false);
    expect(lagAllowsReservation(null)).toBe(false);
    expect(lagAllowsReservation(Number.NaN)).toBe(false);
  });
});
