/**
 * Stellar wallets through Stellar Wallets Kit. Only wallets tested by hand on
 * testnet can connect: Varial and Albedo. LOBSTR is listed for mainnet. The kit
 * is loaded on first use so the guest flow and the read-only pages do not
 * download it.
 *
 * The kit keeps the selected wallet and the connected address in
 * localStorage, so a returning user is restored without opening the wallet.
 */
import { Keypair, type FeeBumpTransaction, type Transaction } from "@stellar/stellar-sdk";
import { CONFIG } from "../config";

type Kit = typeof import("@creit.tech/stellar-wallets-kit/sdk").StellarWalletsKit;

let ready: Promise<Kit> | null = null;

/**
 * LOBSTR's extension API has no way to ask for testnet, so on testnet the picker lists it, marked as
 * a mainnet wallet, and choosing it explains why. On mainnet, replace this with the kit's `LobstrModule`.
 */
export function lobstrOnMainnet<T>(moduleType: T) {
  const refuse = async (): Promise<never> => {
    throw { code: -3, message: "LobstrOnMainnet" };
  };
  return {
    moduleType,
    productId: "lobstr",
    productName: "LOBSTR (on mainnet)",
    productUrl: "https://lobstr.co",
    productIcon: "https://stellar.creit.tech/wallet-icons/lobstr.png",
    // "Available" only so that the kit calls getAddress instead of inviting the user to install it.
    isAvailable: async () => true,
    getAddress: refuse,
    signTransaction: refuse,
    signAuthEntry: refuse,
    signMessage: refuse,
    getNetwork: refuse,
  };
}

function kit(): Promise<Kit> {
  ready ??= (async () => {
    const [sdk, types, varial, albedo] = await Promise.all([
      import("@creit.tech/stellar-wallets-kit/sdk"),
      import("@creit.tech/stellar-wallets-kit/types"),
      import("@creit.tech/stellar-wallets-kit/modules/varial"),
      import("@creit.tech/stellar-wallets-kit/modules/albedo"),
    ]);
    const dark = globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches;
    sdk.StellarWalletsKit.init({
      modules: [
        new varial.VarialModule(),
        new albedo.AlbedoModule(),
        lobstrOnMainnet(types.ModuleType.HOT_WALLET),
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
  if (!sameBytes(asked.hash(), signed.hash())) throw new Error("WalletChangedTransaction");
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

/**
 * A wallet set to another network signs a different hash. Some wallets cannot be told which network to
 * use, so a signature that names `source` but does not match our transaction is caught here, before
 * the network rejects it without saying why.
 */
export function assertSignedForOurNetwork(signed: Transaction | FeeBumpTransaction, source: string): void {
  const key = Keypair.fromPublicKey(source);
  const hint = key.signatureHint();
  const own = signed.signatures.filter((s) => sameBytes(s.hint.toBytes(), hint));
  if (own.length > 0 && !own.some((s) => key.verify(signed.hash(), s.signature))) throw new Error("WrongNetwork");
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
  // The kit draws the wallets it already knows at once, but only listens for a choice after it has
  // looked for extensions again (up to a second). A choice made before that is lost and the picker
  // hangs, so it starts empty and shows its loading text until it is ready.
  const { allowedWallets } = await import("@creit.tech/stellar-wallets-kit/state");
  allowedWallets.value = [];
  let address: string;
  try {
    ({ address } = await k.authModal());
  } catch (e) {
    // The kit rejects with code -1 when the user closes the picker.
    if ((e as { code?: unknown } | null)?.code === -1) throw new Error("WalletCancelled");
    const error = asError(e, "Wallet connection failed");
    if (error.message === "LobstrOnMainnet") {
      await k.disconnect().catch(() => undefined);
      // The kit lists recently chosen wallets first; this one should not move up.
      localStorage.removeItem("@StellarWalletsKit/usedWalletsIds");
    }
    throw error;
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

/** How long a wallet's answer may still take to arrive after its window closes. */
const CLOSE_GRACE_MS = 2_000;

/**
 * Albedo and xBull sign in a window of their own, and can wait forever when that window is blocked or
 * closed. The browser blocks it when the click that asked for it was too long ago (a slow network).
 * Runs `sign` and throws `PopupBlocked` or `WalletWindowClosed` in those cases.
 */
export async function watchWalletWindow<T>(win: Pick<Window, "open">, sign: () => Promise<T>): Promise<T> {
  const open = win.open;
  let timer: ReturnType<typeof setInterval> | undefined;
  let fail = (_reason: string) => {};
  const failed = new Promise<never>((_, reject) => (fail = (reason) => reject(new Error(reason))));
  win.open = (...args) => {
    const opened = open.apply(win, args);
    if (!opened) {
      fail("PopupBlocked");
      return opened;
    }
    let closedFor = 0;
    clearInterval(timer);
    timer = setInterval(() => {
      closedFor = opened.closed ? closedFor + 500 : 0;
      if (closedFor > CLOSE_GRACE_MS) fail("WalletWindowClosed");
    }, 500);
    return opened;
  };
  try {
    return await Promise.race([sign(), failed]);
  } finally {
    clearInterval(timer);
    win.open = open;
  }
}

export async function signWithStellarWallet(xdr: string, address: string): Promise<string> {
  const k = await kit();
  try {
    const { signedTxXdr } = await watchWalletWindow(window, () =>
      k.signTransaction(xdr, { networkPassphrase: CONFIG.networkPassphrase, address }),
    );
    return signedTxXdr;
  } catch (e) {
    // SEP-43 code for a request the user rejected.
    if ((e as { code?: unknown } | null)?.code === -4) throw new Error("WalletRejected");
    const error = asError(e, "The wallet refused to sign");
    // What xBull's library (RxJS) reports when its window is closed.
    if (error.message === "no elements in sequence") throw new Error("WalletWindowClosed");
    throw error;
  }
}

export async function disconnectStellarWallet(): Promise<void> {
  if (!ready) return;
  await (await kit()).disconnect().catch(() => undefined);
}
