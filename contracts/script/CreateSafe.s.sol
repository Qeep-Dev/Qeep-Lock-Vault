// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/Script.sol";
import {GuardedScript} from "./GuardedScript.sol";
import {SafeV141, ISafe, ISafeProxyFactory} from "./SafeV141.sol";

/// @notice Creates the factory owner: a Safe v1.4.1 (SafeL2) from the canonical SafeProxyFactory. Mainnet accepts only
/// a 2-of-3 Safe with plain accounts as owners.
/// Env: SAFE_OWNERS (comma-separated), SAFE_THRESHOLD, SAFE_SALT_NONCE; EXPECTED_SAFE_ADDRESS for a mainnet broadcast.
contract CreateSafe is GuardedScript {
    function run() external returns (address safe) {
        _guardChain();
        _requireSender();
        address[] memory owners = vm.envAddress("SAFE_OWNERS", ",");
        uint256 threshold = vm.envUint("SAFE_THRESHOLD");
        uint256 saltNonce = vm.envUint("SAFE_SALT_NONCE");

        require(threshold >= 1 && threshold <= owners.length, "invalid SAFE_THRESHOLD");
        for (uint256 i; i < owners.length; ++i) {
            require(
                owners[i] != address(0) && owners[i].code.length == 0,
                "owner must be a plain EOA (no code, no EIP-7702 delegation)"
            );
            for (uint256 j; j < i; ++j) {
                require(owners[i] != owners[j], "duplicate owner");
            }
        }
        if (block.chainid == MAINNET) {
            require(owners.length == 3 && threshold == 2, "mainnet: the Safe must be 2-of-3");
            for (uint256 i; i < owners.length; ++i) {
                require(SafeV141.isPlainOwner(owners[i]), "mainnet: an owner has code or is a testnet key");
                require(owners[i] != msg.sender, "mainnet: the deployer must not be an owner");
            }
        }
        require(
            SafeV141.SAFE_L2_SINGLETON.codehash == SafeV141.SAFE_L2_SINGLETON_CODEHASH,
            "SafeL2 singleton not canonical on this chain"
        );
        require(
            SafeV141.SAFE_PROXY_FACTORY.codehash == SafeV141.SAFE_PROXY_FACTORY_CODEHASH,
            "SafeProxyFactory not canonical on this chain"
        );
        require(
            SafeV141.SAFE_FALLBACK_HANDLER.codehash == SafeV141.SAFE_FALLBACK_HANDLER_CODEHASH,
            "fallback handler not canonical on this chain"
        );

        bytes memory initializer = abi.encodeCall(
            ISafe.setup,
            (owners, threshold, address(0), "", SafeV141.SAFE_FALLBACK_HANDLER, address(0), 0, payable(address(0)))
        );
        address predicted = _predict(initializer, saltNonce);
        require(predicted.code.length == 0, "a Safe already exists at the predicted address");
        address pinned = vm.envOr("EXPECTED_SAFE_ADDRESS", address(0));
        require(pinned == address(0) || pinned == predicted, "predicted Safe differs from EXPECTED_SAFE_ADDRESS");
        require(
            block.chainid != MAINNET || !_isBroadcast() || pinned != address(0),
            "mainnet broadcast: set EXPECTED_SAFE_ADDRESS from the dry run"
        );

        vm.startBroadcast();
        safe = ISafeProxyFactory(SafeV141.SAFE_PROXY_FACTORY)
            .createProxyWithNonce(SafeV141.SAFE_L2_SINGLETON, initializer, saltNonce);
        vm.stopBroadcast();

        require(safe == predicted, "Safe address != prediction");
        (address[] memory got, uint256 th) = SafeV141.check(safe, threshold, false);
        require(th == threshold && got.length == owners.length, "Safe setup mismatch");
        _banner();
        console2.log("Safe:             ", safe);
        console2.log("threshold:        ", th);
        for (uint256 i; i < got.length; ++i) {
            console2.log("owner:            ", got[i]);
        }
    }

    function _predict(bytes memory initializer, uint256 saltNonce) internal view returns (address) {
        bytes32 salt = keccak256(abi.encodePacked(keccak256(initializer), saltNonce));
        bytes memory deploymentData = abi.encodePacked(
            ISafeProxyFactory(SafeV141.SAFE_PROXY_FACTORY).proxyCreationCode(),
            uint256(uint160(SafeV141.SAFE_L2_SINGLETON))
        );
        return vm.computeCreate2Address(salt, keccak256(deploymentData), SafeV141.SAFE_PROXY_FACTORY);
    }
}
