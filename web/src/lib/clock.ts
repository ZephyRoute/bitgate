/**
 * Unix time as the Stellar ledger sees it. The contract checks deadlines against the ledger
 * timestamp, so a computer clock that runs fast or slow would hide the release button while the
 * contract still accepts it, or offer it after the contract refuses. The app measures the
 * difference once a few minutes and applies it everywhere it compares with a deadline.
 */

let offsetSecs = 0;

/** Seconds since the Unix epoch, corrected to the ledger clock. */
export function chainNow(): number {
  return Math.floor(Date.now() / 1000) + offsetSecs;
}

/** Sets the correction from a ledger close time (Unix seconds) observed now. */
export function setChainTime(ledgerCloseSecs: number, localMs = Date.now()): void {
  if (!Number.isFinite(ledgerCloseSecs) || ledgerCloseSecs <= 0) return;
  // A ledger closes about every 5 seconds, so its close time trails the real time by up to that.
  // Differences that small are noise; only a real clock skew moves the correction.
  const diff = ledgerCloseSecs - Math.floor(localMs / 1000);
  offsetSecs = Math.abs(diff) <= 10 ? 0 : diff;
}

/** The current correction in seconds, for display and tests. */
export function chainOffset(): number {
  return offsetSecs;
}
