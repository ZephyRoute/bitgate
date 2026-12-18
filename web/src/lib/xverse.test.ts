import { afterEach, describe, expect, it, vi } from "vitest";
import { hasXverse, payFromXverse, xverseAddress } from "./xverse";

const ADDRESS = "tb1qzppeq3qql4ezxrq42l04wdf9ykmuyh67urle02";
const TXID = "95597ae97888266a350eaad3708c472e1b9ffdb4da350ce7a85aabfc09107389";

/** A wallet that answers like Xverse and records what it was asked. */
function wallet({ network = "Signet", switches = true, address = ADDRESS, replies = {} as Record<string, unknown> } = {}) {
  const calls: { method: string; params: unknown }[] = [];
  let current = network;
  const request = vi.fn(async (method: string, params: unknown) => {
    calls.push({ method, params });
    if (method in replies) return replies[method];
    const ok = (result: unknown) => ({ jsonrpc: "2.0", id: "1", result });
    if (method === "wallet_connect") return ok({ addresses: [], network: { bitcoin: { name: current } } });
    if (method === "wallet_getNetwork") return ok({ bitcoin: { name: current } });
    if (method === "wallet_changeNetwork") {
      if (switches) current = (params as { name: string }).name;
      return ok(null);
    }
    if (method === "getAddresses") return ok({ addresses: [{ purpose: "payment", address }] });
    if (method === "sendTransfer") return ok({ txid: TXID });
    throw new Error(`unexpected ${method}`);
  });
  vi.stubGlobal("XverseProviders", { BitcoinProvider: { request } });
  return { calls, methods: () => calls.map((c) => c.method) };
}
const error = (code: number, message = "x") => ({ jsonrpc: "2.0", id: "1", error: { code, message } });

afterEach(() => vi.unstubAllGlobals());

describe("without Xverse", () => {
  it("is not offered and fails by name", async () => {
    expect(hasXverse()).toBe(false);
    await expect(payFromXverse(ADDRESS, 1000)).rejects.toThrow("XverseMissing");
  });
});

describe("payFromXverse", () => {
  it("pays the exact amount to the exact address on signet", async () => {
    const w = wallet();
    expect(await payFromXverse(ADDRESS, 13_240)).toBe(TXID);
    expect(w.calls.at(-1)).toEqual({
      method: "sendTransfer",
      params: { recipients: [{ address: ADDRESS, amount: 13_240 }] },
    });
    expect(w.methods()).not.toContain("wallet_changeNetwork");
  });

  it.each(["Mainnet", "Testnet", "Testnet4"])("asks to switch from %s before paying", async (network) => {
    const w = wallet({ network });
    await payFromXverse(ADDRESS, 1000);
    expect(w.methods().indexOf("wallet_changeNetwork")).toBeLessThan(w.methods().indexOf("sendTransfer"));
    expect(w.methods()).toContain("wallet_changeNetwork");
  });

  it("never pays if the wallet stays on another network", async () => {
    const w = wallet({ network: "Mainnet", switches: false });
    await expect(payFromXverse(ADDRESS, 1000)).rejects.toThrow("XverseNotSignet");
    expect(w.methods()).not.toContain("sendTransfer");
  });

  it("does not open the wallet for a bad address or amount", async () => {
    const w = wallet();
    await expect(payFromXverse("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4", 1000)).rejects.toThrow();
    await expect(payFromXverse(ADDRESS, 0)).rejects.toThrow("InvalidAmount");
    await expect(payFromXverse(ADDRESS, 10.5)).rejects.toThrow("InvalidAmount");
    expect(w.calls).toEqual([]);
  });

  it("reports a rejection, whether the wallet answers or throws it", async () => {
    wallet({ replies: { sendTransfer: error(-32000) } });
    await expect(payFromXverse(ADDRESS, 1000)).rejects.toThrow("XverseRejected");
    vi.stubGlobal("XverseProviders", { BitcoinProvider: { request: () => Promise.reject(error(-32000)) } });
    await expect(payFromXverse(ADDRESS, 1000)).rejects.toThrow("XverseRejected");
  });

  it("passes other wallet errors through", async () => {
    wallet({ replies: { sendTransfer: error(-32603, "Insufficient funds") } });
    await expect(payFromXverse(ADDRESS, 1000)).rejects.toThrow("Insufficient funds");
  });

  it("does not accept a reply without a valid txid", async () => {
    wallet({ replies: { sendTransfer: { jsonrpc: "2.0", id: "1", result: { txid: "nope" } } } });
    await expect(payFromXverse(ADDRESS, 1000)).rejects.toThrow("XverseNoTxid");
  });
});

describe("xverseAddress", () => {
  it("returns the signet payment address, read after the switch", async () => {
    const w = wallet({ network: "Mainnet" });
    expect(await xverseAddress()).toBe(ADDRESS);
    expect(w.methods().indexOf("getAddresses")).toBeGreaterThan(w.methods().indexOf("wallet_changeNetwork"));
  });

  it("also reads the bare list its documentation shows", async () => {
    wallet({ replies: { getAddresses: { jsonrpc: "2.0", id: "1", result: [{ purpose: "payment", address: ADDRESS }] } } });
    expect(await xverseAddress()).toBe(ADDRESS);
  });

  it("rejects address types the escrow does not accept", async () => {
    wallet({ address: "2NBfRKCUpafbatj5gV9T82uau3igdSf9BXJ" });
    await expect(xverseAddress()).rejects.toThrow("XverseNotSegwit");
  });
});
