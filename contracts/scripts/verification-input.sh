#!/usr/bin/env bash
# Writes the files for source verification through the Blockscout web page (its mainnet API refuses automated clients).
#   scripts/verification-input.sh <factory> <owner Safe> <beta gate> <ETH cap in wei> <cap until, Unix seconds>
# The last four are the values used at deployment, not later Safe changes. Output: contracts/out/verification/.
set -euo pipefail
cd "$(dirname "$0")/.."
[ $# -eq 5 ] || { sed -n '2,4p' "$0"; exit 1; }
OUT=out/verification
mkdir -p "$OUT"
IMPL=$(cast compute-address "$1" --nonce 1 | grep -oE '0x[0-9a-fA-F]{40}')
input() { forge verify-contract "$1" "$2" --chain 4663 --verifier blockscout --verifier-url https://robinhoodchain.blockscout.com/api/ --compiler-version 0.8.28 --show-standard-json-input >"$3"; }
input "$1" src/QVaultFactory.sol:QVaultFactory "$OUT/QVaultFactory.json"
input "$IMPL" src/QVault.sol:QVault "$OUT/QVault.json"
cast abi-encode "constructor(address,address[],bool,uint256,uint64)" "$2" "[]" "$3" "$4" "$5" | sed 's/^0x//' >"$OUT/QVaultFactory.constructor-args.txt"
echo "Compiler v0.8.28+commit.7893614a, Solidity (Standard JSON input), MIT license"
echo "QVaultFactory $1: $OUT/QVaultFactory.json, constructor arguments in $OUT/QVaultFactory.constructor-args.txt"
echo "QVault        $IMPL: $OUT/QVault.json, no constructor arguments"
