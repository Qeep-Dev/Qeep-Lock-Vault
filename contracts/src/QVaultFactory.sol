// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {QVault} from "./QVault.sol";
import {QConst, InitParams, IQErrors} from "./QTypes.sol";

/// @title QVaultFactory
/// @notice Deploys per-user QVault clones (EIP-1167). The owner (a multisig on mainnet, DR-49) controls only
/// the beta gate, the ETH cap, and the default asset list for NEW vaults. It has no power over existing
/// vaults or their funds (DR-19).
contract QVaultFactory is Ownable2Step, IQErrors {
    address public immutable implementation;

    bool public betaGate; // DR-20: when true, only allowlisted creators can create vaults
    mapping(address creator => bool) public allowed;
    uint256 public ethCap; // DR-20/DR-46: copied into new vaults
    uint64 public capUntil;
    /// @notice Roots that already created a vault here. One Q-Key tree creates one vault (DR-72).
    mapping(bytes32 root => bool) public rootUsed;
    address[] private _defaultAssets;

    event VaultCreated(
        address indexed vault,
        bytes32 indexed root,
        address indexed creator,
        address backup,
        address cancelAddr,
        uint64 defaultDrip,
        address[] timekeepers,
        bytes32 pubSeed
    );
    event BetaGateSet(bool enabled);
    event AllowlistSet(address indexed creator, bool allowed);
    event BetaCapSet(uint256 ethCap, uint64 capUntil);
    event DefaultAssetsSet(address[] assets);

    /// @param betaGate_ Gate state from the first block, so there is no window between deployment and `setBetaGate`.
    /// @param ethCap_ ETH balance cap copied into each new vault while `capUntil_` is in the future.
    constructor(address owner_, address[] memory defaultAssets_, bool betaGate_, uint256 ethCap_, uint64 capUntil_)
        Ownable(owner_)
    {
        implementation = address(new QVault());
        _setDefaultAssets(defaultAssets_);
        _setBetaGate(betaGate_);
        _setBetaCap(ethCap_, capUntil_);
    }

    function createVault(
        bytes32 root,
        bytes32 pubSeed,
        address backup,
        address cancelAddr,
        uint64 defaultDrip,
        address[] calldata timekeepers
    ) external returns (address vault) {
        if (betaGate && !allowed[msg.sender]) revert NotAllowed();
        if (rootUsed[root]) revert RootAlreadyUsed();
        rootUsed[root] = true;
        vault = Clones.clone(implementation);
        QVault(payable(vault))
            .initialize(
                InitParams({
                    root: root,
                    pubSeed: pubSeed,
                    backup: backup,
                    cancelAddr: cancelAddr,
                    defaultDrip: defaultDrip,
                    timekeepers: timekeepers,
                    assets: _defaultAssets,
                    ethCap: ethCap,
                    capUntil: capUntil
                })
            );
        emit VaultCreated(vault, root, msg.sender, backup, cancelAddr, defaultDrip, timekeepers, pubSeed);
    }

    function defaultAssets() external view returns (address[] memory) {
        return _defaultAssets;
    }

    function setBetaGate(bool enabled) external onlyOwner {
        _setBetaGate(enabled);
    }

    function setAllowed(address creator, bool ok) external onlyOwner {
        allowed[creator] = ok;
        emit AllowlistSet(creator, ok);
    }

    function setBetaCap(uint256 ethCap_, uint64 capUntil_) external onlyOwner {
        _setBetaCap(ethCap_, capUntil_);
    }

    function setDefaultAssets(address[] calldata assets) external onlyOwner {
        _setDefaultAssets(assets);
    }

    function _setBetaGate(bool enabled) private {
        betaGate = enabled;
        emit BetaGateSet(enabled);
    }

    function _setBetaCap(uint256 ethCap_, uint64 capUntil_) private {
        ethCap = ethCap_;
        capUntil = capUntil_;
        emit BetaCapSet(ethCap_, capUntil_);
    }

    function _setDefaultAssets(address[] memory assets) private {
        if (assets.length + 1 > QConst.MAX_ASSETS) revert InvalidParams();
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] == address(0) || assets[i].code.length == 0) revert InvalidParams();
            for (uint256 j; j < i; ++j) {
                if (assets[j] == assets[i]) revert InvalidParams();
            }
        }
        _defaultAssets = assets;
        emit DefaultAssetsSet(assets);
    }
}
