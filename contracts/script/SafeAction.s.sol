// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/Script.sol";
import {GuardedScript} from "./GuardedScript.sol";
import {ISafe, SafeV141} from "./SafeV141.sol";
import {QVaultFactory} from "../src/QVaultFactory.sol";

/// @notice One Safe transaction from the command line, without a web interface.
///   1. Without SAFE_SIGNATURES: validates the input, simulates the call as the Safe, prints the calldata and safeTxHash.
///   2. Two owners sign: `cast wallet sign --no-hash <safeTxHash> --account <keystore>`.
///   3. With SAFE_SIGNATURES=<sig1>,<sig2> and SAFE_NONCE: runs `execTransaction` (add --broadcast to send it).
///
/// Env: SAFE_ADDRESS, FACTORY_ADDRESS (not for swapOwner), SAFE_ACTION and its inputs:
///   setBetaGate       GATE_ENABLED=true|false
///   setAllowed        CREATOR_ADDRESS, CREATOR_ALLOWED=true|false
///   setBetaCap        ETH_CAP_WEI, CAP_UNTIL (Unix seconds)
///   setDefaultAssets  DEFAULT_ASSETS (comma-separated; unset = empty list)
///   swapOwner         OLD_OWNER, NEW_OWNER
contract SafeAction is GuardedScript {
    struct Call {
        bytes32 kind;
        address to;
        bytes data;
        bytes32 expected; // state hash right after the call
    }

    ISafe internal safe;
    QVaultFactory internal factory;

    function run() external {
        _guardChain();
        safe = ISafe(vm.envAddress("SAFE_ADDRESS"));
        string memory name = vm.envString("SAFE_ACTION");
        bytes32 kind = keccak256(bytes(name));
        bool swap = kind == keccak256("swapOwner");
        // Existing owners are not checked for swapOwner: replacing an owner that has become unsafe must stay possible.
        SafeV141.check(address(safe), 2, block.chainid == MAINNET && !swap);

        Call memory c = swap ? _swapOwner(kind) : _factoryCall(kind);
        _simulate(c);

        uint256 nonce = vm.envOr("SAFE_NONCE", safe.nonce());
        require(nonce == safe.nonce(), "SAFE_NONCE is not the current Safe nonce: run the dry run and sign again");
        bytes32 h = safe.getTransactionHash(c.to, 0, c.data, 0, 0, 0, 0, address(0), address(0), nonce);
        _banner();
        console2.log("action:           ", name);
        console2.log("Safe:             ", address(safe));
        console2.log("Safe nonce:       ", nonce);
        console2.log("to:               ", c.to);
        console2.log("calldata:");
        console2.logBytes(c.data);
        console2.log("safeTxHash:");
        console2.logBytes32(h);

        bytes[] memory sigs = vm.envOr("SAFE_SIGNATURES", ",", new bytes[](0));
        if (sigs.length == 0) {
            require(!_isBroadcast(), "SAFE_SIGNATURES is missing");
            console2.log("No SAFE_SIGNATURES: checked and simulated only.");
            return;
        }
        _requireSender();
        bytes memory packed = _collect(h, sigs);
        vm.startBroadcast();
        bool ok = safe.execTransaction(c.to, 0, c.data, 0, 0, 0, 0, address(0), payable(address(0)), packed);
        vm.stopBroadcast();
        require(ok, "execTransaction returned false");
        require(_state(kind) == c.expected, "state after the Safe transaction differs");
        console2.log("execTransaction succeeded in this run (see MODE above).");
    }

    function _factoryCall(bytes32 kind) internal returns (Call memory c) {
        factory = QVaultFactory(vm.envAddress("FACTORY_ADDRESS"));
        require(factory.owner() == address(safe), "SAFE_ADDRESS does not own FACTORY_ADDRESS");
        c.kind = kind;
        c.to = address(factory);
        if (kind == keccak256("setBetaGate")) {
            bool on = vm.envBool("GATE_ENABLED");
            if (!on && block.chainid == MAINNET) {
                // Opening the gate without a cap in force would let new vaults hold unlimited ETH.
                require(
                    factory.ethCap() > 0 && factory.capUntil() > block.timestamp + 1 days,
                    "set the final cap with setBetaCap before opening the gate"
                );
            }
            console2.log("gate enabled:     ", on);
            c.data = abi.encodeCall(QVaultFactory.setBetaGate, (on));
            c.expected = keccak256(abi.encode(on));
        } else if (kind == keccak256("setAllowed")) {
            address who = vm.envAddress("CREATOR_ADDRESS");
            bool ok = vm.envBool("CREATOR_ALLOWED");
            require(who != address(0), "CREATOR_ADDRESS is zero");
            console2.log("creator:          ", who);
            console2.log("allowed:          ", ok);
            c.data = abi.encodeCall(QVaultFactory.setAllowed, (who, ok));
            c.expected = keccak256(abi.encode(ok));
        } else if (kind == keccak256("setBetaCap")) {
            uint256 cap = vm.envUint("ETH_CAP_WEI");
            uint256 until = vm.envUint("CAP_UNTIL");
            require(cap > 0 && cap <= 10 ether, "ETH_CAP_WEI must be between 1 wei and 10 ETH");
            require(
                until > block.timestamp + 1 days && until < block.timestamp + 366 days,
                "CAP_UNTIL must be 1 to 366 days ahead, in Unix seconds"
            );
            console2.log("ETH cap (wei):    ", cap);
            console2.log("cap until (unix): ", until);
            c.data = abi.encodeCall(QVaultFactory.setBetaCap, (cap, uint64(until)));
            c.expected = keccak256(abi.encode(cap, uint64(until)));
        } else if (kind == keccak256("setDefaultAssets")) {
            address[] memory list = vm.envOr("DEFAULT_ASSETS", ",", new address[](0));
            for (uint256 i; i < list.length; ++i) {
                console2.log("asset:            ", list[i]);
            }
            c.data = abi.encodeCall(QVaultFactory.setDefaultAssets, (list));
            c.expected = keccak256(abi.encode(list));
        } else {
            revert("SAFE_ACTION is not one of the listed actions");
        }
    }

    function _swapOwner(bytes32 kind) internal view returns (Call memory c) {
        address oldOwner = vm.envAddress("OLD_OWNER");
        address newOwner = vm.envAddress("NEW_OWNER");
        require(SafeV141.isPlainOwner(newOwner), "NEW_OWNER has code or is a testnet key");
        address[] memory owners = safe.getOwners();
        address prev;
        for (uint256 i; i < owners.length; ++i) {
            require(owners[i] != newOwner, "NEW_OWNER is already an owner");
            if (owners[i] == oldOwner) {
                prev = i == 0 ? SafeV141.SENTINEL : owners[i - 1];
                owners[i] = newOwner; // Safe keeps the position in its linked list
            }
        }
        require(prev != address(0), "OLD_OWNER is not an owner");
        console2.log("old owner:        ", oldOwner);
        console2.log("new owner:        ", newOwner);
        c.kind = kind;
        c.to = address(safe);
        c.data = abi.encodeCall(ISafe.swapOwner, (prev, oldOwner, newOwner));
        c.expected = keccak256(abi.encode(owners, safe.getThreshold()));
    }

    /// @dev Values the action changes, read back from the chain.
    function _state(bytes32 kind) internal view returns (bytes32) {
        if (kind == keccak256("setBetaGate")) return keccak256(abi.encode(factory.betaGate()));
        if (kind == keccak256("setAllowed")) {
            return keccak256(abi.encode(factory.allowed(vm.envAddress("CREATOR_ADDRESS"))));
        }
        if (kind == keccak256("setBetaCap")) return keccak256(abi.encode(factory.ethCap(), factory.capUntil()));
        if (kind == keccak256("setDefaultAssets")) return keccak256(abi.encode(factory.defaultAssets()));
        return keccak256(abi.encode(safe.getOwners(), safe.getThreshold()));
    }

    /// @dev Runs the call as the Safe, checks the resulting state, and rolls it back.
    function _simulate(Call memory c) internal {
        uint256 snap = vm.snapshotState();
        vm.prank(address(safe));
        (bool ok, bytes memory ret) = c.to.call(c.data);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(ret, 32), mload(ret))
            }
        }
        require(_state(c.kind) == c.expected, "simulated state differs");
        vm.revertToState(snap);
    }

    function _collect(bytes32 h, bytes[] memory sigs) internal view returns (bytes memory packed) {
        address[] memory signers;
        (packed, signers) = SafeV141.sortSignatures(h, sigs);
        require(signers.length >= safe.getThreshold(), "fewer signatures than the threshold");
        address[] memory owners = safe.getOwners();
        for (uint256 i; i < signers.length; ++i) {
            bool isOwner;
            for (uint256 j; j < owners.length; ++j) {
                if (owners[j] == signers[i]) isOwner = true;
            }
            require(isOwner, "a signature is not from an owner of this Safe (wrong hash or nonce?)");
        }
    }
}
