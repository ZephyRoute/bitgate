/**
 * Blocks the light client may trail the signet tip before new reservations are refused.
 * A payment the light client cannot see yet cannot be proven, so the trade would expire and the
 * buyer would lose both the BTC and the bond.
 */
export const MAX_LIGHT_CLIENT_LAG = 3;

/** Blocks the light client trails the signet tip, or null while either tip is unknown. */
export function lightClientLag(lightClientTip: number | null, signetTip: number | null): number | null {
  if (lightClientTip == null || signetTip == null) return null;
  return Math.max(0, signetTip - lightClientTip);
}

/** True when the lag is known and too large to reserve safely. */
export function isLightClientStale(lag: number | null): boolean {
  return lag != null && lag > MAX_LIGHT_CLIENT_LAG;
}

/**
 * True only when the lag is known and small enough to reserve safely. An unknown lag (a tip that
 * did not load) blocks the reservation: the check fails closed instead of letting a buyer reserve
 * blind.
 */
export function lagAllowsReservation(lag: number | null): boolean {
  return lag != null && Number.isFinite(lag) && lag <= MAX_LIGHT_CLIENT_LAG;
}
