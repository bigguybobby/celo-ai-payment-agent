"use client";

import { useState } from "react";
import { useAccount, useConnect, useDisconnect } from "wagmi";
import { injected } from "wagmi/connectors";
import { parseUnits, formatUnits, type Address } from "viem";
import { useWriteContract, useReadContract } from "wagmi";
import { celoAlfajores } from "wagmi/chains";

const PAYMENT_AGENT_ABI = [
  {
    name: "sendPayment",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "token", type: "address" },
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "memo", type: "string" },
    ],
    outputs: [],
  },
  {
    name: "batchSend",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "token", type: "address" },
      { name: "recipients", type: "address[]" },
      { name: "amounts", type: "uint256[]" },
      { name: "memo", type: "string" },
    ],
    outputs: [],
  },
  {
    name: "createRecurring",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "token", type: "address" },
      { name: "recipient", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "interval", type: "uint256" },
    ],
    outputs: [{ name: "index", type: "uint256" }],
  },
] as const;

// Placeholder addresses - will be updated after deployment
const AGENT_ADDRESS = "0x0000000000000000000000000000000000000000" as Address;
const CUSD_ADDRESS = "0x874069Fa1Eb16D44d622F2e0Ca25eeA172369bC1" as Address; // cUSD on Alfajores

type ParsedCommand = {
  action: "send" | "split" | "recurring" | "unknown";
  amount?: number;
  recipient?: string;
  memo?: string;
  interval?: number;
  participants?: string[];
};

function parseCommand(input: string): ParsedCommand {
  const lower = input.toLowerCase().trim();

  // Send pattern: "send $5 to 0x..." or "pay 10 cUSD to 0x..."
  const sendMatch = lower.match(
    /(?:send|pay|transfer)\s+\$?(\d+(?:\.\d+)?)\s+(?:cusd|celo|to)\s+(?:to\s+)?(0x[a-f0-9]{40})/i
  );
  if (sendMatch) {
    return {
      action: "send",
      amount: parseFloat(sendMatch[1]),
      recipient: sendMatch[2],
      memo: input,
    };
  }

  // Recurring: "pay $10 to 0x... every week/day/month"
  const recurMatch = lower.match(
    /(?:send|pay)\s+\$?(\d+(?:\.\d+)?)\s+(?:cusd\s+)?to\s+(0x[a-f0-9]{40})\s+every\s+(day|week|month)/i
  );
  if (recurMatch) {
    const intervals: Record<string, number> = {
      day: 86400,
      week: 604800,
      month: 2592000,
    };
    return {
      action: "recurring",
      amount: parseFloat(recurMatch[1]),
      recipient: recurMatch[2],
      interval: intervals[recurMatch[3]],
      memo: input,
    };
  }

  return { action: "unknown", memo: input };
}

function CommandInput({
  onCommand,
}: {
  onCommand: (cmd: ParsedCommand) => void;
}) {
  const [input, setInput] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    onCommand(parseCommand(input));
    setInput("");
  };

  return (
    <form onSubmit={handleSubmit} className="w-full">
      <div className="relative">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder='Try: "Send $5 to 0x..." or "Pay $10 to 0x... every week"'
          className="w-full bg-gray-800 border border-gray-700 rounded-xl px-4 py-3 pr-20 text-white placeholder-gray-500 focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500"
        />
        <button
          type="submit"
          className="absolute right-2 top-1/2 -translate-y-1/2 bg-green-600 hover:bg-green-500 text-white px-4 py-1.5 rounded-lg text-sm font-medium transition-colors"
        >
          Send
        </button>
      </div>
    </form>
  );
}

function ChatMessage({
  role,
  content,
}: {
  role: "user" | "agent";
  content: string;
}) {
  return (
    <div
      className={`flex ${role === "user" ? "justify-end" : "justify-start"} mb-3`}
    >
      <div
        className={`max-w-[80%] px-4 py-2 rounded-2xl ${
          role === "user"
            ? "bg-green-600 text-white"
            : "bg-gray-800 text-gray-200"
        }`}
      >
        {content}
      </div>
    </div>
  );
}

