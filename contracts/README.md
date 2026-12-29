# QEEP contracts

Foundry project for `QVaultFactory`, `QVault` (EIP-1167 clones), and the `WotsVerifier` library. Phase 3. Decision references (`DR-xx`) point to the register in `CLAUDE.md` section 10.

Status: deployed to Robinhood Chain Testnet (46630) on December 17, 2026 and verified on Blockscout; addresses in `deployments/46630.json`. Deployed to Robinhood Chain Mainnet (4663) on December 29, 2026 with vault creation limited to allowlisted wallets; addresses in `deployments/4663.json`. The source below is the mainnet source. The testnet factory differs from it (DR-72, DR-73), while `QVault` is identical.

## Layout

| Path | Contents |
| --- | --- |
| `src/QTypes.sol` | Constants, enums, structs, errors, events (mirrored in `packages/sdk/src/constants.ts` and `packages/abi/src/enums.ts`) |
| `src/WotsVerifier.sol` | WOTS+ (w = 16, 67 chains) over keccak256 with a tweakable hash, Merkle path of height 10 (DR-15) |
| `src/QVault.sol` | Assets, requests, delayed changes, asset registry, leaf bitmap. No owner, not upgradeable (DR-19) |
| `src/QVaultFactory.sol` | Clone deployment, beta gate, ETH cap and default asset list for new vaults only (DR-19, DR-20), one vault per root (DR-72) |
| `script/Deploy.s.sol` | Deploys the factory and writes `deployments/<chainId>.json`. Uses `--account` (local keystore) or a hardware wallet |
| `script/GuardedScript.sol`, `script/SafeV141.sol` | Mainnet broadcast guard; canonical Safe v1.4.1 addresses, code hashes, and checks |
| `script/CreateSafe.s.sol`, `script/SafeAction.s.sol` | Create the 2-of-3 Safe; run one Safe action from the command line |
| `script/VerifyDeployment.s.sol`, `scripts/verification-input.sh` | Check a deployment on chain; write the explorer verification input |
| `script/fork-rehearsal.sh` | Runs all of the above on a local fork of chain 4663 |
| `scripts/export-abi.mjs` | Writes the compiled ABI to `packages/abi/src/generated.ts` (DR-37) |
| `test/` | Unit, fuzz, invariant, cross-language vector, and gas tests; mocks for hostile and restricted tokens |

## Commands

Foundry is installed in `~/.foundry/bin`. Add it to `PATH` before running these commands.

```bash
export PATH="$HOME/.foundry/bin:$PATH"
pnpm --filter @qeep/contracts build          # forge build
pnpm --filter @qeep/contracts test           # 512 fuzz runs, 64 invariant runs
pnpm --filter @qeep/contracts test:ci        # 10,000 fuzz runs, 256 invariant runs × depth 128
pnpm --filter @qeep/contracts coverage       # contracts/src only
pnpm --filter @qeep/contracts export-abi     # after every ABI change
pnpm --filter @qeep/sdk gen-vectors          # after any change to the hash or digest layout
```

The tests read the shared vectors in `packages/sdk/test-vectors` (public test seeds only; never use them for assets).

## Testnet deployment (chain 46630, Phase 3 step 3.5)

Broadcast only after the user's explicit authorization. The key holder runs the broadcast with their own keystore; the
password is typed into the terminal prompt only. Network facts: CLAUDE.md section 10.5.

```bash
export PATH="$HOME/.foundry/bin:$PATH"
set -a; . ../services/.env.local; set +a              # QEEP_TESTNET_RPC_URL
export QEEP_FACTORY_OWNER=0x0Ed9587B64265a751656bEA4bC115be747fdc721
export QEEP_COMMIT=$(git rev-parse --short HEAD)

# 1. Simulation (no broadcast): writes deployments/46630.dry-run.json (ignored by Git)
forge script script/Deploy.s.sol:Deploy --rpc-url robinhood_testnet \
  --sender 0x632a6495befc54Eee6C569C9f56127a4321Cf223

# 2. Broadcast (authorized runs only): writes deployments/46630.json
forge script script/Deploy.s.sol:Deploy --rpc-url robinhood_testnet \
  --account qeep-testnet-deployer --sender 0x632a6495befc54Eee6C569C9f56127a4321Cf223 --broadcast

# 3. Source verification on Blockscout (no API key)
forge verify-contract <factory> src/QVaultFactory.sol:QVaultFactory --chain 46630 \
  --verifier blockscout --verifier-url https://explorer.testnet.chain.robinhood.com/api/ \
  --constructor-args $(cast abi-encode "constructor(address,address[],bool,uint256,uint64)" $QEEP_FACTORY_OWNER "[]" false 0 0)
forge verify-contract <implementation> src/QVault.sol:QVault --chain 46630 \
  --verifier blockscout --verifier-url https://explorer.testnet.chain.robinhood.com/api/
```

