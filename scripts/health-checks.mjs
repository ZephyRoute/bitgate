// The rules behind health.mjs, with no network access, so they can be tested.
// Each one returns a list of problems; an empty list means healthy.

const LEDGERS_PER_DAY = 17_280; // one ledger every 5 seconds

/** Token base units the escrow owes, per token: unsold offers, open reservations with their bonds, and fees. */
export function owedByToken(offers, trades, fees = new Map()) {
  const owed = new Map(fees);
  const add = (token, amount) => owed.set(token, (owed.get(token) ?? 0n) + amount);
  const tokenOf = new Map(offers.map((o) => [o.id, o.token]));
  for (const o of offers) add(o.token, o.remaining);
  for (const t of trades) {
    if (t.status[0] === "Pending") add(tokenOf.get(t.offer_id), t.amount + t.bond);
  }
  return owed;
}

/** The escrow must hold at least what it owes in every token. */
export function solvencyProblems(owed, balances) {
  return [...owed]
    .filter(([token, amount]) => (balances.get(token) ?? 0n) < amount)
    .map(([token, amount]) => `escrow holds ${balances.get(token) ?? 0n} of ${token} but owes ${amount}`);
}

/** Admin calls publish no events in v2, so a change only shows by comparing the config. */
export function configProblems(config, expected) {
  return Object.entries(expected)
    .filter(([key, value]) => String(config[key]) !== String(value))
    .map(([key, value]) => `${key} is ${config[key]}, expected ${value}`);
}

/** Entries that are archived (no `liveUntil`) or will be within `minDays`. */
export function ttlProblems(entries, ledger, minDays) {
  return entries.flatMap(({ name, liveUntil }) => {
    if (liveUntil == null) return [`${name} is missing or archived`];
    const days = (liveUntil - ledger) / LEDGERS_PER_DAY;
    return days < minDays ? [`${name} is archived in ${days.toFixed(1)} days`] : [];
  });
}

/** The treasury needs XLM for its reserve and a trustline to receive fees. `account` is a Horizon account. */
export function treasuryProblems(account, asset, minXlm) {
  const problems = [];
  const xlm = Number(account.balances.find((b) => b.asset_type === "native")?.balance ?? 0);
  if (xlm < minXlm) problems.push(`treasury holds ${xlm} XLM, below ${minXlm}`);
  const line = account.balances.find((b) => b.asset_code === asset.code && b.asset_issuer === asset.issuer);
  if (!line) problems.push(`treasury has no ${asset.code} trustline`);
  return problems;
}

/** Script and stylesheet paths the app's page loads from its own origin. */
export function pageAssets(html) {
  return [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((m) => m[1]);
}
