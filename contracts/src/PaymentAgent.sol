// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "forge-std/interfaces/IERC20.sol";

/// @title PaymentAgent
/// @notice AI-powered payment agent for Celo — handles transfers, bill splits, and recurring payments
/// @dev Designed for cUSD/CELO stablecoin payments on Celo network
contract PaymentAgent {
    struct RecurringPayment {
        address token;
        address recipient;
        uint256 amount;
        uint256 interval;
        uint256 nextExecution;
        bool active;
    }

    struct BillSplit {
        address token;
        address creator;
        uint256 totalAmount;
        address[] participants;
        uint256[] shares;
        mapping(address => bool) paid;
        uint256 paidCount;
        bool settled;
    }

    mapping(address => RecurringPayment[]) public recurringPayments;
    mapping(uint256 => BillSplit) public billSplits;
    uint256 public nextBillId;

    event PaymentSent(address indexed from, address indexed to, address token, uint256 amount, string memo);
    event BillCreated(uint256 indexed billId, address indexed creator, uint256 totalAmount, uint256 participants);
    event BillPaid(uint256 indexed billId, address indexed participant, uint256 amount);
    event BillSettled(uint256 indexed billId);
    event RecurringCreated(address indexed owner, uint256 index, address recipient, uint256 amount, uint256 interval);
    event RecurringExecuted(address indexed owner, uint256 index, address recipient, uint256 amount);
    event RecurringCancelled(address indexed owner, uint256 index);

    /// @notice Send a payment with a memo (for AI natural language commands)
    function sendPayment(address token, address to, uint256 amount, string calldata memo) external {
        IERC20(token).transferFrom(msg.sender, to, amount);
        emit PaymentSent(msg.sender, to, token, amount, memo);
    }

    /// @notice Batch send payments to multiple recipients
    function batchSend(address token, address[] calldata recipients, uint256[] calldata amounts, string calldata memo) external {
        require(recipients.length == amounts.length, "length mismatch");
        for (uint256 i; i < recipients.length; i++) {
            IERC20(token).transferFrom(msg.sender, recipients[i], amounts[i]);
            emit PaymentSent(msg.sender, recipients[i], token, amounts[i], memo);
        }
    }

    /// @notice Create a bill split
    function createBillSplit(address token, uint256 totalAmount, address[] calldata participants, uint256[] calldata shares) external returns (uint256 billId) {
        require(participants.length == shares.length, "length mismatch");
        uint256 shareSum;
        for (uint256 i; i < shares.length; i++) shareSum += shares[i];
        require(shareSum == totalAmount, "shares must equal total");

        billId = nextBillId++;
        BillSplit storage bill = billSplits[billId];
        bill.token = token;
        bill.creator = msg.sender;
        bill.totalAmount = totalAmount;
        bill.participants = participants;
        bill.shares = shares;

        emit BillCreated(billId, msg.sender, totalAmount, participants.length);
    }

    /// @notice Pay your share of a bill
    function payBillShare(uint256 billId) external {
        BillSplit storage bill = billSplits[billId];
        require(!bill.settled, "already settled");
        require(!bill.paid[msg.sender], "already paid");

        uint256 myShare;
        bool found;
        for (uint256 i; i < bill.participants.length; i++) {
            if (bill.participants[i] == msg.sender) {
                myShare = bill.shares[i];
                found = true;
                break;
            }
        }
        require(found, "not a participant");

        IERC20(bill.token).transferFrom(msg.sender, bill.creator, myShare);
        bill.paid[msg.sender] = true;
        bill.paidCount++;

        emit BillPaid(billId, msg.sender, myShare);

        if (bill.paidCount == bill.participants.length) {
            bill.settled = true;
            emit BillSettled(billId);
        }
    }

    /// @notice Create a recurring payment
    function createRecurring(address token, address recipient, uint256 amount, uint256 interval) external returns (uint256 index) {
        index = recurringPayments[msg.sender].length;
        recurringPayments[msg.sender].push(RecurringPayment({
            token: token,
            recipient: recipient,
            amount: amount,
            interval: interval,
            nextExecution: block.timestamp + interval,
            active: true
        }));
        emit RecurringCreated(msg.sender, index, recipient, amount, interval);
    }

    /// @notice Execute a recurring payment (callable by anyone — keeper/AI agent)
    function executeRecurring(address owner, uint256 index) external {
        RecurringPayment storage rp = recurringPayments[owner][index];
        require(rp.active, "not active");
        require(block.timestamp >= rp.nextExecution, "too early");

        IERC20(rp.token).transferFrom(owner, rp.recipient, rp.amount);
        rp.nextExecution = block.timestamp + rp.interval;

        emit RecurringExecuted(owner, index, rp.recipient, rp.amount);
    }

    /// @notice Cancel a recurring payment
    function cancelRecurring(uint256 index) external {
        recurringPayments[msg.sender][index].active = false;
        emit RecurringCancelled(msg.sender, index);
    }

    /// @notice Get recurring payment count for an address
    function getRecurringCount(address owner) external view returns (uint256) {
        return recurringPayments[owner].length;
    }
}