On Arbitrum chains `block.number` is the L1 block number, so the script records `indexerStartBlock` from the
endpoint's `eth_blockNumber` before broadcasting. The commands above match the current source. The factory on 46630
was deployed from commit `58cfb66`, whose constructor takes only the owner and the default assets.
The simulation on December 17, 2026 estimated 5,614,606 gas, about 0.000112 ETH at 0.01 gwei.

### Testnet smoke test (`script/SmokeTest.s.sol`)

Runs the vault lifecycle against the deployed factory in two stages, because `execute` needs the Drip to end
(1 hour plus a 60-second Timekeeper flag). The Q-Key is the **public** test seed `qkey-a`: anyone can sign for this
vault, so it only holds dust (0.0002 ETH). The broadcaster is the vault creator, cancel-only address, Timekeeper, and
executor; the Backup address must differ from it. State goes to `deployments/<chainId>-smoke.json`.

```bash
export SMOKE_BACKUP=0x0Ed9587B64265a751656bEA4bC115be747fdc721
# Stage 1: create, deposit, request x3, flag, cancel (Q-Key), cancel (cancel-only), queue + cancel two changes
SMOKE_STAGE=1 forge script script/SmokeTest.s.sol:SmokeTest --rpc-url robinhood_testnet \
  --account qeep-testnet-deployer --sender 0x632a6495befc54Eee6C569C9f56127a4321Cf223 --broadcast --slow
# Stage 2, after executeAfter in the smoke file: execute, then Spill
SMOKE_STAGE=2 forge script script/SmokeTest.s.sol:SmokeTest --rpc-url robinhood_testnet \
  --account qeep-testnet-deployer --sender 0x632a6495befc54Eee6C569C9f56127a4321Cf223 --broadcast --slow \
  --gas-estimate-multiplier 300
```

Spill needs about 233,000 gas left before each asset (DR-14), so a gas limit set from gas *used* plus 30% reverts with
`InsufficientGas()`. Stage 2 therefore uses a 3x multiplier. The live app must set the Spill gas limit from
`eth_estimateGas` (which searches for the limit that succeeds) plus a margin, never from gas used.

Local fork rehearsal (December 17, 2026, anvil fork of 46630, no broadcast to the network): both stages passed; gas
used per transaction: createVault 291,274; deposit 27,328; requestWithdraw 342,962 / 286,539 / 295,661; flag 45,906;
cancel 220,640; cancelByAddress 42,641; queueChange 289,909 / 283,434; cancelChange 226,516; cancelChangeByAddress
52,888; execute 77,148; spill (ETH only) 231,420. The Backup address received exactly the 0.0002 ETH deposit.

Testnet run on chain 46630 (December 17, 2026, user-authorized broadcast): all 14 transactions succeeded. Vault
`0x345839F49550C307612684d81816c9773052E3C0`. Stage 1 in blocks 165,995,202–165,995,385; stage 2 in blocks
166,012,512 (`execute`) and 166,012,517 (`spill`). Receipt gas (includes the 21,000 base cost and calldata;
`gasUsedForL1` was 0 because the L1 calldata price was 0):

| Transaction | Gas |
| --- | ---: |
| `createVault` (1 Timekeeper) | 291,274 |
| Deposit ETH | 27,328 |
| `requestWithdraw` ETH (1st / 2nd / 3rd) | 354,263 / 286,575 / 279,734 |
| `flag` | 45,906 |
| `cancel` with the Q-Key | 218,387 |
| `cancelByAddress` | 42,641 |
| `queueChange` BACKUP / TK_ADD | 280,909 / 297,180 |
| `cancelChange` with the Q-Key | 228,757 |
| `cancelChangeByAddress` | 52,888 |
| `execute` ETH | 77,148 |
| `spill` (ETH only) | 229,155 |

