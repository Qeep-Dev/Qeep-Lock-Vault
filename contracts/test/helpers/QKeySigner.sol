// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Vm} from "forge-std/Vm.sol";
import {QSig, Action} from "../../src/QTypes.sol";

/// @notice Test-only WOTS+ signer. Loads the public leaves of a PUBLIC TEST SEED from the SDK vectors
/// (packages/sdk/test-vectors), rebuilds the Merkle tree, and signs with the same derivation as the SDK.
/// Proves cross-language parity: the rebuilt root must equal the root the SDK wrote (EV-05).
contract QKeySigner {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    bytes32 public seed;
    bytes32 public pubSeed;
    bytes32 public root;
    bytes32 public vectorRoot;
    bytes32[][] private levels;

    constructor(string memory name) {
        string memory json = vm.readFile(string.concat("../packages/sdk/test-vectors/qkey-", name, ".json"));
        seed = vm.parseJsonBytes32(json, ".seed");
        pubSeed = vm.parseJsonBytes32(json, ".pubSeed");
        vectorRoot = vm.parseJsonBytes32(json, ".root");
        bytes32[] memory level = vm.parseJsonBytes32Array(json, ".leaves");
        require(level.length == 1024, "leaves");
        levels.push(level);
        for (uint256 h = 1; h <= 10; ++h) {
            bytes32[] memory next = new bytes32[](level.length / 2);
            for (uint256 j; j < next.length; ++j) {
                next[j] = node(h, j, level[2 * j], level[2 * j + 1]);
            }
            levels.push(next);
            level = next;
        }
        root = level[0];
    }

    function adrs(uint256 t, uint256 leaf, uint256 chain_, uint256 step) internal pure returns (bytes32) {
        return bytes32((t << 224) | (leaf << 192) | (chain_ << 160) | (step << 128));
    }

    function node(uint256 level, uint256 index, bytes32 l, bytes32 r) internal view returns (bytes32) {
        return keccak256(abi.encodePacked(pubSeed, adrs(2, index, level, 0), l, r));
    }

    function digits(bytes32 digest) public pure returns (uint256[67] memory d) {
        uint256 csum;
        for (uint256 i; i < 64; ++i) {
            d[i] = (uint256(digest) >> (252 - 4 * i)) & 15;
            csum += 15 - d[i];
        }
        d[64] = (csum >> 8) & 15;
        d[65] = (csum >> 4) & 15;
        d[66] = csum & 15;
    }

    function signDigest(bytes32 digest, uint32 leaf) public view returns (bytes32[67] memory sig) {
        uint256[67] memory d = digits(digest);
        for (uint256 i; i < 67; ++i) {
            bytes32 x = keccak256(abi.encodePacked("QEEP.sk", seed, leaf, uint32(i)));
            for (uint256 s; s < d[i]; ++s) {
                x = keccak256(abi.encodePacked(pubSeed, adrs(0, leaf, i, s), x));
            }
            sig[i] = x;
        }
    }

    function proofOf(uint32 leaf) public view returns (bytes32[10] memory p) {
        uint256 idx = leaf;
        for (uint256 h; h < 10; ++h) {
            p[h] = levels[h][idx ^ 1];
            idx >>= 1;
        }
    }

    function sign(Action memory a, uint32 leaf) public view returns (QSig memory q) {
        q.leafIndex = leaf;
        q.validUntil = a.validUntil;
        q.sig = signDigest(keccak256(abi.encode(a)), leaf);
        q.proof = proofOf(leaf);
    }
}
