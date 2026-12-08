import { describe, expect, it } from "vitest";
import { CONFIG } from "../config";
import { minWindowFor, offerRisk, sharesScript } from "./offerSafety";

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

describe("offerRisk on the seller's script", () => {
  const p2wpkh = "0014" + "11".repeat(20);
  const live = { ...usdcOffer, id: 1n, btcScript: p2wpkh, remaining: 10n, activeTrade: null, cancelled: false };

  it("accepts a segwit script used by no other live offer", () => {
    expect(offerRisk(live, [live])).toBeNull();
  });

  it("flags a script the app cannot pay or watch", () => {
    expect(offerRisk({ ...live, btcScript: "76a914" + "00".repeat(20) + "88ac" })).toBe("script");
  });

  it("flags a script another live offer receives at, on both offers", () => {
    const other = { ...live, id: 2n, btcScript: p2wpkh.toUpperCase() };
    expect(offerRisk(live, [live, other])).toBe("shared");
    expect(offerRisk(other, [live, other])).toBe("shared");
  });

  it("counts a sold-out offer with a reservation in progress as live", () => {
    const reserved = { ...live, id: 2n, remaining: 0n, activeTrade: 7n };
    expect(offerRisk(live, [live, reserved])).toBe("shared");
  });

  it("counts a cancelled offer that still holds a reservation as live", () => {
    // Offer #15 on testnet: cancelled, with trade #14 still pending. Its trade can be settled.
    const cancelledReserved = { ...live, id: 2n, cancelled: true, remaining: 0n, activeTrade: 5n };
    expect(offerRisk(live, [live, cancelledReserved])).toBe("shared");
  });

  it("reports a shared script on its own, even when another risk comes first", () => {
    const shortWindow = { ...live, windowSecs: 60 };
    const other = { ...live, id: 2n };
    expect(offerRisk(shortWindow, [shortWindow, other])).toBe("window");
    expect(sharesScript(shortWindow, [shortWindow, other])).toBe(true);
  });

  it("ignores cancelled and sold-out offers at the same script", () => {
    const cancelled = { ...live, id: 2n, cancelled: true };
    const soldOut = { ...live, id: 3n, remaining: 0n };
    expect(offerRisk(live, [live, cancelled, soldOut])).toBeNull();
  });
});

describe("minWindowFor", () => {
  it("allows 20 minutes per confirmation plus 30 minutes", () => {
    expect(minWindowFor(1)).toBe(50 * 60);
    expect(minWindowFor(3)).toBe(90 * 60);
    expect(minWindowFor(6)).toBe(150 * 60);
  });
});

describe("offerRisk on the seller", () => {
  const seller = "GSELLER";
  const usdc = { ...usdcOffer, id: 1n, maker: seller };
  const foreign = { ...usdcOffer, id: 2n, maker: "GOTHER", token: "CDKVJOISYM4BWV2UQKNPBZJBPK7DX3GMK2RPZNYW2LUG7GMPNEH42TVT" };

  it("flags a seller who offered another token, even if that offer is closed", () => {
    const own = { ...foreign, maker: seller, cancelled: true, remaining: 0n, activeTrade: null };
    expect(offerRisk(usdc, [usdc, own])).toBe("maker");
  });

  it("flags a seller who reserved an offer of another token", () => {
    expect(offerRisk(usdc, [usdc, foreign], [{ offerId: 2n, taker: seller }])).toBe("maker");
  });

  it("accepts a seller who only traded USDC, whatever others did", () => {
    const otherUsdc = { ...usdc, id: 3n, maker: "GOTHER" };
    const trades = [
      { offerId: 2n, taker: "GSOMEONE" },
      { offerId: 3n, taker: seller },
    ];
    expect(offerRisk(usdc, [usdc, foreign, otherUsdc], trades)).toBeNull();
  });
});
