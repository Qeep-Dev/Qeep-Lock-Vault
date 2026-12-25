// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Minimal Safe v1.4.1 interface.
interface ISafe {
    function VERSION() external view returns (string memory);
    function getOwners() external view returns (address[] memory);
    function getThreshold() external view returns (uint256);
    function nonce() external view returns (uint256);
    function getStorageAt(uint256 offset, uint256 length) external view returns (bytes memory);
    function getModulesPaginated(address start, uint256 pageSize)
        external
        view
        returns (address[] memory array, address next);
    function swapOwner(address prevOwner, address oldOwner, address newOwner) external;
    function setup(
        address[] calldata owners,
        uint256 threshold,
        address to,
        bytes calldata data,
        address fallbackHandler,
        address paymentToken,
        uint256 payment,
        address payable paymentReceiver
    ) external;
    function getTransactionHash(
        address to,
        uint256 value,
        bytes calldata data,
        uint8 operation,
        uint256 safeTxGas,
        uint256 baseGas,
        uint256 gasPrice,
        address gasToken,
        address refundReceiver,
        uint256 _nonce
    ) external view returns (bytes32);
    function execTransaction(
        address to,
        uint256 value,
        bytes calldata data,
        uint8 operation,
        uint256 safeTxGas,
        uint256 baseGas,
        uint256 gasPrice,
        address gasToken,
        address payable refundReceiver,
        bytes memory signatures
    ) external payable returns (bool success);
}

interface ISafeProxyFactory {
    function createProxyWithNonce(address singleton, bytes memory initializer, uint256 saltNonce)
        external
        returns (address proxy);
    function proxyCreationCode() external pure returns (bytes memory);
}

/// @notice Canonical Safe v1.4.1 addresses and code hashes, and the checks the deployment scripts run on a Safe.
/// Checked with read-only calls on chain 4663 on December 25, 2026.
library SafeV141 {
    address internal constant SAFE_L2_SINGLETON = 0x29fcB43b46531BcA003ddC8FCB67FFE91900C762;
    address internal constant SAFE_PROXY_FACTORY = 0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67;
    address internal constant SAFE_FALLBACK_HANDLER = 0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99;

    bytes32 internal constant SAFE_L2_SINGLETON_CODEHASH =
        0xb1f926978a0f44a2c0ec8fe822418ae969bd8c3f18d61e5103100339894f81ff;
    bytes32 internal constant SAFE_PROXY_FACTORY_CODEHASH =
        0x50c3cdc4074750a7a974204a716c999edd37482f907608d960b2b025ee0b3317;
    bytes32 internal constant SAFE_FALLBACK_HANDLER_CODEHASH =
        0x7c6007a5d711cea8dfd5d91f5940ec29c7f200fe511eb1fc1397b367af3c42f9;
    /// @dev Runtime of every proxy created by SafeProxyFactory 1.4.1 (171 bytes).
    bytes32 internal constant SAFE_PROXY_RUNTIME_CODEHASH =
        0xd7d408ebcd99b2b70be43e20253d6d92a8ea8fab29bd3be7f55b10032331fb4c;

    address internal constant SENTINEL = address(0x1);
    /// @dev keccak256("guard_manager.guard.address")
    uint256 internal constant GUARD_SLOT = 0x4a204f620c8c5ccdca3fd54d003badd85ba500436a431f0cbda4f558c93c34c8;

    /// @notice The testnet deployer and the testnet factory owner. Testnet keys hold no role on mainnet.
    function isTestnetKey(address a) internal pure returns (bool) {
        return a == 0x632a6495befc54Eee6C569C9f56127a4321Cf223 || a == 0x0Ed9587B64265a751656bEA4bC115be747fdc721;
    }

    /// @notice An owner must be a plain account: code or an EIP-7702 delegation could approve Safe transactions
    /// without the private key.
    function isPlainOwner(address a) internal view returns (bool) {
        return a != address(0) && a.code.length == 0 && !isTestnetKey(a);
    }

    function _word(address safe, uint256 slot) private view returns (bytes32) {
        bytes memory w = ISafe(safe).getStorageAt(slot, 1);
        require(w.length == 32, "safe: malformed getStorageAt");
        return bytes32(w);
    }

    /// @notice Reverts unless `safe` is a canonical Safe v1.4.1 proxy with threshold >= `minThreshold`, no modules, and
    /// no guard. `strictOwners` also requires every owner to be a plain account.
    function check(address safe, uint256 minThreshold, bool strictOwners)
        internal
        view
        returns (address[] memory owners, uint256 threshold)
    {
        require(safe.code.length > 0, "safe: no code");
        require(safe.codehash == SAFE_PROXY_RUNTIME_CODEHASH, "safe: not canonical SafeProxy 1.4.1");
        require(address(uint160(uint256(_word(safe, 0)))) == SAFE_L2_SINGLETON, "safe: not a SafeL2 1.4.1 proxy");
        require(SAFE_L2_SINGLETON.codehash == SAFE_L2_SINGLETON_CODEHASH, "safe: singleton codehash differs");
        require(keccak256(bytes(ISafe(safe).VERSION())) == keccak256("1.4.1"), "safe: VERSION");
        owners = ISafe(safe).getOwners();
        threshold = ISafe(safe).getThreshold();
        require(threshold >= minThreshold, "safe: threshold below minimum");
        (address[] memory modules,) = ISafe(safe).getModulesPaginated(SENTINEL, 10);
        require(modules.length == 0, "safe: module enabled (bypasses threshold)");
        require(_word(safe, GUARD_SLOT) == bytes32(0), "safe: guard set");
        if (strictOwners) {
            for (uint256 i; i < owners.length; ++i) {
                require(isPlainOwner(owners[i]), "safe: an owner has code or is a testnet key");
            }
        }
    }

    /// @notice Recovers the signer of each 65-byte signature (`cast wallet sign --no-hash`), sorts by signer address as
    /// `execTransaction` requires, and concatenates.
    function sortSignatures(bytes32 safeTxHash, bytes[] memory sigs)
        internal
        pure
        returns (bytes memory packed, address[] memory signers)
    {
        uint256 n = sigs.length;
        signers = new address[](n);
        for (uint256 i; i < n; ++i) {
            require(sigs[i].length == 65, "sig: must be 65 bytes");
            bytes memory s = sigs[i];
            bytes32 r_;
            bytes32 s_;
            uint8 v;
            assembly {
                r_ := mload(add(s, 32))
                s_ := mload(add(s, 64))
                v := byte(0, mload(add(s, 96)))
            }
            require(v == 27 || v == 28, "sig: v must be 27/28");
            address signer = ecrecover(safeTxHash, v, r_, s_);
            require(signer != address(0), "sig: invalid");
            signers[i] = signer;
        }
        for (uint256 i = 1; i < n; ++i) {
            address a = signers[i];
            bytes memory sa = sigs[i];
            uint256 j = i;
            while (j > 0 && signers[j - 1] > a) {
                signers[j] = signers[j - 1];
                sigs[j] = sigs[j - 1];
                --j;
            }
            signers[j] = a;
            sigs[j] = sa;
        }
        for (uint256 i; i < n; ++i) {
            if (i > 0) require(signers[i] != signers[i - 1], "sig: duplicate signer");
            packed = bytes.concat(packed, sigs[i]);
        }
    }
}
