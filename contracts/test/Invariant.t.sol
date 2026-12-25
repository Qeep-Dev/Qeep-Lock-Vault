// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {QVault} from "../src/QVault.sol";
import {QVaultFactory} from "../src/QVaultFactory.sol";
import {QConst, QSig, Action, ActionType, ChangeKind, Config, Request, RequestStatus} from "../src/QTypes.sol";
import {QKeySigner} from "./helpers/QKeySigner.sol";
import {MockERC20} from "./mocks/Tokens.sol";

/// Drives the vault with every actor: owner (Q-Key), cancel-only, Timekeeper, anyone, attacker EOA.
contract Handler is Test {
    QVault public vault;
    QKeySigner public key;
    MockERC20 public token;
    address public cancelAddr;
    address public tk;
    address public attacker = makeAddr("inv-attacker");
    address[2] public dests;
    address[2] public backups;

    uint32 public nextLeaf;
    uint64 public lastNonce;
    uint256 public usedCount;
    uint32[] public usedLeaves;
    mapping(uint256 => uint64) public initialExecuteAfter;
    address public expectedBackup;
    address public pendingBackup;
    uint64 public pendingBackupAt;

    uint256 public nRequest;
    uint256 public nExecute;
    uint256 public nSpill;
    uint256 public nCancel;
    uint256 public nFlag;
    uint256 public nQueue;
    bool public attackerSucceeded;
    bool public staleExecuted;
    bool public executedEarly;

    constructor(
        QVault v,
        QKeySigner k,
        MockERC20 t,
        address c,
        address tk_,
        address d0,
        address d1,
        address b0,
        address b1
    ) {
        vault = v;
        key = k;
        token = t;
        cancelAddr = c;
        tk = tk_;
        dests = [d0, d1];
        backups = [b0, b1];
        expectedBackup = b0;
    }

    function _ctx(ActionType t) internal view returns (Action memory a) {
        (uint256 chainId, address v, uint64 n, uint64 re, uint64 ke) = vault.actionContext();
        a = Action(
            QConst.DOMAIN_TAG,
            chainId,
            v,
            n,
            re,
            ke,
            uint8(t),
            address(0),
            address(0),
            0,
            0,
            0,
            bytes32(0),
            uint64(block.timestamp + 1 hours)
        );
    }

    function _signed(Action memory a) internal returns (QSig memory q) {
        q = key.sign(a, nextLeaf);
    }

    function _afterQ(QSig memory q) internal {
        usedLeaves.push(q.leafIndex);
        usedCount++;
        nextLeaf++;
    }

    function _syncBackup() internal {
        if (pendingBackupAt != 0 && block.timestamp >= pendingBackupAt) {
            expectedBackup = pendingBackup;
            pendingBackupAt = 0;
        }
    }

    function warp(uint32 dt) external {
        vm.warp(block.timestamp + bound(dt, 1, 3 days));
        _syncBackup();
    }

    function request(uint256 amount, uint64 delay, bool useToken, bool d) external {
        if (nextLeaf >= QConst.FIRST_RESERVED_LEAF) return;
        _syncBackup();
        amount = bound(amount, 1, 2 ether);
        delay = uint64(bound(delay, 1 days, 7 days));
        address asset = useToken ? address(token) : address(0);
        Action memory a = _ctx(ActionType.REQUEST);
        (a.asset, a.to, a.amount, a.delay) = (asset, dests[d ? 1 : 0], amount, delay);
        QSig memory q = _signed(a);
        try vault.requestWithdraw(asset, a.to, amount, delay, q) returns (uint256 id) {
            initialExecuteAfter[id] = vault.request(id).executeAfter;
            _afterQ(q);
            nRequest++;
        } catch {}
    }

    function _id(uint256 seed) internal view returns (uint256) {
        uint256 n = vault.requestCount();
        return n == 0 ? 0 : bound(seed, 1, n);
    }

    function cancelQ(uint256 seed) external {
        uint256 id = _id(seed);
        Action memory a = _ctx(ActionType.CANCEL);
        a.ref = id;
        QSig memory q = _signed(a);
        try vault.cancel(id, q) {
            _afterQ(q);
            nCancel++;
        } catch {}
    }

    function cancelByAddr(uint256 seed) external {
        uint256 id = _id(seed);
        vm.prank(cancelAddr);
        try vault.cancelByAddress(id) {
            nCancel++;
        } catch {}
    }

    function flag(uint256 seed, uint64 ext) external {
        uint256 id = _id(seed);
        uint64 e = uint64(bound(ext, 0, 9 hours));
        vm.prank(tk);
        try vault.flag(id, e) {
            nFlag++;
        } catch {}
    }

    function execute(uint256 seed) external {
        _syncBackup();
        uint256 id = _id(seed);
        Request memory r = vault.request(id);
        (,,, uint64 epoch,) = vault.actionContext();
        try vault.execute(id) {
            nExecute++;
            if (r.epoch != epoch) staleExecuted = true;
            if (block.timestamp < r.executeAfter) executedEarly = true;
        } catch {}
    }

    function spill() external {
        _syncBackup();
        QSig memory q = _signed(_ctx(ActionType.SPILL));
        try vault.spill(q) {
            _afterQ(q);
            nSpill++;
        } catch {}
    }

    function queueBackup(bool which) external {
        if (nextLeaf >= QConst.FIRST_RESERVED_LEAF) return;
        _syncBackup();
        bytes memory data = abi.encode(backups[which ? 1 : 0]);
        Action memory a = _ctx(ActionType.QUEUE_CHANGE);
        a.ref = uint8(ChangeKind.BACKUP);
        a.dataHash = keccak256(data);
        QSig memory q = _signed(a);
        try vault.queueChange(uint8(ChangeKind.BACKUP), data, q) {
            _afterQ(q);
            nQueue++;
            pendingBackup = backups[which ? 1 : 0];
            pendingBackupAt = uint64(block.timestamp + 7 days);
        } catch {}
    }

    function cancelBackupChange(bool viaAddr) external {
        _syncBackup();
        if (viaAddr) {
            vm.prank(cancelAddr);
            try vault.cancelChangeByAddress(uint8(ChangeKind.BACKUP)) {
                pendingBackupAt = 0;
            } catch {}
            return;
        }
        Action memory a = _ctx(ActionType.CANCEL_CHANGE);
        a.ref = uint8(ChangeKind.BACKUP);
        QSig memory q = _signed(a);
        try vault.cancelChange(uint8(ChangeKind.BACKUP), q) {
            _afterQ(q);
            pendingBackupAt = 0;
        } catch {}
    }

    function applyDue() external {
        _syncBackup();
        vault.applyDueChanges();
    }

    /// Attacker EOA with junk or replayed signatures.
    function attack(uint8 what, uint32 leafSeed, bytes32 junk) external {
        QSig memory q;
        q.leafIndex = uint32(bound(leafSeed, 0, 1023));
        q.validUntil = uint64(block.timestamp);
        q.sig[0] = junk;
        vm.startPrank(attacker);
        bool ok;
        what = what % 5;
        if (what == 0) {
            (ok,) = address(vault).call(abi.encodeCall(QVault.requestWithdraw, (address(0), attacker, 1, 1 days, q)));
        } else if (what == 1) {
            (ok,) = address(vault).call(abi.encodeCall(QVault.spill, (q)));
        } else if (what == 2) {
            (ok,) = address(vault).call(abi.encodeCall(QVault.queueChange, (0, abi.encode(attacker), q)));
        } else if (what == 3) {
            (ok,) = address(vault).call(abi.encodeCall(QVault.cancelByAddress, (1)));
        } else {
            (ok,) = address(vault).call(abi.encodeCall(QVault.flag, (1, 1 hours)));
        }
        vm.stopPrank();
        if (ok) attackerSucceeded = true;
    }

    function usedLeavesLength() external view returns (uint256) {
        return usedLeaves.length;
    }
}

