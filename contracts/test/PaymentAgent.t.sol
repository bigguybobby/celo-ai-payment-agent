// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "forge-std/Test.sol";
import "../src/PaymentAgent.sol";
import {IERC20} from "forge-std/interfaces/IERC20.sol";

contract MockERC20 is IERC20 {
    string public name = "Mock cUSD";
    string public symbol = "cUSD";
    uint8 public decimals = 18;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
        totalSupply += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

contract PaymentAgentTest is Test {
    PaymentAgent agent;
    MockERC20 token;
    address alice = address(0xA);
    address bob = address(0xB);
    address charlie = address(0xC);

    function setUp() public {
        agent = new PaymentAgent();
        token = new MockERC20();
        token.mint(alice, 1000e18);
        token.mint(bob, 1000e18);
        token.mint(charlie, 1000e18);
    }

    function testSendPayment() public {
        vm.startPrank(alice);
        token.approve(address(agent), 100e18);
        agent.sendPayment(address(token), bob, 100e18, "lunch money");
        vm.stopPrank();

        assertEq(token.balanceOf(bob), 1100e18);
        assertEq(token.balanceOf(alice), 900e18);
    }

    function testBatchSend() public {
        address[] memory recipients = new address[](2);
        recipients[0] = bob;
        recipients[1] = charlie;
        uint256[] memory amounts = new uint256[](2);
        amounts[0] = 50e18;
        amounts[1] = 30e18;

        vm.startPrank(alice);
        token.approve(address(agent), 80e18);
        agent.batchSend(address(token), recipients, amounts, "batch");
        vm.stopPrank();

        assertEq(token.balanceOf(bob), 1050e18);
        assertEq(token.balanceOf(charlie), 1030e18);
    }

    function testBillSplit() public {
        address[] memory participants = new address[](2);
        participants[0] = bob;
        participants[1] = charlie;
        uint256[] memory shares = new uint256[](2);
        shares[0] = 60e18;
        shares[1] = 40e18;

        vm.prank(alice);
        uint256 billId = agent.createBillSplit(address(token), 100e18, participants, shares);

        // Bob pays his share
        vm.startPrank(bob);
        token.approve(address(agent), 60e18);
        agent.payBillShare(billId);
        vm.stopPrank();

        assertEq(token.balanceOf(alice), 1060e18);

        // Charlie pays his share
        vm.startPrank(charlie);
        token.approve(address(agent), 40e18);
        agent.payBillShare(billId);
        vm.stopPrank();

        assertEq(token.balanceOf(alice), 1100e18);
    }

    function testRecurringPayment() public {
        vm.startPrank(alice);
        token.approve(address(agent), type(uint256).max);
        uint256 idx = agent.createRecurring(address(token), bob, 10e18, 1 days);
        vm.stopPrank();

        // Too early
        vm.expectRevert("too early");
        agent.executeRecurring(alice, idx);

        // Fast forward
        vm.warp(block.timestamp + 1 days);
        agent.executeRecurring(alice, idx);
        assertEq(token.balanceOf(bob), 1010e18);

        // Second execution
        vm.warp(block.timestamp + 1 days);
        agent.executeRecurring(alice, idx);
        assertEq(token.balanceOf(bob), 1020e18);
    }

    function testCancelRecurring() public {
        vm.startPrank(alice);
        token.approve(address(agent), type(uint256).max);
        uint256 idx = agent.createRecurring(address(token), bob, 10e18, 1 days);
        agent.cancelRecurring(idx);
        vm.stopPrank();

        vm.warp(block.timestamp + 1 days);
        vm.expectRevert("not active");
        agent.executeRecurring(alice, idx);
    }
}