Total 2,712,145 gas, about 0.000027 ETH at 0.01 gwei. After stage 2 the vault balance is 0, request 1 is executed, and
the Backup address received the whole 0.0002 ETH deposit (0.00005 through `execute`, 0.00015 through Spill).

## Mainnet deployment (chain 4663, step 3.6.5)

Every broadcast is run by the key holder. Run the rehearsal first:

```bash
script/fork-rehearsal.sh https://rpc.mainnet.chain.robinhood.com   # local fork, about 2 minutes
FORK_RPC_URL=https://rpc.mainnet.chain.robinhood.com forge test --match-contract MainnetFork --isolate
```

Rules for all scripts on this chain: `EXPECTED_CHAIN_ID=4663` is always required. A broadcast also needs
`ALLOW_MAINNET_BROADCAST=1` and the address printed by the dry run. Set `ALLOW_MAINNET_BROADCAST=1` in front of one
command only, never with `export`. If an RPC endpoint fails TLS verification, stop.

```bash
export PATH="$HOME/.foundry/bin:$PATH"
export QEEP_MAINNET_RPC_URL=https://rpc.mainnet.chain.robinhood.com
export EXPECTED_CHAIN_ID=4663
export DEPLOYER=<deployer address>

# 1. Safe (2-of-3, plain accounts; the deployer is not an owner)
export SAFE_OWNERS=<owner 1>,<owner 2>,<owner 3> SAFE_THRESHOLD=2 SAFE_SALT_NONCE=4663
forge script script/CreateSafe.s.sol --rpc-url robinhood_mainnet --sender $DEPLOYER
export EXPECTED_SAFE_ADDRESS=<Safe from the dry run>
ALLOW_MAINNET_BROADCAST=1 forge script script/CreateSafe.s.sol --rpc-url robinhood_mainnet \
  --account qeep-mainnet-deployer --sender $DEPLOYER --broadcast --slow

# 2. Factory, from a clean and committed worktree
export QEEP_FACTORY_OWNER=$EXPECTED_SAFE_ADDRESS QEEP_BETA_GATE=true
export QEEP_ETH_CAP_WEI=<approved cap> QEEP_CAP_UNTIL=<approved expiry, Unix seconds>
export QEEP_COMMIT=$(git rev-parse --short HEAD)
forge script script/Deploy.s.sol --rpc-url robinhood_mainnet --sender $DEPLOYER
export EXPECTED_FACTORY_ADDRESS=<factory from the dry run>
ALLOW_MAINNET_BROADCAST=1 forge script script/Deploy.s.sol --rpc-url robinhood_mainnet \
  --account qeep-mainnet-deployer --sender $DEPLOYER --broadcast --slow

# 3. Verification: read-only on chain, then the sources through the explorer's web page
FACTORY_ADDRESS=$EXPECTED_FACTORY_ADDRESS SAFE_ADDRESS=$EXPECTED_SAFE_ADDRESS EXPECTED_GATE=true \
  EXPECTED_ETH_CAP_WEI=$QEEP_ETH_CAP_WEI EXPECTED_CAP_UNTIL=$QEEP_CAP_UNTIL \
  forge script script/VerifyDeployment.s.sol --rpc-url robinhood_mainnet
scripts/verification-input.sh $EXPECTED_FACTORY_ADDRESS $EXPECTED_SAFE_ADDRESS true $QEEP_ETH_CAP_WEI $QEEP_CAP_UNTIL
```

Approved values (DR-46): gate on, `QEEP_ETH_CAP_WEI=500000000000000000`, `QEEP_CAP_UNTIL=1814054400` (2027-06-27 00:00
UTC), no default assets. The deployer sends nothing else before the factory: the Safe uses nonce 0 and the factory nonce 1,
and another transaction in between changes the factory address.

### If a deployment step fails

| Situation | Action |
| --- | --- |
| The script stops before sending (`require`, wrong chain, wrong address) | Nothing was sent. Do not remove the check. Fix the input and repeat the dry run |
| The terminal closes, or the RPC fails during a broadcast | Do not send again yet. Read `cast nonce $DEPLOYER` and `cast code <expected address>`. Code present: continue with `VerifyDeployment`. Nonce unchanged and no code: repeat the dry run, then the broadcast |
| The predicted Safe already has code | Anyone can create this Safe with the same owners, and the result is the same. Check its owners and threshold, then continue with the factory. The deployer nonce is then 0, so take the factory address from a new dry run |
| The factory transaction reverts, or its nonce was used by another transaction | Take the new address from a new dry run and pin it. The old address is never used |
| `VerifyDeployment` fails | Stop. Do not allowlist anyone and do not configure the app. The gate stays on, so nobody can create a vault. A fix means a new factory (DR-73) |
| The deployer key is suspected to be stolen | It has no role after the deployment. Use another account to pay gas for Safe transactions |
| One Safe owner key is lost or suspected to be stolen | The other two owners replace it with `swapOwner` |

