import { Keypair, Networks } from "@stellar/stellar-sdk";
import { TEST_NETWORK, p2wpkh, selectUTXO } from "@scure/btc-signer";
import { pubECDSA, randomPrivateKeyBytes } from "@scure/btc-signer/utils.js";
import { CONFIG } from "../config";
import { bytesToHex, hexToBytes } from "./bitcoin";
import { addressUtxos, broadcastTx, txStatus } from "./esplora";

/**
 * Guest mode: a Stellar testnet account and a Bitcoin signet wallet that live
 * only in this browser, so anyone can try BitGate from a link without
 * installing Varial or a Bitcoin wallet. Test networks only: the keys sit
 * in localStorage and hold nothing of value.
 */

const STELLAR_KEY = "bitgate.guest.stellar.v1";
const SIGNET_KEY = "bitgate.guest.signet.v1";
const MODE_KEY = "bitgate.wallet.mode";

/** Fee rate for guest payments, in sat/vB. Signet blocks are rarely full. */
const FEE_RATE = 2n;

/**
 * The keys below are kept unencrypted in localStorage, which is only acceptable while they
 * hold test funds. A build pointed at any other network refuses to create or read them.
 */
const onTestnet = () => CONFIG.networkPassphrase === Networks.TESTNET;

function assertTestnet(): void {
  if (!onTestnet()) throw new Error("GuestTestnetOnly");
}

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Private windows can refuse storage; guest mode then lasts one page load.
  }
}

let memoryStellar: string | null = null;
let memorySignet: string | null = null;

// ── Stellar ─────────────────────────────────────────────────────────────────

/** The guest Stellar account, creating it on first use. */
export function ensureGuestStellar(): string {
  assertTestnet();
  let secret = load(STELLAR_KEY) ?? memoryStellar;
  if (!secret) {
    secret = Keypair.random().secret();
    store(STELLAR_KEY, secret);
  }
  memoryStellar = secret;
  return Keypair.fromSecret(secret).publicKey();
}

/** The guest keypair, only if `address` is the guest account. */
export function guestSigner(address: string): Keypair | null {
  if (!onTestnet()) return null;
  const secret = load(STELLAR_KEY) ?? memoryStellar;
  if (!secret) return null;
  const kp = Keypair.fromSecret(secret);
  return kp.publicKey() === address ? kp : null;
}

/** "wallet" is any Stellar wallet connected through Stellar Wallets Kit. */
export type WalletMode = "wallet" | "guest";

export function savedWalletMode(): WalletMode | null {
  const m = load(MODE_KEY);
  // "freighter" and "varial" were saved before the app moved to the kit.
  if (m === "freighter" || m === "varial") return "wallet";
  return m === "guest" || m === "wallet" ? m : null;
}

export function saveWalletMode(mode: WalletMode | null): void {
  store(MODE_KEY, mode);
}

// ── Bitcoin signet ──────────────────────────────────────────────────────────

function signetKey(): Uint8Array {
  assertTestnet();
  let keyHex = load(SIGNET_KEY) ?? memorySignet;
  if (!keyHex) {
    keyHex = bytesToHex(randomPrivateKeyBytes());
    store(SIGNET_KEY, keyHex);
  }
  memorySignet = keyHex;
  return hexToBytes(keyHex);
}

function signetPayment() {
  const key = signetKey();
  const pay = p2wpkh(pubECDSA(key, true), TEST_NETWORK);
  return { key, address: pay.address!, script: pay.script };
}

/** The guest signet address (tb1q…), creating the key on first use. */
export function guestBtcAddress(): string {
  return signetPayment().address;
}

// Sellers get their own receive address per offer, kept apart from the spending
// key so change from a guest's own payments can never land on an offer address.
// `pending` is offered by the sell form until an offer is published with it.
const RECEIVE_KEY = "bitgate.guest.receive.v1";
interface ReceiveKeys {
  pending: string | null;
  used: string[];
}
let memoryReceive: ReceiveKeys = { pending: null, used: [] };

function receiveKeys(): ReceiveKeys {
  assertTestnet();
  try {
    const raw = load(RECEIVE_KEY);
    if (raw) memoryReceive = JSON.parse(raw) as ReceiveKeys;
  } catch {
    // corrupt entry: keep what memory has
  }
  return memoryReceive;
}

function saveReceiveKeys(keys: ReceiveKeys): void {
  memoryReceive = keys;
  store(RECEIVE_KEY, JSON.stringify(keys));
}

const addressOf = (keyHex: string) => p2wpkh(pubECDSA(hexToBytes(keyHex), true), TEST_NETWORK).address!;

/** A fresh signet address held in this browser, for the seller to receive BTC at. */
export function guestReceiveAddress(): string {
  const keys = receiveKeys();
  if (!keys.pending) saveReceiveKeys({ ...keys, pending: bytesToHex(randomPrivateKeyBytes()) });
  return addressOf(memoryReceive.pending!);
}

/** Marks the pending receive address as taken by a published offer. */
export function commitGuestReceive(address: string): void {
  const keys = receiveKeys();
  if (keys.pending && addressOf(keys.pending) === address) {
    saveReceiveKeys({ pending: null, used: [...keys.used, keys.pending] });
  }
}

/** Every signet key this browser holds: the spending key first, then receive keys. */
function allSignetKeys() {
  const keys = receiveKeys();
  const extra = [...keys.used, ...(keys.pending ? [keys.pending] : [])].map((hex) => {
    const key = hexToBytes(hex);
    const pay = p2wpkh(pubECDSA(key, true), TEST_NETWORK);
    return { key, address: pay.address!, script: pay.script };
  });
  return [signetPayment(), ...extra];
}

