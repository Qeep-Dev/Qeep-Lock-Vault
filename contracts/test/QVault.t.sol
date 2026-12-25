// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base} from "./helpers/Base.sol";
import {QKeySigner} from "./helpers/QKeySigner.sol";
import {QVault} from "../src/QVault.sol";
import {QVaultFactory} from "../src/QVaultFactory.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {
    QConst,
    QSig,
    Action,
    ActionType,
    ChangeKind,
    Config,
    InitParams,
    Request,
    RequestStatus
} from "../src/QTypes.sol";
import {
    MockERC20,
    FeeToken,
    NoReturnToken,
    StockTokenMock,
    ReentrantToken,
    RejectingReceiver,
    GasBombToken,
    BalanceBombToken,
    ReturnBombToken,
    RevertingToken,
    FalseToken
} from "./mocks/Tokens.sol";

contract FactoryTest is Base {
    /// AC-01
    function test_createInitializesAndEmits() public {
        factory = _newFactory();
        address[] memory tks = new address[](1);
        tks[0] = tk1;
        vm.expectEmit(false, true, true, true, address(factory));
        emit QVaultFactory.VaultCreated(
            address(0), keyA.root(), creator, backup, cancelAddr, 2 hours, tks, keyA.pubSeed()
        );
        (bytes32 r, bytes32 ps) = (keyA.root(), keyA.pubSeed());
        vm.prank(creator);
        QVault v = QVault(payable(factory.createVault(r, ps, backup, cancelAddr, 2 hours, tks)));
        Config memory c = v.currentConfig();
        assertEq(c.root, keyA.root());
        assertEq(c.pubSeed, keyA.pubSeed());
        assertEq(c.backup, backup);
        assertEq(c.cancelAddr, cancelAddr);
        assertEq(c.defaultDrip, 2 hours);
        assertEq(c.timekeepers.length, 1);
        assertEq(c.assets.length, 2);
        assertEq(c.assets[0], address(0));
        assertEq(c.assets[1], address(token));
        assertEq(v.factory(), address(factory));
    }

    function test_initializeTwiceReverts() public {
        InitParams memory p;
        vm.expectRevert(AlreadyInitialized.selector);
        vault.initialize(p);
        QVault impl = QVault(payable(factory.implementation()));
        vm.expectRevert(AlreadyInitialized.selector);
        impl.initialize(p);
    }

    /// AC-02
    function test_invalidParamsRevert() public {
        factory = _newFactory();
        address[] memory none = new address[](0);
        bytes32 r = keyA.root();
        bytes32 ps = keyA.pubSeed();
        vm.expectRevert(InvalidParams.selector);
        factory.createVault(r, ps, address(0), cancelAddr, DRIP, none);
        vm.expectRevert(InvalidParams.selector);
        factory.createVault(r, ps, backup, cancelAddr, 1 hours - 1, none);
        vm.expectRevert(InvalidParams.selector);
        factory.createVault(r, ps, backup, cancelAddr, 7 days + 1, none);
        vm.expectRevert(InvalidParams.selector);
        factory.createVault(r, ps, backup, backup, DRIP, none);
        vm.expectRevert(InvalidParams.selector);
        factory.createVault(bytes32(0), ps, backup, cancelAddr, DRIP, none);
        vm.expectRevert(InvalidParams.selector);
        factory.createVault(r, bytes32(0), backup, cancelAddr, DRIP, none);
        address[] memory four = new address[](4);
        for (uint256 i; i < 4; ++i) {
            four[i] = address(uint160(100 + i));
        }
        vm.expectRevert(InvalidParams.selector);
        factory.createVault(r, ps, backup, cancelAddr, DRIP, four);
        address[] memory dup = new address[](2);
        dup[0] = tk1;
        dup[1] = tk1;
        vm.expectRevert(InvalidParams.selector);
        factory.createVault(r, ps, backup, cancelAddr, DRIP, dup);
        address[] memory zero = new address[](1);
        vm.expectRevert(InvalidParams.selector);
        factory.createVault(r, ps, backup, cancelAddr, DRIP, zero);
        // bounds are inclusive; no cancel-only address is allowed
        factory.createVault(r, ps, backup, address(0), 1 hours, none);
        factory = _newFactory();
        factory.createVault(r, ps, backup, cancelAddr, 7 days, none);
    }

    function test_betaGateAndOwnerPowers() public {
        factory = _newFactory();
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        factory.setBetaGate(true);
        vm.prank(operator);
        factory.setBetaGate(true);
        address[] memory none = new address[](0);
        (bytes32 r, bytes32 ps) = (keyA.root(), keyA.pubSeed());
        vm.prank(creator);
        vm.expectRevert(NotAllowed.selector);
        factory.createVault(r, ps, backup, cancelAddr, DRIP, none);
        vm.prank(operator);
        factory.setAllowed(creator, true);
        vm.prank(creator);
        factory.createVault(r, ps, backup, cancelAddr, DRIP, none);
    }

    /// Gate and cap are in force from the deployment transaction, before any owner call.
    function test_constructorSetsGateAndCap() public {
        uint64 until = uint64(block.timestamp + 180 days);
        vm.expectEmit(true, true, true, true);
        emit QVaultFactory.BetaGateSet(true);
        vm.expectEmit(true, true, true, true);
        emit QVaultFactory.BetaCapSet(0.5 ether, until);
        factory = new QVaultFactory(operator, new address[](0), true, 0.5 ether, until);
        assertTrue(factory.betaGate());
        assertEq(factory.ethCap(), 0.5 ether);
        assertEq(factory.capUntil(), until);
        assertEq(factory.owner(), operator);
        assertEq(factory.defaultAssets().length, 0);

        address[] memory none = new address[](0);
        (bytes32 r, bytes32 ps) = (keyA.root(), keyA.pubSeed());
        vm.prank(creator);
        vm.expectRevert(NotAllowed.selector);
        factory.createVault(r, ps, backup, cancelAddr, DRIP, none);
        vm.prank(operator); // the owner has no exemption from the gate
        vm.expectRevert(NotAllowed.selector);
        factory.createVault(r, ps, backup, cancelAddr, DRIP, none);
        assertFalse(factory.rootUsed(r)); // a refused call does not use up the root

        vm.prank(operator);
        factory.setAllowed(creator, true);
        vm.prank(creator);
        QVault v = QVault(payable(factory.createVault(r, ps, backup, cancelAddr, DRIP, none)));
        assertEq(v.ethCap(), 0.5 ether);
        assertEq(v.capUntil(), until);
        vm.deal(anyone, 1 ether);
        vm.startPrank(anyone);
        (bool ok,) = address(v).call{value: 0.5 ether}("");
        assertTrue(ok);
        (ok,) = address(v).call{value: 1}("");
        assertFalse(ok);
        vm.stopPrank();
    }

    /// Go-live order: the final cap first, then the gate. Vaults created earlier keep their own cap.
    function test_goLiveSequence() public {
        uint64 until = uint64(block.timestamp + 30 days);
        factory = new QVaultFactory(operator, new address[](0), true, 0.1 ether, until);
        vm.prank(operator);
        factory.setAllowed(creator, true);
        QVault early = _createVault(keyA);
        vm.startPrank(operator);
        factory.setBetaCap(0.5 ether, until + 150 days);
        factory.setBetaGate(false);
        vm.stopPrank();
        keyB = new QKeySigner("b");
        (bytes32 r, bytes32 ps) = (keyB.root(), keyB.pubSeed());
        vm.prank(anyone); // not on the allowlist
        QVault late = QVault(payable(factory.createVault(r, ps, backup, cancelAddr, DRIP, new address[](0))));
        assertEq(early.ethCap(), 0.1 ether);
        assertEq(early.capUntil(), until);
        assertEq(late.ethCap(), 0.5 ether);
        assertEq(late.capUntil(), until + 150 days);
    }

    /// DR-72: a root creates one vault, whoever calls and whatever the other parameters are.
    function test_rootCreatesOneVault() public {
        address[] memory none = new address[](0);
        (bytes32 r, bytes32 ps) = (keyA.root(), keyA.pubSeed());
        assertTrue(factory.rootUsed(r));
        vm.startPrank(attacker);
        vm.expectRevert(RootAlreadyUsed.selector);
        factory.createVault(r, ps, attacker, address(0), 1 hours, none);
        vm.expectRevert(RootAlreadyUsed.selector);
        factory.createVault(r, keccak256("other pubSeed"), attacker, address(0), 1 hours, none);
        vm.stopPrank();
    }

    /// A failed setup rolls the mark back, so the same Q-Key can be used after fixing the input.
    function test_failedCreateKeepsRootFree() public {
        factory = _newFactory();
        address[] memory none = new address[](0);
        (bytes32 r, bytes32 ps) = (keyA.root(), keyA.pubSeed());
        vm.expectRevert(InvalidParams.selector);
        factory.createVault(r, ps, address(0), cancelAddr, DRIP, none);
        assertFalse(factory.rootUsed(r));
        factory.createVault(r, ps, backup, cancelAddr, DRIP, none);
        assertTrue(factory.rootUsed(r));
    }

    function testFuzz_ownerOnly(address caller, bool flag_, uint256 cap, uint64 until) public {
        vm.assume(caller != operator);
        bytes memory err = abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, caller);
        vm.startPrank(caller);
        vm.expectRevert(err);
        factory.setBetaGate(flag_);
        vm.expectRevert(err);
        factory.setAllowed(caller, flag_);
        vm.expectRevert(err);
        factory.setBetaCap(cap, until);
        vm.expectRevert(err);
        factory.setDefaultAssets(new address[](0));
        vm.expectRevert(err);
        factory.transferOwnership(caller);
        vm.stopPrank();
    }

    /// DR-19: changing factory defaults never touches existing vaults.
    function test_factoryOwnerCannotAffectExistingVault() public {
        MockERC20 other = new MockERC20("OTH");
        address[] memory list = new address[](1);
        list[0] = address(other);
        vm.startPrank(operator);
        factory.setDefaultAssets(list);
        factory.setBetaCap(0, type(uint64).max);
        vm.stopPrank();
        Config memory c = vault.currentConfig();
        assertEq(c.assets[1], address(token));
        vm.deal(anyone, 1 ether);
        vm.prank(anyone);
        (bool ok,) = address(vault).call{value: 1 ether}("");
        assertTrue(ok);
        assertEq(factory.defaultAssets()[0], address(other));
    }

    function test_defaultAssetValidation() public {
        address[] memory bad = new address[](1);
        bad[0] = address(0xdead); // no code
        vm.prank(operator);
        vm.expectRevert(InvalidParams.selector);
        factory.setDefaultAssets(bad);
        address[] memory dup = new address[](2);
        dup[0] = address(token);
        dup[1] = address(token);
        vm.prank(operator);
        vm.expectRevert(InvalidParams.selector);
        factory.setDefaultAssets(dup);
        address[] memory tooMany = new address[](16);
        vm.prank(operator);
        vm.expectRevert(InvalidParams.selector);
        factory.setDefaultAssets(tooMany);
    }

    /// AC-03, DR-20: ETH cap only while the beta cap is active.
    function test_ethDepositAndCap() public {
        vm.deal(anyone, 100 ether);
        vm.expectEmit(true, false, false, true, address(vault));
        emit EthReceived(anyone, 1 ether);
        vm.prank(anyone);
        (bool ok,) = address(vault).call{value: 1 ether}("");
        assertTrue(ok);

        factory = _newFactory();
        vm.prank(operator);
        factory.setBetaCap(5 ether, uint64(block.timestamp + 30 days));
        QVault capped = _createVault(keyA);
        vm.startPrank(anyone);
        (ok,) = address(capped).call{value: 5 ether}("");
        assertTrue(ok);
        vm.expectRevert(EthCapExceeded.selector);
        (ok,) = address(capped).call{value: 1}("");
        vm.stopPrank();
        vm.warp(block.timestamp + 30 days);
        vm.prank(anyone);
        (ok,) = address(capped).call{value: 1 ether}("");
        assertTrue(ok);
    }
}

