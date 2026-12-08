import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Content Security Policy for the built app. GitHub Pages cannot send headers, so it goes in a meta
 * tag. Scripts only from this origin; network calls only to the services the app uses (Stellar RPC,
 * Horizon and Friendbot on testnet, the Writz relayer, and the two signet Esplora APIs). Images also
 * from the folder where Stellar Wallets Kit hosts the wallet icons. Added at build time only, because
 * the dev server injects inline scripts.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data: https://stellar.creit.tech/wallet-icons/",
  "connect-src https://soroban-testnet.stellar.org https://horizon-testnet.stellar.org https://friendbot.stellar.org https://api.testnet.writz.xyz https://mempool.space https://blockstream.info",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");

function contentSecurityPolicy(): Plugin {
  return {
    name: "bitgate-csp",
    apply: "build",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" },
    ],
  };
}

/** Packages only the wallet picker uses. They load on "Connect wallet", not with the page. */
const WALLET_PACKAGES =
  /node_modules\/(@creit\.tech|@twind|style-vendorizer|preact|@preact|htm|@albedo-link|@lobstrco|@stellar\/freighter-api|rxjs|tslib|tweetnacl|tweetnacl-util)\//;

// Served from GitHub Pages at /bitgate/.
export default defineConfig({
  base: "./",
  plugins: [react(), contentSecurityPolicy()],
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        // Libraries change far less often than the app, so they get their own
        // chunks and stay cached in the browser across deploys.
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (WALLET_PACKAGES.test(id.replaceAll("\\", "/"))) return "wallets";
          if (id.includes("@stellar")) return "stellar";
          if (id.includes("react")) return "react";
          if (id.includes("@scure") || id.includes("@noble") || id.includes("bech32")) return "bitcoin";
          return "vendor";
        },
      },
    },
  },
});
