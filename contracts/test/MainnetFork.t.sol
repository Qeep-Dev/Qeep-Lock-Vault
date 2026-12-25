// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base} from "./helpers/Base.sol";
import {QKeySigner} from "./helpers/QKeySigner.sol";
import {QVault} from "../src/QVault.sol";
import {QVaultFactory} from "../src/QVaultFactory.sol";
import {QSig, Action, ActionType, QConst} from "../src/QTypes.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";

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
}
