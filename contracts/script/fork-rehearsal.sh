#!/usr/bin/env bash
# Local rehearsal of the mainnet deployment on an anvil fork of chain 4663. Every transaction goes to 127.0.0.1.
#   script/fork-rehearsal.sh <mainnet RPC URL>
# Steps: refused broadcasts, Safe, factory, verification, every Safe action, vault smoke test, go-live order.
# REHEARSAL_HOLD=<folder> is for the app rehearsal (apps/web/scripts/fork-e2e-server.ts): it allowlists REHEARSAL_CREATOR,
# writes <folder>/ready, does the go-live when <folder>/golive appears, writes <folder>/live, and keeps the fork running.
set -euo pipefail
cd "$(dirname "$0")/.."
FORK_URL="${1:?usage: $0 <mainnet RPC URL>}"
PORT="${REHEARSAL_PORT:-8549}"
RPC="http://127.0.0.1:$PORT"

# Throwaway keys for the local fork only. The default anvil accounts carry EIP-7702 delegations on chain 4663.
key() { cast keccak "qeep-fork-rehearsal-$1"; }
K0=$(key deployer); K1=$(key owner1); K2=$(key owner2); K3=$(key owner3); K4=$(key owner4)
A0=$(cast wallet address "$K0"); A1=$(cast wallet address "$K1"); A2=$(cast wallet address "$K2")
A3=$(cast wallet address "$K3"); A4=$(cast wallet address "$K4")
BACKUP=$(cast wallet address "$(key backup)")

# Fork runs report chain id 4663, so their broadcast logs go to a temporary folder, away from the real ones.
SCRATCH=$(mktemp -d)
export FOUNDRY_BROADCAST="$SCRATCH/broadcast"
# With HOLD, blocks also come on a timer, as on the real chain, because the indexer stays 20 blocks behind the head.
anvil --fork-url "$FORK_URL" --port "$PORT" --silent ${REHEARSAL_HOLD:+--block-time 0.5 --mixed-mining} &
ANVIL=$!
trap 'exit 143' TERM INT
trap 'kill $ANVIL 2>/dev/null || true; rm -rf "$SCRATCH"; rm -f ../deployments/4663.fork.json ../deployments/4663-smoke.fork.json' EXIT
for _ in $(seq 1 60); do cast chain-id --rpc-url "$RPC" >/dev/null 2>&1 && break; sleep 0.5; done
case "$(cast client --rpc-url "$RPC")" in anvil*) ;; *) echo "port $PORT is not the local anvil" >&2; exit 1 ;; esac
[ "$(cast chain-id --rpc-url "$RPC")" = 4663 ] || { echo "the fork is not chain 4663" >&2; exit 1; }
cast rpc anvil_setBalance "$A0" 0x56BC75E2D63100000 --rpc-url "$RPC" >/dev/null
export EXPECTED_CHAIN_ID=4663
unset ALLOW_MAINNET_BROADCAST SAFE_SIGNATURES SAFE_NONCE

dry() { forge script "$@" --rpc-url "$RPC" --sender "$A0" 2>&1; }
send() { ALLOW_MAINNET_BROADCAST=1 forge script "$@" --rpc-url "$RPC" --private-key "$K0" --sender "$A0" --broadcast --slow 2>&1; }
unlocked() { forge script "$@" --rpc-url "$RPC" --private-key "$K0" --sender "$A0" --broadcast 2>&1; } # without the guard variable
addr() { grep -E "$1" | head -1 | grep -oE '0x[0-9a-fA-F]{40}' | head -1; }
must() { grep -q -- "$1" <<<"$2" || { echo "FAILED, expected: $1" >&2; echo "$2" >&2; exit 1; }; }
refused() { local want=$1 out; shift; if out=$("$@"); then echo "FAILED, not refused: $want" >&2; exit 1; fi; must "$want" "$out"; echo "   refused: $want"; }

