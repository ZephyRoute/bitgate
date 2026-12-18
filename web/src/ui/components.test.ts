import { describe, expect, it } from "vitest";
import { safeHref } from "./components";

describe("safeHref", () => {
  it("keeps https links", () => {
    expect(safeHref("https://mempool.space/signet/tx/abc")).toBe("https://mempool.space/signet/tx/abc");
  });

  it("drops links that could run code or leave https", () => {
    expect(safeHref("javascript:alert(1)")).toBeUndefined();
    expect(safeHref("JavaScript:alert(1)")).toBeUndefined();
    expect(safeHref("data:text/html,<script>alert(1)</script>")).toBeUndefined();
    expect(safeHref("http://example.com")).toBeUndefined();
    expect(safeHref("not a url")).toBeUndefined();
  });
});
