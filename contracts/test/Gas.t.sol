// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base} from "./helpers/Base.sol";
import {QVault} from "../src/QVault.sol";
import {QSig, Action, ActionType, ChangeKind} from "../src/QTypes.sol";
import {MockERC20} from "./mocks/Tokens.sol";

/// Gas benchmark per successful action (AC-37, local EVM execution gas only; excludes the 21,000 base cost,
/// calldata cost, and the Orbit L1 data fee, which are measured on chain 46630 in step 3.5).
/// Results: contracts/snapshots/GasTest.json. Calldata sizes are logged.
contract GasTest is Base {
    function _log(string memory name, bytes memory cd) internal {
        emit log_named_uint(string.concat(name, " calldata bytes"), cd.length);
    }

    function test_gas_createVault() public {
        factory = _newFactory();
        address[] memory tks = new address[](2);
        tks[0] = tk1;
        tks[1] = tk2;
        (bytes32 r, bytes32 ps) = (keyA.root(), keyA.pubSeed());
        factory.createVault(r, ps, backup, cancelAddr, DRIP, tks);
        vm.snapshotGasLastCall("createVault (2 Timekeepers, 1 default asset)");
    }

    function test_gas_depositEth() public {
        vm.deal(anyone, 1 ether);
        vm.prank(anyone);
        (bool ok,) = address(vault).call{value: 1 ether}("");
        assertTrue(ok);
        vm.snapshotGasLastCall("deposit ETH (receive)");
    }

    function test_gas_requestCancelExecute() public {
        Action memory a = _requestAction(address(0), dest, 1 ether, DRIP);
        QSig memory q = _sign(a);
        _log("requestWithdraw", abi.encodeCall(QVault.requestWithdraw, (address(0), dest, 1 ether, DRIP, q)));
        uint256 id = vault.requestWithdraw(address(0), dest, 1 ether, DRIP, q);
        vm.snapshotGasLastCall("requestWithdraw ETH (WOTS+ verify)");

        a = _requestAction(address(token), dest, 1e18, DRIP);
        q = _sign(a);
        uint256 id2 = vault.requestWithdraw(address(token), dest, 1e18, DRIP, q);
        vm.snapshotGasLastCall("requestWithdraw ERC-20 (WOTS+ verify)");

        a = _ctx(ActionType.CANCEL);
        a.ref = id;
        q = _sign(a);
        vault.cancel(id, q);
        vm.snapshotGasLastCall("cancel with Q-Key");

        uint256 id3 = _request(address(0), 1 ether);
        vm.prank(cancelAddr);
        vault.cancelByAddress(id3);
        vm.snapshotGasLastCall("cancelByAddress (cancel-only)");

        vm.prank(tk1);
        vault.flag(id2, 1 hours);
        vm.snapshotGasLastCall("flag (Timekeeper)");

        uint256 id4 = _request(address(0), 1 ether);
        vm.warp(block.timestamp + DRIP + 1 hours);
        vault.execute(id4);
        vm.snapshotGasLastCall("execute ETH");
        vault.execute(id2);
        vm.snapshotGasLastCall("execute ERC-20");
    }

    function test_gas_spillTwoAssets() public {
        QSig memory q = _sign(_ctx(ActionType.SPILL));
        _log("spill", abi.encodeCall(QVault.spill, (q)));
        vault.spill(q);
        vm.snapshotGasLastCall("spill (ETH + 1 ERC-20)");
    }

    function test_gas_spillSixteenAssets() public {
        for (uint256 i; i < 14; ++i) {
            MockERC20 t = new MockERC20("G");
            t.mint(address(vault), 1e18);
            _addAsset(address(t));
        }
        QSig memory q = _sign(_ctx(ActionType.SPILL));
        vault.spill(q);
        vm.snapshotGasLastCall("spill (ETH + 15 ERC-20)");
    }

    function test_gas_changes() public {
        bytes memory data = abi.encode(dest);
        Action memory a = _ctx(ActionType.QUEUE_CHANGE);
        a.ref = uint8(ChangeKind.BACKUP);
        a.dataHash = keccak256(data);
        QSig memory q = _sign(a);
        vault.queueChange(uint8(ChangeKind.BACKUP), data, q);
        vm.snapshotGasLastCall("queueChange BACKUP");

        a = _ctx(ActionType.CANCEL_CHANGE);
        a.ref = uint8(ChangeKind.BACKUP);
        q = _sign(a);
        vault.cancelChange(uint8(ChangeKind.BACKUP), q);
        vm.snapshotGasLastCall("cancelChange with Q-Key");

        _queue(ChangeKind.BACKUP, data);
        vm.prank(cancelAddr);
        vault.cancelChangeByAddress(uint8(ChangeKind.BACKUP));
        vm.snapshotGasLastCall("cancelChangeByAddress (cancel-only)");

        _queue(ChangeKind.ROOT, abi.encode(keccak256("r"), keccak256("p")));
        vm.warp(block.timestamp + 7 days);
        vault.applyDueChanges();
        vm.snapshotGasLastCall("applyDueChanges (ROOT)");

        MockERC20 t = new MockERC20("T");
        a = _ctx(ActionType.ADD_ASSET);
        a.asset = address(t);
        activeKey = keyA; // root changed; signatures below would fail, so use a fresh vault
        factory = _newFactory();
        vault = _createVault(keyA);
        nextLeaf = 0;
        a = _ctx(ActionType.ADD_ASSET);
        a.asset = address(t);
        q = _sign(a);
        vault.addAsset(address(t), q);
        vm.snapshotGasLastCall("addAsset");
    }
}