### Safe actions

`SAFE_ACTION` is `setAllowed`, `setBetaCap`, `setBetaGate`, `setDefaultAssets`, or `swapOwner`; the inputs of each are
listed at the top of `script/SafeAction.s.sol`. Example:

```bash
export SAFE_ADDRESS=<Safe> FACTORY_ADDRESS=<factory>
export SAFE_ACTION=setAllowed CREATOR_ADDRESS=<smoke test wallet> CREATOR_ALLOWED=true
# 1. Check and simulate; prints the calldata, the Safe nonce, and safeTxHash
forge script script/SafeAction.s.sol --rpc-url robinhood_mainnet --sender $DEPLOYER
# 2. Two owners sign the hash
cast wallet sign --no-hash <safeTxHash> --account <owner keystore>
# 3. Simulate with the signatures, then broadcast
export SAFE_NONCE=<Safe nonce> SAFE_SIGNATURES=<signature 1>,<signature 2>
forge script script/SafeAction.s.sol --rpc-url robinhood_mainnet --sender $DEPLOYER
ALLOW_MAINNET_BROADCAST=1 forge script script/SafeAction.s.sol --rpc-url robinhood_mainnet \
  --account qeep-mainnet-deployer --sender $DEPLOYER --broadcast --slow
unset SAFE_NONCE SAFE_SIGNATURES
```

Go-live order: `setBetaCap` with the final values first, then `setBetaGate` with `GATE_ENABLED=false`. The script
refuses to open the gate without an active cap. A cap change applies only to vaults created after it.

`script/SmokeTest.s.sol` uses a public test Q-Key and refuses the real mainnet. The mainnet smoke test runs in the app.

## Gas (AC-37, local)

Measured with `forge test --match-contract GasTest` (`snapshots/GasTest.json`), solc 0.8.28, optimizer 200 runs, EVM `shanghai`. Figures are EVM execution gas of the call. They exclude the 21,000 base cost, calldata gas, and the Arbitrum Orbit L1 data fee, which was 0 on chain 46630 and is about 1.1 gas per calldata byte on chain 4663. A Q-Key action carries about 2.5 KB of calldata (`spill`: 2,532 bytes, `requestWithdraw`: 2,660 bytes).

| Action | Gas |
| --- | ---: |
| `createVault` (2 Timekeepers, 1 default asset) | 364,526 |
| Deposit ETH (`receive`) | 27,328 |
| `requestWithdraw` ETH (WOTS+ verification, first request) | 342,914 |
| `requestWithdraw` ERC-20 (WOTS+ verification) | 282,357 |
| `cancel` with the Q-Key | 227,447 |
| `cancelByAddress` (cancel-only) | 42,641 |
| `flag` (Timekeeper) | 45,918 |
| `execute` ETH | 77,148 |
| `execute` ERC-20 | 77,507 |
| `spill` (ETH + 1 ERC-20) | 324,906 |
| `spill` (ETH + 15 ERC-20) | 766,854 |
| `queueChange` BACKUP | 331,629 |
| `cancelChange` with the Q-Key | 224,225 |
| `cancelChangeByAddress` (cancel-only) | 52,879 |
| `applyDueChanges` (ROOT) | 69,060 |
| `addAsset` | 284,762 |

Notes:
- ETH deposits from contracts that forward only the 2,300 gas stipend (`transfer`, `send`) fail, because `receive` reads the beta cap and emits `EthReceived`. Deposits with `call` work.
- Before each registered asset, `spill` requires about 233,000 gas to remain (two calls capped at `SPILL_TRANSFER_GAS = 100,000`, plus the 63/64 rule and overhead). With less gas it reverts as a whole (`InsufficientGas`), so a relayer cannot consume the signature while starving the transfers.

## Verified results (local, December 25, 2026)