contract AuthorizationTest is Base {
    /// AC-04: the creator EOA (or anyone) without a valid WOTS+ signature can do nothing.
    function test_ecdsaSenderWithoutSignatureFails() public {
        QSig memory bogus;
        bogus.validUntil = uint64(block.timestamp);
        address fresh = address(new MockERC20("X"));
        vm.startPrank(creator);
        vm.expectRevert(InvalidSignature.selector);
        vault.requestWithdraw(address(0), creator, 1, DRIP, bogus);
        vm.expectRevert(InvalidSignature.selector);
        vault.spill(bogus);
        vm.expectRevert(InvalidSignature.selector);
        vault.queueChange(uint8(ChangeKind.BACKUP), abi.encode(creator), bogus);
        vm.expectRevert(InvalidSignature.selector);
        vault.addAsset(fresh, bogus);
        vm.stopPrank();
    }

    function test_signatureFromAnotherKeyFails() public {
        keyB = new QKeySigner("b");
        Action memory a = _requestAction(address(0), dest, 1 ether, DRIP);
        QSig memory q = keyB.sign(a, 0);
        vm.expectRevert(InvalidSignature.selector);
        vault.requestWithdraw(address(0), dest, 1 ether, DRIP, q);
    }

    /// AC-08: each signed field is bound.
    function test_tamperedArgumentsFail() public {
        Action memory a = _requestAction(address(0), dest, 1 ether, DRIP);
        QSig memory q = _sign(a);
        vm.expectRevert(InvalidSignature.selector);
        vault.requestWithdraw(address(0), attacker, 1 ether, DRIP, q);
        vm.expectRevert(InvalidSignature.selector);
        vault.requestWithdraw(address(0), dest, 2 ether, DRIP, q);
        vm.expectRevert(InvalidSignature.selector);
        vault.requestWithdraw(address(token), dest, 1 ether, DRIP, q);
        vm.expectRevert(InvalidSignature.selector);
        vault.requestWithdraw(address(0), dest, 1 ether, DRIP + 1, q);
        q.validUntil += 1;
        vm.expectRevert(InvalidSignature.selector);
        vault.requestWithdraw(address(0), dest, 1 ether, DRIP, q);
        q.validUntil -= 1;
        vault.requestWithdraw(address(0), dest, 1 ether, DRIP, q);
    }

    function test_otherChainAndOtherVaultFail() public {
        factory = _newFactory();
        QVault twin = _createVault(keyA);
        Action memory a = _requestAction(address(0), dest, 1 ether, DRIP);
        QSig memory q = _sign(a);
        vm.expectRevert(InvalidSignature.selector);
        twin.requestWithdraw(address(0), dest, 1 ether, DRIP, q);
        uint256 chain = block.chainid;
        vm.chainId(chain + 1);
        vm.expectRevert(InvalidSignature.selector);
        vault.requestWithdraw(address(0), dest, 1 ether, DRIP, q);
        vm.chainId(chain);
        vault.requestWithdraw(address(0), dest, 1 ether, DRIP, q);
    }

    function test_oldNonceAndOtherActionFail() public {
        Action memory a = _ctx(ActionType.SPILL);
        QSig memory stale = keyA.sign(a, 50);
        _request(address(0), 1 ether); // nonce moves
        vm.expectRevert(InvalidSignature.selector);
        vault.spill(stale);
        // a CANCEL signature cannot be used as a SPILL
        Action memory c = _ctx(ActionType.CANCEL);
        c.ref = 0;
        QSig memory cq = keyA.sign(c, 51);
        vm.expectRevert(InvalidSignature.selector);
        vault.spill(cq);
    }

    function test_oldRequestEpochFails() public {
        Action memory a = _requestAction(address(0), dest, 1 ether, DRIP);
        QSig memory q = keyA.sign(a, 60);
        _spill(); // epoch + nonce move
        vm.expectRevert(InvalidSignature.selector);
        vault.requestWithdraw(address(0), dest, 1 ether, DRIP, q);
    }

    /// Deadline boundary: accepted at validUntil, rejected one second later.
    function test_validUntilBoundary() public {
        Action memory a = _ctx(ActionType.SPILL);
        a.validUntil = uint64(block.timestamp + 100);
        QSig memory q = _sign(a);
        vm.warp(a.validUntil + 1);
        vm.expectRevert(Expired.selector);
        vault.spill(q);
        vm.warp(a.validUntil);
        vault.spill(q);
    }

    /// AC-07: a used leaf is rejected for every action.
    function test_usedLeafRejectedForEveryAction() public {
        uint32 leaf = nextLeaf;
        _request(address(0), 1 ether);
        assertTrue(vault.isLeafUsed(leaf));
        assertEq(vault.leafBitmap(0) & 1, 1);

        Action memory a = _ctx(ActionType.SPILL);
        QSig memory q = keyA.sign(a, leaf);
        vm.expectRevert(LeafAlreadyUsed.selector);
        vault.spill(q);

        a = _ctx(ActionType.CANCEL);
        a.ref = 1;
        q = keyA.sign(a, leaf);
        vm.expectRevert(LeafAlreadyUsed.selector);
        vault.cancel(1, q);

        a = _ctx(ActionType.QUEUE_CHANGE);
        a.ref = uint8(ChangeKind.BACKUP);
        a.dataHash = keccak256(abi.encode(dest));
        q = keyA.sign(a, leaf);
        vm.expectRevert(LeafAlreadyUsed.selector);
        vault.queueChange(uint8(ChangeKind.BACKUP), abi.encode(dest), q);

        a = _requestAction(address(0), dest, 1, DRIP);
        q = keyA.sign(a, leaf);
        vm.expectRevert(LeafAlreadyUsed.selector);
        vault.requestWithdraw(address(0), dest, 1, DRIP, q);
    }

    function test_leafIndexOutOfRange() public {
        Action memory a = _ctx(ActionType.SPILL);
        QSig memory q = keyA.sign(a, 0);
        q.leafIndex = 1024;
        vm.expectRevert(InvalidLeaf.selector);
        vault.spill(q);
    }

    /// AC-10, DR-16: reserved leaves only for SPILL, CANCEL, CANCEL_CHANGE, QUEUE_CHANGE(ROOT).
    function test_reservedLeaves() public {
        uint32 r = uint32(QConst.FIRST_RESERVED_LEAF);
        Action memory a = _requestAction(address(0), dest, 1, DRIP);
        QSig memory q = keyA.sign(a, r);
        vm.expectRevert(ReservedLeaf.selector);
        vault.requestWithdraw(address(0), dest, 1, DRIP, q);

        MockERC20 t2 = new MockERC20("T2");
        a = _ctx(ActionType.ADD_ASSET);
        a.asset = address(t2);
        q = keyA.sign(a, r);
        vm.expectRevert(ReservedLeaf.selector);
        vault.addAsset(address(t2), q);

        a = _ctx(ActionType.QUEUE_CHANGE);
        a.ref = uint8(ChangeKind.BACKUP);
        a.dataHash = keccak256(abi.encode(dest));
        q = keyA.sign(a, r);
        vm.expectRevert(ReservedLeaf.selector);
        vault.queueChange(uint8(ChangeKind.BACKUP), abi.encode(dest), q);

        // allowed: cancel, root rotation, cancel change, spill
        uint256 id = _request(address(0), 1 ether);
        a = _ctx(ActionType.CANCEL);
        a.ref = id;
        vault.cancel(id, keyA.sign(a, r));

        bytes memory rootData = abi.encode(keccak256("newRoot"), keccak256("newPubSeed"));
        a = _ctx(ActionType.QUEUE_CHANGE);
        a.ref = uint8(ChangeKind.ROOT);
        a.dataHash = keccak256(rootData);
        vault.queueChange(uint8(ChangeKind.ROOT), rootData, keyA.sign(a, r + 1));

        a = _ctx(ActionType.CANCEL_CHANGE);
        a.ref = uint8(ChangeKind.ROOT);
        vault.cancelChange(uint8(ChangeKind.ROOT), keyA.sign(a, r + 2));

        vault.spill(keyA.sign(_ctx(ActionType.SPILL), 1023));
    }

    function testFuzz_signatureBitFlipRejectedOnChain(uint16 pos, uint8 bit) public {
        Action memory a = _ctx(ActionType.SPILL);
        QSig memory q = _sign(a);
        q.sig[pos % 67] ^= bytes32(uint256(1) << bit);
        vm.expectRevert(InvalidSignature.selector);
        vault.spill(q);
    }
}

