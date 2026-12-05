import { describe, expect, it } from "vitest";
import type { EsploraTx } from "./esplora";
import { lateLapsedPayment, manualPaymentProblem, pickPayment } from "./payment";

const SCRIPT = "0014aa";
const trade = { id: 14n, satsDue: 1_250, btcHeightFloor: 333_748 };

const tx = (txid: string, value: number, height: number | null, script = SCRIPT): EsploraTx =>
  ({
    txid,
    vout: [{ scriptpubkey: script, value }],
    status: height == null ? { confirmed: false } : { confirmed: true, block_height: height },
  }) as unknown as EsploraTx;

const settled =
  (owners: Record<string, bigint>) =>
  async (txid: string): Promise<bigint | null> =>
    owners[txid] ?? null;

describe("pickPayment", () => {
  it("finds an unused payment above the height floor", async () => {
    const p = await pickPayment([tx("a", 1_250, 333_749)], SCRIPT, trade, settled({}));
    expect(p).toEqual({ txid: "a", sats: 1_250, height: 333_749 });
  });

  it("skips a payment that already settled another trade", async () => {
    // Trade #14 on offer #15 saw trade #13's payment to the same seller address.
    const p = await pickPayment([tx("a", 2_500, 333_749)], SCRIPT, trade, settled({ a: 13n }));
    expect(p).toBeNull();
  });

  it("falls through to the next candidate when the newest one is taken", async () => {
    const p = await pickPayment([tx("a", 2_500, 333_760), tx("b", 1_250, 333_755)], SCRIPT, trade, settled({ a: 13n }));
    expect(p?.txid).toBe("b");
  });

  it("keeps a payment that settled this same trade", async () => {
    const p = await pickPayment([tx("a", 1_250, 333_749)], SCRIPT, trade, settled({ a: 14n }));
    expect(p?.txid).toBe("a");
  });

  it("accepts an unconfirmed payment", async () => {
    const p = await pickPayment([tx("a", 1_250, null)], SCRIPT, trade, settled({}));
    expect(p).toEqual({ txid: "a", sats: 1_250, height: null });
  });

  it("ignores payments at or below the floor, too small, or to another script", async () => {
    const txs = [tx("floor", 1_250, 333_748), tx("small", 1_249, 333_750), tx("other", 5_000, 333_750, "0014bb")];
    expect(await pickPayment(txs, SCRIPT, trade, settled({}))).toBeNull();
  });

  it("does not ask the escrow about transactions that cannot match", async () => {
    const asked: string[] = [];
    await pickPayment([tx("floor", 1_250, 333_700), tx("other", 5_000, 333_750, "0014bb")], SCRIPT, trade, async (t) => {
      asked.push(t);
      return null;
    });
    expect(asked).toEqual([]);
  });
});

describe("pickPayment reads the first output to the script, like the contract", () => {
  const twoOutputs = (first: number, second: number): EsploraTx =>
    ({
      txid: "m",
      vout: [
        { scriptpubkey: SCRIPT, value: first },
        { scriptpubkey: SCRIPT, value: second },
      ],
      status: { confirmed: true, block_height: 333_750 },
    }) as unknown as EsploraTx;

  it("rejects a small first output even when a later one covers the amount", async () => {
    expect(await pickPayment([twoOutputs(300, 1_250)], SCRIPT, trade, settled({}))).toBeNull();
  });

  it("accepts a first output that covers the amount", async () => {
    const p = await pickPayment([twoOutputs(1_250, 300)], SCRIPT, trade, settled({}));
    expect(p?.sats).toBe(1_250);
  });
});

describe("lateLapsedPayment", () => {
  const lapsed = { id: 12n, satsDue: 12_500, btcHeightFloor: 331_479 };

  it("finds any unused payment above the lapsed trade's floor, whatever its size", async () => {
    const p = await lateLapsedPayment([tx("late", 600, 331_480)], SCRIPT, lapsed, settled({}));
    expect(p?.txid).toBe("late");
  });

  it("ignores payments that settled a trade or predate the reservation", async () => {
    const txs = [tx("used", 12_500, 331_490), tx("old", 12_500, 331_479)];
    expect(await lateLapsedPayment(txs, SCRIPT, lapsed, settled({ used: 11n }))).toBeNull();
  });
});

describe("manualPaymentProblem", () => {
  it("accepts a payment that covers the amount above the floor or still unconfirmed", () => {
    expect(manualPaymentProblem({ txid: "a", sats: 1_250, height: 333_749 }, trade)).toBeNull();
    expect(manualPaymentProblem({ txid: "a", sats: 1_250, height: null }, trade)).toBeNull();
  });

  it("names an underpayment and a payment that predates the trade", () => {
    expect(manualPaymentProblem({ txid: "a", sats: 1_249, height: 333_749 }, trade)).toBe("Underpaid");
    expect(manualPaymentProblem({ txid: "a", sats: 1_250, height: 333_748 }, trade)).toBe("PaymentPredatesTrade");
  });
});
