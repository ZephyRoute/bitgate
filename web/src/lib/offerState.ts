import type { Offer, Trade } from "./stellar";

/** True when the offer's reservation is `active` and its window has ended. */
export function hasLapsedReservation(o: Offer, active: Trade | null | undefined, now = Math.floor(Date.now() / 1000)): boolean {
  return (
    o.activeTrade != null &&
    active != null &&
    active.id === o.activeTrade &&
    active.status === "Pending" &&
    now > active.deadline
  );
}

/**
 * A lapsed reservation does not block an offer: the next `take` expires it
 * first and its USDC goes back to the offer. Pass the reservation's trade when
 * it is known so the offer shows as open again.
 */
export function offerState(o: Offer, active?: Trade | null, now = Math.floor(Date.now() / 1000)): "open" | "busy" | "closed" {
  const lapsed = hasLapsedReservation(o, active, now);
  if (o.activeTrade != null && !lapsed) return "busy";
  if (o.cancelled) return "closed";
  if (o.remaining === 0n && !lapsed) return "closed";
  return "open";
}

/** USDC a buyer can take now, counting what a lapsed reservation gives back. */
export function takeableAmount(o: Offer, active?: Trade | null, now = Math.floor(Date.now() / 1000)): bigint {
  return !o.cancelled && hasLapsedReservation(o, active, now) ? o.remaining + active!.amount : o.remaining;
}
