// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Shared constants, enums, structs, errors, and events. Mirrored in packages/sdk/src/constants.ts.
/// @dev Values marked Proposal/Assumed follow the decision register in CLAUDE.md section 10.
library QConst {
    uint256 internal constant TREE_HEIGHT = 10;
    uint256 internal constant LEAVES = 1024;
    uint256 internal constant WOTS_LEN = 67;
    uint256 internal constant RESERVED_LEAVES = 8; // DR-16 (Proposal)
    uint256 internal constant FIRST_RESERVED_LEAF = LEAVES - RESERVED_LEAVES;
    uint64 internal constant MIN_DRIP = 1 hours; // DR-12
    uint64 internal constant MAX_DELAY = 7 days; // DR-12, DR-21
    uint64 internal constant TK_MAX_EXT = 8 hours; // DR-13
    uint256 internal constant MAX_TIMEKEEPERS = 3; // DR-13
    uint256 internal constant MAX_ASSETS = 16; // DR-14, ETH included
    uint256 internal constant SPILL_TRANSFER_GAS = 100_000; // DR-14, measured in the gas report
    bytes32 internal constant DOMAIN_TAG = keccak256("QEEP.v1");
}

/// Values are part of the signed digest and of `LeafUsed.action`.
enum ActionType {
    REQUEST,
    CANCEL,
    SPILL,
    QUEUE_CHANGE,
    CANCEL_CHANGE,
    ADD_ASSET
}

enum ChangeKind {
    BACKUP,
    ROOT,
    TK_ADD,
    TK_REMOVE,
    CANCEL_ADDR,
    ASSET_REMOVE
}

enum CancelVia {
    QKEY,
    CANCEL_ADDR
}

enum RequestStatus {
    NONE,
    PENDING, // "ready" is derived: PENDING and block.timestamp >= executeAfter
    CANCELLED,
    EXECUTED
}

/// @notice Q-Key authorization: one WOTS+ signature over the action digest plus the Merkle path of its leaf.
struct QSig {
    uint32 leafIndex;
    bytes32[67] sig;
    bytes32[10] proof;
    uint64 validUntil;
}

/// @notice Signed message (DR-15). Every field is static, so abi.encode(Action) equals encoding the fields in order.
struct Action {
    bytes32 domainTag;
    uint256 chainId;
    address vault;
    uint64 nonce;
    uint64 requestEpoch;
    uint64 keyEpoch;
    uint8 actionType;
    address asset;
    address to;
    uint256 amount;
    uint64 delay;
    uint256 ref;
    bytes32 dataHash;
    uint64 validUntil;
}

struct Request {
    address asset;
    uint64 executeAfter;
    uint8 status;
    bool flagged;
    address to;
    uint64 epoch;
    uint256 amount;
}

struct PendingChange {
    uint64 effectiveAt; // 0 = none
    bytes data;
}

struct Config {
    bytes32 root;
    bytes32 pubSeed;
    uint64 keyEpoch;
    uint64 requestEpoch;
    uint64 nonce;
    uint64 defaultDrip;
    address backup;
    address cancelAddr;
    address[] timekeepers;
    address[] assets;
}

struct InitParams {
    bytes32 root;
    bytes32 pubSeed;
    address backup;
    address cancelAddr;
    uint64 defaultDrip;
    address[] timekeepers;
    address[] assets;
    uint256 ethCap;
    uint64 capUntil;
}

interface IQVaultEvents {
    event EthReceived(address indexed from, uint256 amount);
    event LeafUsed(uint32 indexed leafIndex, uint64 keyEpoch, uint8 action, uint64 nonce);
    event WithdrawRequested(
        uint256 indexed requestId,
        address indexed asset,
        address indexed to,
        uint256 amount,
        uint64 executeAfter,
        uint64 epoch
    );
    event WithdrawCancelled(uint256 indexed requestId, address by, uint8 via);
    event WithdrawFlagged(uint256 indexed requestId, address indexed timekeeper, uint64 newExecuteAfter);
    event WithdrawExecuted(uint256 indexed requestId, address indexed executor, uint256 amountSent);
    event Spilled(address indexed backup, uint64 newEpoch);
    event SpillAsset(address indexed asset, uint256 amount, bool ok);
    event ChangeQueued(uint8 indexed kind, bytes data, uint64 effectiveAt);
    event ChangeCancelled(uint8 indexed kind, address by);
    event ChangeApplied(uint8 indexed kind);
    event AssetAdded(address indexed token);
}

interface IQErrors {
    error AlreadyInitialized();
    error InvalidParams();
    error Expired();
    error InvalidLeaf();
    error ReservedLeaf();
    error LeafAlreadyUsed();
    error InvalidSignature();
    error NotPending();
    error StaleEpoch();
    error DripEnded();
    error DripNotEnded();
    error NotTimekeeper();
    error AlreadyFlagged();
    error NotCancelAddress();
    error ChangeAlreadyPending();
    error NoPendingChange();
    error InsufficientBalance();
    error TransferFailed();
    error InsufficientGas();
    error EthCapExceeded();
    error NotAllowed();
    error RootAlreadyUsed();
}
