// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title WotsVerifier
/// @notice WOTS+ (n = 32, w = 16, len = 67) over keccak256 with a tweakable hash, plus Merkle path
/// verification for a tree of height 10 (DR-15). Pure, no storage. Byte-identical to packages/sdk.
///
///   adrs        = uint32 type ‖ uint32 leaf ‖ uint32 chain ‖ uint32 step ‖ 16 zero bytes
///   F(x)        = keccak256(pubSeed ‖ adrs(CHAIN, leaf, i, step) ‖ x)
///   leaf        = keccak256(pubSeed ‖ adrs(LEAF, leaf, 0, 0) ‖ pk_0 ‖ … ‖ pk_66)
///   node        = keccak256(pubSeed ‖ adrs(NODE, parentIndex, parentLevel, 0) ‖ left ‖ right)
///   digits      = 64 nibbles of the digest (most significant first) ‖ checksum Σ(15 − d) as 3 nibbles
library WotsVerifier {
    uint256 private constant ADRS_CHAIN = 0;
    uint256 private constant ADRS_LEAF = 1;
    uint256 private constant ADRS_NODE = 2;
    uint256 private constant LEN = 67;
    uint256 private constant HEIGHT = 10;

    /// @notice Root implied by a signature and its Merkle path. Compare with the active root.
    function computeRoot(
        bytes32 pubSeed,
        bytes32 digest,
        uint256 leafIndex,
        bytes32[67] calldata sig,
        bytes32[10] calldata proof
    ) internal pure returns (bytes32) {
        return climb(pubSeed, leafIndex, leafFromSig(pubSeed, digest, leafIndex, sig), proof);
    }

    function leafFromSig(bytes32 pubSeed, bytes32 digest, uint256 leafIndex, bytes32[67] calldata sig)
        internal
        pure
        returns (bytes32 leaf)
    {
        // buf = pubSeed ‖ adrs(LEAF) ‖ pk_0 … pk_66 (2,208 bytes); chains are hashed in a 96-byte scratch area after it.
        bytes memory buf = new bytes(64 + LEN * 32);
        uint256 csum;
        assembly ("memory-safe") {
            mstore(add(buf, 0x20), pubSeed)
            mstore(add(buf, 0x40), or(shl(224, ADRS_LEAF), shl(192, leafIndex)))
        }
        for (uint256 i; i < LEN; ++i) {
            uint256 d;
            if (i < 64) {
                d = (uint256(digest) >> (252 - 4 * i)) & 15;
                csum += 15 - d;
            } else if (i == 64) {
                d = (csum >> 8) & 15;
            } else if (i == 65) {
                d = (csum >> 4) & 15;
            } else {
                d = csum & 15;
            }
            bytes32 x = sig[i];
            uint256 base = (ADRS_CHAIN << 224) | (leafIndex << 192) | (i << 160);
            assembly ("memory-safe") {
                let m := mload(0x40) // scratch beyond the free pointer, not allocated
                mstore(m, pubSeed)
                for { let s := d } lt(s, 15) { s := add(s, 1) } {
                    mstore(add(m, 0x20), or(base, shl(128, s)))
                    mstore(add(m, 0x40), x)
                    x := keccak256(m, 0x60)
                }
                mstore(add(buf, add(0x60, mul(i, 0x20))), x)
            }
        }
        assembly ("memory-safe") {
            leaf := keccak256(add(buf, 0x20), mload(buf))
        }
    }

    function climb(bytes32 pubSeed, uint256 leafIndex, bytes32 leaf, bytes32[10] calldata proof)
        internal
        pure
        returns (bytes32 node)
    {
        node = leaf;
        uint256 idx = leafIndex;
        for (uint256 h; h < HEIGHT; ++h) {
            bytes32 sib = proof[h];
            uint256 parent = idx >> 1;
            uint256 a = (ADRS_NODE << 224) | (parent << 192) | ((h + 1) << 160);
            bool right = idx & 1 == 1;
            assembly ("memory-safe") {
                let m := mload(0x40)
                mstore(m, pubSeed)
                mstore(add(m, 0x20), a)
                switch right
                case 1 {
                    mstore(add(m, 0x40), sib)
                    mstore(add(m, 0x60), node)
                }
                default {
                    mstore(add(m, 0x40), node)
                    mstore(add(m, 0x60), sib)
                }
                node := keccak256(m, 0x80)
            }
            idx = parent;
        }
    }
}
