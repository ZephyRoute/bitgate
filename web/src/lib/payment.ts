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
    // The contract reads only the first output to the script (Writz `find_output_value`), so a
    // second, larger output to the same script does not count and must not count here either.
    const out = tx.vout.find((o) => o.scriptpubkey === script);
    if (!out || out.value < trade.satsDue) continue;
    const owner = await settledBy(tx.txid);
    if (owner != null && owner !== trade.id) continue;
    return { txid: tx.txid, sats: out.value, height };
  }
  return null;
}

/**
 * An unused payment to `script` that a reservation made now would accept: still in the mempool, or
 * mined above `lightClientTip` (the height floor a new trade gets). It can be a late payment for a
 * reservation that lapsed, whether or not someone already called `expire`, or a stray deposit.
 * Until it is settled or understood, nobody should reserve the offer: the new buyer could see
 * someone else's payment as their own. Older payments fall below the new floor and do not count.
 */
export async function unclaimedFreshPayment(
  txs: EsploraTx[],
  script: string,
  lightClientTip: number,
  settledBy: SettledBy,
): Promise<Payment | null> {
  // No trade has id 0, so any payment that settled a trade is skipped.
  return pickPayment(txs, script, { id: 0n, satsDue: 1, btcHeightFloor: lightClientTip }, settledBy);
}

/** Why a payment the user names cannot settle `trade`, as an error name the UI knows, or null. */
export function manualPaymentProblem(p: Payment, trade: PaymentTarget): string | null {
  if (p.sats < trade.satsDue) return "Underpaid";
  if (p.height != null && p.height <= trade.btcHeightFloor) return "PaymentPredatesTrade";
  return null;
}
