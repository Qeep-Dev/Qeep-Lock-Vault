# Deployment records

`contracts/script/Deploy.s.sol` writes one file per chain: `deployments/<chainId>.json` (factory, implementation, factory owner, default assets, beta gate, ETH cap, cap expiry, `indexerStartBlock`, commit; the 46630 record predates the gate and cap fields). `*.dry-run.json` and `*.fork.json` are simulations and local forks, ignored by Git.

| Chain | File | Status |
| --- | --- | --- |
| 31337 (local anvil) | `31337.json` | Local only, ignored by Git |
| 46630 (Robinhood Chain testnet) | `46630.json` | Deployed December 17, 2026 (user-authorized broadcast) from commit `58cfb66`: factory `0xfd7B69058A67ccAB5F7da3c507E4cdeC21d6165E`, implementation `0xaA744b45a202C18bF500f73496dDbe18Ead7A3b1`, transaction `0x5feb3650e075b909ce0d7a0b37da5780c53878ebd6ae89ab03905517cd1ee653` in block 165991668, 4,283,763 gas (0.0000428 ETH). Both contracts verified on https://explorer.testnet.chain.robinhood.com. Forge broadcast log: `contracts/broadcast/Deploy.s.sol/46630/` |
| 4663 (mainnet) | `4663.json` | Deployed December 29, 2026 from commit `ea4327c`: factory `0x601285c2CFd0cc12F64ae0A83B0C3225b65c5856`, implementation `0x7ac4CE627A113ea542f2B847378D29adF3C61bcd`, transaction `0x4e20bbb17a9b304be1a99c54213605d97438145888bf5e02c23c28bdeddff811` in block 148914739, 4,398,557 gas (0.0000884 ETH). Owner: Safe v1.4.1 `0x1341BDE76d0C0A03Fb66619e2b2f68Db4d87da4a` (2-of-3), transaction `0xa77551b233ba77df67c2f202a760faba4c7c98bbb605ff46e0a56e889dafd0c0` in block 148913339. Deployed with the gate on; the gate is off since December 29, 2026 (`contracts/README.md`, "Mainnet go-live"). Forge broadcast logs: `contracts/broadcast/CreateSafe.s.sol/4663/` and `contracts/broadcast/Deploy.s.sol/4663/` |

No private keys, keystore files, or RPC keys belong in this directory.