contract DripTest is Base {
    /// AC-12
    function test_requestDelayBoundsAndEvent() public {
        Action memory a = _requestAction(address(0), dest, 1 ether, DRIP - 1);
        QSig memory q = _sign(a);
        vm.expectRevert(InvalidParams.selector);
        vault.requestWithdraw(address(0), dest, 1 ether, DRIP - 1, q);
        a = _requestAction(address(0), dest, 1 ether, 7 days + 1);
        q = _sign(a);
        vm.expectRevert(InvalidParams.selector);
        vault.requestWithdraw(address(0), dest, 1 ether, 7 days + 1, q);
        a = _requestAction(address(0), address(0), 1 ether, DRIP);
        q = _sign(a);
        vm.expectRevert(InvalidParams.selector);
        vault.requestWithdraw(address(0), address(0), 1 ether, DRIP, q);
        a = _requestAction(address(0), dest, 0, DRIP);
        q = _sign(a);
        vm.expectRevert(InvalidParams.selector);
        vault.requestWithdraw(address(0), dest, 0, DRIP, q);

        a = _requestAction(address(0), dest, 1 ether, 7 days);
        q = _sign(a);
        vm.expectEmit(true, true, true, true, address(vault));
        emit WithdrawRequested(1, address(0), dest, 1 ether, uint64(block.timestamp + 7 days), 0);
        uint256 id = vault.requestWithdraw(address(0), dest, 1 ether, 7 days, q);
        Request memory r = vault.request(id);
        assertEq(r.executeAfter, block.timestamp + 7 days);
        assertEq(r.status, uint8(RequestStatus.PENDING));
        assertEq(vault.requestCount(), 1);
    }

    /// AC-13, AC-20
    function test_executeBoundaryAndAnyone() public {
        uint256 id = _request(address(0), 1 ether);
        uint64 ea = vault.request(id).executeAfter;
        vm.warp(ea - 1);
        vm.prank(anyone);
        vm.expectRevert(DripNotEnded.selector);
        vault.execute(id);
        vm.warp(ea);
        vm.expectEmit(true, true, false, true, address(vault));
        emit WithdrawExecuted(id, anyone, 1 ether);
        vm.prank(anyone);
        vault.execute(id);
        assertEq(dest.balance, 1 ether);
        assertEq(_status(id), uint8(RequestStatus.EXECUTED));
        vm.expectRevert(NotPending.selector);
        vault.execute(id);
    }

    /// AC-15
    function test_cancelDuringDripOnly() public {
        uint256 id = _request(address(0), 1 ether);
        uint64 ea = vault.request(id).executeAfter;
        vm.warp(ea - 1);
        _cancelQ(id);
        assertEq(_status(id), uint8(RequestStatus.CANCELLED));
        vm.warp(ea);
        vm.expectRevert(NotPending.selector);
        vault.execute(id);
        assertEq(address(vault).balance, 10 ether);

        uint256 id2 = _request(address(0), 1 ether);
        vm.warp(vault.request(id2).executeAfter);
        Action memory a = _ctx(ActionType.CANCEL);
        a.ref = id2;
        QSig memory q = _sign(a);
        vm.expectRevert(DripEnded.selector);
        vault.cancel(id2, q);
        vm.prank(cancelAddr);
        vm.expectRevert(DripEnded.selector);
        vault.cancelByAddress(id2);
    }

    /// AC-20: ERC-20, fee-on-transfer, no-return tokens; insufficient balance keeps the request ready.
    function test_executeTokens() public {
        FeeToken fee = new FeeToken();
        NoReturnToken nr = new NoReturnToken();
        fee.mint(address(vault), 100e18);
        nr.mint(address(vault), 100e18);
        uint256 a = _request(address(token), 10e18);
        uint256 b = _request(address(fee), 10e18);
        uint256 c = _request(address(nr), 10e18);
        uint256 d = _request(address(token), 2_000e18);
        vm.warp(block.timestamp + DRIP);
        vault.execute(a);
        assertEq(token.balanceOf(dest), 10e18);
        vm.expectEmit(true, true, false, true, address(vault));
        emit WithdrawExecuted(b, address(this), 9.9e18 + 0.1e18);
        vault.execute(b);
        assertEq(fee.balanceOf(dest), 9.9e18);
        vault.execute(c);
        assertEq(nr.balanceOf(dest), 10e18);
        vm.expectRevert(InsufficientBalance.selector);
        vault.execute(d);
        assertEq(_status(d), uint8(RequestStatus.PENDING));
    }

    /// 14.1: two executes for the same asset exceed the balance; the second reverts and stays ready.
    function test_twoExecutesExceedBalance() public {
        uint256 a = _request(address(0), 6 ether);
        uint256 b = _request(address(0), 6 ether);
        vm.warp(block.timestamp + DRIP);
        vault.execute(a);
        vm.expectRevert(InsufficientBalance.selector);
        vault.execute(b);
        assertEq(_status(b), uint8(RequestStatus.PENDING));
        vm.deal(address(vault), 6 ether);
        vault.execute(b);
    }

    function test_executeEthToRejectingReceiverReverts() public {
        RejectingReceiver rr = new RejectingReceiver();
        Action memory a = _requestAction(address(0), address(rr), 1 ether, DRIP);
        uint256 id = vault.requestWithdraw(address(0), address(rr), 1 ether, DRIP, _sign(a));
        vm.warp(block.timestamp + DRIP);
        vm.expectRevert(TransferFailed.selector);
        vault.execute(id);
        assertEq(_status(id), uint8(RequestStatus.PENDING));
    }

    function test_reentrancyBlocked() public {
        ReentrantToken rt = new ReentrantToken();
        rt.mint(address(vault), 100e18);
        uint256 id = _request(address(rt), 1e18);
        uint256 id2 = _request(address(rt), 1e18);
        vm.warp(block.timestamp + DRIP);
        rt.arm(address(vault), abi.encodeCall(QVault.execute, (id2)));
        vault.execute(id);
        assertTrue(rt.reentered());
        assertFalse(rt.reentrySucceeded());
        assertEq(_status(id2), uint8(RequestStatus.PENDING));
    }

    /// DR-41 placeholder: a Stock Token with a recipient allowlist.
    function test_stockTokenRestrictions() public {
        StockTokenMock acme = new StockTokenMock();
        acme.mint(address(vault), 50e18);
        uint256 id = _request(address(acme), 5e18);
        vm.warp(block.timestamp + DRIP);
        vm.expectRevert();
        vault.execute(id);
        assertEq(_status(id), uint8(RequestStatus.PENDING));
        acme.setAllowed(dest, true);
        vault.execute(id);
        assertEq(acme.balanceOf(dest), 5e18);
    }
}

