import { CONFIG } from "../config";

/**
 * Checks the app runs on an offer before it lists it or lets anyone reserve it.
 *
 * The escrow contract accepts any token and any pairing of confirmations and payment window, so an
 * offer created outside the app can be unsafe for a buyer even though the contract accepts it:
 * - `token`: the offer does not sell Circle testnet USDC. The app labels every amount as USDC, so a
 *   buyer could pay BTC for a token that is worth nothing.
 * - `window`: the window to pay is too short for the confirmations the offer requires. The payment
 *   cannot be proven before the deadline, the reservation expires, and the buyer loses the sats and
 *   the bond to the maker.
 */
export type OfferRisk = "token" | "window";

/** Time allowed per required confirmation. Signet targets 10 minutes; this leaves room for slow blocks. */
export const SECS_PER_CONFIRMATION = 20 * 60;
/** Extra time for the buyer to send the payment and for the proof to be submitted. */
export const PAYMENT_MARGIN_SECS = 30 * 60;

/** Shortest payment window that leaves a buyer enough time for `confirmations`. */
export function minWindowFor(confirmations: number): number {
  return confirmations * SECS_PER_CONFIRMATION + PAYMENT_MARGIN_SECS;
}

export function offerRisk(offer: { token: string; minConfirmations: number; windowSecs: number }): OfferRisk | null {
  if (offer.token !== CONFIG.usdcId) return "token";
  if (offer.windowSecs < minWindowFor(offer.minConfirmations)) return "window";
  return null;
}