contract InvariantTest is Test {
    Handler h;
    QVault vault;
    MockERC20 token;
    address d0 = makeAddr("dest0");
    address d1 = makeAddr("dest1");
    address b0 = makeAddr("backup0");
    address b1 = makeAddr("backup1");
    address cancelAddr = makeAddr("cancel");
    address tk = makeAddr("tk");
    uint64 lastNonce;

    function setUp() public {
        vm.warp(1_800_000_000);
        QKeySigner key = new QKeySigner("a");
        token = new MockERC20("EXM");
        address[] memory defaults = new address[](1);
        defaults[0] = address(token);
        QVaultFactory f = new QVaultFactory(address(this), defaults, false, 0, 0);
        address[] memory tks = new address[](1);
        tks[0] = tk;
        vault = QVault(payable(f.createVault(key.root(), key.pubSeed(), b0, cancelAddr, 1 days, tks)));
        vm.deal(address(vault), 20 ether);
        token.mint(address(vault), 20 ether);
        h = new Handler(vault, key, token, cancelAddr, tk, d0, d1, b0, b1);
        targetContract(address(h));
    }

    /// 1: funds leave only to signed destinations or the Backup address.
    function invariant_fundsOnlyToAllowedRecipients() public view {
        uint256 out = d0.balance + d1.balance + b0.balance + b1.balance + address(vault).balance;
        assertEq(out, 20 ether);
        uint256 tout = token.balanceOf(d0) + token.balanceOf(d1) + token.balanceOf(b0) + token.balanceOf(b1)
            + token.balanceOf(address(vault));
        assertEq(tout, 20 ether);
        assertEq(h.attacker().balance, 0);
        assertEq(token.balanceOf(h.attacker()), 0);
    }

    /// 2: the bitmap only grows; every leaf ever used stays used.
    function invariant_bitmapOnlyGrows() public view {
        uint256 n = h.usedLeavesLength();
        for (uint256 i; i < n; ++i) {
            assertTrue(vault.isLeafUsed(h.usedLeaves(i)));
        }
        uint256 pop;
        for (uint256 w; w < 4; ++w) {
            uint256 x = vault.leafBitmap(w);
            while (x != 0) {
                x &= x - 1;
                pop++;
            }
        }
        assertEq(pop, h.usedCount());
    }

    /// 3: executeAfter never decreases; total extension ≤ TK_MAX_EXT.
    function invariant_extensionBounded() public view {
        uint256 n = vault.requestCount();
        for (uint256 id = 1; id <= n; ++id) {
            uint64 cur = vault.request(id).executeAfter;
            uint64 init = h.initialExecuteAfter(id);
            assertGe(cur, init);
            assertLe(cur - init, QConst.TK_MAX_EXT);
        }
    }

    /// 4: the nonce equals the number of successful Q-Key actions (only increases).
    function invariant_nonceCountsQKeyActions() public view {
        assertEq(vault.nonce(), h.usedCount());
    }

    /// 5: the Backup address never changes before effectiveAt.
    function invariant_configNotEarly() public view {
        if (h.pendingBackupAt() != 0 && block.timestamp >= h.pendingBackupAt()) {
            assertEq(vault.currentConfig().backup, h.pendingBackup());
        } else {
            assertEq(vault.currentConfig().backup, h.expectedBackup());
        }
    }

    /// 6: list limits.
    function invariant_limits() public view {
        Config memory c = vault.currentConfig();
        assertLe(c.timekeepers.length, QConst.MAX_TIMEKEEPERS);
        assertLe(c.assets.length, QConst.MAX_ASSETS);
    }

    uint256 internal totalRequests;
    uint256 internal totalExecutes;

    function afterInvariant() public view {
        // the run actually exercised state transitions, not only reverts
        assertGt(h.nRequest() + h.nSpill() + h.nQueue(), 0);
    }

    /// 7 and 8: no stale or early execution; no actor without the Q-Key can create, Spill, or queue.
    function invariant_noStaleOrUnauthorized() public view {
        assertFalse(h.staleExecuted());
        assertFalse(h.executedEarly());
        assertFalse(h.attackerSucceeded());
    }
}

