// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {QVaultFactory} from "../src/QVaultFactory.sol";

/// @notice Deploys QVaultFactory (which deploys the QVault implementation) and writes
/// deployments/<chainId>.json. Credentials come only from the caller's local Foundry keystore
/// (`--account <name>`) or a hardware wallet; this script never reads a private key.
///
/// Required env: QEEP_FACTORY_OWNER. Optional: QEEP_DEFAULT_ASSETS (comma-separated), QEEP_COMMIT.
/// Mainnet (4663) is refused: mainnet preparation is deferred (Phase 3 step 3.6).
contract Deploy is Script {
    function run() external returns (QVaultFactory factory) {
        require(block.chainid != 4663, "Mainnet deployment is deferred (Phase 3 step 3.6)");
        address owner = vm.envAddress("QEEP_FACTORY_OWNER");
        address[] memory assets = vm.envOr("QEEP_DEFAULT_ASSETS", ",", new address[](0));
        string memory commit = vm.envOr("QEEP_COMMIT", string("unknown"));
        // On Arbitrum Orbit chains (46630) `block.number` is the L1 block number, so the L2 head comes from the
        // RPC endpoint instead. Read before the broadcast: never later than the deployment block.
        uint256 startBlock = _rpcHead();

        vm.startBroadcast();
        factory = new QVaultFactory(owner, assets);
        vm.stopBroadcast();

        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeAddress(k, "factory", address(factory));
        vm.serializeAddress(k, "implementation", factory.implementation());
        vm.serializeAddress(k, "factoryOwner", owner);
        vm.serializeAddress(k, "defaultAssets", assets);
        vm.serializeUint(k, "indexerStartBlock", startBlock);
        vm.serializeString(k, "commit", commit);
        string memory json = vm.serializeString(k, "abi", "@qeep/abi (packages/abi/src/generated.ts)");
        // Only a real broadcast writes deployments/<chainId>.json; a simulation writes an ignored dry-run file.
        string memory suffix = vm.isContext(VmSafe.ForgeContext.ScriptBroadcast) ? ".json" : ".dry-run.json";
        vm.writeJson(json, string.concat(vm.projectRoot(), "/../deployments/", vm.toString(block.chainid), suffix));
    }

    /// @dev Current head as reported by the endpoint given with --rpc-url (the L2 block number on Orbit chains).
    function _rpcHead() internal returns (uint256 n) {
        bytes memory r = vm.rpc("eth_blockNumber", "[]");
        require(r.length > 0 && r.length <= 32, "eth_blockNumber returned an unexpected value");
        for (uint256 i = 0; i < r.length; i++) {
            n = (n << 8) | uint8(r[i]);
        }
    }
}
