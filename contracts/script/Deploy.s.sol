// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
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

        vm.startBroadcast();
        factory = new QVaultFactory(owner, assets);
        vm.stopBroadcast();

        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeAddress(k, "factory", address(factory));
        vm.serializeAddress(k, "implementation", factory.implementation());
        vm.serializeAddress(k, "factoryOwner", owner);
        vm.serializeAddress(k, "defaultAssets", assets);
        // Head before the broadcast: never later than the deployment block, so it is a safe INDEXER_START_BLOCK.
        vm.serializeUint(k, "indexerStartBlock", block.number);
        vm.serializeString(k, "commit", commit);
        string memory json = vm.serializeString(k, "abi", "@qeep/abi (packages/abi/src/generated.ts)");
        vm.writeJson(json, string.concat(vm.projectRoot(), "/../deployments/", vm.toString(block.chainid), ".json"));
    }
}
