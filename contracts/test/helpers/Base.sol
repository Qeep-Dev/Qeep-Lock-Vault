// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {QVault} from "../../src/QVault.sol";
import {QVaultFactory} from "../../src/QVaultFactory.sol";
import {QConst, QSig, Action, ActionType, ChangeKind, Request, IQVaultEvents, IQErrors} from "../../src/QTypes.sol";
import {QKeySigner} from "./QKeySigner.sol";
import {MockERC20} from "../mocks/Tokens.sol";

abstract contract Base is Test, IQVaultEvents, IQErrors {
    QKeySigner internal keyA;
    QKeySigner internal keyB;
    QVaultFactory internal factory;
    QVault internal vault;
    MockERC20 internal token;

    address internal operator = makeAddr("operator");
    address internal creator = makeAddr("creatorEOA");
    address internal backup = makeAddr("backup");
    address internal cancelAddr = makeAddr("cancelOnly");
    address internal tk1 = makeAddr("timekeeper1");
    address internal tk2 = makeAddr("timekeeper2");
    address internal anyone = makeAddr("anyone");
    address internal attacker = makeAddr("attacker");
    address internal dest = makeAddr("destination");

    uint64 internal constant DRIP = 1 days;
    uint32 internal nextLeaf;
    QKeySigner internal activeKey;

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        keyA = new QKeySigner("a");
        token = new MockERC20("EXM");
        factory = _newFactory();
        vault = _createVault(keyA);
        activeKey = keyA;
        vm.deal(address(vault), 10 ether);
        token.mint(address(vault), 1_000e18);
    }

    /// Open factory without a cap. A root creates one vault per factory (DR-72), so tests that need a second vault
    /// from the same test key deploy another factory first.
    function _newFactory() internal returns (QVaultFactory) {
        address[] memory defaults = new address[](1);
        defaults[0] = address(token);
        return new QVaultFactory(operator, defaults, false, 0, 0);
    }

    function _createVault(QKeySigner k) internal returns (QVault v) {
        address[] memory tks = new address[](2);
        tks[0] = tk1;
        tks[1] = tk2;
        (bytes32 r, bytes32 ps) = (k.root(), k.pubSeed());
        vm.prank(creator);
        v = QVault(payable(factory.createVault(r, ps, backup, cancelAddr, DRIP, tks)));
    }

    // ---- action builders (context read from chain, DR-04) ----

    function _ctx(ActionType t) internal view returns (Action memory a) {
        (uint256 chainId, address v, uint64 n, uint64 re, uint64 ke) = vault.actionContext();
        a.domainTag = QConst.DOMAIN_TAG;
        a.chainId = chainId;
        a.vault = v;
        a.nonce = n;
        a.requestEpoch = re;
        a.keyEpoch = ke;
        a.actionType = uint8(t);
        a.validUntil = uint64(block.timestamp + 1 hours);
    }

    function _sign(Action memory a) internal returns (QSig memory q) {
        q = activeKey.sign(a, nextLeaf++);
    }

    function _requestAction(address asset, address to, uint256 amount, uint64 delay)
        internal
        view
        returns (Action memory a)
    {
        a = _ctx(ActionType.REQUEST);
        a.asset = asset;
        a.to = to;
        a.amount = amount;
        a.delay = delay;
    }

    function _request(address asset, uint256 amount) internal returns (uint256 id) {
        Action memory a = _requestAction(asset, dest, amount, DRIP);
        id = vault.requestWithdraw(asset, dest, amount, DRIP, _sign(a));
    }

    function _cancelQ(uint256 id) internal {
        Action memory a = _ctx(ActionType.CANCEL);
        a.ref = id;
        vault.cancel(id, _sign(a));
    }

    function _spill() internal {
        vault.spill(_sign(_ctx(ActionType.SPILL)));
    }

    function _queue(ChangeKind kind, bytes memory data) internal {
        Action memory a = _ctx(ActionType.QUEUE_CHANGE);
        a.ref = uint8(kind);
        a.dataHash = keccak256(data);
        vault.queueChange(uint8(kind), data, _sign(a));
    }

    function _cancelChangeQ(ChangeKind kind) internal {
        Action memory a = _ctx(ActionType.CANCEL_CHANGE);
        a.ref = uint8(kind);
        vault.cancelChange(uint8(kind), _sign(a));
    }

    function _addAsset(address t) internal {
        Action memory a = _ctx(ActionType.ADD_ASSET);
        a.asset = t;
        vault.addAsset(t, _sign(a));
    }

    function _status(uint256 id) internal view returns (uint8) {
        return vault.request(id).status;
    }
}
