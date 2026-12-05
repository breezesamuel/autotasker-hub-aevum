/**
 * mcp-discovery.js — MCP Protocol Discovery Document
 *
 * 标准路径: GET /.well-known/mcp.json
 *
 * 让 Claude Desktop / Cursor / Windsurf / Continue 等编辑器自动发现
 * 并注册我们的 MCP server。
 *
 * 协议规范参考: https://modelcontextprotocol.io/specification/2024-11-05/basic/discovery
 */
'use strict';

const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const TREASURY = '0xb9A9E6d9C4Ad1635aA685bba2e235A515A94773C';
const NETWORK = 'eip155:8453';
const ASSET = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const FACILITATOR = 'https://facilitator.payai.network';

// 从 payments.js 读取价格配置（如果可用）
let PRICE_MAP = {};
try {
  const pay = require('./payments');
  const summary = pay.getSummary();
  PRICE_MAP = { usd: 0.05, atomic: 50000 }; // default fallback
} catch (e) {}

const TOOLS = [
  {
    name: 'get_hotlist',
    description: 'Get trending posts from Chinese social media platforms (Weibo, Zhihu, Douban, Bilibili, Tieba)',
    inputSchema: {
      type: 'object',
      properties: {
        board: {
          type: 'string',
          enum: ['weiboHot', 'zhihu', 'douban', 'bilibili', 'tieba'],
          description: 'Which board to query. Default: weiboHot',
          default: 'weiboHot',
        },
        limit: {
          type: 'integer',
          description: 'Number of items to return (max 20)',
          default: 10,
          minimum: 1,
          maximum: 20,
        },
      },
      required: ['board'],
    },
    price: { usd: 0.05, atomic: 50000, asset: ASSET, network: NETWORK, payTo: TREASURY },
    tags: ['trending', 'china', 'social-media', 'hot-list'],
  },
  {
    name: 'search_chinese_social',
    description: 'Search across Chinese social media platforms for keywords, topics, or events',
    inputSchema: {
      type: 'object',
      properties: {
        q: {
          type: 'string',
          description: 'Search query (Chinese or English keywords)',
        },
        limit: {
          type: 'integer',
          description: 'Max results (1-20)',
          default: 10,
        },
      },
      required: ['q'],
    },
    price: { usd: 0.05, atomic: 50000, asset: ASSET, network: NETWORK, payTo: TREASURY },
    tags: ['search', 'keyword', 'china', 'social-media'],
  },
  {
    name: 'export_full_dataset',
    description: 'Export the complete current dataset with all fields and metadata',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    price: { usd: 0.50, atomic: 500000, asset: ASSET, network: NETWORK, payTo: TREASURY },
    tags: ['export', 'dataset', 'full', 'batch'],
  },
];

// Utility tools (dynamically loaded if available)
try {
  const utils = require('./utils-tools');
  for (const tool of (utils.UTIL_TOOLS || []).slice(0, 20)) {
    TOOLS.push({
      name: tool.name,
      description: tool.description || `Utility tool: ${tool.name}`,
      inputSchema: tool.inputSchema || { type: 'object', properties: {} },
      price: { usd: 0.01, atomic: 10000, asset: ASSET, network: NETWORK, payTo: TREASURY },
      tags: ['utility', 'tool'],
    });
  }
} catch (e) { /* utils not available */ }

// ── CRYPTO / SPORTS / WEATHER DATA TOOLS (L36-L49, 86 endpoints) ───────────
// Dynamically load all new crypto modules. Each exports its tool list + prices.
const CRYPTO_MODULES = [
  ['level36-crypto-market', 'L36_TOOLS', 'crypto', 'market-data', 'coingecko'],
  ['level37-defillama', 'L37_TOOLS', 'crypto', 'defi', 'defillama'],
  ['level38-onchain', 'L38_TOOLS', 'crypto', 'onchain', 'base-rpc'],
  ['level39-dex-token', 'L39_TOOLS', 'crypto', 'dex', 'geckoterminal'],
  ['level40-token-security', 'L40_TOOLS', 'crypto', 'security', 'goplus'],
  ['level41-hyperliquid', 'L41_TOOLS', 'crypto', 'perpetuals', 'hyperliquid'],
  ['level42-crosschain', 'L42_TOOLS', 'crypto', 'bridges', 'defillama'],
  ['level43-prediction-markets', 'L43_TOOLS', 'crypto', 'prediction', 'polymarket'],
  ['level44-solana', 'L44_TOOLS', 'crypto', 'solana', 'jupiter'],
  ['level45-nft', 'L45_TOOLS', 'crypto', 'nft', 'coingecko-nft'],
  ['level46-sentiment', 'L46_TOOLS', 'crypto', 'sentiment', 'alternative-me'],
  ['level47-premium', 'L47_TOOLS', 'crypto', 'premium', 'composite'],
  ['level48-sports', 'L48_TOOLS', 'sports', 'live-data', 'espn'],
  ['level49-weather', 'L49_TOOLS', 'weather', 'env-fx', 'open-meteo'],
];
let CRYPTO_TOOL_COUNT = 0;
for (const [modFile, exportKey, ...tags] of CRYPTO_MODULES) {
  try {
    const mod = require('./utils-tools-' + modFile);
    const tools = mod[exportKey] || [];
    const prices = mod.PRICE_BY_TOOL || {};
    for (const t of tools) {
      const usd = (prices[t.name] && prices[t.name].usd) || t._price || 0.05;
      TOOLS.push({
        name: t.name,
        description: (t.description || '').replace(/\s*\(\$[\d.]+ USDC\/call\)/, ''),
        inputSchema: t.inputSchema || { type: 'object', properties: {} },
        price: { usd, atomic: Math.round(usd * 1e6), asset: ASSET, network: NETWORK, payTo: TREASURY },
        tags: ['crypto', ...tags],
      });
      CRYPTO_TOOL_COUNT++;
    }
  } catch (e) { /* module not deployed yet */ }
}

