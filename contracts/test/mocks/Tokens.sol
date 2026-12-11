// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// Fictional test tokens. None of these represent real assets.

contract MockERC20 is ERC20 {
    constructor(string memory s) ERC20(s, s) {}

    function mint(address to, uint256 v) external {
        _mint(to, v);
    }
}

/// Burns 1% of every transfer (fee-on-transfer).
contract FeeToken is MockERC20("FEE") {
    function _update(address from, address to, uint256 v) internal override {
        if (from != address(0) && to != address(0)) {
            uint256 fee = v / 100;
            super._update(from, address(0), fee);
            v -= fee;
        }
        super._update(from, to, v);
    }
}

/// Fictional Stock Token mock: issuer recipient allowlist and pause (DR-41 placeholder).
contract StockTokenMock is MockERC20("ACME") {
    mapping(address => bool) public allowedRecipient;
    bool public paused;

    function setAllowed(address a, bool ok) external {
        allowedRecipient[a] = ok;
    }

    function setPaused(bool p) external {
        paused = p;
    }

    function _update(address from, address to, uint256 v) internal override {
        if (from != address(0)) {
            require(!paused, "paused");
            require(allowedRecipient[to], "recipient not allowed");
        }
        super._update(from, to, v);
    }
}

/// transfer() returns nothing (USDT style).
contract NoReturnToken {
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 v) external {
        balanceOf[to] += v;
    }

    function transfer(address to, uint256 v) external {
        require(balanceOf[msg.sender] >= v, "bal");
        balanceOf[msg.sender] -= v;
        balanceOf[to] += v;
    }
}

/// Returns false instead of reverting.
contract FalseToken is MockERC20("FALSE") {
    function transfer(address, uint256) public pure override returns (bool) {
        return false;
    }
}

contract RevertingToken is MockERC20("REV") {
    function transfer(address, uint256) public pure override returns (bool) {
        revert("no transfers");
    }
}

/// Burns all forwarded gas on transfer.
contract GasBombToken is MockERC20("BOMB") {
    function transfer(address, uint256) public pure override returns (bool) {
        while (true) {}
        return true;
    }
}

/// Burns all forwarded gas on balanceOf.
contract BalanceBombToken is MockERC20("BBOMB") {
    function balanceOf(address) public pure override returns (uint256) {
        while (true) {}
        return 0;
    }
}

/// Returns 1 MB of data from transfer (return bomb).
contract ReturnBombToken is MockERC20("RBOMB") {
    function transfer(address, uint256) public pure override returns (bool) {
        assembly {
            return(0, 1000000)
        }
    }
}

interface IVaultReenter {
    function execute(uint256) external;
    function spill(bytes calldata) external;
}

/// Tries to re-enter the vault during transfer.
contract ReentrantToken is MockERC20("REENT") {
    address public target;
    bytes public payload;
    bool public reentered;
    bool public reentrySucceeded;

    function arm(address t, bytes calldata p) external {
        target = t;
        payload = p;
    }

    function transfer(address to, uint256 v) public override returns (bool) {
        if (target != address(0) && !reentered) {
            reentered = true;
            (reentrySucceeded,) = target.call(payload);
        }
        return super.transfer(to, v);
    }
}

/// ETH receiver that always reverts.
contract RejectingReceiver {
    receive() external payable {
        revert("no ETH");
    }
}
