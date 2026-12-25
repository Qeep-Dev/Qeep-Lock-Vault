// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/Script.sol";
import {GuardedScript} from "./GuardedScript.sol";
import {SafeV141} from "./SafeV141.sol";
import {QVaultFactory} from "../src/QVaultFactory.sol";

/// @notice Deploys QVaultFactory (which deploys the QVault implementation) and writes deployments/<chainId>.json.
///
/// Env: QEEP_FACTORY_OWNER; QEEP_BETA_GATE, QEEP_ETH_CAP_WEI, QEEP_CAP_UNTIL (Unix seconds); QEEP_DEFAULT_ASSETS
/// (comma-separated, testnet only); QEEP_COMMIT; EXPECTED_FACTORY_ADDRESS (required for a mainnet broadcast).
/// Mainnet (4663) requires a 2-of-3 Safe as the owner, the gate on, a bounded cap, and no default assets.
contract Deploy is GuardedScript {
    uint256 internal constant CAP_SANITY = 10 ether;

    struct Params {
        address owner;
        address[] assets;
        bool gate;
        uint256 ethCap;
        uint64 capUntil;
        string commit;
    }

    function run() external returns (QVaultFactory factory) {
        _guardChain();
        uint256 until = vm.envOr("QEEP_CAP_UNTIL", uint256(0));
        require(until <= type(uint64).max, "QEEP_CAP_UNTIL is out of range");
        Params memory p = Params({
            owner: vm.envAddress("QEEP_FACTORY_OWNER"),
            assets: vm.envOr("QEEP_DEFAULT_ASSETS", ",", new address[](0)),
            gate: vm.envOr("QEEP_BETA_GATE", false),
            ethCap: vm.envOr("QEEP_ETH_CAP_WEI", uint256(0)),
            capUntil: uint64(until),
            commit: vm.envOr("QEEP_COMMIT", string("unknown"))
        });
        address predicted = vm.computeCreateAddress(msg.sender, vm.getNonce(msg.sender));
        if (block.chainid == MAINNET) _checkMainnet(p, predicted);
        // On Arbitrum Orbit chains `block.number` is the L1 block number, so the L2 head comes from the RPC endpoint
        // instead. Read before the broadcast: never later than the deployment block.
        uint256 startBlock = _rpcHead();

        vm.startBroadcast();
        factory = new QVaultFactory(p.owner, p.assets, p.gate, p.ethCap, p.capUntil);
        vm.stopBroadcast();

        if (block.chainid == MAINNET) require(address(factory) == predicted, "factory address differs");
        _banner();
        console2.log("factory:          ", address(factory));
        console2.log("implementation:   ", factory.implementation());
        console2.log("owner:            ", p.owner);
        console2.log("beta gate:        ", p.gate);
        console2.log("ETH cap (wei):    ", p.ethCap);
        console2.log("cap until (unix): ", p.capUntil);
        _writeRecord(factory, p, startBlock);
    }

    function _checkMainnet(Params memory p, address predicted) internal view {
        _requireSender();
        (address[] memory owners, uint256 threshold) = SafeV141.check(p.owner, 2, true);
        require(owners.length == 3 && threshold == 2, "mainnet: the owner must be a 2-of-3 Safe");
        require(!SafeV141.isTestnetKey(msg.sender), "mainnet: use a separate deployer");
        require(p.gate, "mainnet: QEEP_BETA_GATE must be true");
        require(p.ethCap > 0 && p.ethCap <= CAP_SANITY, "mainnet: QEEP_ETH_CAP_WEI must be between 1 wei and 10 ETH");
        require(
            p.capUntil > block.timestamp + 1 days && p.capUntil < block.timestamp + 366 days,
            "mainnet: QEEP_CAP_UNTIL must be 1 to 366 days ahead, in Unix seconds"
        );
        require(p.assets.length == 0, "mainnet: start without default assets");
        address pinned = vm.envOr("EXPECTED_FACTORY_ADDRESS", address(0));
        require(pinned == address(0) || pinned == predicted, "deployer nonce moved: EXPECTED_FACTORY_ADDRESS differs");
        if (_isBroadcast()) {
            require(pinned != address(0), "mainnet broadcast: set EXPECTED_FACTORY_ADDRESS from the dry run");
            require(keccak256(bytes(p.commit)) != keccak256("unknown"), "mainnet broadcast: set QEEP_COMMIT");
        }
    }

    function _writeRecord(QVaultFactory factory, Params memory p, uint256 startBlock) internal {
        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeAddress(k, "factory", address(factory));
        vm.serializeAddress(k, "implementation", factory.implementation());
        vm.serializeAddress(k, "factoryOwner", p.owner);
        vm.serializeAddress(k, "defaultAssets", p.assets);
        vm.serializeBool(k, "betaGate", p.gate);
        vm.serializeString(k, "ethCapWei", vm.toString(p.ethCap));
        vm.serializeUint(k, "capUntil", p.capUntil);
        vm.serializeUint(k, "indexerStartBlock", startBlock);
        vm.serializeString(k, "commit", p.commit);
        string memory json = vm.serializeString(k, "abi", "@qeep/abi (packages/abi/src/generated.ts)");
        vm.writeJson(json, _recordPath("", true));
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
