import { Account, Asset, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { assertSameTransaction } from "./wallets";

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
