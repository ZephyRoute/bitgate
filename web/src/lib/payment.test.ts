import { describe, expect, it } from "vitest";
import type { EsploraTx } from "./esplora";
import { pickPayment } from "./payment";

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
