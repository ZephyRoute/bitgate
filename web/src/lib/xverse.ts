import { addressToScript, isTxid } from "./bitcoin";

/**
 * Xverse as the Bitcoin wallet: the seller's receive address and the buyer's payment, on signet only.
 *
 * Talks to the provider the extension (and the Xverse mobile browser) injects, with the same
 * JSON-RPC methods Sats Connect uses: https://docs.xverse.app/sats-connect
 */
interface Provider {
  request(method: string, params: unknown): Promise<unknown>;
}

const NETWORK = "Signet";
/** The wallet shows at most 80 characters. */
const MESSAGE = "BitGate uses Bitcoin signet: test coins only.";
const USER_REJECTION = -32000;
const ACCESS_DENIED = -32002;

function provider(): Provider | null {
  const w = globalThis as { XverseProviders?: { BitcoinProvider?: Provider } };
  return w.XverseProviders?.BitcoinProvider ?? null;
}

export const hasXverse = (): boolean => provider() !== null;

/** One wallet call. Failures become names the UI can explain. */
async function call(method: string, params: unknown): Promise<any> {
  const p = provider();
  if (!p) throw new Error("XverseMissing");
  let response: any;
  try {
    response = await p.request(method, params);
  } catch (e) {
    response = (e as { error?: unknown })?.error ? e : { error: e };
  }
  if (response?.error) {
    const { code, message } = response.error as { code?: number; message?: string };
    if (code === USER_REJECTION || code === ACCESS_DENIED) throw new Error("XverseRejected");
    throw new Error(message || "XverseFailed");
  }
  if (response?.result === undefined) throw new Error("XverseFailed");
  return response.result;
}

const onSignet = async (): Promise<boolean> =>
  (await call("wallet_getNetwork", null))?.bitcoin?.name === NETWORK;

/**
 * Connects and leaves the wallet on signet, asking the user to switch if needed. Testnet addresses
 * also start with tb1, so the address alone does not tell the two networks apart.
 */
async function connect(): Promise<void> {
  await call("wallet_connect", { addresses: ["payment"], message: MESSAGE, network: NETWORK });
  if (await onSignet()) return;
  await call("wallet_changeNetwork", { name: NETWORK });
  if (!(await onSignet())) throw new Error("XverseNotSignet");
}

/** The wallet's signet payment address, if it is of a type the escrow accepts. */
export async function xverseAddress(): Promise<string> {
  await connect();
  // Asked after the network is settled: an address read before the switch belongs to the old one.
  const result = await call("getAddresses", { purposes: ["payment"], message: MESSAGE });
  // Sats Connect's types say { addresses }, its documentation shows a bare list.
  const addresses = Array.isArray(result) ? result : result?.addresses;
  const address = addresses?.find?.((a: { purpose?: string }) => a.purpose === "payment")?.address;
  if (typeof address !== "string") throw new Error("XverseFailed");
  try {
    addressToScript(address);
  } catch {
    throw new Error("XverseNotSegwit");
  }
  return address;
}

/** Asks the wallet to pay `sats` to `to` and returns the txid it broadcast. */
export async function payFromXverse(to: string, sats: number): Promise<string> {
  addressToScript(to);
  if (!Number.isSafeInteger(sats) || sats <= 0) throw new Error("InvalidAmount");
  await connect();
  const txid = (await call("sendTransfer", { recipients: [{ address: to, amount: sats }] }))?.txid;
  const id = typeof txid === "string" ? txid.toLowerCase() : "";
  // The payment may have gone out, so the message must not invite a second one.
  if (!isTxid(id)) throw new Error("XverseNoTxid");
  return id;
}
