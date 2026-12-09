// Checks that the published app and the testnet escrow are healthy. Read only: no keys, no transactions.
//
//   node health.mjs [--simulate-failure]
//
// Prints one line per check and exits with 1 if any fails. The "Health" workflow runs it every hour.
// Set BITGATE_APP_URL or BITGATE_ESCROW to check another deployment.

import { Account, Address, Contract, Keypair, Networks, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { configProblems, owedByToken, pageAssets, solvencyProblems, treasuryProblems, ttlProblems } from "./health-checks.mjs";

const APP = process.env.BITGATE_APP_URL ?? "https://zephyroute.github.io/bitgate/";
const ESCROW = process.env.BITGATE_ESCROW ?? "CDKVJOISYM4BWV2UQKNPBZJBPK7DX3GMK2RPZNYW2LUG7GMPNEH42TVT";
const HORIZON = "https://horizon-testnet.stellar.org";
const USDC = { code: "USDC", issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" };
// Update this together with any admin call (set_admin, set_spv, set_fee).
const EXPECTED_CONFIG = {
  admin: "GCSZYPSRAIWI4ND5RC3PEGJM57Y2RNYCYD6VNLLT7W6A5MKKQP6N5YU6",
  treasury: "GBREEJVO4EY2STI6L3YLM755WMOPDBBE3O5APKNENZJ5S4V3UXSFCVCP",
  spv: "CCCQXNWQGLAAVGOB7YCZNWNHIC456LZXML55Z65OOXRTAZ5BIPNIZ3HB",
  fee_bps: 30,
};
const MIN_TTL_DAYS = 14;
const MIN_TREASURY_XLM = 10;
const ATTEMPTS = 3;
const RETRY_MS = 15_000;

const server = new rpc.Server("https://soroban-testnet.stellar.org");
const reader = new Account(Keypair.random().publicKey(), "0");
const u64 = (v) => nativeToScVal(BigInt(v), { type: "u64" });
const address = (a) => new Address(a).toScVal();

async function read(contract, fn, ...args) {
  const tx = new TransactionBuilder(reader, { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(contract).call(fn, ...args)).setTimeout(30).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${fn}: ${sim.error.split("\n")[0]}`);
  return scValToNative(sim.result.retval);
}

async function readAll(countFn, getFn) {
  const n = Number(await read(ESCROW, countFn));
  const out = [];
  for (let id = 1; id <= n; id++) out.push(await read(ESCROW, getFn, u64(id)));
  return out;
}

async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res;
}

async function app() {
  const html = await (await get(APP)).text();
  const assets = pageAssets(html);
  if (!html.includes('id="root"') || !assets.some((a) => a.endsWith(".js"))) return ["the page is not the BitGate app"];
  for (const a of assets) await (await get(new URL(a, APP))).arrayBuffer();
  return [];
}

async function solvency() {
  const offers = await readAll("offer_count", "get_offer");
  const trades = await readAll("trade_count", "get_trade");
  const tokens = [...new Set(offers.map((o) => o.token))];
  const fees = new Map();
  const balances = new Map();
  for (const token of tokens) {
    fees.set(token, await read(ESCROW, "accrued_fees", address(token)));
    balances.set(token, await read(token, "balance", address(ESCROW)));
  }
  return solvencyProblems(owedByToken(offers, trades, fees), balances);
}

async function config() {
  return configProblems(await read(ESCROW, "get_config"), EXPECTED_CONFIG);
}

async function treasury() {
  const { treasury: id } = await read(ESCROW, "get_config");
  return treasuryProblems(await (await get(`${HORIZON}/accounts/${id}`)).json(), USDC, MIN_TREASURY_XLM);
}

async function ttl() {
  const instance = new Contract(ESCROW).getFootprint();
  const found = (await server.getLedgerEntries(instance)).entries[0];
  if (!found) return ["contract instance is missing or archived"];
  const hash = found.val.contractData().val().instance().executable().wasmHash();
  const data = (kind, id) =>
    xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(ESCROW).toScAddress(),
        key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(kind), u64(id)]),
        durability: xdr.ContractDataDurability.persistent(),
      }),
    );
  const keys = [
    ["contract instance", instance],
    ["contract code", xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash }))],
  ];
  for (const [kind, countFn] of [["Offer", "offer_count"], ["Trade", "trade_count"]]) {
    const n = Number(await read(ESCROW, countFn));
    for (let id = 1; id <= n; id++) keys.push([`${kind} #${id}`, data(kind, id)]);
  }
  const liveUntil = new Map();
  let ledger = 0;
  for (let i = 0; i < keys.length; i += 100) {
    const res = await server.getLedgerEntries(...keys.slice(i, i + 100).map(([, k]) => k));
    ledger = res.latestLedger;
    for (const e of res.entries) liveUntil.set(e.key.toXDR("base64"), e.liveUntilLedgerSeq);
  }
  return ttlProblems(keys.map(([name, k]) => ({ name, liveUntil: liveUntil.get(k.toXDR("base64")) })), ledger, MIN_TTL_DAYS);
}

const checks = { app, solvency, config, treasury, ttl };
if (process.argv.includes("--simulate-failure")) checks.simulated = async () => ["simulated failure to test the alert"];

let failed = false;
for (const [name, check] of Object.entries(checks)) {
  let problems = [];
  // Retried before failing: public endpoints drop requests, and a trade can land between two reads.
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      problems = await check();
    } catch (e) {
      problems = [e.message];
    }
    if (problems.length === 0 || name === "simulated") break;
    if (attempt < ATTEMPTS) await new Promise((r) => setTimeout(r, RETRY_MS));
  }
  console.log(`${problems.length ? "FAIL" : "ok  "} ${name}`);
  for (const p of problems) console.log(process.env.GITHUB_ACTIONS ? `::error title=${name}::${p}` : `     ${p}`);
  failed ||= problems.length > 0;
}
process.exitCode = failed ? 1 : 0;
