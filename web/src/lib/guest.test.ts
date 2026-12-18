import { Address, OutScript, TEST_NETWORK, Transaction } from "@scure/btc-signer";
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hexToBytes } from "./bitcoin";

const broadcast = vi.fn<(hex: string) => Promise<string>>();
const utxos = vi.fn();
const status = vi.fn<(txid: string) => Promise<unknown>>();
vi.mock("./esplora", () => ({
  addressUtxos: (a: string) => utxos(a),
  broadcastTx: (hex: string) => broadcast(hex),
  txStatus: (txid: string) => status(txid),
}));

const {
  commitGuestReceive,
  ensureGuestStellar,
  guestBtcAddress,
  guestBtcBalance,
  guestPaymentFor,
  guestReceiveAddress,
  resumeGuestPayment,
  guestSigner,
  payFromGuest,
  saveWalletMode,
  savedWalletMode,
} = await import("./guest");

// A signet address that is not the guest's, to pay to.
const MAKER = "tb1qxs8qnv50kswwe76nlmvq4rshpq6uxuyqkh9nqz";
const FUNDING_TXID = "aa".repeat(32);

beforeEach(() => {
  broadcast.mockReset().mockResolvedValue("bb".repeat(32));
  utxos.mockReset();
  status.mockReset().mockRejectedValue(new Error("not found"));
});

describe("guest Stellar account", () => {
  it("is created once and signs only for itself", () => {
    const a = ensureGuestStellar();
    expect(ensureGuestStellar()).toBe(a);
    expect(guestSigner(a)?.publicKey()).toBe(a);
    expect(guestSigner(Keypair.random().publicKey())).toBeNull();
  });
});

describe("guest signet wallet", () => {
  it("derives a stable native segwit signet address", () => {
    const a = guestBtcAddress();
    expect(a).toMatch(/^tb1q[0-9a-z]{38}$/);
    expect(guestBtcAddress()).toBe(a);
  });

  it("pays the exact amount, returns the change and signs", async () => {
    const own = guestBtcAddress();
    utxos.mockResolvedValue([{ txid: FUNDING_TXID, vout: 0, value: 10_000, status: { confirmed: true } }]);

    const txid = await payFromGuest(MAKER, 2_500, 1n);
    const tx = Transaction.fromRaw(hexToBytes(broadcast.mock.calls[0][0]));
    // The txid is the one computed locally from the signed transaction.
    expect(txid).toBe(tx.id);
    const outs = Array.from({ length: tx.outputsLength }, (_, i) => tx.getOutput(i));
    const to = (addr: string) => OutScript.encode(Address(TEST_NETWORK).decode(addr));
    const pay = outs.find((o) => Buffer.from(o.script!).equals(Buffer.from(to(MAKER))));
    const change = outs.find((o) => Buffer.from(o.script!).equals(Buffer.from(to(own))));

    expect(pay?.amount).toBe(2_500n);
    expect(change).toBeDefined();
    const fee = 10_000n - outs.reduce((s, o) => s + o.amount!, 0n);
    expect(fee).toBeGreaterThan(100n);
    expect(fee).toBeLessThan(1_000n);
    expect(tx.getInput(0).finalScriptWitness?.length).toBe(2);
  });

  it("gives sellers a separate receive address and spends what it receives", async () => {
    const recv = guestReceiveAddress();
    expect(recv).toMatch(/^tb1q[0-9a-z]{38}$/);
    expect(recv).not.toBe(guestBtcAddress());
    expect(guestReceiveAddress()).toBe(recv);
    commitGuestReceive(recv);
    expect(guestReceiveAddress()).not.toBe(recv);

    // Only the receive address holds sats: they are counted and spendable.
    utxos.mockImplementation(async (a: string) =>
      a === recv ? [{ txid: FUNDING_TXID, vout: 1, value: 8_000, status: { confirmed: true } }] : [],
    );
    expect(await guestBtcBalance()).toBe(8_000);
    await payFromGuest(MAKER, 3_000, 2n);
    const tx = Transaction.fromRaw(hexToBytes(broadcast.mock.calls[0][0]));
    expect(tx.getInput(0).finalScriptWitness?.length).toBe(2);
  });

  it("refuses to pay more than it holds", async () => {
    const own = guestBtcAddress();
    utxos.mockImplementation(async (a: string) =>
      a === own ? [{ txid: FUNDING_TXID, vout: 0, value: 2_000, status: { confirmed: true } }] : [],
    );
    await expect(payFromGuest(MAKER, 2_500, 3n)).rejects.toThrow("InsufficientSignet");
    expect(broadcast).not.toHaveBeenCalled();
  });
});

