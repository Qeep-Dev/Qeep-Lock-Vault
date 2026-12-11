// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {QVault} from "../src/QVault.sol";
import {Action, QSig} from "../src/QTypes.sol";
import {WotsVerifier} from "../src/WotsVerifier.sol";
import {QKeySigner} from "./helpers/QKeySigner.sol";

contract VerifierHarness {
    function computeRoot(
        bytes32 pubSeed,
        bytes32 digest,
        uint256 leaf,
        bytes32[67] calldata sig,
        bytes32[10] calldata proof
    ) external pure returns (bytes32) {
        return WotsVerifier.computeRoot(pubSeed, digest, leaf, sig, proof);
    }
}

/// Cross-language parity with the SDK vectors (AC-05, AC-06, AC-08; EV-05).
contract VectorsTest is Test {
    VerifierHarness h = new VerifierHarness();
    QVault impl = new QVault();
    string json;

    function setUp() public {
        json = vm.readFile("../packages/sdk/test-vectors/actions.json");
    }

    function test_treeRootsMatchSdk() public {
        QKeySigner a = new QKeySigner("a");
        QKeySigner b = new QKeySigner("b");
        assertEq(a.root(), a.vectorRoot());
        assertEq(b.root(), b.vectorRoot());
        assertTrue(a.root() != b.root());
    }

    function _key(uint256 i, string memory f) internal pure returns (string memory) {
        return string.concat(".cases[", vm.toString(i), "].", f);
    }

    function _action(uint256 i) internal view returns (Action memory a) {
        a.domainTag = keccak256("QEEP.v1");
        a.chainId = vm.parseJsonUint(json, _key(i, "action.chainId"));
        a.vault = vm.parseJsonAddress(json, _key(i, "action.vault"));
        a.nonce = uint64(vm.parseJsonUint(json, _key(i, "action.nonce")));
        a.requestEpoch = uint64(vm.parseJsonUint(json, _key(i, "action.requestEpoch")));
        a.keyEpoch = uint64(vm.parseJsonUint(json, _key(i, "action.keyEpoch")));
        a.actionType = uint8(vm.parseJsonUint(json, _key(i, "action.actionType")));
        a.asset = vm.parseJsonAddress(json, _key(i, "action.asset"));
        a.to = vm.parseJsonAddress(json, _key(i, "action.to"));
        a.amount = vm.parseJsonUint(json, _key(i, "action.amount"));
        a.delay = uint64(vm.parseJsonUint(json, _key(i, "action.delay")));
        a.ref = vm.parseJsonUint(json, _key(i, "action.ref"));
        a.dataHash = vm.parseJsonBytes32(json, _key(i, "action.dataHash"));
        a.validUntil = uint64(vm.parseJsonUint(json, _key(i, "action.validUntil")));
    }

    function test_digestsAndSignaturesMatchSdk() public {
        bytes32 root = vm.parseJsonBytes32(json, ".root");
        bytes32 pubSeed = vm.parseJsonBytes32(json, ".pubSeed");
        QKeySigner signer = new QKeySigner("a");
        for (uint256 i; i < 8; ++i) {
            Action memory a = _action(i);
            bytes32 digest = vm.parseJsonBytes32(json, _key(i, "digest"));
            assertEq(abi.encode(a), vm.parseJsonBytes(json, _key(i, "encoded")), "encoding");
            assertEq(impl.hashAction(a), digest, "digest");
            uint256 leaf = vm.parseJsonUint(json, _key(i, "leafIndex"));
            bytes32[] memory s = vm.parseJsonBytes32Array(json, _key(i, "sig"));
            bytes32[] memory p = vm.parseJsonBytes32Array(json, _key(i, "proof"));
            bytes32[67] memory sig;
            bytes32[10] memory proof;
            for (uint256 j; j < 67; ++j) {
                sig[j] = s[j];
            }
            for (uint256 j; j < 10; ++j) {
                proof[j] = p[j];
            }
            assertEq(h.computeRoot(pubSeed, digest, leaf, sig, proof), root, "root");
            // The Solidity test signer produces the identical signature.
            assertEq(keccak256(abi.encode(signer.signDigest(digest, uint32(leaf)))), keccak256(abi.encode(sig)), "sig");
        }
    }

    /// AC-06: one flipped bit in the signature, proof, leaf index, or digest never verifies.
    function testFuzz_bitFlipRejected(uint8 which, uint16 pos, uint8 bit) public {
        bytes32 root = vm.parseJsonBytes32(json, ".root");
        bytes32 pubSeed = vm.parseJsonBytes32(json, ".pubSeed");
        bytes32 digest = vm.parseJsonBytes32(json, _key(0, "digest"));
        uint256 leaf = vm.parseJsonUint(json, _key(0, "leafIndex"));
        bytes32[] memory s = vm.parseJsonBytes32Array(json, _key(0, "sig"));
        bytes32[] memory p = vm.parseJsonBytes32Array(json, _key(0, "proof"));
        bytes32[67] memory sig;
        bytes32[10] memory proof;
        for (uint256 j; j < 67; ++j) {
            sig[j] = s[j];
        }
        for (uint256 j; j < 10; ++j) {
            proof[j] = p[j];
        }
        bytes32 mask = bytes32(uint256(1) << bit);
        which = which % 4;
        if (which == 0) sig[pos % 67] ^= mask;
        else if (which == 1) proof[pos % 10] ^= mask;
        else if (which == 2) leaf ^= uint256(1) << (bit % 10);
        else digest ^= mask;
        assertTrue(h.computeRoot(pubSeed, digest, leaf, sig, proof) != root);
    }
}
