# QEEP contracts

Foundry project for `QVaultFactory`, `QVault` (EIP-1167 clones), and the `WotsVerifier` library. Phase 3. Decision references (`DR-xx`) point to the register in `CLAUDE.md` section 10.

Status: deployed to Robinhood Chain Testnet (46630) on December 17, 2026 and verified on Blockscout; addresses in `deployments/46630.json`. Not deployed to mainnet. DR-14 (Spill behavior), DR-15, DR-16, DR-21, and DR-22 were decided on December 11, 2026; the asset registry shape (DR-14) and the audit freeze are still open.

## Layout

| Path | Contents |
| --- | --- |
| `src/QTypes.sol` | Constants, enums, structs, errors, events (mirrored in `packages/sdk/src/constants.ts` and `packages/abi/src/enums.ts`) |
| `src/WotsVerifier.sol` | WOTS+ (w = 16, 67 chains) over keccak256 with a tweakable hash, Merkle path of height 10 (DR-15) |
| `src/QVault.sol` | Assets, requests, delayed changes, asset registry, leaf bitmap. No owner, not upgradeable (DR-19) |
| `src/QVaultFactory.sol` | Clone deployment, beta gate, ETH cap and default asset list for new vaults only (DR-19, DR-20) |
| `script/Deploy.s.sol` | Deploys the factory and writes `deployments/<chainId>.json`. Uses `--account` (local keystore) or a hardware wallet. Refuses chain 4663 (step 3.6 is deferred) |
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
  --constructor-args $(cast abi-encode "constructor(address,address[])" $QEEP_FACTORY_OWNER "[]")
forge verify-contract <implementation> src/QVault.sol:QVault --chain 46630 \
  --verifier blockscout --verifier-url https://explorer.testnet.chain.robinhood.com/api/
```

`Deploy.s.sol` refuses chain 4663 (mainnet preparation is deferred, DR-67). On Arbitrum chains `block.number` is the L1
block number, so the script records `indexerStartBlock` from the endpoint's `eth_blockNumber` before broadcasting.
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

## Gas (AC-37, local)

Measured with `forge test --match-contract GasTest` (`snapshots/GasTest.json`), solc 0.8.28, optimizer 200 runs, EVM `shanghai`. Figures are EVM execution gas of the call. They exclude the 21,000 base cost, calldata gas, and the Arbitrum Orbit L1 data fee, which is measured on chain 46630 in step 3.5. A Q-Key action carries about 2.5 KB of calldata (`spill`: 2,532 bytes, `requestWithdraw`: 2,660 bytes).

| Action | Gas |
| --- | ---: |
| `createVault` (2 Timekeepers, 1 default asset) | 342,146 |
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
| `addAsset` | 291,581 |

Notes:
- ETH deposits from contracts that forward only the 2,300 gas stipend (`transfer`, `send`) fail, because `receive` reads the beta cap and emits `EthReceived`. Deposits with `call` work.
- Before each registered asset, `spill` requires about 233,000 gas to remain (two calls capped at `SPILL_TRANSFER_GAS = 100,000`, plus the 63/64 rule and overhead). With less gas it reverts as a whole (`InsufficientGas`), so a relayer cannot consume the signature while starving the transfers.

## Verified results (local, December 11, 2026)

- `forge test`: 60 passed, 0 failed (unit, fuzz, invariant, vectors, gas).
- `FOUNDRY_PROFILE=ci forge test`: 60 passed; fuzz 10,000 runs; invariants 256 runs, 32,768 calls each.
- `forge coverage` (`contracts/src`): lines 98.92%, statements 98.44%, branches 95.65%, functions 100%.
- `Deploy.s.sol` against local anvil (chain 31337, unlocked dev account): factory and implementation deployed, record written.

## Known lint notes for the internal audit (P4)

`forge build` reports `block-timestamp` (intended: the vault is a time lock), `reentrancy-events` on functions whose only "external call" is internal library code (false positive), and `uninitialized-local` for variables assigned in assembly. They are recorded here for the internal audit checklist and not suppressed.
