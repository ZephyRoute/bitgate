# Security policy

BitGate runs on Stellar testnet and Bitcoin signet only. No contract or key in this repository holds real funds.

## Reporting a vulnerability

Please report security issues privately through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**. Do not open a public issue for a vulnerability.

Include the affected component (escrow contract, web app or scripts), the steps to reproduce, and the impact you expect. You will get a first answer within 72 hours.

## Scope

| Component | Path | Notes |
|---|---|---|
| Escrow contract | `contracts/bitgate-escrow` | Deployed on testnet at `CDKVJOISYM4BWV2UQKNPBZJBPK7DX3GMK2RPZNYW2LUG7GMPNEH42TVT` |
| Web app | `web/` | Published at https://zephyroute.github.io/bitgate/ |
| Scripts | `scripts/` | Testnet tooling |

The Writz `bitcoin-spv` light client is a separate project. Report issues in it to Writz.

## Known limitations

These are documented and scheduled for the v3 contract, so they do not need a report:

- The admin can point the escrow at another light client with a single signature (`set_spv`).
- A payment made on time can still expire if the light client falls behind before the proof is submitted.
- The contract accepts any token and any pairing of confirmations and payment window. The web app only lists offers that sell Circle testnet USDC with a window long enough for their confirmations.
