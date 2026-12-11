// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {WotsVerifier} from "./WotsVerifier.sol";
import {
    QConst,
    ActionType,
    ChangeKind,
    CancelVia,
    RequestStatus,
    QSig,
    Action,
    Request,
    PendingChange,
    Config,
    InitParams,
    IQVaultEvents,
    IQErrors
} from "./QTypes.sol";

/// @title QVault
/// @notice Per-user vault, deployed as an EIP-1167 clone by QVaultFactory. Not upgradeable, no owner (DR-19).
/// Funds and configuration move only with a one-time WOTS+ Q-Key signature. ECDSA senders have limited roles:
/// the cancel-only address cancels, Timekeepers extend once, anyone executes after the Drip.
///
/// Delayed configuration changes (DR-21, Proposal: hybrid) take effect exactly at `effectiveAt`: every view
/// and every action reads the effective value, and the next state-changing call (or `applyDueChanges`)
/// writes it to storage and emits `ChangeApplied`.
contract QVault is IQVaultEvents, IQErrors, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint8 private constant KINDS = 6;
    /// Gas that must remain before each Spill sub-call so a relayer cannot starve transfers on purpose (DR-14).
    uint256 private constant SPILL_MIN_GAS = (QConst.SPILL_TRANSFER_GAS * 64) / 63 + 15_000;

    bool private _initialized;
    address public factory;

    bytes32 private _root;
    bytes32 private _pubSeed;
    uint64 private _keyEpoch;
    uint64 private _requestEpoch;
    uint64 private _nonce;
    uint64 private _defaultDrip;
    address private _backup;
    uint64 private _nextDueAt; // earliest effectiveAt among pending changes, 0 = none
    address private _cancelAddr;
    uint64 public capUntil; // DR-20: ETH cap applies while block.timestamp < capUntil
    uint256 public ethCap;
    uint256 public requestCount;

    address[] private _timekeepers;
    address[] private _assets; // _assets[0] is always ETH (address(0))

    mapping(uint256 requestId => Request) private _requests;
    mapping(uint8 kind => PendingChange) private _pending;
    mapping(uint64 keyEpoch => mapping(uint256 word => uint256 bits)) private _used;

    constructor() {
        _initialized = true; // the implementation itself can never be initialized
    }

    // ---------------------------------------------------------------------------------------------
    // Setup and deposits
    // ---------------------------------------------------------------------------------------------

    function initialize(InitParams calldata p) external {
        if (_initialized) revert AlreadyInitialized();
        _initialized = true;
        if (
            p.root == bytes32(0) || p.pubSeed == bytes32(0) || p.backup == address(0) || p.cancelAddr == p.backup
                || p.defaultDrip < QConst.MIN_DRIP || p.defaultDrip > QConst.MAX_DELAY
                || p.timekeepers.length > QConst.MAX_TIMEKEEPERS || p.assets.length + 1 > QConst.MAX_ASSETS
        ) revert InvalidParams();
        factory = msg.sender;
        _root = p.root;
        _pubSeed = p.pubSeed;
        _backup = p.backup;
        _cancelAddr = p.cancelAddr;
        _defaultDrip = p.defaultDrip;
        ethCap = p.ethCap;
        capUntil = p.capUntil;
        for (uint256 i; i < p.timekeepers.length; ++i) {
            address tk = p.timekeepers[i];
            if (tk == address(0) || _contains(_timekeepers, tk)) revert InvalidParams();
            _timekeepers.push(tk);
        }
        _assets.push(address(0));
        for (uint256 i; i < p.assets.length; ++i) {
            address a = p.assets[i];
            if (a == address(0) || _contains(_assets, a)) revert InvalidParams();
            _assets.push(a);
        }
    }

    /// @notice Anyone may deposit ETH. During the beta the balance cap is enforced here (DR-20).
    receive() external payable {
        if (block.timestamp < capUntil && address(this).balance > ethCap) revert EthCapExceeded();
        emit EthReceived(msg.sender, msg.value);
    }

    // ---------------------------------------------------------------------------------------------
    // Q-Key actions
    // ---------------------------------------------------------------------------------------------

    function requestWithdraw(address asset, address to, uint256 amount, uint64 delay, QSig calldata q)
        external
        nonReentrant
        returns (uint256 requestId)
    {
        _materialize();
        if (to == address(0) || amount == 0 || delay < _defaultDrip || delay > QConst.MAX_DELAY) {
            revert InvalidParams();
        }
        Action memory a = _action(ActionType.REQUEST);
        a.asset = asset;
        a.to = to;
        a.amount = amount;
        a.delay = delay;
        _authorize(a, q);
        requestId = ++requestCount;
        uint64 executeAfter = uint64(block.timestamp) + delay;
        uint64 epoch = _requestEpoch;
        _requests[requestId] = Request({
            asset: asset,
            executeAfter: executeAfter,
            status: uint8(RequestStatus.PENDING),
            flagged: false,
            to: to,
            epoch: epoch,
            amount: amount
        });
        emit WithdrawRequested(requestId, asset, to, amount, executeAfter, epoch);
    }

    function cancel(uint256 requestId, QSig calldata q) external nonReentrant {
        _materialize();
        _checkCancellable(requestId);
        Action memory a = _action(ActionType.CANCEL);
        a.ref = requestId;
        _authorize(a, q);
        _closeCancelled(requestId, CancelVia.QKEY);
    }

    /// @notice Moves every registered asset to the Backup address in effect and closes all open requests (DR-07).
    /// A failing asset is skipped with `SpillAsset(asset, amount, false)` and stays withdrawable (DR-14, Assumed).
    function spill(QSig calldata q) external nonReentrant {
        _materialize();
        _authorize(_action(ActionType.SPILL), q);
        uint64 epoch = ++_requestEpoch;
        address backup = _backup;
        emit Spilled(backup, epoch);
        uint256 n = _assets.length;
        for (uint256 i; i < n; ++i) {
            address asset = _assets[i];
            if (gasleft() < 2 * SPILL_MIN_GAS) revert InsufficientGas();
            if (asset == address(0)) {
                uint256 bal = address(this).balance;
                bool ok = bal == 0 || _sendEth(backup, bal, QConst.SPILL_TRANSFER_GAS);
                emit SpillAsset(asset, bal, ok);
            } else {
                (bool okBal, uint256 bal) = _balanceOf(asset);
                bool ok = okBal && (bal == 0 || _transferToken(asset, backup, bal, QConst.SPILL_TRANSFER_GAS));
                emit SpillAsset(asset, okBal ? bal : 0, ok);
            }
        }
    }

    function queueChange(uint8 kind, bytes calldata data, QSig calldata q) external nonReentrant {
        _materialize();
        if (kind >= KINDS) revert InvalidParams();
        if (_pending[kind].effectiveAt != 0) revert ChangeAlreadyPending();
        _validateChange(kind, data);
        Action memory a = _action(ActionType.QUEUE_CHANGE);
        a.ref = kind;
        a.dataHash = keccak256(data);
        _authorize(a, q);
        uint64 effectiveAt = uint64(block.timestamp) + QConst.MAX_DELAY;
        _pending[kind] = PendingChange({effectiveAt: effectiveAt, data: data});
        if (_nextDueAt == 0 || effectiveAt < _nextDueAt) _nextDueAt = effectiveAt;
        emit ChangeQueued(kind, data, effectiveAt);
    }

    function cancelChange(uint8 kind, QSig calldata q) external nonReentrant {
        _materialize();
        if (kind >= KINDS || _pending[kind].effectiveAt == 0) revert NoPendingChange();
        Action memory a = _action(ActionType.CANCEL_CHANGE);
        a.ref = kind;
        _authorize(a, q);
        _dropChange(kind);
    }

    /// @notice Adding an asset increases Spill coverage, so it takes effect immediately (DR-14).
    function addAsset(address token, QSig calldata q) external nonReentrant {
        _materialize();
        if (
            token == address(0) || token.code.length == 0 || _contains(_assets, token)
                || _assets.length >= QConst.MAX_ASSETS
        ) {
            revert InvalidParams();
        }
        Action memory a = _action(ActionType.ADD_ASSET);
        a.asset = token;
        _authorize(a, q);
        _assets.push(token);
        emit AssetAdded(token);
    }

    // ---------------------------------------------------------------------------------------------
    // Role actions (ECDSA sender, limited power)
    // ---------------------------------------------------------------------------------------------

    function cancelByAddress(uint256 requestId) external nonReentrant {
        _materialize();
        _onlyCancelAddr();
        _checkCancellable(requestId);
        _closeCancelled(requestId, CancelVia.CANCEL_ADDR);
    }

    /// @notice DR-22 (Proposal): the cancel-only address may cancel pending changes, except a pending
    /// replacement of the cancel-only address itself, so a leaked cancel-only key cannot block its own removal.
    function cancelChangeByAddress(uint8 kind) external nonReentrant {
        _materialize();
        _onlyCancelAddr();
        if (kind == uint8(ChangeKind.CANCEL_ADDR)) revert NotAllowed();
        if (kind >= KINDS || _pending[kind].effectiveAt == 0) revert NoPendingChange();
        _dropChange(kind);
    }

    /// @notice A Timekeeper extends a pending request once, by at most TK_MAX_EXT (DR-13).
    function flag(uint256 requestId, uint64 extension) external nonReentrant {
        _materialize();
        if (!_contains(_timekeepers, msg.sender)) revert NotTimekeeper();
        Request storage r = _requests[requestId];
        _checkCancellable(requestId);
        if (r.flagged) revert AlreadyFlagged();
        if (extension == 0 || extension > QConst.TK_MAX_EXT) revert InvalidParams();
        uint64 newExecuteAfter = r.executeAfter + extension;
        r.executeAfter = newExecuteAfter;
        r.flagged = true;
        emit WithdrawFlagged(requestId, msg.sender, newExecuteAfter);
    }

    /// @notice Anyone may execute once the Drip has ended. Asset, destination, and amount are exactly as signed.
    function execute(uint256 requestId) external nonReentrant {
        _materialize();
        Request storage r = _requests[requestId];
        if (r.status != uint8(RequestStatus.PENDING)) revert NotPending();
        if (r.epoch != _requestEpoch) revert StaleEpoch();
        if (block.timestamp < r.executeAfter) revert DripNotEnded();
        r.status = uint8(RequestStatus.EXECUTED);
        address asset = r.asset;
        uint256 amount = r.amount;
        uint256 sent;
        if (asset == address(0)) {
            if (address(this).balance < amount) revert InsufficientBalance();
            if (!_sendEth(r.to, amount, gasleft())) revert TransferFailed();
            sent = amount;
        } else {
            uint256 before = IERC20(asset).balanceOf(address(this));
            if (before < amount) revert InsufficientBalance();
            IERC20(asset).safeTransfer(r.to, amount);
            sent = before - IERC20(asset).balanceOf(address(this));
        }
        emit WithdrawExecuted(requestId, msg.sender, sent);
    }

    /// @notice Writes every due change to storage and emits ChangeApplied. Permissionless; never required
    /// for correctness because views and actions already use effective values.
    function applyDueChanges() external nonReentrant {
        _materialize();
    }

    // ---------------------------------------------------------------------------------------------
    // Views (effective values: due changes already applied, DR-21)
    // ---------------------------------------------------------------------------------------------

    function currentConfig() public view returns (Config memory c) {
        c = Config({
            root: _root,
            pubSeed: _pubSeed,
            keyEpoch: _keyEpoch,
            requestEpoch: _requestEpoch,
            nonce: _nonce,
            defaultDrip: _defaultDrip,
            backup: _backup,
            cancelAddr: _cancelAddr,
            timekeepers: _timekeepers,
            assets: _assets
        });
        for (uint8 k; k < KINDS; ++k) {
            PendingChange storage p = _pending[k];
            if (p.effectiveAt != 0 && p.effectiveAt <= block.timestamp) _applyToConfig(c, k, p.data);
        }
    }

    /// @notice Values that go into every signed digest, read right before signing (DR-04).
    function actionContext()
        external
        view
        returns (uint256 chainId, address vault, uint64 nonce_, uint64 requestEpoch_, uint64 keyEpoch_)
    {
        return (block.chainid, address(this), _nonce, _requestEpoch, _effectiveKeyEpoch());
    }

    function nonce() external view returns (uint64) {
        return _nonce;
    }

    function isLeafUsed(uint32 leafIndex) external view returns (bool) {
        return _used[_effectiveKeyEpoch()][leafIndex >> 8] & (1 << (leafIndex & 255)) != 0;
    }

    /// @notice One 256-leaf word of the effective bitmap (words 0..3), for SDK sync.
    function leafBitmap(uint256 word) external view returns (uint256) {
        return _used[_effectiveKeyEpoch()][word];
    }

    function request(uint256 requestId) external view returns (Request memory) {
        return _requests[requestId];
    }

    function pendingChange(uint8 kind) external view returns (uint64 effectiveAt, bytes memory data) {
        PendingChange storage p = _pending[kind];
        return (p.effectiveAt, p.data);
    }

    function hashAction(Action calldata a) external pure returns (bytes32) {
        return keccak256(abi.encode(a));
    }

    // ---------------------------------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------------------------------

    function _action(ActionType t) private view returns (Action memory a) {
        a.domainTag = QConst.DOMAIN_TAG;
        a.chainId = block.chainid;
        a.vault = address(this);
        a.nonce = _nonce;
        a.requestEpoch = _requestEpoch;
        a.keyEpoch = _keyEpoch;
        a.actionType = uint8(t);
    }

    /// @dev Verifies the one-time signature, then marks the leaf used and bumps the nonce (AC-06..AC-08, DR-16).
    function _authorize(Action memory a, QSig calldata q) private {
        if (block.timestamp > q.validUntil) revert Expired();
        uint256 leaf = q.leafIndex;
        if (leaf >= QConst.LEAVES) revert InvalidLeaf();
        if (leaf >= QConst.FIRST_RESERVED_LEAF && !_reservedAllowed(a.actionType, a.ref)) revert ReservedLeaf();
        uint64 keyEpoch = a.keyEpoch;
        uint256 bit = 1 << (leaf & 255);
        uint256 bits = _used[keyEpoch][leaf >> 8];
        if (bits & bit != 0) revert LeafAlreadyUsed();
        a.validUntil = q.validUntil;
        bytes32 digest = keccak256(abi.encode(a));
        if (WotsVerifier.computeRoot(_pubSeed, digest, leaf, q.sig, q.proof) != _root) revert InvalidSignature();
        _used[keyEpoch][leaf >> 8] = bits | bit;
        _nonce = a.nonce + 1;
        emit LeafUsed(uint32(leaf), keyEpoch, a.actionType, a.nonce);
    }

    function _reservedAllowed(uint8 t, uint256 ref) private pure returns (bool) {
        return t == uint8(ActionType.SPILL) || t == uint8(ActionType.CANCEL) || t == uint8(ActionType.CANCEL_CHANGE)
            || (t == uint8(ActionType.QUEUE_CHANGE) && ref == uint8(ChangeKind.ROOT));
    }

    function _checkCancellable(uint256 requestId) private view {
        Request storage r = _requests[requestId];
        if (r.status != uint8(RequestStatus.PENDING)) revert NotPending();
        if (r.epoch != _requestEpoch) revert StaleEpoch();
        if (block.timestamp >= r.executeAfter) revert DripEnded();
    }

    function _closeCancelled(uint256 requestId, CancelVia via) private {
        _requests[requestId].status = uint8(RequestStatus.CANCELLED);
        emit WithdrawCancelled(requestId, msg.sender, uint8(via));
    }

    function _onlyCancelAddr() private view {
        if (msg.sender != _cancelAddr || msg.sender == address(0)) revert NotCancelAddress();
    }

    function _validateChange(uint8 kind, bytes calldata data) private view {
        if (kind == uint8(ChangeKind.ROOT)) {
            if (data.length != 64) revert InvalidParams();
            (bytes32 root, bytes32 pubSeed) = abi.decode(data, (bytes32, bytes32));
            if (root == bytes32(0) || pubSeed == bytes32(0)) revert InvalidParams();
            return;
        }
        if (data.length != 32) revert InvalidParams();
        address x = abi.decode(data, (address));
        bool ok;
        if (kind == uint8(ChangeKind.BACKUP)) {
            ok = x != address(0) && x != _cancelAddr;
        } else if (kind == uint8(ChangeKind.TK_ADD)) {
            ok = x != address(0) && !_contains(_timekeepers, x) && _timekeepers.length < QConst.MAX_TIMEKEEPERS;
        } else if (kind == uint8(ChangeKind.TK_REMOVE)) {
            ok = _contains(_timekeepers, x);
        } else if (kind == uint8(ChangeKind.CANCEL_ADDR)) {
            ok = x != _backup;
        } else {
            ok = x != address(0) && _contains(_assets, x); // ASSET_REMOVE (ETH can never be removed)
        }
        if (!ok) revert InvalidParams();
    }

    function _dropChange(uint8 kind) private {
        delete _pending[kind];
        _nextDueAt = _computeNextDue();
        emit ChangeCancelled(kind, msg.sender);
    }

    /// @dev Writes due changes to storage in kind order. Mirrors _applyToConfig.
    function _materialize() private {
        uint64 due = _nextDueAt;
        if (due == 0 || due > block.timestamp) return;
        for (uint8 k; k < KINDS; ++k) {
            PendingChange storage p = _pending[k];
            if (p.effectiveAt == 0 || p.effectiveAt > block.timestamp) continue;
            bytes memory data = p.data;
            if (k == uint8(ChangeKind.ROOT)) {
                (_root, _pubSeed) = abi.decode(data, (bytes32, bytes32));
                _keyEpoch += 1;
            } else {
                address x = abi.decode(data, (address));
                if (k == uint8(ChangeKind.BACKUP)) _backup = x;
                else if (k == uint8(ChangeKind.TK_ADD)) _timekeepers.push(x);
                else if (k == uint8(ChangeKind.TK_REMOVE)) _remove(_timekeepers, x);
                else if (k == uint8(ChangeKind.CANCEL_ADDR)) _cancelAddr = x;
                else _remove(_assets, x);
            }
            delete _pending[k];
            emit ChangeApplied(k);
        }
        _nextDueAt = _computeNextDue();
    }

    function _applyToConfig(Config memory c, uint8 k, bytes memory data) private pure {
        if (k == uint8(ChangeKind.ROOT)) {
            (c.root, c.pubSeed) = abi.decode(data, (bytes32, bytes32));
            c.keyEpoch += 1;
            return;
        }
        address x = abi.decode(data, (address));
        if (k == uint8(ChangeKind.BACKUP)) c.backup = x;
        else if (k == uint8(ChangeKind.TK_ADD)) c.timekeepers = _appendMem(c.timekeepers, x);
        else if (k == uint8(ChangeKind.TK_REMOVE)) c.timekeepers = _withoutMem(c.timekeepers, x);
        else if (k == uint8(ChangeKind.CANCEL_ADDR)) c.cancelAddr = x;
        else c.assets = _withoutMem(c.assets, x);
    }

    function _computeNextDue() private view returns (uint64 next) {
        for (uint8 k; k < KINDS; ++k) {
            uint64 e = _pending[k].effectiveAt;
            if (e != 0 && (next == 0 || e < next)) next = e;
        }
    }

    function _effectiveKeyEpoch() private view returns (uint64) {
        uint64 e = _pending[uint8(ChangeKind.ROOT)].effectiveAt;
        return (e != 0 && e <= block.timestamp) ? _keyEpoch + 1 : _keyEpoch;
    }

    /// @dev Low-level ETH send that never copies return data (return-bomb safe).
    function _sendEth(address to, uint256 amount, uint256 gasLimit) private returns (bool ok) {
        assembly ("memory-safe") {
            ok := call(gasLimit, to, amount, 0, 0, 0, 0)
        }
    }

    /// @dev Gas-capped `balanceOf(this)`; copies at most 32 bytes of return data.
    function _balanceOf(address token) private view returns (bool ok, uint256 bal) {
        bytes memory cd = abi.encodeCall(IERC20.balanceOf, (address(this)));
        uint256 gasLimit = QConst.SPILL_TRANSFER_GAS;
        assembly ("memory-safe") {
            ok := staticcall(gasLimit, token, add(cd, 0x20), mload(cd), 0, 0)
            if lt(returndatasize(), 0x20) { ok := 0 }
            if ok {
                returndatacopy(0, 0, 0x20)
                bal := mload(0)
            }
        }
    }

    /// @dev Gas-capped ERC-20 transfer with SafeERC20 semantics (no return value or `true`); never reverts.
    function _transferToken(address token, address to, uint256 amount, uint256 gasLimit) private returns (bool ok) {
        bytes memory cd = abi.encodeCall(IERC20.transfer, (to, amount));
        uint256 size;
        uint256 ret;
        assembly ("memory-safe") {
            ok := call(gasLimit, token, 0, add(cd, 0x20), mload(cd), 0, 0)
            size := returndatasize()
            if gt(size, 0x1f) {
                returndatacopy(0, 0, 0x20)
                ret := mload(0)
            }
        }
        return ok && (size == 0 ? token.code.length > 0 : (size >= 32 && ret == 1));
    }

    function _contains(address[] storage list, address x) private view returns (bool) {
        for (uint256 i; i < list.length; ++i) {
            if (list[i] == x) return true;
        }
        return false;
    }

    function _remove(address[] storage list, address x) private {
        uint256 n = list.length;
        for (uint256 i; i < n; ++i) {
            if (list[i] == x) {
                list[i] = list[n - 1];
                list.pop();
                return;
            }
        }
    }

    function _appendMem(address[] memory list, address x) private pure returns (address[] memory out) {
        out = new address[](list.length + 1);
        for (uint256 i; i < list.length; ++i) {
            out[i] = list[i];
        }
        out[list.length] = x;
    }

    /// @dev Same swap-and-pop order as _remove, so views and materialized storage list identical arrays.
    function _withoutMem(address[] memory list, address x) private pure returns (address[] memory out) {
        uint256 n = list.length;
        for (uint256 i; i < n; ++i) {
            if (list[i] == x) {
                out = new address[](n - 1);
                for (uint256 j; j < n - 1; ++j) {
                    out[j] = list[j];
                }
                if (i < n - 1) out[i] = list[n - 1];
                return out;
            }
        }
        return list;
    }
}
