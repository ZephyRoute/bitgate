/**
 * Stellar wallets through Stellar Wallets Kit (Varial, xBull, Albedo, LOBSTR,
 * Hana and Rabet). The kit is loaded on first use so the guest flow and the
 * read-only pages do not download it.
 *
 * The kit keeps the selected wallet and the connected address in
 * localStorage, so a returning user is restored without opening the wallet.
 */
import { CONFIG } from "../config";

type Kit = typeof import("@creit.tech/stellar-wallets-kit/sdk").StellarWalletsKit;

let ready: Promise<Kit> | null = null;

function kit(): Promise<Kit> {
  ready ??= (async () => {
    const [sdk, types, varial, xbull, albedo, lobstr, hana, rabet] = await Promise.all([
      import("@creit.tech/stellar-wallets-kit/sdk"),
      import("@creit.tech/stellar-wallets-kit/types"),
      import("@creit.tech/stellar-wallets-kit/modules/varial"),
      import("@creit.tech/stellar-wallets-kit/modules/xbull"),
      import("@creit.tech/stellar-wallets-kit/modules/albedo"),
      import("@creit.tech/stellar-wallets-kit/modules/lobstr"),
      import("@creit.tech/stellar-wallets-kit/modules/hana"),
      import("@creit.tech/stellar-wallets-kit/modules/rabet"),
    ]);
    const dark = globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches;
    sdk.StellarWalletsKit.init({
      modules: [
        new varial.VarialModule(),
        new xbull.xBullModule(),
        new albedo.AlbedoModule(),
        new lobstr.LobstrModule(),
        new hana.HanaModule(),
        new rabet.RabetModule(),
      ],
      network: CONFIG.networkPassphrase as (typeof types.Networks)[keyof typeof types.Networks],
      theme: dark ? types.SwkAppDarkTheme : types.SwkAppLightTheme,
    });
    return sdk.StellarWalletsKit;
  })();
  ready.catch(() => (ready = null));
  return ready;
}

/**
 * A wallet only adds a signature, which is not part of the transaction hash. Anything else it changed
 * was never shown to the user by this app, so it is not sent.
 */
export function assertSameTransaction(asked: { hash(): Uint8Array }, signed: { hash(): Uint8Array }): void {
  const [a, b] = [asked.hash(), signed.hash()];
  if (a.length !== b.length || a.some((byte, i) => byte !== b[i])) throw new Error("WalletChangedTransaction");
}

/** The kit rejects with plain `{ code, message }` objects; turn them into errors. */
function asError(e: unknown, fallback: string): Error {
  if (e instanceof Error) return e;
  const message = (e as { message?: unknown } | null)?.message;
  return new Error(typeof message === "string" && message ? message : fallback);
}

/**
 * Opens the wallet picker and returns the chosen address. Throws
 * `WalletCancelled` when the user closes the picker and `WrongNetwork` when
 * the wallet reports a network other than ours; wallets that cannot report it
 * (Albedo) get our network when they sign.
 */
export async function connectStellarWallet(): Promise<string> {
  const k = await kit();
  let address: string;
  try {
    ({ address } = await k.authModal());
  } catch (e) {
    // The kit rejects with code -1 when the user closes the picker.
    if ((e as { code?: unknown } | null)?.code === -1) throw new Error("WalletCancelled");
    throw asError(e, "Wallet connection failed");
  }
  let passphrase: string | null = null;
  try {
    passphrase = (await k.getNetwork()).networkPassphrase;
  } catch {
    passphrase = null;
  }
  if (passphrase && passphrase !== CONFIG.networkPassphrase) {
    await k.disconnect().catch(() => undefined);
    throw new Error("WrongNetwork");
  }
  return address;
}

/** The address of a wallet connected in an earlier visit, without prompting. */
export async function restoreStellarWallet(): Promise<string | null> {
  try {
    const { address } = await (await kit()).getAddress();
    return address || null;
  } catch {
    return null;
  }
}

export async function signWithStellarWallet(xdr: string, address: string): Promise<string> {
  const k = await kit();
  try {
    const { signedTxXdr } = await k.signTransaction(xdr, {
      networkPassphrase: CONFIG.networkPassphrase,
      address,
    });
    return signedTxXdr;
  } catch (e) {
    throw asError(e, "The wallet refused to sign");
  }
}

export async function disconnectStellarWallet(): Promise<void> {
  if (!ready) return;
  await (await kit()).disconnect().catch(() => undefined);
}
