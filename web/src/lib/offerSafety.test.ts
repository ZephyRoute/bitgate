import { describe, expect, it } from "vitest";
import { CONFIG } from "../config";
import { minWindowFor, offerRisk } from "./offerSafety";

const usdcOffer = { token: CONFIG.usdcId, minConfirmations: 1, windowSecs: 7_200 };

describe("offerRisk", () => {
  it("accepts a USDC offer whose window fits its confirmations", () => {
    expect(offerRisk(usdcOffer)).toBeNull();
  });

  it("flags an offer that sells another token", () => {
    expect(offerRisk({ ...usdcOffer, token: "CDKVJOISYM4BWV2UQKNPBZJBPK7DX3GMK2RPZNYW2LUG7GMPNEH42TVT" })).toBe("token");
  });

  it("flags a window too short for the confirmations", () => {
    // 144 confirmations take about a day; a 10-minute window cannot be met.
    expect(offerRisk({ ...usdcOffer, minConfirmations: 144, windowSecs: 600 })).toBe("window");
    expect(offerRisk({ ...usdcOffer, minConfirmations: 6, windowSecs: 3_600 })).toBe("window");
  });

  it("accepts the window exactly at the minimum", () => {
    expect(offerRisk({ ...usdcOffer, minConfirmations: 6, windowSecs: minWindowFor(6) })).toBeNull();
  });
});

describe("minWindowFor", () => {
  it("allows 20 minutes per confirmation plus 30 minutes", () => {
    expect(minWindowFor(1)).toBe(50 * 60);
    expect(minWindowFor(3)).toBe(90 * 60);
    expect(minWindowFor(6)).toBe(150 * 60);
  });
});
