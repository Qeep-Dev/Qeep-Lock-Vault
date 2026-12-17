// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {QVault} from "../src/QVault.sol";
import {QVaultFactory} from "../src/QVaultFactory.sol";
import {QConst, Action, ActionType, ChangeKind, QSig, Request, RequestStatus} from "../src/QTypes.sol";
import {QKeySigner} from "../test/helpers/QKeySigner.sol";

/// @notice Testnet smoke test (Phase 3 step 3.5, AC-37 testnet gas). Runs the vault lifecycle against a deployed
/// factory in two stages, because `execute` needs the Drip (1 hour minimum) to end:
///   SMOKE_STAGE=1  create a vault, deposit dust, request x3 (flag one, cancel one by Q-Key, cancel one by the
///                  cancel-only address), queue two changes and cancel them (Q-Key, cancel-only address).
///   SMOKE_STAGE=2  execute the flagged request after its Drip, then Spill the rest to the Backup address.
///
/// WARNING: the Q-Key is the PUBLIC test seed from packages/sdk/test-vectors/qkey-a.json. Anyone can sign for this
/// vault, so it only ever holds dust. Never reuse this seed for assets.
///
/// The broadcaster (`--account`) is the vault creator, cancel-only address, Timekeeper, and executor.
/// Env: SMOKE_STAGE, SMOKE_BACKUP (Backup address, must differ from the broadcaster).
/// State: deployments/<chainId>-smoke.json (a simulation writes an ignored *.dry-run.json instead).
contract SmokeTest is Script {
    uint256 internal constant DEPOSIT = 0.0002 ether;
    uint256 internal constant AMOUNT = 0.00005 ether;
    uint64 internal constant FLAG_EXTENSION = 60; // seconds

    QKeySigner internal key;
    QVault internal vault;

    function run() external {
        require(block.chainid != 4663, "Mainnet is deferred (Phase 3 step 3.6)");
        uint256 stage = vm.envUint("SMOKE_STAGE");
        key = new QKeySigner("a"); // local only, never broadcast
        require(key.root() == key.vectorRoot(), "test vector root mismatch");
        if (stage == 1) _stage1();
        else if (stage == 2) _stage2();
        else revert("SMOKE_STAGE must be 1 or 2");
    }

    // ---- stage 1 ------------------------------------------------------------------------------

    function _stage1() internal {
        string memory dep = vm.readFile(_path(".json"));
        QVaultFactory factory = QVaultFactory(vm.parseJsonAddress(dep, ".factory"));
        address backup = vm.envAddress("SMOKE_BACKUP");
        address me = msg.sender;
        require(backup != me, "SMOKE_BACKUP must differ from the broadcaster (cancel-only address)");

        address[] memory tks = new address[](1);
        tks[0] = me;

        vm.startBroadcast();
        vault = QVault(payable(factory.createVault(key.root(), key.pubSeed(), backup, me, QConst.MIN_DRIP, tks)));
        (bool ok,) = address(vault).call{value: DEPOSIT}("");
        require(ok, "deposit failed");

        uint256 keep = _request(backup);
        vault.flag(keep, FLAG_EXTENSION);

        uint256 byKey = _request(backup);
        Action memory c = _ctx(ActionType.CANCEL);
        c.ref = byKey;
        vault.cancel(byKey, _sign(c));

        uint256 byAddr = _request(backup);
        vault.cancelByAddress(byAddr);

        _queue(ChangeKind.BACKUP, abi.encode(address(0xBEEF)));
        Action memory cc = _ctx(ActionType.CANCEL_CHANGE);
        cc.ref = uint8(ChangeKind.BACKUP);
        vault.cancelChange(uint8(ChangeKind.BACKUP), _sign(cc));

        _queue(ChangeKind.TK_ADD, abi.encode(address(0xBEEF)));
        vault.cancelChangeByAddress(uint8(ChangeKind.TK_ADD));
        vm.stopBroadcast();

        Request memory r = vault.request(keep);
        require(r.flagged && r.status == uint8(RequestStatus.PENDING), "request 1 state");
        require(vault.request(byKey).status != uint8(RequestStatus.PENDING), "request 2 not cancelled");
        require(vault.request(byAddr).status != uint8(RequestStatus.PENDING), "request 3 not cancelled");

        string memory k = "smoke";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeAddress(k, "vault", address(vault));
        vm.serializeAddress(k, "backup", backup);
        vm.serializeAddress(k, "operator", me);
        vm.serializeUint(k, "executeRequestId", keep);
        vm.serializeUint(k, "executeAfter", r.executeAfter);
        string memory json = vm.serializeString(k, "qkey", "PUBLIC test seed qkey-a (dust only)");
        vm.writeJson(json, _path(_broadcasting() ? "-smoke.json" : "-smoke.dry-run.json"));
    }

    // ---- stage 2 ------------------------------------------------------------------------------

    function _stage2() internal {
        string memory s = vm.readFile(_path("-smoke.json"));
        vault = QVault(payable(vm.parseJsonAddress(s, ".vault")));
        address backup = vm.parseJsonAddress(s, ".backup");
        uint256 id = vm.parseJsonUint(s, ".executeRequestId");
        Request memory r = vault.request(id);
        require(block.timestamp >= r.executeAfter, "Drip has not ended yet; see executeAfter in the smoke file");
        uint256 backupBefore = backup.balance;

        vm.startBroadcast();
        vault.execute(id);
        vault.spill(_sign(_ctx(ActionType.SPILL)));
        vm.stopBroadcast();

        require(vault.request(id).status == uint8(RequestStatus.EXECUTED), "request not executed");
        require(address(vault).balance == 0, "vault not empty after Spill");
        // The executed amount and the Spill both go to the Backup address in this smoke test.
        require(backup.balance == backupBefore + DEPOSIT, "Backup address did not receive the deposit");
    }

    // ---- helpers --------------------------------------------------------------------------------

    function _request(address to) internal returns (uint256) {
        Action memory a = _ctx(ActionType.REQUEST);
        a.asset = address(0);
        a.to = to;
        a.amount = AMOUNT;
        a.delay = QConst.MIN_DRIP;
        return vault.requestWithdraw(address(0), to, AMOUNT, QConst.MIN_DRIP, _sign(a));
    }

    function _queue(ChangeKind kind, bytes memory data) internal {
        Action memory a = _ctx(ActionType.QUEUE_CHANGE);
        a.ref = uint8(kind);
        a.dataHash = keccak256(data);
        vault.queueChange(uint8(kind), data, _sign(a));
    }

    /// Signing context read from the chain right before signing (DR-04).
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

    /// Next leaf that is unused on chain (the vault marks each leaf as used when it accepts a signature).
    function _sign(Action memory a) internal view returns (QSig memory) {
        uint32 leaf;
        while (vault.isLeafUsed(leaf)) ++leaf;
        require(leaf < QConst.FIRST_RESERVED_LEAF || a.actionType == uint8(ActionType.SPILL), "out of normal leaves");
        return key.sign(a, leaf);
    }

    function _broadcasting() internal view returns (bool) {
        return vm.isContext(VmSafe.ForgeContext.ScriptBroadcast);
    }

    function _path(string memory suffix) internal view returns (string memory) {
        return string.concat(vm.projectRoot(), "/../deployments/", vm.toString(block.chainid), suffix);
    }
}