contract RolesTest is Base {
    /// AC-16
    function test_cancelOnlyAddress() public {
        uint256 id = _request(address(0), 1 ether);
        vm.prank(attacker);
        vm.expectRevert(NotCancelAddress.selector);
        vault.cancelByAddress(id);
        vm.prank(tk1);
        vm.expectRevert(NotCancelAddress.selector);
        vault.cancelByAddress(id);
        vm.expectEmit(true, false, false, true, address(vault));
        emit WithdrawCancelled(id, cancelAddr, 1);
        vm.prank(cancelAddr);
        vault.cancelByAddress(id);
        assertEq(_status(id), uint8(RequestStatus.CANCELLED));
        vm.prank(cancelAddr);
        vm.expectRevert(NotPending.selector);
        vault.cancelByAddress(id);
        // cannot flag, spill, or queue changes
        uint256 id2 = _request(address(0), 1 ether);
        vm.prank(cancelAddr);
        vm.expectRevert(NotTimekeeper.selector);
        vault.flag(id2, 1 hours);
    }

    function test_noCancelAddressMeansNobody() public {
        factory = _newFactory();
        address[] memory none = new address[](0);
        (bytes32 r, bytes32 ps) = (keyA.root(), keyA.pubSeed());
        vm.prank(creator);
        vault = QVault(payable(factory.createVault(r, ps, backup, address(0), DRIP, none)));
        vm.deal(address(vault), 1 ether);
        uint256 id = _request(address(0), 1 ether);
        vm.prank(address(0));
        vm.expectRevert(NotCancelAddress.selector);
        vault.cancelByAddress(id);
    }

    /// AC-17
    function test_timekeeperFlag() public {
        uint256 id = _request(address(0), 1 ether);
        uint64 ea = vault.request(id).executeAfter;
        vm.prank(attacker);
        vm.expectRevert(NotTimekeeper.selector);
        vault.flag(id, 1 hours);
        vm.prank(tk1);
        vm.expectRevert(InvalidParams.selector);
        vault.flag(id, 8 hours + 1);
        vm.prank(tk1);
        vm.expectRevert(InvalidParams.selector);
        vault.flag(id, 0);
        vm.expectEmit(true, true, false, true, address(vault));
        emit WithdrawFlagged(id, tk1, ea + 8 hours);
        vm.prank(tk1);
        vault.flag(id, 8 hours);
        assertEq(vault.request(id).executeAfter, ea + 8 hours);
        vm.prank(tk2);
        vm.expectRevert(AlreadyFlagged.selector);
        vault.flag(id, 1 hours);
        // a Timekeeper cannot cancel or move funds
        vm.prank(tk1);
        vm.expectRevert(NotCancelAddress.selector);
        vault.cancelByAddress(id);
        vm.warp(ea + 8 hours - 1);
        vm.expectRevert(DripNotEnded.selector);
        vault.execute(id);

        uint256 id2 = _request(address(0), 1 ether);
        vm.warp(vault.request(id2).executeAfter);
        vm.prank(tk1);
        vm.expectRevert(DripEnded.selector);
        vault.flag(id2, 1 hours);
        vm.warp(vault.request(id2).executeAfter - 1);
        vm.prank(tk1);
        vault.flag(id2, 1 hours);
    }

    function test_flagUnknownOrClosedRequest() public {
        vm.prank(tk1);
        vm.expectRevert(NotPending.selector);
        vault.flag(99, 1 hours);
    }

    function testFuzz_flagExtensionBounded(uint64 ext) public {
        uint256 id = _request(address(0), 1 ether);
        uint64 ea = vault.request(id).executeAfter;
        vm.prank(tk1);
        if (ext == 0 || ext > 8 hours) {
            vm.expectRevert(InvalidParams.selector);
            vault.flag(id, ext);
        } else {
            vault.flag(id, ext);
            assertEq(vault.request(id).executeAfter, ea + ext);
        }
    }
}

