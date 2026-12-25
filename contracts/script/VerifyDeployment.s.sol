// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/Script.sol";
import {GuardedScript} from "./GuardedScript.sol";
import {SafeV141} from "./SafeV141.sol";
import {QVault} from "../src/QVault.sol";
import {QVaultFactory} from "../src/QVaultFactory.sol";
import {InitParams, IQErrors} from "../src/QTypes.sol";

/// @notice Read-only check of a deployed factory against this source tree and the expected configuration.
/// Env: FACTORY_ADDRESS, SAFE_ADDRESS, EXPECTED_GATE, EXPECTED_ETH_CAP_WEI, EXPECTED_CAP_UNTIL.
contract VerifyDeployment is GuardedScript {
    function run() external {
        _guardChain();
        require(!_isBroadcast(), "read-only script: remove --broadcast");
        QVaultFactory f = QVaultFactory(vm.envAddress("FACTORY_ADDRESS"));
        address owner = vm.envAddress("SAFE_ADDRESS");
        address impl = f.implementation();

        require(impl == vm.computeCreateAddress(address(f), 1), "implementation was not created by the factory");
        require(
            keccak256(impl.code) == keccak256(vm.getDeployedCode("QVault.sol:QVault")),
            "QVault bytecode differs from this build"
        );
        require(
            keccak256(_maskAddress(address(f).code, impl))
                == keccak256(vm.getDeployedCode("QVaultFactory.sol:QVaultFactory")),
            "QVaultFactory bytecode differs from this build"
        );
        console2.log("bytecode:          factory and implementation match this build");

        InitParams memory p;
        try QVault(payable(impl)).initialize(p) {
            revert("the implementation can be initialized");
        } catch (bytes memory err) {
            require(bytes4(err) == IQErrors.AlreadyInitialized.selector, "unexpected initialize error");
        }

        (address[] memory owners, uint256 threshold) = SafeV141.check(owner, 2, block.chainid == MAINNET);
        require(owners.length == 3 && threshold == 2, "the Safe is not 2-of-3");
        require(f.owner() == owner && f.pendingOwner() == address(0), "factory owner differs");
        require(f.betaGate() == vm.envBool("EXPECTED_GATE"), "beta gate differs");
        require(f.ethCap() == vm.envUint("EXPECTED_ETH_CAP_WEI"), "ETH cap differs");
        require(f.capUntil() == vm.envUint("EXPECTED_CAP_UNTIL"), "cap expiry differs");

        if (f.betaGate()) {
            vm.prank(address(uint160(uint256(keccak256("QEEP.outsider")))));
            try f.createVault(
                bytes32(uint256(1)), bytes32(uint256(2)), address(3), address(0), 1 hours, new address[](0)
            ) {
                revert("a wallet outside the allowlist can create a vault");
            } catch (bytes memory err) {
                require(bytes4(err) == IQErrors.NotAllowed.selector, "unexpected createVault error");
            }
            console2.log("gate:              ON, a wallet outside the allowlist is refused");
        } else {
            console2.log("gate:              OFF, anyone can create a vault");
        }
        console2.log("factory:          ", address(f));
        console2.log("implementation:   ", impl);
        console2.log("owner (Safe):     ", owner);
        for (uint256 i; i < owners.length; ++i) {
            console2.log("Safe owner:       ", owners[i]);
        }
        console2.log("ETH cap (wei):    ", f.ethCap());
        console2.log("cap until (unix): ", f.capUntil());
        address[] memory assets = f.defaultAssets();
        console2.log("default assets:   ", assets.length);
        for (uint256 i; i < assets.length; ++i) {
            console2.log("asset:            ", assets[i]);
        }
        console2.log("VERIFIED");
    }

    /// @dev Zeroes every 32-byte word that holds `a`, which is how the compiler leaves immutables before deployment.
    function _maskAddress(bytes memory code, address a) internal pure returns (bytes memory) {
        bytes32 want = bytes32(uint256(uint160(a)));
        for (uint256 i = 32; i <= code.length; ++i) {
            bytes32 w;
            assembly ("memory-safe") {
                w := mload(add(code, i))
            }
            if (w == want) {
                assembly ("memory-safe") {
                    mstore(add(code, i), 0)
                }
            }
        }
        return code;
    }
}
