#!/usr/bin/env node
/**
 * generate-llms.js — Build llms.txt with all 58 crypto endpoints for agent discovery.
 * Silences module startup logs (redirected to stderr) so output is clean.
 * Usage: node scripts/generate-llms.js [outFile]
 */
'use strict';
var fs = require('fs');
var path = require('path');

var realLog = console.log;
console.log = console.error;
var MODULES = [
  ['level36-crypto-market', 'L36_TOOLS', 'Crypto Market Intelligence (CoinGecko)'],
  ['level37-defillama', 'L37_TOOLS', 'DeFi Protocol Data (DefiLlama)'],
  ['level38-onchain', 'L38_TOOLS', 'On-chain Analytics (Base RPC + CoinGecko)'],
  ['level39-dex-token', 'L39_TOOLS', 'DEX & Token Data (GeckoTerminal + DEXScreener)'],
  ['level40-token-security', 'L40_TOOLS', 'Token Security & Airdrop (GoPlus + Blockscout)'],
  ['level41-hyperliquid', 'L41_TOOLS', 'Hyperliquid Perpetuals'],
  ['level42-crosschain', 'L42_TOOLS', 'Cross-chain Bridge & L2 Data'],
  ['level43-prediction-markets', 'L43_TOOLS', 'Prediction Markets (Polymarket)'],
  ['level44-solana', 'L44_TOOLS', 'Solana Ecosystem (Jupiter + RPC)'],
  ['level45-nft', 'L45_TOOLS', 'NFT & Collectibles (CoinGecko NFT)'],
  ['level46-sentiment', 'L46_TOOLS', 'Market Sentiment & On-chain Composite'],
  ['level47-premium', 'L47_TOOLS', 'Premium Bundled Briefings (high-ARPU)'],
  ['level48-sports', 'L48_TOOLS', 'Sports Live Data (ESPN, free)'],
  ['level49-weather', 'L49_TOOLS', 'Weather, Air Quality & FX (Open-Meteo, ExchangeRate-API)'],
];
var loaded = [];
MODULES.forEach(function(m) {
  var mod = require('../lib/utils-tools-' + m[0]);
  loaded.push({ title: m[2], tools: mod[m[1]] || [] });
});
console.log = realLog;

var BASE = 'https://autotasker.highkingflower.com';
var L = [];
L.push('# AutoTasker Hub');
L.push('');
L.push('Pay-per-call data API for AI agents over the x402 protocol. 190 endpoints total:');
L.push('20 China social/trending data + 86 crypto/sports/weather data + 84 utility endpoints.');
L.push('All paid calls settle in USDC on Base mainnet (eip155:8453) via the PayAI facilitator.');
L.push('No API key, no signup — send an x402 payment signature with the request.');
L.push('');
L.push('## Discovery');
L.push('- GET /.well-known/x402 — x402 service discovery document');
L.push('- GET /.well-known/mcp.json — MCP server discovery (109 tools)');
L.push('- GET /openapi.json — OpenAPI 3.0 spec (190 endpoints)');
L.push('- POST /mcp — MCP JSON-RPC: initialize / tools/list / tools/call');
L.push('- GET /api/x402/proof — on-chain settlement proof (authoritative)');
L.push('- GET /api/status — health check');
L.push('');
L.push('## Payment');
L.push('Network: eip155:8453 (Base) · Asset: USDC 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913');
L.push('PayTo: 0xb9A9E6d9C4Ad1635aA685bba2e235A515A94773C · Facilitator: https://facilitator.payai.network');
L.push('Unpaid calls return HTTP 402 with a PAYMENT-REQUIRED header. Retry with a valid PAYMENT-SIGNATURE header.');
L.push('');
L.push('## Crypto & Digital Asset Data + Sports/Weather Endpoints (86)');
L.push('All crypto tools are read-only metadata APIs. Prices in USDC per call.');
L.push('');
loaded.forEach(function(group) {
  L.push('### ' + group.title);
  group.tools.forEach(function(t) {
    var price = t._price || 0.05;
    var params = Object.keys(t.inputSchema.properties || {});
    var required = (t.inputSchema.required || []);
    var reqTxt = params.map(function(p) {
      return p + (required.indexOf(p) >= 0 ? ' (required)' : '');
    }).join(', ');
    var desc = (t.description || '').replace(/\s*\(\$[\d.]+ USDC\/call\)/, '');
    L.push('- GET /api/x402/' + t.name + ' ($' + price.toFixed(2) + ') — ' + desc + (reqTxt ? ' | params: ' + reqTxt : ''));
  });
  L.push('');
});
L.push('## Free samples');
L.push('- GET /api/x402/sample?limit=N — sample China trending data (no payment)');
L.push('- GET /api/x402/hotlist — China hot search boards ($0.05)');
L.push('');
L.push('## Notes');
L.push('- Crypto data sources: CoinGecko, DefiLlama, GeckoTerminal, DEXScreener, GoPlus, Blockscout, Hyperliquid, Polymarket, Jupiter, Solana RPC, Base RPC.');
L.push('- Upstream APIs are free public endpoints; no key required by callers beyond the x402 payment signature.');
L.push('- Every paid call is settled on-chain and independently verifiable at /api/x402/proof.');
L.push('');

var out = L.join('\n');
var outFile = process.argv[2] || path.join(__dirname, '..', 'llms-full.txt');
fs.writeFileSync(outFile, out, 'utf8');
console.error('[llms] wrote ' + outFile + ' (' + out.length + ' bytes, ' + loaded.reduce(function(s, g) { return s + g.tools.length; }, 0) + ' crypto tools)');