export default function Home() {
  const { address, isConnected } = useAccount();
  const { connect } = useConnect();
  const { disconnect } = useDisconnect();
  const { writeContract } = useWriteContract();
  const [messages, setMessages] = useState<
    { role: "user" | "agent"; content: string }[]
  >([
    {
      role: "agent",
      content:
        '👋 Hi! I\'m your Celo AI Payment Agent. I can help you send payments, split bills, and set up recurring transfers. Try saying "Send $5 to 0x..."',
    },
  ]);

  const handleCommand = (cmd: ParsedCommand) => {
    setMessages((prev) => [
      ...prev,
      { role: "user", content: cmd.memo || "" },
    ]);

    if (!isConnected) {
      setMessages((prev) => [
        ...prev,
        {
          role: "agent",
          content: "Please connect your wallet first! Click the Connect button above.",
        },
      ]);
      return;
    }

    switch (cmd.action) {
      case "send":
        if (cmd.amount && cmd.recipient) {
          setMessages((prev) => [
            ...prev,
            {
              role: "agent",
              content: `🔄 Sending ${cmd.amount} cUSD to ${cmd.recipient!.slice(0, 6)}...${cmd.recipient!.slice(-4)}`,
            },
          ]);
          writeContract({
            address: AGENT_ADDRESS,
            abi: PAYMENT_AGENT_ABI,
            functionName: "sendPayment",
            args: [
              CUSD_ADDRESS,
              cmd.recipient as Address,
              parseUnits(cmd.amount.toString(), 18),
              cmd.memo || "",
            ],
            chain: celoAlfajores,
          });
        }
        break;

      case "recurring":
        if (cmd.amount && cmd.recipient && cmd.interval) {
          const intervalName =
            cmd.interval === 86400
              ? "day"
              : cmd.interval === 604800
                ? "week"
                : "month";
          setMessages((prev) => [
            ...prev,
            {
              role: "agent",
              content: `⏰ Setting up recurring payment: ${cmd.amount} cUSD to ${cmd.recipient!.slice(0, 6)}...${cmd.recipient!.slice(-4)} every ${intervalName}`,
            },
          ]);
          writeContract({
            address: AGENT_ADDRESS,
            abi: PAYMENT_AGENT_ABI,
            functionName: "createRecurring",
            args: [
              CUSD_ADDRESS,
              cmd.recipient as Address,
              parseUnits(cmd.amount.toString(), 18),
              BigInt(cmd.interval),
            ],
            chain: celoAlfajores,
          });
        }
        break;

      default:
        setMessages((prev) => [
          ...prev,
          {
            role: "agent",
            content:
              "🤔 I didn't understand that. Try:\n• \"Send $5 to 0x1234...\"\n• \"Pay $10 to 0x1234... every week\"\n• \"Split $30 between 0x1234... and 0x5678...\"",
          },
        ]);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="border-b border-gray-800 px-6 py-4">
        <div className="max-w-3xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-green-600 rounded-full flex items-center justify-center text-xl">
              🤖
            </div>
            <div>
              <h1 className="font-bold text-lg">Celo AI Payment Agent</h1>
              <p className="text-xs text-gray-400">
                Powered by Celo • cUSD Payments
              </p>
            </div>
          </div>
          {isConnected ? (
            <button
              onClick={() => disconnect()}
              className="bg-gray-800 hover:bg-gray-700 px-4 py-2 rounded-lg text-sm border border-gray-700"
            >
              {address?.slice(0, 6)}...{address?.slice(-4)}
            </button>
          ) : (
            <button
              onClick={() => connect({ connector: injected() })}
              className="bg-green-600 hover:bg-green-500 px-4 py-2 rounded-lg text-sm font-medium"
            >
              Connect Wallet
            </button>
          )}
        </div>
      </header>

      {/* Chat Area */}
      <main className="flex-1 max-w-3xl mx-auto w-full px-6 py-6 overflow-y-auto">
        <div className="space-y-1">
          {messages.map((msg, i) => (
            <ChatMessage key={i} role={msg.role} content={msg.content} />
          ))}
        </div>
      </main>

      {/* Features */}
      <div className="max-w-3xl mx-auto w-full px-6 pb-4">
        <div className="grid grid-cols-3 gap-2 mb-4">
          {[
            { icon: "💸", label: "Send", desc: "Instant cUSD transfers" },
            { icon: "🔄", label: "Recurring", desc: "Automated payments" },
            { icon: "📊", label: "Split", desc: "Bill splitting" },
          ].map((f) => (
            <div
              key={f.label}
              className="bg-gray-800/50 border border-gray-700/50 rounded-xl p-3 text-center"
            >
              <div className="text-2xl mb-1">{f.icon}</div>
              <div className="text-sm font-medium">{f.label}</div>
              <div className="text-xs text-gray-500">{f.desc}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Input */}
      <div className="border-t border-gray-800 px-6 py-4">
        <div className="max-w-3xl mx-auto">
          <CommandInput onCommand={handleCommand} />
        </div>
      </div>
    </div>
  );
}