describe("guest payments are sent at most once per trade", () => {
  const funded = () =>
    utxos.mockImplementation(async (a: string) =>
      a === guestBtcAddress() ? [{ txid: FUNDING_TXID, vout: 0, value: 10_000, status: { confirmed: true } }] : [],
    );

  it("returns the first payment on a second click instead of paying again", async () => {
    funded();
    const first = await payFromGuest(MAKER, 2_500, 10n);
    status.mockResolvedValue({ confirmed: false }); // the network has it
    const second = await payFromGuest(MAKER, 2_500, 10n);
    expect(second).toBe(first);
    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(guestPaymentFor(10n, MAKER, 2_500)).toBe(first);
    // A record for another address or amount is not this trade's payment.
    expect(guestPaymentFor(10n, MAKER, 2_501)).toBeNull();
  });

  it("keeps a payment the network saw even when the broadcast reply failed", async () => {
    funded();
    broadcast.mockRejectedValue(new Error("timeout"));
    status.mockResolvedValue({ confirmed: false });
    const txid = await payFromGuest(MAKER, 2_500, 11n);
    expect(guestPaymentFor(11n, MAKER, 2_500)).toBe(txid);
    await payFromGuest(MAKER, 2_500, 11n);
    expect(broadcast).toHaveBeenCalledTimes(1);
  });

  it("forgets a payment nobody saw, so the buyer can try again", async () => {
    funded();
    broadcast.mockRejectedValue(new Error("Broadcast rejected"));
    await expect(payFromGuest(MAKER, 2_500, 12n)).rejects.toThrow("Broadcast rejected");
    expect(guestPaymentFor(12n, MAKER, 2_500)).toBeNull();
  });

  it("forgets a lost payment that can no longer be sent, so the buyer can pay again", async () => {
    funded();
    await payFromGuest(MAKER, 2_500, 14n);
    status.mockRejectedValue(new Error("not found"));
    broadcast.mockRejectedValue(new Error("bad-txns-inputs-missingorspent"));
    expect(await resumeGuestPayment(MAKER, 2_500, 14n)).toBeNull();
    expect(guestPaymentFor(14n, MAKER, 2_500)).toBeNull();
  });

  it("sends the same signed transaction again when the network lost it", async () => {
    funded();
    const txid = await payFromGuest(MAKER, 2_500, 13n);
    const firstHex = broadcast.mock.calls[0][0];
    // The payment was remembered but no backend knows it any more.
    status.mockRejectedValue(new Error("not found"));
    expect(await payFromGuest(MAKER, 2_500, 13n)).toBe(txid);
    expect(broadcast).toHaveBeenCalledTimes(2);
    expect(broadcast.mock.calls[1][0]).toBe(firstHex);
  });
});

describe("saved wallet mode", () => {
  afterEach(() => vi.unstubAllGlobals());

  function withStorage(initial: Record<string, string>) {
    const data = new Map(Object.entries(initial));
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    });
    return data;
  }

  it("reads modes saved before the app moved to Stellar Wallets Kit", () => {
    withStorage({ "bitgate.wallet.mode": "freighter" });
    expect(savedWalletMode()).toBe("wallet");
    withStorage({ "bitgate.wallet.mode": "varial" });
    expect(savedWalletMode()).toBe("wallet");
  });

  it("round-trips the current modes and ignores unknown ones", () => {
    const data = withStorage({});
    saveWalletMode("wallet");
    expect(savedWalletMode()).toBe("wallet");
    saveWalletMode("guest");
    expect(savedWalletMode()).toBe("guest");
    saveWalletMode(null);
    expect(savedWalletMode()).toBeNull();
    data.set("bitgate.wallet.mode", "albedo");
    expect(savedWalletMode()).toBeNull();
  });
});

describe("guest keys outside testnet", () => {
  it("refuses to create or read keys when the build points at another network", async () => {
    vi.resetModules();
    const { Networks } = await import("@stellar/stellar-sdk");
    const real = await vi.importActual<typeof import("../config")>("../config");
    vi.doMock("../config", () => ({ CONFIG: { ...real.CONFIG, networkPassphrase: Networks.PUBLIC } }));
    const set = vi.fn();
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: set, removeItem: vi.fn() });
    const guest = await import("./guest");
    expect(() => guest.ensureGuestStellar()).toThrow("GuestTestnetOnly");
    expect(() => guest.guestBtcAddress()).toThrow("GuestTestnetOnly");
    expect(set).not.toHaveBeenCalled();
    // Wallet users on such a build are not affected: no guest signer, no crash reading the mode.
    expect(guest.guestSigner(Keypair.random().publicKey())).toBeNull();
    expect(guest.savedWalletMode()).toBeNull();
    vi.doUnmock("../config");
    vi.unstubAllGlobals();
    vi.resetModules();
  });
});
