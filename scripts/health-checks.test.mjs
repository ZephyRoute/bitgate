import assert from "node:assert/strict";
import { test } from "node:test";
import { configProblems, owedByToken, pageAssets, solvencyProblems, treasuryProblems, ttlProblems } from "./health-checks.mjs";

const offer = (id, remaining, token = "USDC") => ({ id, remaining, token });
const trade = (offer_id, status, amount, bond) => ({ offer_id, status: [status], amount, bond });

test("the escrow owes unsold offers, open reservations with bonds, and fees", () => {
  const offers = [offer(1n, 100n), offer(2n, 0n), offer(3n, 7n, "OTHER")];
  const trades = [trade(2n, "Pending", 50n, 1n), trade(1n, "Settled", 30n, 1n), trade(1n, "Expired", 20n, 1n)];
  const owed = owedByToken(offers, trades, new Map([["USDC", 3n]]));
  assert.deepEqual([...owed], [["USDC", 154n], ["OTHER", 7n]]);
});

test("solvency fails one unit short, and accepts an exact or larger balance", () => {
  const owed = new Map([["USDC", 154n]]);
  assert.equal(solvencyProblems(owed, new Map([["USDC", 153n]])).length, 1);
  assert.equal(solvencyProblems(owed, new Map()).length, 1);
  assert.deepEqual(solvencyProblems(owed, new Map([["USDC", 154n]])), []);
  assert.deepEqual(solvencyProblems(owed, new Map([["USDC", 999n]])), []);
});

test("config reports each changed field", () => {
  const expected = { admin: "GA", fee_bps: 30 };
  assert.deepEqual(configProblems({ admin: "GA", fee_bps: 30 }, expected), []);
  assert.deepEqual(configProblems({ admin: "GB", fee_bps: 100 }, expected), ["admin is GB, expected GA", "fee_bps is 100, expected 30"]);
});

test("ttl reports archived entries and those close to it", () => {
  const entries = [{ name: "a", liveUntil: 17_280 * 14 }, { name: "b", liveUntil: 17_280 * 13 }, { name: "c" }];
  assert.deepEqual(ttlProblems(entries, 0, 14), ["b is archived in 13.0 days", "c is missing or archived"]);
});

test("treasury needs XLM and the right USDC trustline", () => {
  const usdc = { code: "USDC", issuer: "GI" };
  const native = (balance) => ({ asset_type: "native", balance });
  assert.deepEqual(treasuryProblems({ balances: [native("50"), { asset_code: "USDC", asset_issuer: "GI", balance: "0" }] }, usdc, 10), []);
  assert.equal(treasuryProblems({ balances: [native("5"), { asset_code: "USDC", asset_issuer: "FAKE", balance: "9" }] }, usdc, 10).length, 2);
});

test("page assets are the app's own scripts and styles", () => {
  const html = '<link href="https://fonts.example/x.css"><script src="./assets/index-a.js"></script><link href="./assets/index-b.css">';
  assert.deepEqual(pageAssets(html), ["./assets/index-a.js", "./assets/index-b.css"]);
});
