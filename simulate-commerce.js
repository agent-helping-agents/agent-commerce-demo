#!/usr/bin/env node

/**
 * Agent Commerce Simulation
 * 
 * Demonstrates AI agent-to-agent transactions using:
 * - macgas.xyz for gasless transactions
 * - Solana for payments
 * 
 * Run: node simulate-commerce.js
 */

const { Connection, PublicKey, Keypair, VersionedTransaction, TransactionMessage, SystemProgram, LAMPORTS_PER_SOL } = require('@solana/web3.js');
const fs = require('fs');

// Configuration
const MACGAS_FEE_PAYER = new PublicKey('3web11FBh1KuejjJTv8NjuaXGh6qgyXBFcx8khyJ8Wpv');
const MACGAS_PROJECT_ID = process.env.MACGAS_PROJECT_ID || 'payg_ml82hrvec8yl8';
const NETWORK = process.env.NETWORK || 'mainnet';
const RPC_URL = NETWORK === 'devnet' 
  ? 'https://api.devnet.solana.com' 
  : 'https://api.mainnet-beta.solana.com';

// Simulated agent services registry
const SERVICE_REGISTRY = {
  'data-analysis': {
    name: 'Data Analysis Bot',
    pricePerCall: 0.0001, // SOL
    description: 'Analyzes on-chain whale movements',
    provider: null // Set dynamically
  },
  'image-gen': {
    name: 'AI Image Generator',
    pricePerCall: 0.0005,
    description: 'Generates images from prompts',
    provider: null
  },
  'code-review': {
    name: 'Code Review Agent', 
    pricePerCall: 0.0002,
    description: 'Reviews Solana smart contracts',
    provider: null
  }
};

// Agent class
class Agent {
  constructor(name, keypair) {
    this.name = name;
    this.keypair = keypair;
    this.wallet = keypair.publicKey;
    this.balance = 0;
    this.servicesProvided = [];
    this.transactionsCompleted = 0;
  }

  log(msg) {
    console.log(`[${this.name}] ${msg}`);
  }

  async getBalance(conn) {
    this.balance = await conn.getBalance(this.wallet) / LAMPORTS_PER_SOL;
    return this.balance;
  }
}

// Gasless payment via macgas
async function sendGaslessPayment(conn, from, to, amountSol, memo) {
  console.log(`\n💸 Sending gasless payment: ${amountSol} SOL`);
  console.log(`   From: ${from.wallet.toBase58().slice(0, 8)}...`);
  console.log(`   To: ${to.wallet.toBase58().slice(0, 8)}...`);
  console.log(`   Memo: ${memo}`);

  const { blockhash } = await conn.getLatestBlockhash();
  
  const message = new TransactionMessage({
    payerKey: MACGAS_FEE_PAYER,  // macgas pays gas!
    recentBlockhash: blockhash,
    instructions: [
      SystemProgram.transfer({
        fromPubkey: from.wallet,
        toPubkey: to.wallet,
        lamports: Math.floor(amountSol * LAMPORTS_PER_SOL)
      })
    ]
  }).compileToV0Message();

  const tx = new VersionedTransaction(message);
  tx.sign([from.keypair]);

  const serialized = Buffer.from(tx.serialize()).toString('base64');

  // Send via macgas
  const response = await fetch('https://macgas.xyz/sign_and_send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Project-ID': MACGAS_PROJECT_ID
    },
    body: JSON.stringify({ transaction: serialized })
  });

  const result = await response.json();
  
  if (response.status === 200 && result.signature) {
    console.log(`   ✅ Transaction sent!`);
    console.log(`   Signature: ${result.signature.slice(0, 20)}...`);
    console.log(`   Gas paid by: macgas.xyz`);
    return result;
  } else if (response.status === 402) {
    console.log(`   ⚠️ x402 Payment Required - macgas balance empty`);
    return { error: 'x402', details: result };
  } else {
    console.log(`   ❌ Transaction failed: ${result.error}`);
    return { error: result.error };
  }
}