echo "== 1. Safe"
export SAFE_OWNERS="$A1,$A2,$A3" SAFE_THRESHOLD=2 SAFE_SALT_NONCE=4663
OUT=$(dry script/CreateSafe.s.sol); must "MODE: DRY RUN" "$OUT"
SAFE=$(addr "Safe: " <<<"$OUT"); echo "   Safe $SAFE"
refused "ALLOW_MAINNET_BROADCAST=1 is missing" unlocked script/CreateSafe.s.sol
refused "set EXPECTED_SAFE_ADDRESS" send script/CreateSafe.s.sol
SAFE_THRESHOLD=1 refused "must be 2-of-3" dry script/CreateSafe.s.sol
SAFE_OWNERS="$A1,$A2,0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" refused "EIP-7702" dry script/CreateSafe.s.sol
SAFE_OWNERS="$A1,$A2,0x632a6495befc54Eee6C569C9f56127a4321Cf223" refused "testnet key" dry script/CreateSafe.s.sol
OUT=$(EXPECTED_SAFE_ADDRESS=$SAFE send script/CreateSafe.s.sol); must "MODE: BROADCAST" "$OUT"
export SAFE_ADDRESS=$SAFE

echo "== 2. Factory"
NOW=$(cast block latest -f timestamp --rpc-url "$RPC")
export QEEP_FACTORY_OWNER=$SAFE QEEP_BETA_GATE=true QEEP_ETH_CAP_WEI=100000000000000000 QEEP_CAP_UNTIL=$((NOW + 30 * 86400)) QEEP_COMMIT=rehearsal
OUT=$(dry script/Deploy.s.sol); must "MODE: DRY RUN" "$OUT"
FACTORY=$(addr "factory: " <<<"$OUT"); echo "   factory $FACTORY"
QEEP_BETA_GATE=false refused "QEEP_BETA_GATE must be true" dry script/Deploy.s.sol
QEEP_ETH_CAP_WEI=0 refused "QEEP_ETH_CAP_WEI" dry script/Deploy.s.sol
QEEP_CAP_UNTIL=$((NOW * 1000)) refused "in Unix seconds" dry script/Deploy.s.sol
QEEP_FACTORY_OWNER=$A1 refused "safe: no code" dry script/Deploy.s.sol
refused "set EXPECTED_FACTORY_ADDRESS" send script/Deploy.s.sol
EXPECTED_FACTORY_ADDRESS=$A1 refused "deployer nonce moved" send script/Deploy.s.sol
OUT=$(EXPECTED_FACTORY_ADDRESS=$FACTORY send script/Deploy.s.sol); must "MODE: BROADCAST" "$OUT"
export FACTORY_ADDRESS=$FACTORY
[ -f ../deployments/4663.fork.json ] || { echo "fork record missing" >&2; exit 1; }

verify() { local out; out=$(EXPECTED_GATE=$1 EXPECTED_ETH_CAP_WEI=$2 EXPECTED_CAP_UNTIL=$3 forge script script/VerifyDeployment.s.sol --rpc-url "$RPC" 2>&1) || { echo "$out" >&2; exit 1; }; must "VERIFIED" "$out"; grep "gate: " <<<"$out" | sed 's/^ */   /'; }
echo "== 3. Verification"
verify true "$QEEP_ETH_CAP_WEI" "$QEEP_CAP_UNTIL"