- `forge test`: 65 passed, 0 failed; the mainnet fork suite is skipped without `FORK_RPC_URL`.
- `FOUNDRY_PROFILE=ci forge test`: 65 passed; fuzz 10,000 runs; invariants 256 runs, 32,768 calls each.
- `forge coverage` (`contracts/src`): lines 98.96%, statements 98.46%, branches 95.70%, functions 100%.
- `QVault` runtime bytecode is identical to the implementation deployed on 46630.
- `script/fork-rehearsal.sh` on a fork of 4663: passed, including every refused broadcast.
- `test/MainnetFork.t.sol`: request, execute, and Spill pass with WETH, USDG, TSLA, NVDA, and SPY. One transfer costs
  58,483 to 77,467 gas including the 21,000 base cost, below `SPILL_TRANSFER_GAS`.
- Issuer restrictions on the fork (December 28, 2026): when the issuer blocks the Backup address or pauses the Stock
  Tokens, Spill still sends ETH, WETH, and USDG, and the Stock Tokens stay in the vault. A second Spill sends them once
  the restriction ends. `execute` of a Stock Token from a blocked vault reverts and works after the block ends.
- Mainnet deployment (December 29, 2026): Safe 306,134 gas, factory and implementation 4,398,557 gas, at 0.0201 gwei.
  `VerifyDeployment.s.sol` passed on chain 4663. Addresses and transactions are in `deployments/README.md`.
- Sources of both mainnet contracts: creation and runtime match on Sourcify (December 29, 2026).

### Mainnet smoke test (chain 4663, December 29, 2026)

Run in the live app with a private Q-Key. Vault `0x83113BB202bd1a57FDc22A97d4B73b45d44296AE`, 1-hour Drip, no Timekeeper.
Every transaction succeeded at about 0.02 gwei. Gas is `gasUsed` of the receipt, with the L1 part included.

| Step | Transaction | Gas |
| --- | --- | ---: |
| Safe allowlists the wallet | `0x802e2f88a9f1268f7857abe9c420b07802acec416ee8dcaa0d98e964d4a324af` | 112,580 |
| `createVault` | `0x6d450ad509fbe94c673efeab9b56e63eef6c5a266a821a3cc0e2dcaa769d928a` | 289,907 |
| Deposit 0.0005 ETH | `0xe2f4fc5d7c10b36af8f2193c880379bf6dc3c98abc0489a58183f6b83fd10589` | 29,551 |
| Request #1, 0.0001 ETH | `0xc006d56c117581e1a5f993eb7273b09b73767b9698ad490b1a76d4be9d10d1f6` | 347,925 |
| Cancel #1 with the Q-Key | `0xf6b30acfc4078be40b154f745e1c1ef2b3cc233916b02041d9205fb9ad5f5b01` | 218,762 |
| Request #2, 0.0002 ETH | `0x2c58fa899c110f2714816c6383564f92770c76fb1c4f33d8e7cdc5fd7865b0ee` | 289,551 |
| `execute` #2 after the Drip | `0x48273d3699eec34550430d22c1a68cab759eb7b0570323e23628d2da2164a3d8` | 77,148 |
| Spill of the remaining 0.0005 ETH | `0xd81fd3c774a7354eed412a0acff10d3bafe897328453b1054337e164991e01a5` | 256,394 |

Two more deposits of 0.0001 ETH each brought the total to 0.0007 ETH. Afterwards the vault holds 0 ETH, the Backup
address received 0.0005 ETH, the destination of request #2 received 0.0002 ETH, and 4 of 1,024 keys are used.

### Mainnet go-live (December 29, 2026)

The Safe turned the beta gate off: `setBetaGate(false)`, transaction `0x45be8edf7b3bf1199b23acedfd4c987776cf4ae91978d3081cf668aa194c3dbf`, block 149,320,493,
72,283 gas. The cap from the deployment stays: 0.5 ETH per vault until 2027-06-27 00:00 UTC.

## Known lint notes

`forge build` reports `block-timestamp` (intended: the vault is a time lock), `reentrancy-events` on functions whose only "external call" is internal library code (false positive), and `uninitialized-local` for variables assigned in assembly. Slither 0.11.6 (`src/` only, December 25, 2026) reports no high finding: its three medium notes are strict comparisons with 0 and `false` on internal state, and the low ones are the same timestamp and event-order notes. Nothing is suppressed.