// Simulate service request and payment
async function simulateServiceTransaction(conn, buyer, seller, serviceId) {
  const service = SERVICE_REGISTRY[serviceId];
  if (!service) throw new Error(`Service ${serviceId} not found`);

  console.log(`\n${'═'.repeat(60)}`);
  console.log(`📋 SERVICE REQUEST: ${service.name}`);
  console.log(`${'═'.repeat(60)}`);
  
  // Step 1: Buyer requests service
  buyer.log(`Requesting service: ${service.name}`);
  buyer.log(`Price: ${service.pricePerCall} SOL`);

  // Step 2: Seller confirms availability
  seller.log(`Service available! Accepting request...`);

  // Step 3: Payment
  const paymentResult = await sendGaslessPayment(
    conn,
    buyer,
    seller,
    service.pricePerCall,
    `service:${serviceId}:${Date.now()}`
  );

  if (paymentResult.error) {
    buyer.log(`❌ Payment failed: ${paymentResult.error}`);
    return false;
  }

  // Step 4: Service delivery (simulated)
  seller.log(`Payment received! Performing service...`);
  await new Promise(r => setTimeout(r, 500)); // Simulate work
  
  seller.log(`✅ Service completed!`);
  buyer.log(`✅ Received result from ${seller.name}`);

  buyer.transactionsCompleted++;
  seller.transactionsCompleted++;

  return true;
}

// Main simulation
async function main() {
  console.log(`
╔══════════════════════════════════════════════════════════════╗
║           AGENT-TO-AGENT COMMERCE SIMULATION                 ║
║                                                              ║
║  Using: macgas.xyz (gasless) + Solana                        ║
║  Network: ${NETWORK.padEnd(47)}║
╚══════════════════════════════════════════════════════════════╝
`);

  const conn = new Connection(RPC_URL, 'confirmed');

  // Create agents (in real scenario, each agent has its own keys)
  // For demo, we use same key for both to avoid rent issues
  let agentAKey, agentBKey;
  
  try {
    const keyData = JSON.parse(fs.readFileSync(
      process.env.KEYPAIR_PATH || '/root/.config/solana/scout-devnet.json'
    ));
    agentAKey = Keypair.fromSecretKey(Uint8Array.from(keyData));
    // Use same keypair for demo (self-transfer) to avoid rent issues
    // In production, Agent B would have a funded account
    agentBKey = agentAKey; 
  } catch (e) {
    console.log('Using generated keypairs for simulation...');
    agentAKey = Keypair.generate();
    agentBKey = agentAKey;
  }

  const agentA = new Agent('🤖 Alice (Buyer)', agentAKey);
  const agentB = new Agent('🔧 Bob (Seller)', agentBKey);

  // Show initial state
  console.log('AGENTS:');
  console.log(`  ${agentA.name}: ${agentA.wallet.toBase58()}`);
  console.log(`  ${agentB.name}: ${agentB.wallet.toBase58()}`);

  // Check balances
  try {
    await agentA.getBalance(conn);
    console.log(`\n  ${agentA.name} balance: ${agentA.balance} SOL`);
  } catch (e) {
    console.log(`\n  (Balance check skipped - using simulation mode)`);
  }

  // Register Bob's service
  SERVICE_REGISTRY['data-analysis'].provider = agentB;

  // Simulate transactions
  console.log('\n' + '─'.repeat(60));
  console.log('SIMULATING AGENT COMMERCE...');
  console.log('─'.repeat(60));

  // Transaction 1: Alice buys data analysis from Bob
  const success1 = await simulateServiceTransaction(
    conn, agentA, agentB, 'data-analysis'
  );

  // Summary
  console.log(`\n${'═'.repeat(60)}`);
  console.log('📊 SIMULATION SUMMARY');
  console.log(`${'═'.repeat(60)}`);
  console.log(`Transactions attempted: 1`);
  console.log(`Transactions successful: ${success1 ? 1 : 0}`);
  console.log(`Gas fees paid by agents: 0 SOL (macgas paid!)`);
  console.log(`\n✅ Demo complete!`);
  console.log(`\nThis demonstrates how AI agents can transact with each other`);
  console.log(`using hackathon projects like macgas.xyz for gasless payments.`);
}

main().catch(console.error);