# act <key a> <key b>: dry run, two local signatures, dry run with signatures, broadcast.
act() {
  local ka=$1 kb=$2 out h sa sb n
  out=$(dry script/SafeAction.s.sol) || { echo "$out" >&2; exit 1; }
  must "checked and simulated only" "$out"
  h=$(grep -A1 "safeTxHash:" <<<"$out" | grep -oE '0x[0-9a-f]{64}'); n=$(grep "Safe nonce" <<<"$out" | grep -oE '[0-9]+$')
  sa=$(cast wallet sign --no-hash "$h" --private-key "$ka"); sb=$(cast wallet sign --no-hash "$h" --private-key "$kb")
  if [ -z "${ONE_SIGNATURE_CHECKED:-}" ]; then
    SAFE_SIGNATURES=$sa SAFE_NONCE=$n refused "fewer signatures" dry script/SafeAction.s.sol
    SAFE_SIGNATURES=$sa,$(cast wallet sign --no-hash "$h" --private-key "$K0") SAFE_NONCE=$n refused "not from an owner" dry script/SafeAction.s.sol
    ONE_SIGNATURE_CHECKED=1
  fi
  must "MODE: DRY RUN" "$(SAFE_SIGNATURES=$sa,$sb SAFE_NONCE=$n dry script/SafeAction.s.sol)"
  out=$(SAFE_SIGNATURES=$sa,$sb SAFE_NONCE=$n send script/SafeAction.s.sol) || { echo "$out" >&2; exit 1; }
  must "MODE: BROADCAST" "$out"; must "execTransaction succeeded" "$out"
  echo "   $SAFE_ACTION done (Safe nonce $n)"
}
golive() {
  local now; now=$(cast block latest -f timestamp --rpc-url "$RPC")
  export SAFE_ACTION=setBetaCap ETH_CAP_WEI=500000000000000000 CAP_UNTIL=$((now + 180 * 86400)); act "$1" "$2"
  export SAFE_ACTION=setBetaGate GATE_ENABLED=false; act "$1" "$2"
  verify false "$ETH_CAP_WEI" "$CAP_UNTIL"
}
if [ -n "${REHEARSAL_HOLD:-}" ]; then
  echo "== App rehearsal"
  export SAFE_ACTION=setAllowed CREATOR_ADDRESS=$REHEARSAL_CREATOR CREATOR_ALLOWED=true; act "$K1" "$K2"
  cp ../deployments/4663.fork.json "$REHEARSAL_HOLD/deployment.json"; touch "$REHEARSAL_HOLD/ready"
  until [ -f "$REHEARSAL_HOLD/golive" ]; do kill -0 $ANVIL; sleep 0.5; done
  golive "$K1" "$K2"; touch "$REHEARSAL_HOLD/live"
  wait $ANVIL
  exit
fi

echo "== 4. Allowlist and smoke test"
export SAFE_ACTION=setAllowed CREATOR_ADDRESS=$A0 CREATOR_ALLOWED=true; act "$K1" "$K2"
OUT=$(SMOKE_STAGE=1 SMOKE_BACKUP=$BACKUP send script/SmokeTest.s.sol) || { echo "$OUT" >&2; exit 1; }; echo "   smoke stage 1 done"
cast rpc evm_increaseTime 3700 --rpc-url "$RPC" >/dev/null; cast rpc evm_mine --rpc-url "$RPC" >/dev/null
OUT=$(SMOKE_STAGE=2 SMOKE_BACKUP=$BACKUP send script/SmokeTest.s.sol --gas-estimate-multiplier 300) || { echo "$OUT" >&2; exit 1; }; echo "   smoke stage 2 done"
VAULT=$(grep -oE '"vault": *"0x[0-9a-fA-F]{40}"' ../deployments/4663-smoke.fork.json | grep -oE '0x[0-9a-fA-F]{40}')
if OUT=$(cast send "$VAULT" --value 100000000000000001 --private-key "$K0" --rpc-url "$RPC" 2>&1); then echo "FAILED: deposit above the cap" >&2; exit 1; fi
must "$(cast sig 'EthCapExceeded()')" "$OUT"; echo "   deposit above the ETH cap refused"

echo "== 5. Other Safe actions"
WETH=0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73
export SAFE_ACTION=setDefaultAssets; DEFAULT_ASSETS=$WETH act "$K2" "$K3"; act "$K1" "$K3"
export SAFE_ACTION=swapOwner OLD_OWNER=$A3 NEW_OWNER=$A4; act "$K1" "$K2"
OLD_OWNER=$A3 NEW_OWNER=$BACKUP refused "OLD_OWNER is not an owner" dry script/SafeAction.s.sol

echo "== 6. Go-live order"
golive "$K4" "$K1"
echo "== REHEARSAL PASSED"
