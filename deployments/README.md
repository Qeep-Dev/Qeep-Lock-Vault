# Deployment records

`contracts/script/Deploy.s.sol` writes one file per chain: `deployments/<chainId>.json` (factory, implementation, factory owner, default assets, `indexerStartBlock`, commit).

| Chain | File | Status |
| --- | --- | --- |
| 31337 (local anvil) | `31337.json` | Local only, ignored by Git |
| 46630 (Robinhood Chain testnet) | `46630.json` | Not deployed. Step 3.5 waits for DR-40, DR-42, DR-51, Head Dev approval, and the user's explicit authorization to broadcast |
| 4663 (mainnet) | — | Deferred (step 3.6). The deploy script refuses this chain |

No private keys, keystore files, or RPC keys belong in this directory.
