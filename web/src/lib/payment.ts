import type { EsploraTx } from "./esplora";

/** A Bitcoin transaction that pays the offer's script enough for a trade. */
export interface Payment {
  txid: string;
  sats: number;
  height: number | null;
}

/** What a payment search needs to know about the trade. */
export interface PaymentTarget {
  id: bigint;
  satsDue: number;
  btcHeightFloor: number;
}

/**
 * The trade a txid (display byte order) already settled, or null. Backed by
 * the escrow's `trade_for_txid`, so it matches the contract's replay check.
 */
export type SettledBy = (txid: string) => Promise<bigint | null>;

/**
 * The newest transaction in `txs` that the escrow would accept for `trade`:
 * it pays `script` at least `satsDue`, is unconfirmed or mined above the
 * height floor, and has not settled a different trade. Several trades can pay
 * the same seller address, so without the last check a later trade would show
 * an earlier trade's payment as its own.
 */
export async function pickPayment(
  txs: EsploraTx[],
  script: string,
  trade: PaymentTarget,
  settledBy: SettledBy,
): Promise<Payment | null> {
  for (const tx of txs) {
    const height = tx.status.confirmed ? (tx.status.block_height ?? null) : null;
    if (height != null && height <= trade.btcHeightFloor) continue;
    const out = tx.vout.find((o) => o.scriptpubkey === script && o.value >= trade.satsDue);
    if (!out) continue;
    const owner = await settledBy(tx.txid);
    if (owner != null && owner !== trade.id) continue;
    return { txid: tx.txid, sats: out.value, height };
  }
  return null;
}
