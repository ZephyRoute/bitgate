# Claude Code skills

Stellar development skills used when working on this repository with Claude Code. They come from [stellar-build](https://stellarbuild.acachete.xyz/), a toolkit of Stellar and Soroban skills, at commit `7873d62` (September 4, 2026). They are copied as published, with no local changes.

| Skill | Used for |
|---|---|
| `smart-contracts` | The escrow contract in `contracts/bitgate-escrow`: soroban-sdk patterns, security and tests |
| `dapp` | The web app in `web/`: stellar-sdk, wallet connection and signing |
| `assets` | USDC, trustlines and the Stellar Asset Contract |
| `data` | Stellar RPC and Horizon queries, with Lumenloop's public registries in `data/lumenloop` |
| `standards` | SEPs and CAPs |
| `deploy-stellar-mainnet` | The checklist to run before any mainnet deployment |
| `review-edge-case-hunter` | Listing unhandled branches and boundaries in a diff |
| `scf-round-watcher` | The status of the open Stellar Community Fund round |

The skills are instructions for the agent. Nothing here runs in the app, the contract or CI.
