import { describe, expect, it } from "vitest";
import type { Offer, Trade } from "./stellar";
import { hasLapsedReservation, offerState, takeableAmount } from "./offerState";

const NOW = 1_800_000_000;

const offer = (over: Partial<Offer> = {}): Offer => ({
  id: 2n,
  maker: "GMAKER",
  token: "CUSDC",
  unit: 10_000_000n,
  btcScript: "0014",
  satsPerToken: 1_250n,
  remaining: 50_000_000n,
  minFill: 10_000_000n,
  minConfirmations: 1,
  windowSecs: 7_200,
  bondBps: 100,
  activeTrade: null,
  filled: 0n,
  cancelled: false,
  ...over,
});

const trade = (over: Partial<Trade> = {}): Trade => ({
  id: 12n,
  offerId: 2n,
  taker: "GTAKER",
  amount: 30_000_000n,
  satsDue: 37_500,
  bond: 300_000n,
  btcHeightFloor: 300_000,
  openedAt: NOW - 3_600,
  deadline: NOW + 3_600,
  status: "Pending",
  btcTxid: null,
  btcBlockHeight: null,
  satsPaid: null,
  fee: 0n,
  ...over,
});

describe("offerState", () => {
  it("is open with no reservation and USDC left", () => {
    expect(offerState(offer(), undefined, NOW)).toBe("open");
  });

  it("is busy while a reservation is inside its window", () => {
    expect(offerState(offer({ activeTrade: 12n }), trade(), NOW)).toBe("busy");
  });

  it("is busy when the reservation's trade is not loaded yet", () => {
    expect(offerState(offer({ activeTrade: 12n }), undefined, NOW)).toBe("busy");
  });

  it("is open again once the reservation has lapsed, as take expires it first", () => {
    const lapsed = trade({ deadline: NOW - 1 });
    expect(offerState(offer({ activeTrade: 12n }), lapsed, NOW)).toBe("open");
  });

  it("is open when a lapsed reservation held all the remaining USDC", () => {
    const lapsed = trade({ deadline: NOW - 1 });
    expect(offerState(offer({ activeTrade: 12n, remaining: 0n }), lapsed, NOW)).toBe("open");
  });

  it("is closed when cancelled, even with a lapsed reservation", () => {
    const lapsed = trade({ deadline: NOW - 1 });
    expect(offerState(offer({ activeTrade: 12n, cancelled: true }), lapsed, NOW)).toBe("closed");
  });

  it("is closed when sold out", () => {
    expect(offerState(offer({ remaining: 0n }), undefined, NOW)).toBe("closed");
  });
});

describe("hasLapsedReservation", () => {
  it("ignores a trade that is not the offer's reservation", () => {
    expect(hasLapsedReservation(offer({ activeTrade: 13n }), trade({ deadline: NOW - 1 }), NOW)).toBe(false);
  });

  it("ignores a trade that is no longer pending", () => {
    expect(hasLapsedReservation(offer({ activeTrade: 12n }), trade({ deadline: NOW - 1, status: "Settled" }), NOW)).toBe(false);
  });

  it("treats the deadline itself as still inside the window, like the contract", () => {
    expect(hasLapsedReservation(offer({ activeTrade: 12n }), trade({ deadline: NOW }), NOW)).toBe(false);
  });
});

describe("takeableAmount", () => {
  it("is the remaining USDC without a lapsed reservation", () => {
    expect(takeableAmount(offer({ activeTrade: 12n }), trade(), NOW)).toBe(50_000_000n);
  });

  it("adds back the USDC of a lapsed reservation", () => {
    expect(takeableAmount(offer({ activeTrade: 12n }), trade({ deadline: NOW - 1 }), NOW)).toBe(80_000_000n);
  });

  it("does not add it back when the offer is cancelled", () => {
    expect(takeableAmount(offer({ activeTrade: 12n, cancelled: true }), trade({ deadline: NOW - 1 }), NOW)).toBe(50_000_000n);
  });
});
