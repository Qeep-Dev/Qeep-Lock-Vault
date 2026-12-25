# Deployment records

`contracts/script/Deploy.s.sol` writes one file per chain: `deployments/<chainId>.json` (factory, implementation, factory owner, default assets, beta gate, ETH cap, cap expiry, `indexerStartBlock`, commit; the 46630 record predates the gate and cap fields). `*.dry-run.json` and `*.fork.json` are simulations and local forks, ignored by Git.

| Chain | File | Status |
| --- | --- | --- |
| 31337 (local anvil) | `31337.json` | Local only, ignored by Git |
| 46630 (Robinhood Chain testnet) | `46630.json` | Deployed December 17, 2026 (user-authorized broadcast) from commit `58cfb66`: factory `0xfd7B69058A67ccAB5F7da3c507E4cdeC21d6165E`, implementation `0xaA744b45a202C18bF500f73496dDbe18Ead7A3b1`, transaction `0x5feb3650e075b909ce0d7a0b37da5780c53878ebd6ae89ab03905517cd1ee653` in block 165991668, 4,283,763 gas (0.0000428 ETH). Both contracts verified on https://explorer.testnet.chain.robinhood.com. Forge broadcast log: `contracts/broadcast/Deploy.s.sol/46630/` |
| 4663 (mainnet) | — | Not deployed yet (step 3.6.5) |

No private keys, keystore files, or RPC keys belong in this directory.