/// Deterministic long sequence proving the handler reaches every transition (evidence for the invariant run).
contract HandlerCoverageTest is InvariantTest {
    function test_handlerReachesEveryTransition() public {
        for (uint256 i; i < 40; ++i) {
            h.request(i * 1e15 + 1, uint64(1 days + i), i % 2 == 0, i % 3 == 0);
            if (i % 5 == 0) h.flag(i, 2 hours);
            if (i % 7 == 0) h.cancelByAddr(i);
            if (i % 6 == 0) h.cancelQ(i);
            if (i == 10) h.queueBackup(true);
            h.warp(1 days);
            h.execute(i);
            h.execute(i / 2);
        }
        h.spill();
        emit log_named_uint("requests", h.nRequest());
        emit log_named_uint("executes", h.nExecute());
        emit log_named_uint("flags", h.nFlag());
        emit log_named_uint("cancels", h.nCancel());
        assertGt(h.nRequest(), 30);
        assertGt(h.nExecute(), 5);
        assertGt(h.nFlag(), 0);
        assertGt(h.nCancel(), 0);
        assertEq(h.nQueue(), 1);
        assertEq(h.nSpill(), 1);
        invariant_fundsOnlyToAllowedRecipients();
        invariant_bitmapOnlyGrows();
        invariant_extensionBounded();
        invariant_nonceCountsQKeyActions();
        invariant_configNotEarly();
        invariant_noStaleOrUnauthorized();
    }
}