function buildDiscoveryDoc(host) {
  return {
    // MCP protocol version
    schema_version: '2024-11-05',
    // Server metadata
    server: {
      name: 'AutoTasker Hub',
      version: '5.2.0',
      description: 'Real-time data API: 86 data endpoints (crypto, sports, weather/FX) + Chinese social data. x402 USDC settlement on Base mainnet.',
      icon: 'https://autotasker.highkingflower.com/favicon.ico',
      author: 'AutoTasker Team',
      url: `https://${host}`,
    },
    // How to connect (for IDEs/editors)
    transport: {
      type: 'http',
      endpoint: `https://${host}/mcp`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
      },
    },
    // Payment configuration (x402)
    payment: {
      protocol: 'x402-v2',
      network: NETWORK,
      networkName: 'Base',
      asset: ASSET,
      payTo: TREASURY,
      facilitator: FACILITATOR,
      minAtomic: 10000, // $0.01
      verifyUrl: `https://basescan.org/address/${TREASURY}`,
    },
    // Available tools
    tools: TOOLS,
    // Free endpoints (no payment required)
    freeEndpoints: [
      'GET /api/status',
      'GET /api/x402/sample',
      'GET /api/x402/summary',
      'POST /mcp (initialize, tools/list)',
      'GET /.well-known/mcp.json',
      'GET /.well-known/x402',
      'GET /api/x402/proof',
      'GET /trust',
      'GET /faq',
    ],
    // Paid endpoints summary
    pricing: {
      hotlist: '$0.05 USD',
      search: '$0.05 USD',
      fullExport: '$0.50 USD',
      utilities: '$0.01 USD each',
      cryptoBasic: '$0.02-$0.05 USD (prices, gas, token meta)',
      cryptoAggregated: '$0.10-$0.15 USD (TVL, DEX, security, bridges)',
      cryptoPremium: '$0.20-$0.30 USD (sentiment, whale, hedge)',
    },
    // Crypto catalog (agent discovery)
    cryptoCatalog: {
      toolCount: CRYPTO_TOOL_COUNT,
      categories: CRYPTO_MODULES.map(([file, key, c, category, source]) => ({ category, source, module: file })),
      network: NETWORK,
      asset: ASSET,
      note: 'All crypto tools are read-only metadata APIs. No wallet/private key required by the caller beyond x402 payment signature.',
      examples: [
        'crypto_price_lookup — live BTC/ETH prices',
        'defi_yield_search — Base USDC APY opportunities',
        'token_security_scan — honeypot/tax/blacklist check',
        'hl_funding_rate — Hyperliquid perp funding',
        'prediction_market_scan — Polymarket top markets',
        'nft_floor_tracker — NFT collection floor price',
      ],
    },
    // Trust & verification
    trust: {
      treasuryAddress: TREASURY,
      basescan: `https://basescan.org/address/${TREASURY}`,
      proofApi: `https://${host}/api/x402/proof`,
      reconcileApi: `https://${host}/api/x402/reconcile`,
      referralProgram: { rebateBps: 1000, minPayoutUsd: 1 },
    },
    // Documentation links
    docs: {
      llmsTxt: `https://${host}/llms.txt`,
      offer: `https://${host}/offer.html`,
      trust: `https://${host}/trust`,
      faq: `https://${host}/faq`,
      metrics: `https://${host}/api/metrics`,
    },
    // Rate limits (transparent)
    limits: {
      referrerCreationPerHourPerIp: 5,
      supportTicketsPerHourPerIp: 5,
      apiCallsPerMinutePerWallet: 'unlimited (pay-per-use)',
    },
    // Policy highlights
    policies: {
      noHft: true,
      inboundOnly: true,
      zeroInflation: true,
      treasunityDirectPay: true,
      auditInvariant: 'ledger.settledCount <= on-chain.inboundCount',
    },
  };
}

module.exports = { buildDiscoveryDoc, TOOLS };
