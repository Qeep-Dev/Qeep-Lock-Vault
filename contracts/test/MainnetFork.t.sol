// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base} from "./helpers/Base.sol";
import {QKeySigner} from "./helpers/QKeySigner.sol";
import {QVault} from "../src/QVault.sol";
import {QVaultFactory} from "../src/QVaultFactory.sol";
import {QSig, Action, ActionType, QConst} from "../src/QTypes.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";

/// Access registry (and beacon) behind every Stock Token. The issuer can block addresses and pause all tokens.
interface IStockRegistry {
    function blockAccounts(address[] calldata accounts) external;
    function unblockAccounts(address[] calldata accounts) external;
    function pause() external;
    function unpause() external;
}

/// Real tokens of chain 4663 on a local fork (AC-39). Skipped unless FORK_RPC_URL is set. Run with cold storage per
/// call, as in real transactions:
///   FORK_RPC_URL=<mainnet RPC> forge test --match-contract MainnetFork --isolate -vv
/// Addresses (checked December 25, 2026): WETH and USDG from docs.robinhood.com/chain/contracts, Stock Tokens from the
/// issuer's asset list (api.robinhood.com/rhj/assets).
contract MainnetForkTest is Base {
    address internal constant WETH = 0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73;
    address internal constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    address internal constant TSLA = 0x322F0929c4625eD5bAd873c95208D54E1c003b2d;
    address internal constant NVDA = 0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC;
    address internal constant SPY = 0x117cc2133c37B721F49dE2A7a74833232B3B4C0C;

    IStockRegistry internal constant REGISTRY = IStockRegistry(0xe10b6f6B275de231345c20D14Ab812db62151b00);
    /// Issuer accounts that hold the block and pause roles (read from RoleGranted on December 28, 2026).
    address internal constant BLOCKER = 0x913cA87347391218e5De2C17c5A0AEba8B0b28fD;
    address internal constant PAUSER = 0xe7BCB188254Bc6eBBfF63014DfED4cD4A024F22A;

    address[] internal tokens;

    function setUp() public override {
        string memory url = vm.envOr("FORK_RPC_URL", string(""));
        vm.skip(bytes(url).length == 0);
        vm.createSelectFork(url);
        // Chain 4663 runs Cancun opcodes and the Stock Tokens use them. The contracts under test stay compiled for
        // Shanghai (DR-36).
        vm.setEvmVersion("cancun");
        require(block.chainid == 4663, "FORK_RPC_URL is not chain 4663");
        tokens = [WETH, USDG, TSLA, NVDA, SPY];
        keyA = new QKeySigner("a");
        activeKey = keyA;
        factory = new QVaultFactory(operator, new address[](0), false, 0.5 ether, uint64(block.timestamp + 180 days));
        vault = _createVault(keyA);
        vm.deal(address(vault), 0.4 ether);
        for (uint256 i; i < tokens.length; ++i) {
            deal(tokens[i], address(vault), 2 * _unit(tokens[i]));
            Action memory a = _ctx(ActionType.ADD_ASSET);
            a.asset = tokens[i];
            vault.addAsset(tokens[i], _sign(a));
        }
    }

    function _unit(address t) internal view returns (uint256) {
        return 10 ** IERC20Metadata(t).decimals();
    }

    /// Request and execute move the exact signed amount of every token.
    function test_fork_requestAndExecute() public {
        uint256[] memory ids = new uint256[](tokens.length);
        for (uint256 i; i < tokens.length; ++i) {
            ids[i] = _request(tokens[i], _unit(tokens[i]));
        }
        vm.warp(block.timestamp + DRIP);
        for (uint256 i; i < tokens.length; ++i) {
            vm.prank(anyone);
            vault.execute(ids[i]);
            assertEq(IERC20Metadata(tokens[i]).balanceOf(dest), _unit(tokens[i]), IERC20Metadata(tokens[i]).symbol());
        }
    }

    /// Every token fits in the fixed gas allowance of a Spill transfer, with room to spare.
    function test_fork_spillSendsEveryToken() public {
        QSig memory q = _sign(_ctx(ActionType.SPILL));
        vault.spill(q);
        assertEq(backup.balance, 0.4 ether);
        for (uint256 i; i < tokens.length; ++i) {
            assertEq(
                IERC20Metadata(tokens[i]).balanceOf(backup), 2 * _unit(tokens[i]), IERC20Metadata(tokens[i]).symbol()
            );
            assertEq(IERC20Metadata(tokens[i]).balanceOf(address(vault)), 0);
        }
    }

    function test_fork_transferGas() public {
        for (uint256 i; i < tokens.length; ++i) {
            address to = address(uint160(0xD00D0000 + i));
            uint256 amount = _unit(tokens[i]);
            vm.prank(address(vault));
            IERC20Metadata(tokens[i]).transfer(to, amount);
            // Isolated calls are whole transactions: subtract the 21,000 base cost.
            uint256 used = vm.lastCallGas().gasTotalUsed;
            emit log_named_uint(string.concat(IERC20Metadata(tokens[i]).symbol(), " transfer gas incl. base"), used);
            assertLt(used, QConst.SPILL_TRANSFER_GAS, "transfer needs more than SPILL_TRANSFER_GAS");
        }
    }

    // ----------------------------------------------------------- issuer restrictions

    function _setBlocked(address who, bool blocked) internal {
        address[] memory list = new address[](1);
        list[0] = who;
        vm.prank(BLOCKER);
        blocked ? REGISTRY.blockAccounts(list) : REGISTRY.unblockAccounts(list);
    }

    function _isStock(address t) internal pure returns (bool) {
        return t == TSLA || t == NVDA || t == SPY;
    }

    /// Spill skips what the issuer refuses and still sends ETH, WETH, and USDG.
    function _spillWhileRestricted() internal {
        QSig memory q = _sign(_ctx(ActionType.SPILL));
        vault.spill(q);
        assertEq(backup.balance, 0.4 ether);
        for (uint256 i; i < tokens.length; ++i) {
            uint256 all = 2 * _unit(tokens[i]);
            (uint256 sent, uint256 kept) = _isStock(tokens[i]) ? (uint256(0), all) : (all, uint256(0));
            assertEq(IERC20Metadata(tokens[i]).balanceOf(backup), sent);
            assertEq(IERC20Metadata(tokens[i]).balanceOf(address(vault)), kept);
        }
    }

    /// The tokens that stayed behind leave with a second Spill once the restriction ends.
    function _spillTheRest() internal {
        QSig memory q = _sign(_ctx(ActionType.SPILL));
        vault.spill(q);
        for (uint256 i; i < tokens.length; ++i) {
            assertEq(IERC20Metadata(tokens[i]).balanceOf(backup), 2 * _unit(tokens[i]));
        }
    }

    function test_fork_spillWithBlockedBackup() public {
        _setBlocked(backup, true);
        _spillWhileRestricted();
        _setBlocked(backup, false);
        _spillTheRest();
    }

    function test_fork_spillWhilePaused() public {
        vm.prank(PAUSER);
        REGISTRY.pause();
        _spillWhileRestricted();
        vm.prank(PAUSER);
        REGISTRY.unpause();
        _spillTheRest();
    }

    /// A blocked vault cannot pay out a Stock Token. The request stays open and works after the block ends.
    function test_fork_executeWithBlockedVault() public {
        uint256 stock = _request(TSLA, 1 ether);
        uint256 weth = _request(WETH, 1 ether);
        vm.warp(block.timestamp + DRIP);
        _setBlocked(address(vault), true);
        vm.expectRevert();
        vault.execute(stock);
        vault.execute(weth);
        assertEq(IERC20Metadata(WETH).balanceOf(dest), 1 ether);
        _setBlocked(address(vault), false);
        vault.execute(stock);
        assertEq(IERC20Metadata(TSLA).balanceOf(dest), 1 ether);
    }
}