contract SpillTest is Base {
    /// AC-21, AC-22, DR-07
    function test_spillMovesEverythingAndClosesRequests() public {
        uint256 a = _request(address(0), 1 ether);
        uint256 b = _request(address(token), 1e18);
        vm.warp(block.timestamp + DRIP); // b is "ready"
        vm.expectEmit(true, false, false, true, address(vault));
        emit Spilled(backup, 1);
        _spill();
        assertEq(backup.balance, 10 ether);
        assertEq(token.balanceOf(backup), 1_000e18);
        assertEq(address(vault).balance, 0);
        vm.expectRevert(StaleEpoch.selector);
        vault.execute(a);
        vm.expectRevert(StaleEpoch.selector);
        vault.execute(b);
        vm.prank(cancelAddr);
        vm.expectRevert(StaleEpoch.selector);
        vault.cancelByAddress(a);
        // a second spill with empty balances still succeeds
        _spill();
    }

    /// 14.1: 16 assets, several hostile tokens; every healthy asset still reaches the Backup address.
    function test_spillSixteenAssetsWithHostileTokens() public {
        address[13] memory extra;
        extra[0] = address(new GasBombToken());
        extra[1] = address(new BalanceBombToken());
        extra[2] = address(new ReturnBombToken());
        extra[3] = address(new RevertingToken());
        extra[4] = address(new FalseToken());
        StockTokenMock acme = new StockTokenMock();
        extra[5] = address(acme);
        NoReturnToken nr = new NoReturnToken();
        extra[6] = address(nr);
        FeeToken fee = new FeeToken();
        extra[7] = address(fee);
        for (uint256 i = 8; i < 13; ++i) {
            extra[i] = address(new MockERC20("H"));
        }
        for (uint256 i; i < 14; ++i) {
            if (i < 13) {
                _addAsset(extra[i]);
                if (i != 1 && i != 6) MockERC20(extra[i]).mint(address(vault), 7e18);
            }
        }
        nr.mint(address(vault), 7e18);
        MockERC20 last = new MockERC20("LAST");
        last.mint(address(vault), 3e18);
        _addAsset(address(last)); // 16th asset
        assertEq(vault.currentConfig().assets.length, 16);
        MockERC20 seventeenth = new MockERC20("X");
        Action memory aa = _ctx(ActionType.ADD_ASSET);
        aa.asset = address(seventeenth);
        QSig memory q = _sign(aa);
        vm.expectRevert(InvalidParams.selector);
        vault.addAsset(address(seventeenth), q);

        vm.recordLogs();
        _spill();
        assertEq(backup.balance, 10 ether);
        assertEq(token.balanceOf(backup), 1_000e18);
        assertEq(nr.balanceOf(backup), 7e18);
        assertEq(fee.balanceOf(backup), 6.93e18);
        assertEq(last.balanceOf(backup), 3e18);
        for (uint256 i = 8; i < 13; ++i) {
            assertEq(MockERC20(extra[i]).balanceOf(backup), 7e18);
        }
        // hostile and restricted tokens stay in the vault, recorded as failed
        assertEq(acme.balanceOf(address(vault)), 7e18);
        assertEq(MockERC20(extra[3]).balanceOf(address(vault)), 7e18);
        uint256 failed;
        bytes32 topic = keccak256("SpillAsset(address,uint256,bool)");
        VmLog[] memory logs = _logs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] == topic) {
                (, bool ok) = abi.decode(logs[i].data, (uint256, bool));
                if (!ok) failed++;
            }
        }
        assertEq(failed, 6); // gas bomb, balance bomb, return bomb, reverting, false, stock token
        // the failed asset can still leave through a normal request
        acme.setAllowed(dest, true);
        uint256 id = _request(address(acme), 7e18);
        vm.warp(block.timestamp + DRIP);
        vault.execute(id);
        assertEq(acme.balanceOf(dest), 7e18);
    }

    struct VmLog {
        bytes32[] topics;
        bytes data;
        address emitter;
    }

    function _logs() internal returns (VmLog[] memory out) {
        bytes memory raw = abi.encode(vm.getRecordedLogs());
        out = abi.decode(raw, (VmLog[]));
    }

    /// A relayer cannot burn the signature by sending too little gas: the whole Spill reverts.
    function test_spillWithStarvedGasRevertsWithoutConsumingLeaf() public {
        for (uint256 i; i < 10; ++i) {
            MockERC20 g = new MockERC20("G");
            g.mint(address(vault), 1e18);
            _addAsset(address(g));
        }
        Action memory a = _ctx(ActionType.SPILL);
        QSig memory q = _sign(a);
        (bool ok,) = address(vault).call{gas: 700_000}(abi.encodeCall(QVault.spill, (q)));
        assertFalse(ok);
        assertFalse(vault.isLeafUsed(q.leafIndex));
        vault.spill(q);
        assertTrue(vault.isLeafUsed(q.leafIndex));
    }

    function test_spillEthToRejectingBackupRecordsFailure() public {
        factory = _newFactory();
        RejectingReceiver rr = new RejectingReceiver();
        address[] memory none = new address[](0);
        (bytes32 r, bytes32 ps) = (keyA.root(), keyA.pubSeed());
        vm.prank(creator);
        vault = QVault(payable(factory.createVault(r, ps, address(rr), cancelAddr, DRIP, none)));
        vm.deal(address(vault), 1 ether);
        vm.expectEmit(true, false, false, true, address(vault));
        emit SpillAsset(address(0), 1 ether, false);
        _spill();
        assertEq(address(vault).balance, 1 ether);
    }

    function test_reentrantTokenCannotReenterSpill() public {
        ReentrantToken rt = new ReentrantToken();
        rt.mint(address(vault), 5e18);
        _addAsset(address(rt));
        uint256 id = _request(address(0), 1 ether);
        vm.warp(block.timestamp + DRIP);
        rt.arm(address(vault), abi.encodeCall(QVault.execute, (id)));
        _spill();
        assertFalse(rt.reentrySucceeded());
        assertEq(rt.balanceOf(backup), 5e18);
    }

    /// AC-24: Spill only iterates registered assets.
    function test_unregisteredAssetNotSpilled() public {
        MockERC20 off = new MockERC20("OFF");
        off.mint(address(vault), 1e18);
        _spill();
        assertEq(off.balanceOf(address(vault)), 1e18);
    }
}

