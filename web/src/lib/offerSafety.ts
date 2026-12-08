import { CONFIG } from "../config";
import { scriptToAddress } from "./bitcoin";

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
 * - `script`: the seller's Bitcoin script is not a segwit address the app can show, pay or watch. The
 *   contract only checks its length, so a buyer could reserve and then have no way to pay or prove.
 * - `shared`: another live offer receives at the same script. The contract settles a trade with any
 *   payment to the script, so one buyer's payment could settle the other offer's trade (threat A1).
 * - `maker`: the seller has traded another token on the escrow. The contract adds the amounts of every
 *   token into one volume per account, and `claim` fails if that sum overflows. A seller could reach
 *   the limit with a token of their own, and then no buyer of their USDC offers could claim.
 */
export type OfferRisk = "token" | "window" | "script" | "shared" | "maker";

/** The offer fields the checks read. */
export interface RiskInput {
  id?: bigint;
  maker?: string;
  token: string;
  minConfirmations: number;
  windowSecs: number;
  btcScript?: string;
  remaining?: bigint;
  activeTrade?: bigint | null;
  cancelled?: boolean;
}

/** Time allowed per required confirmation. Signet targets 10 minutes; this leaves room for slow blocks. */
export const SECS_PER_CONFIRMATION = 20 * 60;
/** Extra time for the buyer to send the payment and for the proof to be submitted. */
export const PAYMENT_MARGIN_SECS = 30 * 60;

/** Shortest payment window that leaves a buyer enough time for `confirmations`. */
export function minWindowFor(confirmations: number): number {
  return confirmations * SECS_PER_CONFIRMATION + PAYMENT_MARGIN_SECS;
}

/**
 * An offer that can still take a reservation or has one in progress. A cancelled offer keeps its
 * reservation: `cancel_offer` leaves `active_trade` in place and `claim` does not look at
 * `cancelled`, so that trade can still be settled by a payment to the script.
 */
function isLive(o: RiskInput): boolean {
  return (!o.cancelled && (o.remaining ?? 0n) > 0n) || o.activeTrade != null;
}

/**
 * The first risk found, or null when the offer is safe to list and reserve. `all` is every offer
 * on the escrow, for the shared-script check; leave it out where only one offer is known. `trades`
 * holds at least every trade on offers of other tokens, for the seller check.
 */
export function offerRisk(offer: RiskInput, all: readonly RiskInput[] = [], trades: readonly TradeParty[] = []): OfferRisk | null {
  if (offer.token !== CONFIG.usdcId) return "token";
  if (offer.windowSecs < minWindowFor(offer.minConfirmations)) return "window";
  if (offer.btcScript != null && scriptToAddress(offer.btcScript) == null) return "script";
  if (sharesScript(offer, all)) return "shared";
  if (makerTradedOtherTokens(offer, all, trades)) return "maker";
  return null;
}

/** The trade fields the seller check reads. */
export interface TradeParty {
  offerId: bigint;
  taker: string;
}

/**
 * True when the seller of `offer` has made an offer of another token or reserved one, whatever its
 * state. Both need the seller's signature, so nobody else can put them in this position.
 */
export function makerTradedOtherTokens(offer: RiskInput, all: readonly RiskInput[], trades: readonly TradeParty[]): boolean {
  if (offer.maker == null) return false;
  const others = all.filter((o) => o.token !== CONFIG.usdcId);
  if (others.some((o) => o.maker === offer.maker)) return true;
  const ids = new Set(others.map((o) => o.id));
  return trades.some((t) => t.taker === offer.maker && ids.has(t.offerId));
}

/** True when another live offer in `all` receives at the same script as `offer`. */
export function sharesScript(offer: RiskInput, all: readonly RiskInput[]): boolean {
  if (offer.btcScript == null) return false;
  const script = offer.btcScript.toLowerCase();
  return all.some((o) => o.id !== offer.id && o.btcScript?.toLowerCase() === script && isLive(o));
}