/** Spendable sats across all guest addresses, including unconfirmed ones. */
export async function guestBtcBalance(): Promise<number> {
  const lists = await Promise.all(allSignetKeys().map((k) => addressUtxos(k.address)));
  return lists.flat().reduce((sum, u) => sum + u.value, 0);
}

/** Rough fee for a one-input, two-output P2WPKH payment, for display. */
export const GUEST_FEE_ESTIMATE = 141 * Number(FEE_RATE);

/** A payment this browser sent for a trade: enough to recognise it and to send it again. */
interface SentPayment {
  txid: string;
  to: string;
  sats: number;
  hex: string;
}

// Keyed by escrow and trade: a new escrow starts its trade ids again from 1.
const paidKey = (tradeId: bigint) => `bitgate.guest.paid.${CONFIG.escrowId}.${tradeId}`;
const memoryPaid = new Map<string, SentPayment>();

function sentPayment(tradeId: bigint, to: string, sats: number): SentPayment | null {
  let p: SentPayment | null = memoryPaid.get(paidKey(tradeId)) ?? null;
  if (!p) {
    try {
      p = JSON.parse(load(paidKey(tradeId)) ?? "null") as SentPayment | null;
    } catch {
      p = null;
    }
  }
  // A record for another address or amount is not this trade's payment.
  if (p && p.to === to && p.sats === sats) return p;
  // Records written before they carried the escrow, address and amount hold only a txid. Kept so a
  // buyer who paid before the update is not offered to pay again; there is no hex to resend.
  const legacy = load(`bitgate.guest.paid.${tradeId}`);
  return legacy && /^[0-9a-f]{64}$/.test(legacy) ? { txid: legacy, to, sats, hex: "" } : null;
}

/** The txid this browser already sent from the guest wallet to `to` for this trade, if any. */
export function guestPaymentFor(tradeId: bigint, to: string, sats: number): string | null {
  return sentPayment(tradeId, to, sats)?.txid ?? null;
}

function rememberPayment(tradeId: bigint, p: SentPayment | null): void {
  if (p) memoryPaid.set(paidKey(tradeId), p);
  else memoryPaid.delete(paidKey(tradeId));
  store(paidKey(tradeId), p ? JSON.stringify(p) : null);
}

/** True when an Esplora backend knows the transaction, in the mempool or in a block. */
async function txKnown(txid: string): Promise<boolean> {
  try {
    await txStatus(txid);
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks a payment this browser remembers for the trade against the network. Returns its txid when
 * the network has it, after sending the same signed transaction again if the network lost it (the
 * tab closed mid-broadcast, or the mempool dropped it): the same payment, so it can never pay twice.
 * Returns null, and forgets the record, when it cannot be sent any more (its coins were spent
 * elsewhere), so the buyer can pay again. Returns undefined when nothing is remembered.
 */
export async function resumeGuestPayment(to: string, sats: number, tradeId: bigint): Promise<string | null | undefined> {
  const prior = sentPayment(tradeId, to, sats);
  if (!prior) return undefined;
  if (await txKnown(prior.txid)) return prior.txid;
  if (prior.hex) {
    try {
      await broadcastTx(prior.hex);
      return prior.txid;
    } catch {
      if (await txKnown(prior.txid)) return prior.txid;
    }
  } else {
    // A legacy record without the transaction: keep it, and keep the buyer from paying twice.
    return prior.txid;
  }
  rememberPayment(tradeId, null);
  return null;
}

/**
 * Pays `sats` to `to` from the guest wallet for `tradeId` and returns the txid. Pays at most once per
 * trade: the txid is computed and remembered before the broadcast, so a slow or failed reply, a
 * second click or a page reload returns the same payment instead of sending another one.
 */
export async function payFromGuest(to: string, sats: number, tradeId: bigint): Promise<string> {
  const resumed = await resumeGuestPayment(to, sats, tradeId);
  if (resumed) return resumed;
  const wallets = allSignetKeys();
  const address = wallets[0].address;
  const lists = await Promise.all(wallets.map((w) => addressUtxos(w.address)));
  const inputs = lists.flatMap((utxos, i) =>
    utxos.map((u) => ({
      txid: u.txid,
      index: u.vout,
      witnessUtxo: { script: wallets[i].script, amount: BigInt(u.value) },
    })),
  );
  const selected = selectUTXO(inputs, [{ address: to, amount: BigInt(sats) }], "default", {
    changeAddress: address,
    feePerByte: FEE_RATE,
    bip69: true,
    createTx: true,
    network: TEST_NETWORK,
  });
  if (!selected || !selected.tx) throw new Error("InsufficientSignet");
  for (const w of wallets) {
    try {
      selected.tx.sign(w.key);
    } catch {
      // this key owns none of the selected inputs
    }
  }
  selected.tx.finalize();
  const txid = selected.tx.id;
  rememberPayment(tradeId, { txid, to, sats, hex: selected.tx.hex });
  try {
    await broadcastTx(selected.tx.hex);
  } catch (e) {
    // The broadcast can reach the network even when the reply fails or times out, and a second
    // backend then answers "already known". Only a transaction nobody has seen is forgotten.
    if (await txKnown(txid)) return txid;
    rememberPayment(tradeId, null);
    throw e;
  }
  return txid;
}
