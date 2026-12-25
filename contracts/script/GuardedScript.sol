// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";

/// @notice Base of every deployment script: tells a dry run from a broadcast and locks mainnet broadcasts.
/// Credentials come only from the caller's local Foundry keystore (`--account <name>`) or a hardware wallet.
abstract contract GuardedScript is Script {
    uint256 internal constant MAINNET = 4663;
    uint256 internal constant TESTNET = 46630;
    uint256 internal constant LOCAL = 31337;

    function _isBroadcast() internal view returns (bool) {
        return vm.isContext(VmSafe.ForgeContext.ScriptBroadcast) || vm.isContext(VmSafe.ForgeContext.ScriptResume);
    }

    /// @dev Mainnet needs EXPECTED_CHAIN_ID=4663, and a mainnet broadcast also needs ALLOW_MAINNET_BROADCAST=1, which
    /// only the key holder sets, for one approved command.
    function _guardChain() internal view {
        require(
            block.chainid == MAINNET || block.chainid == TESTNET || block.chainid == LOCAL,
            "unsupported chain (4663, 46630, or 31337)"
        );
        uint256 expected = vm.envOr("EXPECTED_CHAIN_ID", uint256(0));
        require(expected == 0 || expected == block.chainid, "EXPECTED_CHAIN_ID differs from the RPC chain id");
        if (block.chainid != MAINNET) return;
        require(expected == MAINNET, "mainnet: set EXPECTED_CHAIN_ID=4663");
        require(
            !_isBroadcast() || vm.envOr("ALLOW_MAINNET_BROADCAST", uint256(0)) == 1,
            "mainnet broadcast: ALLOW_MAINNET_BROADCAST=1 is missing"
        );
    }

    /// @dev Without --sender a simulation runs as Foundry's default sender and predicts wrong addresses.
    function _requireSender() internal view {
        require(msg.sender != DEFAULT_SENDER, "pass --sender <broadcaster address>");
    }

    /// @dev True when the endpoint is anvil, including an anvil fork that reports chain id 4663.
    function _isAnvil() internal returns (bool) {
        bytes memory r = vm.rpc("web3_clientVersion", "[]");
        bytes5 want = "anvil";
        for (uint256 i; i + 5 <= r.length; ++i) {
            bool hit = true;
            for (uint256 j; j < 5 && hit; ++j) {
                hit = r[i + j] == want[j];
            }
            if (hit) return true;
        }
        return false;
    }

    /// @dev deployments/<chainId><name>.json for a real broadcast. A simulation writes *.dry-run.json and a fork of a
    /// public chain writes *.fork.json; Git ignores both, so neither can pass for a deployment record.
    function _recordPath(string memory name, bool write) internal returns (string memory) {
        string memory suffix = ".json";
        if (block.chainid != LOCAL && _isAnvil()) suffix = ".fork.json";
        else if (write && !_isBroadcast()) suffix = ".dry-run.json";
        return string.concat(vm.projectRoot(), "/../deployments/", vm.toString(block.chainid), name, suffix);
    }

    function _banner() internal view {
        console2.log(
            _isBroadcast()
                ? "MODE: BROADCAST. Final only after the receipt and VerifyDeployment."
                : "MODE: DRY RUN. Nothing was sent."
        );
        console2.log("chain id:         ", block.chainid);
    }
}
