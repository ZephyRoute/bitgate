import { Account, Asset, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertSameTransaction, assertSignedForOurNetwork, lobstrOnMainnet, watchWalletWindow } from "./wallets";

const key = Keypair.random();
const payment = (amount: string) =>
  new TransactionBuilder(new Account(key.publicKey(), "1"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: key.publicKey(), asset: Asset.native(), amount }))
    .setTimebounds(0, 2_000_000_000)
    .build();
const parse = (xdr: string) => TransactionBuilder.fromXDR(xdr, Networks.TESTNET);

describe("assertSameTransaction", () => {
  it("accepts the same transaction with a signature added", () => {
    const signed = payment("1");
    signed.sign(key);
    expect(() => assertSameTransaction(payment("1"), parse(signed.toXDR()))).not.toThrow();
  });

  it("rejects a signed transaction that does something else", () => {
    const other = payment("2");
    other.sign(key);
    expect(() => assertSameTransaction(payment("1"), parse(other.toXDR()))).toThrow("WalletChangedTransaction");
  });
});

describe("assertSignedForOurNetwork", () => {
  it("accepts a signature made for testnet", () => {
    const tx = payment("1");
    tx.sign(key);
    expect(() => assertSignedForOurNetwork(tx, key.publicKey())).not.toThrow();
  });

  it("rejects a signature made for another network", () => {
    const elsewhere = TransactionBuilder.fromXDR(payment("1").toXDR(), Networks.PUBLIC);
    elsewhere.sign(key);
    expect(() => assertSignedForOurNetwork(parse(elsewhere.toXDR()), key.publicKey())).toThrow("WrongNetwork");
  });

  it("leaves accounts signed by another of their signers to the network", () => {
    const tx = payment("1");
    tx.sign(Keypair.random());
    expect(() => assertSignedForOurNetwork(tx, key.publicKey())).not.toThrow();
  });
});

describe("watchWalletWindow", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const never = () => new Promise<string>(() => {});

  it("fails when the wallet's window is blocked, and restores window.open", async () => {
    const open = () => null;
    const win: Pick<Window, "open"> = { open };
    await expect(watchWalletWindow(win, () => (win.open("https://wallet.example"), never()))).rejects.toThrow("PopupBlocked");
    expect(win.open).toBe(open);
  });

  it("returns the signature when the window opens or none is needed", async () => {
    const win: Pick<Window, "open"> = { open: () => ({}) as Window };
    expect(await watchWalletWindow(win, async () => (win.open("https://wallet.example"), "signed"))).toBe("signed");
    expect(await watchWalletWindow(win, async () => "signed")).toBe("signed");
  });

  it("fails when the window is closed without an answer, but not while it is open", async () => {
    const popup = { closed: false };
    const win: Pick<Window, "open"> = { open: () => popup as Window };
    let error = "";
    const run = watchWalletWindow(win, () => (win.open("https://wallet.example"), never())).catch((e: Error) => (error = e.message));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(error).toBe("");
    popup.closed = true;
    await vi.advanceTimersByTimeAsync(3_000);
    await run;
    expect(error).toBe("WalletWindowClosed");
  });

  it("accepts an answer that arrives just after the window closes", async () => {
    const popup = { closed: true };
    const win: Pick<Window, "open"> = { open: () => popup as Window };
    const run = watchWalletWindow(win, () => {
      win.open("https://wallet.example");
      return new Promise<string>((r) => setTimeout(() => r("signed"), 1_000));
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await run).toBe("signed");
  });
});

describe("lobstrOnMainnet", () => {
  it("is listed as a mainnet wallet and never connects or signs on testnet", async () => {
    const lobstr = lobstrOnMainnet("HOT_WALLET");
    expect(lobstr.productName).toContain("mainnet");
    expect(await lobstr.isAvailable()).toBe(true);
    await expect(lobstr.getAddress()).rejects.toMatchObject({ message: "LobstrOnMainnet" });
    await expect(lobstr.signTransaction()).rejects.toMatchObject({ message: "LobstrOnMainnet" });
  });
});