contract ChangesTest is Base {
    function _data(address a) internal pure returns (bytes memory) {
        return abi.encode(a);
    }

    /// AC-23, AC-22: exactly at effectiveAt; Spill before uses the old Backup address, at effectiveAt the new one.
    function test_backupChangeTiming() public {
        address newBackup = makeAddr("newBackup");
        uint64 t0 = uint64(block.timestamp);
        vm.expectEmit(true, false, false, true, address(vault));
        emit ChangeQueued(uint8(ChangeKind.BACKUP), _data(newBackup), t0 + 7 days);
        _queue(ChangeKind.BACKUP, _data(newBackup));
        (uint64 eff,) = vault.pendingChange(uint8(ChangeKind.BACKUP));
        assertEq(eff, t0 + 7 days);
        vm.warp(eff - 1);
        assertEq(vault.currentConfig().backup, backup);
        vm.warp(eff);
        assertEq(vault.currentConfig().backup, newBackup); // lazy: no apply transaction needed
        _spill();
        assertEq(newBackup.balance, 10 ether);
        assertEq(backup.balance, 0);
    }

    function test_spillOneSecondBeforeEffectiveUsesOldBackup() public {
        address newBackup = makeAddr("newBackup");
        _queue(ChangeKind.BACKUP, _data(newBackup));
        vm.warp(block.timestamp + 7 days - 1);
        _spill();
        assertEq(backup.balance, 10 ether);
    }

    function test_onePendingPerKindAndCancellation() public {
        _queue(ChangeKind.BACKUP, _data(dest));
        Action memory a = _ctx(ActionType.QUEUE_CHANGE);
        a.ref = uint8(ChangeKind.BACKUP);
        a.dataHash = keccak256(_data(anyone));
        QSig memory q = _sign(a);
        vm.expectRevert(ChangeAlreadyPending.selector);
        vault.queueChange(uint8(ChangeKind.BACKUP), _data(anyone), q);
        _cancelChangeQ(ChangeKind.BACKUP);
        (uint64 eff,) = vault.pendingChange(uint8(ChangeKind.BACKUP));
        assertEq(eff, 0);
        vm.warp(block.timestamp + 7 days);
        assertEq(vault.currentConfig().backup, backup);
        // queue again, cancel-only cancels it
        _queue(ChangeKind.BACKUP, _data(dest));
        vm.prank(attacker);
        vm.expectRevert(NotCancelAddress.selector);
        vault.cancelChangeByAddress(uint8(ChangeKind.BACKUP));
        vm.expectEmit(true, false, false, true, address(vault));
        emit ChangeCancelled(uint8(ChangeKind.BACKUP), cancelAddr);
        vm.prank(cancelAddr);
        vault.cancelChangeByAddress(uint8(ChangeKind.BACKUP));
        vm.prank(cancelAddr);
        vm.expectRevert(NoPendingChange.selector);
        vault.cancelChangeByAddress(uint8(ChangeKind.BACKUP));
    }

    /// DR-22 safeguard: the cancel-only address cannot block its own replacement.
    function test_cancelOnlyCannotCancelItsReplacement() public {
        address newCancel = makeAddr("newCancel");
        _queue(ChangeKind.CANCEL_ADDR, _data(newCancel));
        vm.prank(cancelAddr);
        vm.expectRevert(NotAllowed.selector);
        vault.cancelChangeByAddress(uint8(ChangeKind.CANCEL_ADDR));
        vm.warp(block.timestamp + 7 days);
        uint256 id = _request(address(0), 1 ether);
        vm.prank(cancelAddr);
        vm.expectRevert(NotCancelAddress.selector);
        vault.cancelByAddress(id);
        vm.prank(newCancel);
        vault.cancelByAddress(id);
        // removing the cancel-only address entirely is allowed
        _queue(ChangeKind.CANCEL_ADDR, _data(address(0)));
        vm.warp(block.timestamp + 7 days);
        assertEq(vault.currentConfig().cancelAddr, address(0));
    }

    function test_cannotCancelAfterEffective() public {
        _queue(ChangeKind.BACKUP, _data(dest));
        vm.warp(block.timestamp + 7 days);
        Action memory a = _ctx(ActionType.CANCEL_CHANGE);
        a.ref = uint8(ChangeKind.BACKUP);
        QSig memory q = _sign(a);
        vm.expectRevert(NoPendingChange.selector);
        vault.cancelChange(uint8(ChangeKind.BACKUP), q);
        vm.prank(cancelAddr);
        vm.expectRevert(NoPendingChange.selector);
        vault.cancelChangeByAddress(uint8(ChangeKind.BACKUP));
    }

    function test_invalidChangeData() public {
        bytes[7] memory bad;
        uint8[7] memory kinds;
        kinds[0] = uint8(ChangeKind.BACKUP);
        bad[0] = _data(address(0));
        kinds[1] = uint8(ChangeKind.BACKUP);
        bad[1] = _data(cancelAddr);
        kinds[2] = uint8(ChangeKind.TK_ADD);
        bad[2] = _data(tk1);
        kinds[3] = uint8(ChangeKind.TK_REMOVE);
        bad[3] = _data(attacker);
        kinds[4] = uint8(ChangeKind.CANCEL_ADDR);
        bad[4] = _data(backup);
        kinds[5] = uint8(ChangeKind.ASSET_REMOVE);
        bad[5] = _data(address(0));
        kinds[6] = uint8(ChangeKind.ROOT);
        bad[6] = abi.encode(bytes32(0), bytes32(uint256(1)));
        for (uint256 i; i < 7; ++i) {
            Action memory a = _ctx(ActionType.QUEUE_CHANGE);
            a.ref = kinds[i];
            a.dataHash = keccak256(bad[i]);
            QSig memory q = _sign(a);
            vm.expectRevert(InvalidParams.selector);
            vault.queueChange(kinds[i], bad[i], q);
        }
        QSig memory q2;
        vm.expectRevert(InvalidParams.selector);
        vault.queueChange(6, "", q2);
        vm.expectRevert(InvalidParams.selector);
        vault.queueChange(uint8(ChangeKind.BACKUP), abi.encodePacked(dest), q2); // 20 bytes
        vm.expectRevert(NoPendingChange.selector);
        vault.cancelChange(6, q2);
    }

    /// AC-18: Timekeeper add/remove through MAX_DELAY; removed Timekeeper keeps flagging until effective.
    function test_timekeeperListChanges() public {
        address tk3 = makeAddr("tk3");
        _queue(ChangeKind.TK_ADD, _data(tk3));
        _queue(ChangeKind.TK_REMOVE, _data(tk1));
        uint256 id = _request(address(0), 1 ether);
        vm.prank(tk3);
        vm.expectRevert(NotTimekeeper.selector);
        vault.flag(id, 1 hours);
        vm.warp(block.timestamp + 7 days - 1);
        uint256 id2 = _request(address(0), 1 ether);
        vm.prank(tk1);
        vault.flag(id2, 1 hours); // removal still pending
        vm.warp(block.timestamp + 1);
        Config memory c = vault.currentConfig();
        assertEq(c.timekeepers.length, 2);
        uint256 id3 = _request(address(0), 1 ether);
        vm.prank(tk1);
        vm.expectRevert(NotTimekeeper.selector);
        vault.flag(id3, 1 hours);
        vm.prank(tk3);
        vault.flag(id3, 1 hours);
        // now 2 active (tk2, tk3); fill to 3, then a 4th is refused
        _queue(ChangeKind.TK_ADD, _data(tk1));
        vm.warp(block.timestamp + 7 days);
        assertEq(vault.currentConfig().timekeepers.length, 3);
        Action memory a = _ctx(ActionType.QUEUE_CHANGE);
        a.ref = uint8(ChangeKind.TK_ADD);
        a.dataHash = keccak256(_data(anyone));
        QSig memory q = _sign(a);
        vm.expectRevert(InvalidParams.selector);
        vault.queueChange(uint8(ChangeKind.TK_ADD), _data(anyone), q);
    }

    /// AC-24: add immediately, remove through MAX_DELAY.
    function test_assetRegistry() public {
        MockERC20 t2 = new MockERC20("T2");
        t2.mint(address(vault), 1e18);
        vm.expectEmit(true, false, false, false, address(vault));
        emit AssetAdded(address(t2));
        _addAsset(address(t2));
        Action memory a = _ctx(ActionType.ADD_ASSET);
        a.asset = address(t2);
        QSig memory q = _sign(a);
        vm.expectRevert(InvalidParams.selector);
        vault.addAsset(address(t2), q); // duplicate
        a.asset = address(0xbeef);
        q = _sign(a);
        vm.expectRevert(InvalidParams.selector);
        vault.addAsset(address(0xbeef), q); // no code
        _queue(ChangeKind.ASSET_REMOVE, _data(address(token)));
        vm.warp(block.timestamp + 7 days - 1);
        assertEq(vault.currentConfig().assets.length, 3);
        vm.warp(block.timestamp + 1);
        Config memory c = vault.currentConfig();
        assertEq(c.assets.length, 2);
        _spill();
        assertEq(token.balanceOf(address(vault)), 1_000e18);
        assertEq(t2.balanceOf(backup), 1e18);
    }

    /// AC-10: root rotation after MAX_DELAY; old leaves rejected, the new key has a fresh bitmap.
    function test_rootRotation() public {
        keyB = new QKeySigner("b");
        _request(address(0), 1 ether); // leaf 0 used under key A
        _queue(ChangeKind.ROOT, abi.encode(keyB.root(), keyB.pubSeed()));
        vm.warp(block.timestamp + 7 days - 1);
        _request(address(0), 1 ether); // key A still valid
        vm.warp(block.timestamp + 1);
        (,,,, uint64 ke) = vault.actionContext();
        assertEq(ke, 1);
        assertFalse(vault.isLeafUsed(0));
        // key A signature for the new epoch is rejected
        Action memory a = _ctx(ActionType.SPILL);
        QSig memory qa = keyA.sign(a, 500);
        vm.expectRevert(InvalidSignature.selector);
        vault.spill(qa);
        // key B leaf 0 works
        activeKey = keyB;
        nextLeaf = 0;
        vm.recordLogs();
        _request(address(0), 1 ether);
        assertTrue(vault.isLeafUsed(0));
        Config memory c = vault.currentConfig();
        assertEq(c.root, keyB.root());
        assertEq(c.keyEpoch, 1);
    }

    /// DR-21: views equal storage after materialization; ChangeApplied is emitted once.
    function test_materializationMatchesViews() public {
        address tk3 = makeAddr("tk3");
        address nb = makeAddr("nb");
        _queue(ChangeKind.TK_REMOVE, _data(tk1));
        _queue(ChangeKind.TK_ADD, _data(tk3));
        _queue(ChangeKind.BACKUP, _data(nb));
        _queue(ChangeKind.ASSET_REMOVE, _data(address(token)));
        vm.warp(block.timestamp + 7 days);
        Config memory before = vault.currentConfig();
        vm.expectEmit(true, false, false, false, address(vault));
        emit ChangeApplied(uint8(ChangeKind.BACKUP));
        vault.applyDueChanges();
        Config memory afterC = vault.currentConfig();
        assertEq(keccak256(abi.encode(before)), keccak256(abi.encode(afterC)));
        assertEq(afterC.backup, nb);
        vm.recordLogs();
        vault.applyDueChanges();
        assertEq(vm.getRecordedLogs().length, 0);
    }

    function test_cancelOnlyCanCancelRootChange() public {
        _queue(ChangeKind.ROOT, abi.encode(keccak256("r"), keccak256("p")));
        vm.prank(cancelAddr);
        vault.cancelChangeByAddress(uint8(ChangeKind.ROOT));
        vm.warp(block.timestamp + 7 days);
        assertEq(vault.currentConfig().root, keyA.root());
    }
}
