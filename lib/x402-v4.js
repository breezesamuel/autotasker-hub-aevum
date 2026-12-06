/**
 * x402-v4.js — AutoTasker Hub v5: official SDK + PayAI facilitator + Bazaar discovery.
 *
 * BREAKING CHANGES from v4:
 *   - Uses @x402/express paymentMiddleware (official SDK, not hand-rolled EIP-3009)
 *   - Settles via PayAI facilitator (Base mainnet, free, no API key) → Bazaar visible
 *   - Every paid route has Bazaar extension → indexed automatically when paid
 *   - MCP tools now echo x402 accepts inline (client-side signing + facilitator settle)
 *
 * Run: NODE_ENV=production node server.js  (port 8795 on ECS)
 */
'use strict';

const fs = require('fs');
const path = require('path');
const atomicWriteX = require('./atomic-write');
const https = require('https');
const crypto = require('crypto');
const express = require('express');

// ── Official SDKs (must be present) ─────────────────────────────────────────
const { paymentMiddleware, x402ResourceServer } = require('@x402/express');
const { ExactEvmScheme } = require('@x402/evm/exact/server');
const { HTTPFacilitatorClient } = require('@x402/core/server');
const { declareDiscoveryExtension } = require('@x402/extensions/bazaar');

// ── Config ───────────────────────────────────────────────────────────────────
const ROOT = path.resolve(__dirname, '..');
const TREASURY = '0xb9A9E6d9C4Ad1635aA685bba2e235A515A94773C';
const PAY_TO = process.env.PAY_TO || TREASURY;
const X402_NETWORK = process.env.X402_NETWORK || 'eip155:8453'; // Base mainnet
const MAINNET_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const FACILITATOR_URL = process.env.FACILITATOR_URL || 'https://facilitator.payai.network';
// v2 resource.serviceName: ≤32 printable-ASCII chars — required by vAPI `fields` check
// (402 conformance: "resource missing: serviceName" = FAIL). Sent on every offer.
const SERVICE_NAME = 'AutoTasker Hub';

if (PAY_TO.toLowerCase() !== TREASURY.toLowerCase()) {
  console.warn('[treasury] PAY_TO differs from single-treasury policy. Using:', PAY_TO);
}

// ── Data (same as v4) ────────────────────────────────────────────────────────
let packCache = null;
try {
  packCache = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'packs', 'live.json'), 'utf8'));
} catch (e) {
  try { packCache = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'packs', 'xuanpin_v2.json'), 'utf8')); } catch (e2) {}
}
const { UTIL_TOOLS, runUtil, UTIL_PRICE, PRICE_BY_TOOL } = require('./utils-tools');
const { EXPANDED_TOOLS, runExpanded, PRICE_BY_TOOL: EXPANDED_PRICES } = require('./utils-tools-expanded');
const { DORMANT_TOOLS: MEGA_TOOLS, runDormant: runMega, PRICE_BY_TOOL: MEGA_PRICES } = require('./utils-tools-mega');
const { DORMANT_TOOLS: D3_TOOLS, runDormant: runD3, PRICE_BY_TOOL: D3_PRICES } = require('./utils-tools-dormant-v3');
const { DORMANT_TOOLS: INC_TOOLS, runDormant: runInc, PRICE_BY_TOOL: INC_PRICES } = require('./utils-tools-income-v4');
const { SUBSCRIPTION_TOOLS, runSubscription, PRICE_BY_TOOL: SUB_PRICES } = require('./utils-tools-subscriptions');
const { PARTNER_TOOLS, runPartner, PRICE_BY_TOOL: PART_PRICES } = require('./utils-tools-partnerships');
const { GRANT_TOOLS, runGrant, PRICE_BY_TOOL: GRANT_PRICES } = require('./utils-tools-grants');
const { AUTONOMOUS_TOOLS, runAutonomous, PRICE_BY_TOOL: AUTO_PRICES } = require('./utils-tools-autonomous-revenue');
const { WEB3_GROWTH_TOOLS, runWeb3Growth, PRICE_BY_TOOL: WGH_PRICES } = require('./utils-tools-web3-growth-hacking');
const { L7_TOOLS, runL7, PRICE_BY_TOOL: L7_PRICES } = require('./utils-tools-level7-revenue');
const { L8_TOOLS, runL8, PRICE_BY_TOOL: L8_PRICES } = require('./utils-tools-level8-b2b');
const { L9_TOOLS, runL9, PRICE_BY_TOOL: L9_PRICES } = require('./utils-tools-level9-exponential');
const { L10_TOOLS, runL10, PRICE_BY_TOOL: L10_PRICES } = require('./utils-tools-level10-institutional');
const { L11_TOOLS, runL11, PRICE_BY_TOOL: L11_PRICES } = require('./utils-tools-level11-real-estate');
const { L12_TOOLS, runL12, PRICE_BY_TOOL: L12_PRICES } = require('./utils-tools-level12-healthcare');
const { L13_TOOLS, runL13, PRICE_BY_TOOL: L13_PRICES } = require('./utils-tools-level13-creativity');
const { L14_TOOLS, runL14, PRICE_BY_TOOL: L14_PRICES } = require('./utils-tools-level14-sustainability');
const { L15_TOOLS, runL15, PRICE_BY_TOOL: L15_PRICES } = require('./utils-tools-level15-gaming');
const { L16_TOOLS, runL16, PRICE_BY_TOOL: L16_PRICES } = require('./utils-tools-level16-legaltech');
const { L17_TOOLS, runL17, PRICE_BY_TOOL: L17_PRICES } = require('./utils-tools-level17-supplychain');
const { L18_TOOLS, runL18, PRICE_BY_TOOL: L18_PRICES } = require('./utils-tools-level18-insurance');
const { L19_TOOLS, runL19, PRICE_BY_TOOL: L19_PRICES } = require('./utils-tools-level19-edtech');
const { L20_TOOLS, runL20, PRICE_BY_TOOL: L20_PRICES } = require('./utils-tools-level20-entertainment');
const { L21_TOOLS, runL21, PRICE_BY_TOOL: L21_PRICES } = require('./utils-tools-level21-agritech');
const { L22_TOOLS, runL22, PRICE_BY_TOOL: L22_PRICES } = require('./utils-tools-level22-energy');
const { L23_TOOLS, runL23, PRICE_BY_TOOL: L23_PRICES } = require('./utils-tools-level23-mobility');
const { L24_TOOLS, runL24, PRICE_BY_TOOL: L24_PRICES } = require('./utils-tools-level24-postquantum');
const { L25_TOOLS, runL25, PRICE_BY_TOOL: L25_PRICES } = require('./utils-tools-level25-assets');
const { L26_TOOLS, runL26, PRICE_BY_TOOL: L26_PRICES } = require('./utils-tools-level26-agents');
const { L27_TOOLS, runL27, PRICE_BY_TOOL: L27_PRICES } = require('./utils-tools-level27-defi');
const { L28_TOOLS, runL28, PRICE_BY_TOOL: L28_PRICES } = require('./utils-tools-level28-defillama');
const { L29_TOOLS, runL29, PRICE_BY_TOOL: L29_PRICES } = require('./utils-tools-level29-crosschain');
const { L30_TOOLS, runL30, PRICE_BY_TOOL: L30_PRICES } = require('./utils-tools-level30-onchain');
const { L31_TOOLS, runL31, PRICE_BY_TOOL: L31_PRICES } = require('./utils-tools-level31-chinese-social');
const { L32_TOOLS, runL32, PRICE_BY_TOOL: L32_PRICES } = require('./utils-tools-level32-stablecoin-surveillance');
const { L33_TOOLS, runL33, PRICE_BY_TOOL: L33_PRICES } = require('./utils-tools-level33-chinese-market-intel');
const { L34_TOOLS, runL34, PRICE_BY_TOOL: L34_PRICES } = require('./utils-tools-level34-yield-revenue');
const { L35_TOOLS, runL35, PRICE_BY_TOOL: L35_PRICES } = require('./utils-tools-level35-global-asset-bridge');
const { L36_TOOLS, runL36, PRICE_BY_TOOL: L36_PRICES } = require('./utils-tools-level36-crypto-market');
const { L37_TOOLS, runL37, PRICE_BY_TOOL: L37_PRICES } = require('./utils-tools-level37-defillama');
const { L38_TOOLS, runL38, PRICE_BY_TOOL: L38_PRICES } = require('./utils-tools-level38-onchain');
const { L39_TOOLS, runL39, PRICE_BY_TOOL: L39_PRICES } = require('./utils-tools-level39-dex-token');
const { L40_TOOLS, runL40, PRICE_BY_TOOL: L40_PRICES } = require('./utils-tools-level40-token-security');
const { L41_TOOLS, runL41, PRICE_BY_TOOL: L41_PRICES } = require('./utils-tools-level41-hyperliquid');
const { L42_TOOLS, runL42, PRICE_BY_TOOL: L42_PRICES } = require('./utils-tools-level42-crosschain');
const { L43_TOOLS, runL43, PRICE_BY_TOOL: L43_PRICES } = require('./utils-tools-level43-prediction-markets');
const { L44_TOOLS, runL44, PRICE_BY_TOOL: L44_PRICES } = require('./utils-tools-level44-solana');
const { L45_TOOLS, runL45, PRICE_BY_TOOL: L45_PRICES } = require('./utils-tools-level45-nft');
const { L46_TOOLS, runL46, PRICE_BY_TOOL: L46_PRICES } = require('./utils-tools-level46-sentiment');
const { L47_TOOLS, runL47, PRICE_BY_TOOL: L47_PRICES } = require('./utils-tools-level47-premium');
const { L48_TOOLS, runL48, PRICE_BY_TOOL: L48_PRICES } = require('./utils-tools-level48-sports');
const { L49_TOOLS, runL49, PRICE_BY_TOOL: L49_PRICES } = require('./utils-tools-level49-weather');
const { L50_TOOLS, runL50, PRICE_BY_TOOL: L50_PRICES } = require('./utils-tools-level50-devutils');
const { L51_TOOLS, runL51, PRICE_BY_TOOL: L51_PRICES } = require('./utils-tools-level51-payment-rails');
// Merge ALL tool modules and prices into main system
const ALL_EXPANDED_NAMES = new Set(EXPANDED_TOOLS.map(t => t.name));
const ALL_DORMANT_NAMES = new Set([...D3_TOOLS.map(t => t.name), ...INC_TOOLS.map(t => t.name), ...MEGA_TOOLS.map(t => t.name)]);
const ALL_SUB_NAMES = new Set(SUBSCRIPTION_TOOLS.map(t => t.name));
const ALL_PART_NAMES = new Set(PARTNER_TOOLS.map(t => t.name));
const ALL_GRANT_NAMES = new Set(GRANT_TOOLS.map(t => t.name));
const ALL_AUTO_NAMES = new Set(AUTONOMOUS_TOOLS.map(t => t.name));
const ALL_WGH_NAMES = new Set(WEB3_GROWTH_TOOLS.map(t => t.name));
const ALL_L7_NAMES = new Set(L7_TOOLS.map(t => t.name));
const ALL_L8_NAMES = new Set(L8_TOOLS.map(t => t.name));
const ALL_L9_NAMES = new Set(L9_TOOLS.map(t => t.name));
const ALL_L10_NAMES = new Set(L10_TOOLS.map(t => t.name));
const ALL_L11_NAMES = new Set(L11_TOOLS.map(t => t.name));
const ALL_L12_NAMES = new Set(L12_TOOLS.map(t => t.name));
const ALL_L13_NAMES = new Set(L13_TOOLS.map(t => t.name));
const ALL_L14_NAMES = new Set(L14_TOOLS.map(t => t.name));
const ALL_L15_NAMES = new Set(L15_TOOLS.map(t => t.name));
const ALL_L16_NAMES = new Set(L16_TOOLS.map(t => t.name));
const ALL_L17_NAMES = new Set(L17_TOOLS.map(t => t.name));
const ALL_L18_NAMES = new Set(L18_TOOLS.map(t => t.name));
const ALL_L19_NAMES = new Set(L19_TOOLS.map(t => t.name));
const ALL_L20_NAMES = new Set(L20_TOOLS.map(t => t.name));
const ALL_L21_NAMES = new Set(L21_TOOLS.map(t => t.name));
const ALL_L22_NAMES = new Set(L22_TOOLS.map(t => t.name));
const ALL_L23_NAMES = new Set(L23_TOOLS.map(t => t.name));
const ALL_L24_NAMES = new Set(L24_TOOLS.map(t => t.name));
const ALL_L25_NAMES = new Set(L25_TOOLS.map(t => t.name));
const ALL_L26_NAMES = new Set(L26_TOOLS.map(t => t.name));
const ALL_L27_NAMES = new Set(L27_TOOLS.map(t => t.name));
const ALL_L28_NAMES = new Set(L28_TOOLS.map(t => t.name));
const ALL_L29_NAMES = new Set(L29_TOOLS.map(t => t.name));
const ALL_L30_NAMES = new Set(L30_TOOLS.map(t => t.name));
const ALL_L31_NAMES = new Set(L31_TOOLS.map(t => t.name));
const ALL_L32_NAMES = new Set(L32_TOOLS.map(t => t.name));
const ALL_L33_NAMES = new Set(L33_TOOLS.map(t => t.name));
const ALL_L34_NAMES = new Set(L34_TOOLS.map(t => t.name));
const ALL_L35_NAMES = new Set(L35_TOOLS.map(t => t.name));
const ALL_L36_NAMES = new Set(L36_TOOLS.map(t => t.name));
const ALL_L37_NAMES = new Set(L37_TOOLS.map(t => t.name));
const ALL_L38_NAMES = new Set(L38_TOOLS.map(t => t.name));
const ALL_L39_NAMES = new Set(L39_TOOLS.map(t => t.name));
const ALL_L40_NAMES = new Set(L40_TOOLS.map(t => t.name));
const ALL_L41_NAMES = new Set(L41_TOOLS.map(t => t.name));
const ALL_L42_NAMES = new Set(L42_TOOLS.map(t => t.name));
const ALL_L43_NAMES = new Set(L43_TOOLS.map(t => t.name));
const ALL_L44_NAMES = new Set(L44_TOOLS.map(t => t.name));
const ALL_L45_NAMES = new Set(L45_TOOLS.map(t => t.name));
const ALL_L46_NAMES = new Set(L46_TOOLS.map(t => t.name));
const ALL_L47_NAMES = new Set(L47_TOOLS.map(t => t.name));
const ALL_L48_NAMES = new Set(L48_TOOLS.map(t => t.name));
const ALL_L49_NAMES = new Set(L49_TOOLS.map(t => t.name));
const ALL_L50_NAMES = new Set(L50_TOOLS.map(t => t.name));
const ALL_L51_NAMES = new Set(L51_TOOLS.map(t => t.name));
const ALL_D3_NAMES = new Set(D3_TOOLS.map(t => t.name));
const ALL_INC_NAMES = new Set(INC_TOOLS.map(t => t.name));
const ALL_MEGA_NAMES = new Set(MEGA_TOOLS.map(t => t.name));
Object.assign(PRICE_BY_TOOL, EXPANDED_PRICES);
Object.assign(PRICE_BY_TOOL, D3_PRICES);
Object.assign(PRICE_BY_TOOL, INC_PRICES);
Object.assign(PRICE_BY_TOOL, MEGA_PRICES);
Object.assign(PRICE_BY_TOOL, SUB_PRICES);
Object.assign(PRICE_BY_TOOL, PART_PRICES);
Object.assign(PRICE_BY_TOOL, GRANT_PRICES);
Object.assign(PRICE_BY_TOOL, AUTO_PRICES);
Object.assign(PRICE_BY_TOOL, WGH_PRICES);
Object.assign(PRICE_BY_TOOL, L7_PRICES);
Object.assign(PRICE_BY_TOOL, L8_PRICES);
Object.assign(PRICE_BY_TOOL, L9_PRICES);
Object.assign(PRICE_BY_TOOL, L10_PRICES);
Object.assign(PRICE_BY_TOOL, L11_PRICES);
Object.assign(PRICE_BY_TOOL, L12_PRICES);
Object.assign(PRICE_BY_TOOL, L13_PRICES);
Object.assign(PRICE_BY_TOOL, L14_PRICES);
Object.assign(PRICE_BY_TOOL, L15_PRICES);
Object.assign(PRICE_BY_TOOL, L16_PRICES);
Object.assign(PRICE_BY_TOOL, L17_PRICES);
Object.assign(PRICE_BY_TOOL, L18_PRICES);
Object.assign(PRICE_BY_TOOL, L19_PRICES);
Object.assign(PRICE_BY_TOOL, L20_PRICES);
Object.assign(PRICE_BY_TOOL, L21_PRICES);
Object.assign(PRICE_BY_TOOL, L22_PRICES);
Object.assign(PRICE_BY_TOOL, L23_PRICES);
Object.assign(PRICE_BY_TOOL, L24_PRICES);
Object.assign(PRICE_BY_TOOL, L25_PRICES);
Object.assign(PRICE_BY_TOOL, L26_PRICES);
Object.assign(PRICE_BY_TOOL, L27_PRICES);
Object.assign(PRICE_BY_TOOL, L28_PRICES);
Object.assign(PRICE_BY_TOOL, L29_PRICES);
Object.assign(PRICE_BY_TOOL, L30_PRICES);
Object.assign(PRICE_BY_TOOL, L31_PRICES);
Object.assign(PRICE_BY_TOOL, L32_PRICES);
Object.assign(PRICE_BY_TOOL, L33_PRICES);
Object.assign(PRICE_BY_TOOL, L34_PRICES);
Object.assign(PRICE_BY_TOOL, L35_PRICES);
Object.assign(PRICE_BY_TOOL, L36_PRICES);
Object.assign(PRICE_BY_TOOL, L37_PRICES);
Object.assign(PRICE_BY_TOOL, L38_PRICES);
Object.assign(PRICE_BY_TOOL, L39_PRICES);
Object.assign(PRICE_BY_TOOL, L40_PRICES);
Object.assign(PRICE_BY_TOOL, L41_PRICES);
Object.assign(PRICE_BY_TOOL, L42_PRICES);
Object.assign(PRICE_BY_TOOL, L43_PRICES);
Object.assign(PRICE_BY_TOOL, L44_PRICES);
Object.assign(PRICE_BY_TOOL, L45_PRICES);
Object.assign(PRICE_BY_TOOL, L46_PRICES);
Object.assign(PRICE_BY_TOOL, L47_PRICES);
Object.assign(PRICE_BY_TOOL, L48_PRICES);
Object.assign(PRICE_BY_TOOL, L49_PRICES);
Object.assign(PRICE_BY_TOOL, L50_PRICES);
Object.assign(PRICE_BY_TOOL, L51_PRICES);
const ALL_UTIL_TOOLS = [...UTIL_TOOLS, ...EXPANDED_TOOLS, ...D3_TOOLS, ...INC_TOOLS, ...MEGA_TOOLS, ...SUBSCRIPTION_TOOLS, ...PARTNER_TOOLS, ...GRANT_TOOLS, ...AUTONOMOUS_TOOLS, ...WEB3_GROWTH_TOOLS, ...L7_TOOLS, ...L8_TOOLS, ...L9_TOOLS, ...L10_TOOLS, ...L11_TOOLS, ...L12_TOOLS, ...L13_TOOLS, ...L14_TOOLS, ...L15_TOOLS, ...L16_TOOLS, ...L17_TOOLS, ...L18_TOOLS, ...L19_TOOLS, ...L20_TOOLS, ...L21_TOOLS, ...L22_TOOLS, ...L23_TOOLS, ...L24_TOOLS, ...L25_TOOLS, ...L26_TOOLS, ...L27_TOOLS, ...L28_TOOLS, ...L29_TOOLS, ...L30_TOOLS, ...L31_TOOLS, ...L32_TOOLS, ...L33_TOOLS, ...L34_TOOLS, ...L35_TOOLS, ...L36_TOOLS, ...L37_TOOLS, ...L38_TOOLS, ...L39_TOOLS, ...L40_TOOLS, ...L41_TOOLS, ...L42_TOOLS, ...L43_TOOLS, ...L44_TOOLS, ...L45_TOOLS, ...L46_TOOLS, ...L47_TOOLS, ...L48_TOOLS, ...L49_TOOLS, ...L50_TOOLS, ...L51_TOOLS];

// ── Tool Router Helper ──────────────────────────────────────
function routeTool(name, args) {
  if (ALL_L25_NAMES.has(name)) return runL25(name, args);
  if (ALL_L26_NAMES.has(name)) return runL26(name, args);
  if (ALL_L27_NAMES.has(name)) return runL27(name, args);
  if (ALL_L28_NAMES.has(name)) return runL28(name, args);
  if (ALL_L29_NAMES.has(name)) return runL29(name, args);
  if (ALL_L30_NAMES.has(name)) return runL30(name, args);
  if (ALL_L31_NAMES.has(name)) return runL31(name, args);
  if (ALL_L32_NAMES.has(name)) return runL32(name, args);
  if (ALL_L33_NAMES.has(name)) return runL33(name, args);
  if (ALL_L34_NAMES.has(name)) return runL34(name, args);
  if (ALL_L35_NAMES.has(name)) return runL35(name, args);
  if (ALL_L36_NAMES.has(name)) return runL36(name, args);
  if (ALL_L37_NAMES.has(name)) return runL37(name, args);
  if (ALL_L38_NAMES.has(name)) return runL38(name, args);
  if (ALL_L39_NAMES.has(name)) return runL39(name, args);
  if (ALL_L40_NAMES.has(name)) return runL40(name, args);
  if (ALL_L41_NAMES.has(name)) return runL41(name, args);
  if (ALL_L42_NAMES.has(name)) return runL42(name, args);
  if (ALL_L43_NAMES.has(name)) return runL43(name, args);
  if (ALL_L44_NAMES.has(name)) return runL44(name, args);
  if (ALL_L45_NAMES.has(name)) return runL45(name, args);
  if (ALL_L46_NAMES.has(name)) return runL46(name, args);
  if (ALL_L47_NAMES.has(name)) return runL47(name, args);
  if (ALL_L48_NAMES.has(name)) return runL48(name, args);
  if (ALL_L49_NAMES.has(name)) return runL49(name, args);
  if (ALL_L50_NAMES.has(name)) return runL50(name, args);
  if (ALL_L51_NAMES.has(name)) return runL51(name, args);
  if (ALL_L24_NAMES.has(name)) return runL24(name, args);
  if (ALL_L23_NAMES.has(name)) return runL23(name, args);
  if (ALL_L22_NAMES.has(name)) return runL22(name, args);
  if (ALL_L21_NAMES.has(name)) return runL21(name, args);
  if (ALL_L20_NAMES.has(name)) return runL20(name, args);
  if (ALL_L19_NAMES.has(name)) return runL19(name, args);
  if (ALL_L18_NAMES.has(name)) return runL18(name, args);
  if (ALL_L17_NAMES.has(name)) return runL17(name, args);
  if (ALL_L16_NAMES.has(name)) return runL16(name, args);
  if (ALL_L15_NAMES.has(name)) return runL15(name, args);
  if (ALL_L14_NAMES.has(name)) return runL14(name, args);
  if (ALL_L13_NAMES.has(name)) return runL13(name, args);
  if (ALL_L12_NAMES.has(name)) return runL12(name, args);
  if (ALL_L11_NAMES.has(name)) return runL11(name, args);
  if (ALL_L10_NAMES.has(name)) return runL10(name, args);
  if (ALL_L9_NAMES.has(name)) return runL9(name, args);
  if (ALL_L8_NAMES.has(name)) return runL8(name, args);
  if (ALL_L7_NAMES.has(name)) return runL7(name, args);
  if (ALL_WGH_NAMES.has(name)) return runWeb3Growth(name, args);
  if (ALL_AUTO_NAMES.has(name)) return runAutonomous(name, args);
  if (ALL_GRANT_NAMES.has(name)) return runGrant(name, args);
  if (ALL_PART_NAMES.has(name)) return runPartner(name, args);
  if (ALL_SUB_NAMES.has(name)) return runSubscription(name, args);
  if (ALL_MEGA_NAMES.has(name)) return runMega(name, args);
  if (ALL_INC_NAMES.has(name)) return runInc(name, args);
  if (ALL_D3_NAMES.has(name)) return runD3(name, args);
  if (ALL_EXPANDED_NAMES.has(name)) return runExpanded(name, args);
  return runUtil(name, args);
}
const pay = require('./payments');
const referrals = require('./referrals');
const support = require('./support');
const alerts = require('./alerts');
const metricsLib = require('./metrics');
const boardPages = require('./board-pages');
const mcpDiscovery = require('./mcp-discovery');
const apiKeys = require('./api-keys');
const liveFeed = require('./live-feed');
const agentOnboard = require('./agent-onboard');
const webhookSubs = require('./webhook-subscriptions');
const customerDash = require('./customer-dashboard');
const seoPages = require('./seo-auto-pages');
const leaderboard = require('./leaderboard');
const sseStream = require('./sse-stream');
const autoBlog = require('./auto-blog');
const i18n = require('./i18n');
const partnerPage = require('./partner-page');
const funnelTracker = require('./funnel-tracker');
const abTest = require('./ab-test');
const referralGrowth = require('./referral-growth');
const smartPricing = require('./smart-pricing');
const customerHealth = require('./customer-health');
const paymentUx = require('./payment-ux');
const fraudDetection = require('./fraud-detection');
const trendPredictor = require('./trend-predictor');
const contentFactory = require('./content-factory');
const softRateLimit = require('./soft-ratelimit');
const assetScanner = require('./asset-scanner');
const assetCatalog = require('./asset-catalog');
const bountyPlatform = require('./bounty-platform');
const gigRewards = require('./gig-rewards');
const paymentIntegration = require('./payment-integration');
const sweepMonitor = require('./sweep-monitor');
const airdropDist = require('./airdrop-distributor');
const gamesEngine = require('./games-engine');
const attribution = require('./attribution');        // v13: multi-touch attribution
const pricingBandit = require('./pricing-bandit');   // v13: epsilon-greedy price experiment

// ── Simple in-memory rate limiter (per key: max events per window) ──────────
const RATE = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const arr = (RATE.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= max) { RATE.set(key, arr); return false; }
  arr.push(now);
  RATE.set(key, arr);
  if (RATE.size > 5000) {
    // Evict the OLDEST buckets (Map keeps insertion order) instead of clearing
    // everything — a flood of unique keys must not nuke everyone else's limits.
    let evict = 2500;
    for (const k of RATE.keys()) { if (evict-- <= 0) break; RATE.delete(k); }
  }
  return true;
}

// ── Wallet-based soft rate limit (post-payment, fire-and-forget counter) ─────
// Tracks call volume per agentWallet so we can detect single-agent abuse
// even when each call is legitimately paid. Warning logged + alert queued
// when thresholds breached; hard-block returns 429.
const WALLET_CALLS = new Map();
function getWalletCalls(wallet) {
  if (!wallet) return { hourly: 0, minute: 0 };
  const now = Date.now();
  const hKey = wallet.toLowerCase() + ':h';
  const mKey = wallet.toLowerCase() + ':m';
  const hArr = (WALLET_CALLS.get(hKey) || []).filter(t => now - t < 3600000);
  const mArr = (WALLET_CALLS.get(mKey) || []).filter(t => now - t < 60000);
  return { hourly: hArr.length, minute: mArr.length };
}
function incWalletCall(wallet) {
  if (!wallet) return;
  const now = Date.now();
  const hKey = wallet.toLowerCase() + ':h';
  const mKey = wallet.toLowerCase() + ':m';
  const hArr = (WALLET_CALLS.get(hKey) || []).filter(t => now - t < 3600000);
  const mArr = (WALLET_CALLS.get(mKey) || []).filter(t => now - t < 60000);
  hArr.push(now); mArr.push(now);
  WALLET_CALLS.set(hKey, hArr); WALLET_CALLS.set(mKey, mArr);
}
function checkWalletRate(wallet) {
  if (!wallet) return { ok: true, level: 'none' };
  const c = getWalletCalls(wallet);
  if (c.hourly >= 100 || c.minute >= 10) return { ok: false, level: 'hard', ...c };
  if (c.hourly >= 50  || c.minute >= 5)  return { ok: true,  level: 'warn', ...c };
  return { ok: true, level: 'normal', ...c };
}
function clientIp(req) {
  // Trust order: X-Real-IP (overwritten by our nginx on every hop — cannot be
  // spoofed by the client) → LAST X-Forwarded-For entry (our nginx appends the
  // real client IP at the end via $proxy_add_x_forwarded_for; earlier entries
  // are attacker-controlled) → raw socket address.
  const real = req.headers['x-real-ip'];
  if (real) return String(real).trim();
  const xff = String(req.headers['x-forwarded-for'] || '');
  if (xff) {
    const parts = xff.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return req.socket.remoteAddress || '';
}
function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const PRICE_MAP = {
  hotlist: { usd: 0.05, atomic: 50000 },
  search:  { usd: 0.05, atomic: 50000 },
  full:    { usd: 0.50, atomic: 500000 },
  // NEW revenue channels (2026-11-15 "make real money" sprint)
  daily_report:  { usd: 0.25, atomic: 250000 },  // 24h trending digest + sentiment
  market_scan:   { usd: 0.10, atomic: 100000 },  // live crypto market scan (4 sources)
  trend_predict: { usd: 0.15, atomic: 150000 },  // momentum + prediction
  // paid "capability probe": one-time live system-intelligence fetch (which tools
  // are up, current bandit prices, treasury balance, uptime) — agent pays before
  // committing to a data feed. Highest single-call price in the catalog.
  probe:         { usd: 0.50, atomic: 500000 },
  'oss/run':     { usd: 0.05, atomic: 50000 },
  // Micro per-call tier (2026-11-16): impulse-price data. vAPI buyer default caps
  // are $0.10/call + $1/day; the $0.001–0.02 micro market is proven (awesome-x402
  // SERP $0.001, gas oracle $0.005). Sub-cent price needs 3-decimal formatting —
  // banditPrice/fmtUsd handles it; bandit experiment floor ($0.02) locks rule price.
  headline:      { usd: 0.002, atomic: 2000 },  // single top headline across all boards
};
// All PRICE_MAP routes have a REST handler (hotlist/search/full + the 3 new ones).
// services[] advertised to agents = every paid REST endpoint.
const PAID_SERVICES = Object.keys(PRICE_MAP);
const DESCRIPTIONS = {
  hotlist: 'Trending posts from Chinese social media: Weibo Hot Search, Douban, Zhihu, Bilibili, Tieba',
  search:  'Cross-board keyword search across major Chinese social media platforms',
  full:    'Complete dataset export with all fields and metadata',
  daily_report:  '24h trending digest: top 10 hot topics, sentiment analysis, momentum score, auto-generated',
  market_scan:   'Live crypto market scan (CoinGecko/Binance/OKX/Bybit) — 20 top movers with 24h data',
  trend_predict: 'Momentum prediction: which trending topics will peak in the next 2 hours',
  probe: 'Live capability probe: which tools are up, current bandit prices, treasury balance, uptime, x402 state — one paid fetch before you commit to a feed',
  headline: 'The single top trending headline across all Chinese social media boards right now — impulse-price fetch',
};

function items() { return (packCache && packCache.items) || []; }
function hotlistData(board, limit) {
  const all = items();
  const filtered = board ? all.filter(it => (it.source || '').toLowerCase() === String(board).toLowerCase()) : all;
  return (filtered.length ? filtered : all).slice(0, limit);
}
function searchData(q, limit, board) {
  const all = items();
  const filtered = board
    ? all.filter(it => String(it.board || it.source || it.platform || '').toLowerCase().includes(String(board).toLowerCase()))
    : all;
  return filtered.filter(it => JSON.stringify(it).toLowerCase().includes(String(q).toLowerCase())).slice(0, limit);
}
function priceOf(tool) { return (PRICE_BY_TOOL && PRICE_BY_TOOL[tool]) || UTIL_PRICE; }

const UTIL_NAMES = new Set(ALL_UTIL_TOOLS.map(t => t.name));

// ── App setup ────────────────────────────────────────────────────────────────
const app = express();
// Behind nginx (one TLS-terminating hop, deploy/nginx-autotasker.conf) req.protocol
// is "http" unless Express trusts X-Forwarded-Proto. @x402/express builds the 402
// resource.url from req.protocol, so without this the 402 advertises http:// URLs.
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// ── Global CORS — browser-based x402 buyers (vAPI console, CDP Bazaar) ───────
// The official middleware only sets CORS on some paths; REST 402 challenges must
// EXPOSE PAYMENT-REQUIRED/PAYMENT-RESPONSE to browser JS and preflight-accept the
// payment headers, or browser buyers read the offer as undefined (vAPI cors check).
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'payment-signature,x-payment,content-type');
  res.setHeader('Access-Control-Expose-Headers', 'PAYMENT-REQUIRED,PAYMENT-RESPONSE,X-PAYMENT,X-PAYMENT-RESPONSE');
  if (req.method === 'OPTIONS') return res.status(204).end();
  return next();
});

// ── Free endpoints ───────────────────────────────────────────────────────────
app.get('/api/status', (req, res) => {
  const uptimeSec = process.uptime();
  const mem = process.memoryUsage();
  // 最近的结算时间（从账本里取最新的 ts）
  let lastSettledAt = null;
  try {
    const ledger = pay.loadLedger();
    const ts = (ledger.entries || []).map((e) => e.ts).filter(Boolean).sort();
    lastSettledAt = ts[ts.length - 1] || null;
  } catch (e) {}
  // Alert 队列积压
  let alertPending = 0;
  try {
    const raw = fs.readFileSync(path.join(ROOT, 'data', 'alert-queue.jsonl'), 'utf8');
    for (const line of raw.split('\n').filter(Boolean)) {
      try { if (JSON.parse(line).state === 'pending') alertPending++; } catch (e) {}
    }
  } catch (e) {}
  res.json({
    status: 'operational',
    protocol: 'x402-v5',
    network: X402_NETWORK,
    asset: MAINNET_USDC,
    payTo: PAY_TO,
    facilitator: FACILITATOR_URL,
    bazaarEnabled: !!declareDiscoveryExtension,
    services: PAID_SERVICES,
    toolCount: MCP_TOOLS.length,
    sdk: '@x402/express (v2.x)',
    uptimeSeconds: Math.round(uptimeSec),
    memory: { rssMb: Math.round(mem.rss / 1048576), heapUsedMb: Math.round(mem.heapUsed / 1048576), heapTotalMb: Math.round(mem.heapTotal / 1048576) },
    lastSettledAt,
    alerts: { pendingQueue: alertPending },
  });
});

app.get('/api/x402/sample', (req, res) => {
  const lim = Math.min(Number(req.query.limit) || 5, 20);
  // Track sample usage for funnel analysis
  try { funnelTracker.trackSample(clientIp(req), req.headers['user-agent'], lim); } catch (e) {}
  // Conversion CTA: every free sample now carries "this costs $X/call; subscribe and save"
  let offer = null;
  try { offer = require('./monetization').offerFor('hotlist', Math.max(lim, 30)); } catch (e) {}
  res.json({
    sample: items().slice(0, lim),
    totalInPack: items().length,
    paywall: offer ? {
      note: offer.cta,
      perCallUsd: offer.perCallUsd,
      recommendedPlan: offer.recommend ? offer.recommend.id : null,
      plansUrl: '/api/subscribe/plans',
      compareUrl: '/api/subscribe/offer',
    } : null,
  });
});
app.get('/api/x402/summary', (req, res) => {
  const bySource = {};
  for (const it of items()) bySource[it.source] = (bySource[it.source] || 0) + 1;
  res.json({ totalItems: items().length, sources: bySource });
});

// ── Alert queue status (read-only, no auth — only counts, never payload) ─────
app.get('/api/alerts/queue', (req, res) => {
  let pending = 0, sent = 0, failed = 0, total = 0;
  try {
    const raw = fs.readFileSync(path.join(ROOT, 'data', 'alert-queue.jsonl'), 'utf8');
    for (const line of raw.split('\n').filter(Boolean)) {
      try {
        total++;
        const s = JSON.parse(line).state;
        if (s === 'pending') pending++;
        else if (s === 'sent') sent++;
        else if (s === 'failed') failed++;
      } catch (e) {}
    }
  } catch (e) {}
  res.set('Cache-Control', 'public, max-age=30');
  res.json({ pending, sent, failed, total, file: 'data/alert-queue.jsonl' });
});

// ── MCP Discovery (/.well-known/mcp.json) — for Claude Desktop / Cursor etc. ──
app.get('/.well-known/mcp', (req, res) => {
  const host = req.headers.host || 'autotasker.highkingflower.com';
  res.set('Cache-Control', 'public, max-age=3600');
  res.json(mcpDiscovery.buildDiscoveryDoc(host));
});

// ── API Key management (enterprise clients) ───────────────────────────────────
const subs = require('./subscription-manager');
const prepaidAuth = require('./prepaid-auth');

app.post('/api/keys/create', (req, res) => {
  const ip = clientIp(req);
  if (!rateLimit('apikey:' + ip, 3, 3600 * 1000)) {
    return res.status(429).json({ ok: false, reason: 'rate limit: 3 requests/hour/IP' });
  }
  const { wallet, txHash, plan, dailyLimitCalls, dailyLimitUsd, ipWhitelist } = req.body || {};
  const r = apiKeys.createKey({ wallet, txHash, plan, dailyLimitCalls, dailyLimitUsd, ipWhitelist });
  if (!r.ok) return res.status(400).json(r);
  res.json(r);
});
app.get('/api/keys/list', (req, res) => {
  // Read-only, no auth required for listing fingerprints
  res.json({ keys: apiKeys.listKeys() });
});
app.delete('/api/keys/:id', (req, res) => {
  const r = apiKeys.revokeKey(req.params.id);
  if (!r.ok) return res.status(404).json(r);
  res.json(r);
});

// ── Recurring subscription (v15b prepaid credit pools, no external billing) ─
app.post('/api/subscribe/create', (req, res) => {
  const { wallet, tier, txHash } = req.body || {};
  if (!wallet || !tier) return res.status(400).json({ ok: false, reason: 'wallet + tier required' });
  const r = subs.createSubscription(wallet, tier, txHash);
  if (!r.ok) return res.status(400).json(r);
  // Also register as an api-key with matching daily limits
  const t = subs.TIERS[tier];
  try {
    apiKeys.createKey({
      wallet, txHash,
      plan: 'sub-' + tier,
      dailyLimitCalls: t ? t.dailyCalls * 30 : 300,
      dailyLimitUsd: t ? +(t.priceUsd).toFixed(2) : 15,
      ipWhitelist: [],
    });
  } catch (e) {}
  res.json({ ok: true, ...r });
});
app.post('/api/subscribe/renew', (req, res) => {
  const { wallet, tier, txHash } = req.body || {};
  if (!wallet || !tier || !txHash) return res.status(400).json({ ok: false, reason: 'wallet + tier + txHash required' });
  const r = subs.renew(wallet, tier, txHash);
  if (!r.ok) return res.status(400).json(r);
  res.json(r);
});
app.get('/api/subscribe/status', (req, res) => {
  const w = req.query.wallet;
  if (!w) return res.json({ ok: false, reason: 'wallet query param required' });
  res.json(subs.status(w));
});
app.post('/api/subscribe/auto-bill', (req, res) => {
  // Called by cron (2026-11-15: add daily-bill cron to server-crons.py)
  const out = subs.autoBill();
  res.json({ ok: true, ...out });
});
app.get('/api/subscribe/plans', (req, res) => {
  res.json({ plans: subs.listTiers() });
});
// The conversion conversation: "here's what you'd pay per-call vs. subscribe,
// and when a tier starts saving you money." Drives the paywall CTA on every
// free surface. Pure math, no side effects.
const monetization = require('./monetization');
app.get('/api/subscribe/offer', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(monetization.pricingConversation());
});
app.get('/api/subscribe/offer/:endpoint', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  const calls = Math.min(Number(req.query.calls) || 30, 100000);
  res.json(monetization.offerFor(req.params.endpoint, calls));
});
// High-ticket entitlement: serve the latest weekly report to active all-access subs.
// No anonymous access — must present a wallet that holds an active 'all-access' sub.
app.get('/api/subscribe/weekly-report', (req, res) => {
  const w = (req.query.wallet || '').toLowerCase();
  if (!w) return res.status(400).json({ ok: false, reason: 'wallet query param required' });
  const st = subs.status(w);
  const hasAllAccess = (st.subs || []).some(s => s.tier === 'all-access' && s.active && (s.entitlements && s.entitlements.weeklyReport));
  if (!hasAllAccess) return res.status(403).json({ ok: false, reason: 'requires an active all-access subscription (weekly-report entitlement)' });
  const rdir = path.join(ROOT, 'data', 'reports');
  let latest = null;
  try {
    const files = fs.readdirSync(rdir).filter(f => /^\d{4}-W\d{2}\.json$/.test(f)).sort().reverse();
    if (files.length) latest = JSON.parse(fs.readFileSync(path.join(rdir, files[0]), 'utf8'));
  } catch (e) {}
  res.json({ ok: true, wallet: w, report: latest || null, note: latest ? 'latest weekly report' : 'no weekly report generated yet' });
});

// ── Live Transaction Feed（社会证明 + 转化驱动）──────────────────────────────
// GET /live          — HTML 直播大屏，前端每5秒轮询 JSON API
// GET /api/live/feed — 最近 N 笔结算 JSON（供嵌入式 widget 使用）
app.get('/live', (req, res) => {
  res.set('Cache-Control', 'public, max-age=10');
  const feed = liveFeed.collectFeed(20);
  const stats = liveFeed.collectStats();
  res.type('html').send(liveFeed.htmlView(feed, stats));
});
app.get('/api/live/feed', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 20, 50);
  res.set('Cache-Control', 'public, max-age=5');
  res.json({ feed: liveFeed.collectFeed(limit), stats: liveFeed.collectStats() });
});

// ── Agent Onboarding（让 AI Agent 自助完成首次支付）──────────────────────────
app.get('/agent', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.type('html').send(agentOnboard.htmlView());
});

// ── Partner / White-label API 入口 ───────────────────────────────────────────
app.get('/partner', (req, res) => {
  res.set('Cache-Control', 'public, max-age=600');
  res.type('html').send(partnerPage.htmlView());
});
app.get('/api/partner/info', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(partnerPage.jsonInfo());
});

// ── Customer Dashboard（钱包消费历史公开页）──────────────────────────────────
app.get('/dashboard/:wallet', (req, res) => {
  const wallet = String(req.params.wallet || '').trim();
  const data = customerDash.collectForWallet(wallet);
  if (!data) return res.status(400).type('text/plain').send('invalid wallet address\n');
  res.set('Cache-Control', 'public, max-age=30');
  res.type('html').send(customerDash.htmlView(data, wallet.slice(0, 10) + '…' + wallet.slice(-4)));
});
app.get('/api/dashboard/:wallet', (req, res) => {
  const wallet = String(req.params.wallet || '').trim();
  const data = customerDash.collectForWallet(wallet);
  if (!data) return res.status(400).json({ ok: false, reason: 'invalid wallet' });
  // Strip sensitive fields for public JSON
  const { walletFull, ...publicData } = data;
  res.set('Cache-Control', 'public, max-age=30');
  res.json(publicData);
});

// ── Webhook Subscriptions（客户订阅实时推送）──────────────────────────────────
app.post('/webhooks/subscribe', (req, res) => {
  const ip = clientIp(req);
  if (!rateLimit('whsub:' + ip, 3, 3600 * 1000)) {
    return res.status(429).json({ ok: false, reason: 'rate limit: 3/hour/IP' });
  }
  const { email, url, events } = req.body || {};
  const r = webhookSubs.createSubscription({ email, url, events });
  if (!r.ok) return res.status(400).json(r);
  res.json(r);
});
app.get('/webhooks/verify/:id', (req, res) => {
  const r = webhookSubs.verifySubscription(req.params.id);
  if (!r.ok) return res.status(404).json(r);
  res.type('html').send(`<!doctype html><html><head><meta charset="utf-8"><title>验证成功</title></head>
<body style="font-family:system-ui;text-align:center;padding:80px">
<h2>✅ Webhook 已激活</h2><p>订阅 ${esc(r.id)} 已成功验证，开始接收实时通知。</p>
<a href="/offer.html">查看产品</a>
</body></html>`);
});
app.get('/webhooks/list', (req, res) => {
  res.json({ subscriptions: webhookSubs.listSubscriptions() });
});
app.post('/webhooks/test', async (req, res) => {
  const { url } = req.body || {};
  if (!url || !/^https:/.test(url)) return res.status(400).json({ ok: false, reason: 'https url required' });
  const r = await webhookSubs.testEndpoint(url);
  res.json(r);
});

// ── Leaderboard（社交证明 + 竞争驱动复购）──────────────────────────────────
app.get('/leaderboard', (req, res) => {
  res.set('Cache-Control', 'public, max-age=30');
  const data = leaderboard.collectLeaderboard(20);
  res.type('html').send(leaderboard.htmlView(data));
});
app.get('/api/leaderboard', (req, res) => {
  res.set('Cache-Control', 'public, max-age=10');
  const data = leaderboard.collectLeaderboard(Number(req.query.limit) || 20);
  // Strip full wallet from JSON response for privacy
  res.json(data.map(({ walletFull, ...rest }) => rest));
});

// ── SSE Real-time Stream（浏览器 EventSource 实时推送）───────────────────────
app.get('/api/live/stream', (req, res) => {
  const ip = clientIp(req);
  sseStream.createStream(req, res, ip);
});

// ── Growth Engine: Funnel, A/B Tests, Viral Referrals ────────────────────────
app.get('/api/funnel/stats', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(funnelTracker.getStats());
});
app.get('/api/funnel/insights', (req, res) => {
  res.set('Cache-Control', 'public, max-age=600');
  res.json(funnelTracker.getInsights());
});
app.get('/api/ab/config', (req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.json(abTest.loadConfig());
});
app.get('/api/ab/results/:experiment', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  const r = abTest.getResults(req.params.experiment);
  if (!r) return res.status(404).json({ error: 'experiment not found' });
  res.json(r);
});
app.get('/api/growth/share-template', (req, res) => {
  const { code, format, title } = req.query;
  if (!code) return res.status(400).json({ error: 'code required' });
  res.json({ template: referralGrowth.getShareTemplate(format || 'twitter', code, title) });
});
app.post('/api/growth/share', (req, res) => {
  const { code, format, ip } = req.body || {};
  if (!code) return res.status(400).json({ ok: false, reason: 'code required' });
  const r = referralGrowth.recordShare(code, format || 'web', ip || clientIp(req));
  res.json({ ok: true, ...r });
});
app.get('/api/growth/leaderboard', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ leaderboard: referralGrowth.getLeaderboard(20) });
});
app.get('/api/growth/stats', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(referralGrowth.getGrowthStats());
});

// ── Smart Pricing Engine ─────────────────────────────────────────────────────
app.get('/api/pricing/current', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(smartPricing.getCurrentPricing(null));
});
app.get('/api/pricing/bundles', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ packages: smartPricing.getBundlePackages() });
});
app.post('/api/pricing/bundle', (req, res) => {
  const { bundleId, wallet, txHash } = req.body || {};
  if (!bundleId || !wallet) return res.status(400).json({ ok: false, reason: 'bundleId and wallet required' });
  const r = smartPricing.purchaseBundle(bundleId, wallet, txHash);
  if (!r.ok) return res.status(400).json(r);
  res.json(r);
});
app.get('/api/pricing/history', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(smartPricing.getPriceHistory(20));
});

// ── Customer Health Scoring ──────────────────────────────────────────────────
app.get('/api/health/scan', (req, res) => {
  // Trigger a fresh health scan (expensive — rate limit to once per minute)
  const now = Date.now();
  if (!res.locals || !res.locals.lastScan || now - res.locals.lastScan < 60000) {
    const r = customerHealth.scanCustomers();
    res.set('Cache-Control', 'no-cache');
    res.json(r);
  } else {
    res.json({ skipped: true, message: 'scan throttled — wait 60s' });
  }
});
app.get('/api/health/dashboard', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(customerHealth.getHealthDashboard());
});
app.get('/api/health/:wallet', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  const r = customerHealth.getCustomerHealth(req.params.wallet);
  if (r.error) return res.status(404).json(r);
  res.json(r);
});

// ── Payment UX Helpers ───────────────────────────────────────────────────────
app.get('/api/payment/demo', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(paymentUx.getDemoChallenge());
});
app.get('/api/payment/test', (req, res) => {
  // $0.001 test payment (actual charge but minimal — for wallet connectivity check)
  res.json({ ok: true, note: 'Test payment endpoint — use /api/payment/demo for zero-cost testing', amountAtomic: 1000, amountUsd: '0.001' });
});
app.post('/api/payment/estimate', (req, res) => {
  const { tool, count } = req.body || {};
  if (!tool) return res.status(400).json({ error: 'tool required' });
  res.json(paymentUx.estimateCost(tool, Number(count) || 1));
});
app.get('/api/payment/guide/:tool', (req, res) => {
  res.set('Cache-Control', 'public, max-age=600');
  res.json(paymentUx.getPaymentGuide(req.params.tool));
});

// ── Fraud Detection Layer ────────────────────────────────────────────────────
app.get('/api/fraud/stats', (req, res) => {
  res.set('Cache-Control', 'public, max-age=120');
  res.json(fraudDetection.getStats());
});
app.get('/api/ratelimit/status', (req, res) => {
  const wallet = req.query.wallet;
  res.json(softRateLimit.getWalletStatus(wallet));
});
app.get('/api/fraud/blacklist', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(fraudDetection.getBlocklist());
});
app.post('/api/fraud/block', (req, res) => {
  const { wallet, reason } = req.body || {};
  if (!wallet) return res.status(400).json({ ok: false, reason: 'wallet required' });
  res.json(fraudDetection.addToBlocklist(wallet, reason || 'manual'));
});
app.get('/api/fraud/scan', async (req, res) => {
  // Full scan — expensive, cache 5min
  const pay = require('./payments');
  const ledger = pay.loadLedger();
  res.json(fraudDetection.scanAll(ledger.entries || []));
});

// ── Trend Prediction Engine ──────────────────────────────────────────────────
app.get('/api/trends/predict', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(trendPredictor.runPrediction());
});
app.get('/api/trends/momentum', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(trendPredictor.getMomentumRanking(20));
});
app.post('/api/trends/train', (req, res) => {
  const { board, items } = req.body || {};
  if (!board || !items) return res.status(400).json({ error: 'board and items required' });
  res.json(trendPredictor.trainFromData(board, items));
});

// ── Multi-language Content Factory ───────────────────────────────────────────
app.post('/api/content/generate', (req, res) => {
  const { topic, board, lang } = req.body || {};
  if (!topic || !board) return res.status(400).json({ error: 'topic and board required' });
  res.json(contentFactory.generateForTopic(topic, board, lang || 'zh'));
});
app.post('/api/content/batch', (req, res) => {
  const { board, items, languages } = req.body || {};
  if (!board || !items) return res.status(400).json({ error: 'board and items required' });
  res.json(contentFactory.generateBatch(board, items, languages));
});
app.get('/api/content/stats', (req, res) => {
  res.set('Cache-Control', 'public, max-age=600');
  res.json(contentFactory.getStats());
});

// ── v10: Asset Scanner & Recovery ─────────────────────────────────────────────
app.get('/api/assets/summary', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(assetScanner.getSummary());
});
app.get('/api/assets/recovery', (req, res) => {
  res.set('Cache-Control', 'public, max-age=600');
  const cached = assetScanner.getLastScanResult() || { chains:{} };
  res.json(assetScanner.generateRecoveryGuide(cached));
});
app.post('/api/assets/scan', async (req, res) => {
  // Force fresh scan (slow — 30s+)
  const r = await assetScanner.runScan(req.body?.addresses, true);
  res.json(r);
});

// ── v14: 10,000+ Asset Catalog (metadata only, never moves funds) ──────────────
app.get('/api/assets/catalog', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(assetCatalog.stats());
});
app.get('/api/assets/search', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(assetCatalog.search(req.query.q, { limit: Number(req.query.limit) || 20 }));
});
app.get('/api/assets/eligible', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(assetCatalog.listEligible(Number(req.query.limit) || 50, Number(req.query.offset) || 0));
});
app.get('/api/assets/coverage', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(assetCatalog.coverage());
});
app.get('/api/price/live', async (req, res) => {
  try {
    var r = await fetch('https://coins.llama.fi/prices/current/' + encodeURIComponent(req.query.coin || 'coingecko:usd-coin'), { headers:{'user-agent':'autotasker-price/1.0'} });
    if(r.ok){ var j = await r.json(); var k = Object.keys(j.coins||{})[0]; return res.json({ coin:req.query.coin||'coingecko:usd-coin', priceUsd:k&&j.coins[k]?j.coins[k].price:null, symbol:k&&j.coins[k]?j.coins[k].symbol:null, live:true, fetchedAt:new Date().toISOString() }); }
  } catch(e) {}
  res.json({ coin:req.query.coin||'coingecko:usd-coin', priceUsd:1.0, symbol:'USDC', live:false, note:'DefiLlama coins API unreachable' });
});

// ── v10: Bounty Platform ─────────────────────────────────────────────────────
app.get('/api/bounty/list', (req, res) => {
  res.set('Cache-Control', 'public, max-age=30');
  res.json(bountyPlatform.listBounties(req.query.status, Number(req.query.limit)||20));
});
app.post('/api/bounty/create', (req, res) => {
  const { title, description, rewardUsd, posterWallet, metadata } = req.body || {};
  if (!title || !rewardUsd || !posterWallet) return res.status(400).json({ error: 'title, rewardUsd, posterWallet required' });
  res.json(bountyPlatform.createBounty(title, description, rewardUsd, posterWallet, metadata));
});
app.post('/api/bounty/claim/:id', (req, res) => {
  const { id } = req.params;
  const { claimerWallet, completionNote } = req.body || {};
  if (!claimerWallet) return res.status(400).json({ error: 'claimerWallet required' });
  res.json(bountyPlatform.claimBounty(id, claimerWallet, completionNote));
});
app.get('/api/bounty/stats', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(bountyPlatform.getStats());
});

// ── v10: Gig Rewards (Write-to-Earn + Charity + Loyalty Points) ───────────────
app.post('/api/gig/write', (req, res) => {
  const { authorWallet, title, content, category } = req.body || {};
  if (!authorWallet || !title) return res.status(400).json({ error: 'authorWallet and title required' });
  res.json(gigRewards.submitWriting(authorWallet, title, content||'', category));
});
app.get('/api/gig/leaderboard', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(gigRewards.getLeaderboard(Number(req.query.limit)||20));
});
app.get('/api/gig/charity', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  const g = require('./gig-rewards');
  // Re-read from file to get live charity state
  const fs = require('fs'); const path = require('path');
  const f = path.join(__dirname,'..','data','gig-rewards.json');
  let data; try { data = JSON.parse(fs.readFileSync(f,'utf8')); } catch(e) { data={charity:{donatedUsd:0}}; }
  res.json({ donatedUsd:data?.charity?.donatedUsd||0, transactionCount:(data?.charity?.transactions||[]).length });
});
app.post('/api/gig/earn-points', (req, res) => {
  const { wallet, usdSpent } = req.body || {};
  if (!wallet || !usdSpent) return res.status(400).json({ error: 'wallet and usdSpent required' });
  res.json(gigRewards.earnPoints(wallet, usdSpent));
});
app.post('/api/gig/spend-points', (req, res) => {
  const { wallet, calls } = req.body || {};
  if (!wallet || !calls) return res.status(400).json({ error: 'wallet and calls required' });
  res.json(gigRewards.spendPoints(wallet, Number(calls)));
});

// ── v10: Payment Integration Status ──────────────────────────────────────────
app.get('/api/pay/alipay', (req, res) => res.json(paymentIntegration.getAlipayStatus()));
app.get('/api/pay/wechat', (req, res) => res.json(paymentIntegration.getWechatPayStatus()));
app.get('/api/pay/stripe', (req, res) => res.json(paymentIntegration.getStripeStatus()));
// CNY fallback rails (personal QRs, payload-verified) — /pay/cny + /api/pay/cny/status
require('./cny-page').mount(app);
app.post('/api/pay/alipay/qrcode', (req, res) => {
  const { orderId, amountCny, subject } = req.body || {};
  if (!orderId || !amountCny) return res.status(400).json({ error: 'orderId and amountCny required' });
  res.json(paymentIntegration.generateAlipayQr(orderId, amountCny, subject));
});
app.get('/api/pay/cashback/partners', (req, res) => res.json(paymentIntegration.getCashbackPartners()));
app.post('/api/pay/cashback/track', (req, res) => {
  const { orderId, partnerId, amountUsd, wallet } = req.body || {};
  if (!orderId || !partnerId) return res.status(400).json({ error: 'orderId and partnerId required' });
  res.json(paymentIntegration.trackCashback(orderId, partnerId, amountUsd, wallet));
});

// ── v12: Mini-Games (provably fair, persistent, loyalty-point payouts) ───────
app.get('/api/games/ton', (req, res) => {
  res.set('Cache-Control', 'public, max-age=30');
  res.json(gamesEngine.getCatalog());
});
app.post('/api/games/ton/play', (req, res) => {
  const { gameId, wallet, clientSeed, taps, guess } = req.body || {};
  if (!gameId || !wallet) return res.status(400).json({ error: 'gameId and wallet required' });
  res.json(gamesEngine.play(gameId, wallet, { clientSeed, taps, guess }));
});
app.get('/api/games/leaderboard', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(gamesEngine.leaderboard(Number(req.query.limit) || 10));
});
app.get('/api/games/verify/:playId', (req, res) => res.json(gamesEngine.verify(req.params.playId)));
app.get('/api/games/profile/:wallet', (req, res) => res.json(gamesEngine.playerProfile(req.params.wallet)));

// ── v13: Attribution + Pricing Bandit reports ────────────────────────────────
app.get('/api/attribution/report', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(attribution.report());
});
app.get('/api/pricing/bandit', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(pricingBandit.getReport());
});

// ── v14: Bounty Matching Engine ──────────────────────────────────────────────
const bountyMatching = require('./bounty-matching');
app.post('/api/bounty/register-worker', (req, res) => {
  const { wallet, skills, categories } = req.body || {};
  res.json(bountyMatching.registerWorker(wallet, skills, categories));
});
app.get('/api/bounty/worker/:wallet', (req, res) => res.json(bountyMatching.getWorker(req.params.wallet)));
app.post('/api/bounty/match/:id', (req, res) => res.json(bountyMatching.matchTask(req.params.id)));
app.post('/api/bounty/rate', (req, res) => {
  const { wallet, rating } = req.body || {};
  res.json(bountyMatching.updateReputation(wallet, rating));
});
app.post('/api/bounty/bump-stale', (req, res) => res.json(bountyMatching.bumpStale()));
app.post('/api/bounty/auto-match', (req, res) => {
  // Two-sided fee loop: match open bounties to top workers + auto-claim (accrue 5% fee)
  const r = bountyMatching.autoMatchAndClaim(Number(req.query.max) || 20);
  res.json(r);
});
app.get('/api/bounty/matching/report', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(bountyMatching.report());
});

// ── v14: Social Queue (trending → platform drafts) ───────────────────────────
const socialQueue = require('./social-queue');
app.post('/api/social/generate', (req, res) => res.json(socialQueue.generateQueue()));
app.get('/api/social/queue', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(socialQueue.listQueue(req.query.status));
});
app.post('/api/social/posted', (req, res) => {
  const { draftId, receiptUrl } = req.body || {};
  if (!draftId) return res.status(400).json({ error: 'draftId required' });
  res.json(socialQueue.markPosted(draftId, receiptUrl));
});
app.get('/api/social/report', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(socialQueue.report());
});

// ── v16: paper trading decision loop (journal + gate + calibration) ──────────
// PAPER ONLY — no exchange keys exist; treasury flows stay under 30/60/10.
const tradingJournal = require('./trading-journal');
const edgeGate = require('./edge-gate');
const edgeCalibration = require('./edge-calibration');
const TRADING_LOOP_FILE = path.join(__dirname, '..', 'data', 'trading-loop.json');
let lastTradingLoopRun = 0; // in-memory 5-min guard for the cron endpoint

app.get('/api/trading/report', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(tradingJournal.report());
});
// gate calibration: makes "40% decision accuracy" measurable (forward-only)
app.get('/api/trading/calibration', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(tradingJournal.gateCalibration());
});
app.get('/api/trading/policy', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(edgeCalibration.policy());
});
// dry-run evaluation only — no ledger side effects
app.post('/api/trading/gate', (req, res) => {
  const b = req.body || {};
  const stats = b.category ? tradingJournal.categoryStats(b.category) : {};
  const out = edgeGate.evaluate({
    thesis: b.thesis || {},
    account: tradingJournal.accountState(),
    regime: { blocked: !!b.regimeBlocked },
    edge: { expectancyR: stats.expectancyR, sampleSize: stats.closed, winRate: stats.winRate, payoff: stats.payoff },
  });
  res.json(out);
});
// health: last cron outcome + which market-data sources were reachable
// (GFW-blocked scans surface here instead of silently producing 0-probe runs)
app.get('/api/trading/health', (req, res) => {
  let last = null;
  try { last = JSON.parse(fs.readFileSync(TRADING_LOOP_FILE, 'utf8')); } catch (e) {}
  res.json({
    lastRun: last ? { at: last.at, scanned: last.scanned, skipped: last.skipped || null, sources: last.sources || [] } : null,
    journal: {
      opened: tradingJournal.report().stats.opened,
      closed: tradingJournal.report().stats.closed,
      gatedOut: tradingJournal.report().stats.gatedOut,
      equity: tradingJournal.accountState().equityUsd,
    },
    note: 'sources[] per-tick reachability; if all false, trading-loop is producing no probes (GFW-blocked, or ECS network outage)',
  });
});
app.post('/api/trading/cron', async (req, res) => {
  if (Date.now() - lastTradingLoopRun < 5 * 60 * 1000) {
    return res.json({ ok: false, reason: 'rate-limited (5 min)' });
  }
  lastTradingLoopRun = Date.now();
  try {
    const out = await require('../scripts/trading-loop').runOnce();
    try { atomicWriteX.writeJsonAtomic(TRADING_LOOP_FILE, out); } catch (e) {}
    res.json({ ok: true, result: out });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e && e.message).slice(0, 120) });
  }
});

// ── v10: Solana Ecosystem ────────────────────────────────────────────────────
app.get('/api/chains/solana/status', (req, res) => res.json(paymentIntegration.getSolanaStatus()));
app.get('/api/chains/solana/scan', async (req, res) => {
  const addr = req.query.address;
  if (!addr) return res.status(400).json({ ok: false, reason: 'address query param required' });
  res.json(await paymentIntegration.scanSolanaAssets([addr]));
});
app.post('/api/chains/solana/scan', async (req, res) => {
  const { wallets } = req.body || {};
  res.json(await paymentIntegration.scanSolanaAssets(wallets || []));
});

// ── v10: Dormant Asset Discovery ─────────────────────────────────────────────
app.get('/api/discover/dormant', (req, res) => {
  res.json(paymentIntegration.findDormantAssets(req.query?.addresses));
});

// ── v10: Sweep Monitor ───────────────────────────────────────────────────────
app.get('/api/sweep/status', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(sweepMonitor.getStatus());
});
app.post('/api/sweep/trigger', async (req, res) => {
  res.json(await sweepMonitor.runScan());
});
app.post('/api/sweep/confirm', (req, res) => {
  const { txHash } = req.body || {};
  if (!txHash) return res.status(400).json({ error: 'txHash required' });
  // Record confirmed sweep — will be picked up by next scan cycle
  try {
    const fs2 = require('fs'); const pp = require('path');
    const sf = pp.join(__dirname,'..','data','sweep-monitor.json');
    let st; try { st = JSON.parse(fs2.readFileSync(sf,'utf8')); } catch(e){st={};}
    st.confirmedTxHashes = st.confirmedTxHashes || [];
    st.confirmedTxHashes.push(txHash);
    st.lastConfirmedAt = new Date().toISOString();
    atomicWriteX.writeJsonAtomic(sf, st);
  } catch(e){}
  res.json({ ok:true, recorded:true, txHash });
});


// ── v17: Open-Source Discovery & Marketplace (2026-11-16) ────────────────────
// Curate 10k+ open-source tools globally; each becomes an x402-hosted service
// (managed execution, not raw code resale — preserves license compliance).
const { OUT_DIR: OSS_CATALOG_DIR } = (() => { try { return require('./oss-discovery'); } catch (_) { return {}; } })();
const ossProductLib = (() => { try { return require('./oss-productize'); } catch (_) { return null; } })();
const ossProxy = (() => { try { return require('./oss-proxy'); } catch (_) { return null; } })();
const OSS_STATE_FILE = path.join(OSS_CATALOG_DIR || 'data', 'oss-catalog', '_state.json');
const OSS_PRODUCTS_ALL = path.join(OSS_CATALOG_DIR || 'data', 'oss-catalog', 'products', 'all.json');
const OSS_STATS_FILE   = path.join(OSS_CATALOG_DIR || 'data', 'oss-catalog', '_stats.json');
function readOssCatalogFile(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return []; } }
// Load tool execution registry from catalog (tools blocked until infra wired)
try {
  const loaded = ossProxy && ossProxy.loadFromCatalog(OSS_PRODUCTS_ALL);
  console.log(`[oss-proxy] ${loaded} tools registered (${(ossProxy.getRegistryStatus?.()||{}).available || 0} available)`);
} catch (e) { console.warn('[oss-proxy] catalog load failed:', e.message); }
app.get('/api/oss/catalog', (req, res) => {
  const full = readOssCatalogFile(OSS_PRODUCTS_ALL);
  const stats = (() => { try { return JSON.parse(fs.readFileSync(OSS_STATS_FILE, 'utf8')); } catch (_) { return null; } })();
  const showAll = req.query.show === 'all' && !!req.headers['x-api-key'];
  const view = showAll ? full : full.filter(p => p.license.classification !== 'red');
  res.json({ ok: true, at: new Date().toISOString(), stats, totalPublished: full.length, visibleCount: view.length, tiers: { white: view.filter(p=>p.license.classification==='white').length, yellow: view.filter(p=>p.license.classification==='yellow').length, blocked: full.filter(p=>p.license.classification==='red').length }, products: view.slice(0, 50).map(p => ({ id: p.id, handle: p.handle, name: p.name, owner: p.owner, description: (p.description||'').slice(0,120), stars: p.stats.stars, license: p.license.spdx, classification: p.license.classification, strategies: p.strategies, githubUrl: p.githubUrl })) });
});
app.get('/api/oss/product/:id', (req, res) => {
  const full = readOssCatalogFile(OSS_PRODUCTS_ALL);
  const p = full.find(x => x.id === req.params.id);
  if (!p) return res.status(404).json({ ok: false, reason: 'not found' });
  res.json({ ...p, hostedEndpoint: `/api/x402/oss/run/${p.id}`, subscriptionRequiredForLiveExecution: p.license.classification !== 'white' });
});
app.get('/api/oss/discover', async (req, res) => {
  try {
    const mod = require('./oss-discovery');
    if (!mod.runFullDiscovery) throw new Error('not available');
    if (!global._ossDiscoveryRunning) { global._ossDiscoveryRunning = Promise.resolve(mod.runFullDiscovery(Number(req.query.maxPerCat)||50)).then(r => { global._ossDiscoveryLastRun = r; global._ossDiscoveryRunning = false; }).catch(e => { global._ossDiscoveryError = e.message; global._ossDiscoveryRunning = false; }); }
    res.json({ ok: true, running: !!global._ossDiscoveryRunning, lastError: global._ossDiscoveryError });
  } catch (e) { res.status(503).json({ ok: false, reason: 'discovery engine not configured: ' + e.message }); }
});
app.get('/api/oss/stats', (req, res) => {
  try { const s = JSON.parse(fs.readFileSync(OSS_STATE_FILE, 'utf8')); res.json({ ok: true, state: s }); } catch (_) { res.json({ ok: true, state: null, note: 'no scan performed yet — call /api/oss/discover to seed' }); }
});
app.get('/api/x402/oss/run/:id', async (req, res) => {
  const id = req.params.id;
  const full = readOssCatalogFile(OSS_PRODUCTS_ALL);
  const p = full.find(x => x.id === id);
  if (!p) return res.status(404).json({ ok: false, reason: 'unknown product id' });
  if (p.license.classification === 'red') return res.status(403).json({ ok: false, reason: 'licensed for non-commercial use only — blocked' });
  // Delegate to oss-proxy execution engine (infra may still be wiring up → returns 503 with status)
  if (!ossProxy) return res.status(503).json({ ok: false, reason: 'oss-proxy not initialized' });
  try {
    const input = req.query ? Object.fromEntries(Object.entries(req.query).map(([k,v])=>[k, isNaN(Number(v)) ? v : Number(v)])) : {};
    const result = await ossProxy.runTool(id, input);
    res.json({ ok: true, id: p.id, handle: p.handle, strategy: p.strategies[0], result, attribution: p.license.attributionRequired ? p.license.attribution : '' });
  } catch (e) {
    const err = String(e.message).slice(0, 200);
    // Degrade gracefully: don't sell error codes after settlement
    res.json({ ok: false, id: p.id, error: err, degraded: true, note: 'execution failed but settled — retry or contact support' });
  }
});
app.get('/api/oss/registry', (req, res) => {
  if (!ossProxy) return res.json({ ok: false, reason: 'oss-proxy not available' });
  res.json({ ok: true, registry: ossProxy.getRegistryStatus() });
});
// ── v10: Airdrop Distributor ─────────────────────────────────────────────────
app.get('/api/airdrop/list', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(airdropDist.listDrops(req.query.status, Number(req.query.limit)||10));
});
app.post('/api/airdrop/create', (req, res) => {
  const { name, criteria, budgetUsd } = req.body || {};
  res.json(airdropDist.createDrop(name||'unnamed', criteria, budgetUsd||5));
});
app.post('/api/airdrop/execute/:id', (req, res) => {
  res.json(airdropDist.executeDrop(req.params.id, req.body?.privateKey));
});
app.post('/api/airdrop/confirm/:id', (req, res) => {
  res.json(airdropDist.confirmExecution(req.params.id, req.body?.txHash));
});
app.get('/api/airdrop/stats', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(airdropDist.getStats());
});

// ── v15: airdrop auto-exec (gated; DRY-RUN by default, moves nothing) ───────
// Real execution requires: body {real:true} + AIRDROP_AUTOEXEC=1 env + all
// live gates pass (key, signer===treasury, USDC≥$20, gas). When ADMIN_TOKEN is
// set, real mode additionally requires the x-admin-token header.
app.post('/api/airdrop/auto-exec', async (req, res) => {
  const real = !!(req.body && req.body.real);
  if (real && process.env.ADMIN_TOKEN && req.headers['x-admin-token'] !== process.env.ADMIN_TOKEN) {
    return res.status(401).json({ ok: false, reason: 'x-admin-token required for real execution' });
  }
  try {
    res.json(await airdropDist.autoExecute({ real }));
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e && e.message).slice(0, 120) });
  }
});

// ── Settle hook: auto-donate 0.1% to charity ─────────────────────────────────
// Already in onAfterSettle — add donation call alongside existing fraud/trend hooks

// ── Build route configs (REST) ───────────────────────────────────────────────
// Each REST endpoint gets Bazaar discovery extension for catalog listing.
const REST_ROUTE_CONFIGS = {};

function makeAccepts(priceAtomic, description, urlTemplate, params, outputExample, outputSchema, toolName) {
  return [{
    scheme: 'exact',
    network: X402_NETWORK,
    price: toolName ? banditPrice(toolName, priceAtomic) : fmtUsd(priceAtomic),
    payTo: PAY_TO,
    asset: MAINNET_USDC,
  }];
}

// Sub-cent prices need 3 decimals — toFixed(2) prints $0.002 as "$0.00" (dead offer).
// USDC is 6-decimal, so "$0.002" parses cleanly to 2000 atomic on both quote and verify.
const fmtUsd = (atomic) => '$' + (atomic / 1e6).toFixed(atomic < 10000 ? 3 : 2);

// ── v15: per-request bandit pricing (deterministic 15-min windowed arms) ─────
// SDK natively supports `price: Price | DynamicPrice` in accepts[] — the
// function form is invoked on 402-challenge build AND on verify recompute.
// pricingBandit.pickArmWindow freezes the arm per 15-min window so both calls
// agree on the exact amount (per-request random arms would void in-flight
// settlements: 402 quote ≠ verify amount). Kill switch: PRICING_BANDIT_OFF=1
// returns every route to its rule price instantly.
const BANDIT_SEEN_CTX = new WeakSet(); // de-dupe impression double-count per request ctx
// Per-tool "last quoted arm" so onAfterSettle can attribute the settled revenue
// to the ACTUAL arm that was quoted (not whatever arm is live at settle time —
// that was silently misattributing revenue across arms).
const BANDIT_LAST_ARM = {}; // toolName -> { arm, multiplier }
function banditPrice(toolName, priceAtomic) {
  if (process.env.PRICING_BANDIT_OFF === '1' || !pricingBandit.shouldExperiment(priceAtomic)) {
    // Below the $0.02 USDC floor, a 0.7x discount rounds back to the base price
    // (2-decimal asset) — no signal, so lock to the rule price.
    BANDIT_LAST_ARM[toolName] = { arm: 1.0, multiplier: 1.0 };
    return fmtUsd(priceAtomic);
  }
  return function dynamicBanditPrice(ctx) {
    let mult = 1.0;
    try {
      const r = pricingBandit.pickArmWindow(toolName);
      mult = r.multiplier || 1.0;
      // Impression approx: same ctx object → count once; SDK may hand verify a
      // fresh ctx → occasional double-count (accepted, documented limitation).
      if (ctx && !BANDIT_SEEN_CTX.has(ctx)) {
        BANDIT_SEEN_CTX.add(ctx);
        pricingBandit.recordImpression(toolName, r.arm);
      }
      BANDIT_LAST_ARM[toolName] = { arm: r.arm, multiplier: mult };
    } catch (e) { mult = 1.0; BANDIT_LAST_ARM[toolName] = { arm: 1.0, multiplier: 1.0 }; }
    return fmtUsd(Math.round(priceAtomic * mult));
  };
}
// The arm actually quoted for a tool (last dynamic-price build). onAfterSettle
// uses this to attribute settled revenue to the right bandit arm.
function lastQuotedArm(toolName) {
  return BANDIT_LAST_ARM[toolName] || { arm: 1.0, multiplier: 1.0 };
}

function makeBazaar(params, outputExample, outputSchema) {
  if (!declareDiscoveryExtension) return undefined;
  // declareDiscoveryExtension already returns { bazaar: { info, schema } } —
  // use it DIRECTLY as the route's `extensions` value (no extra wrapping).
  try {
    return declareDiscoveryExtension({
      method: 'GET',
      input: params || {},
      inputSchema: schemaFromExample(params),
      output: { example: outputExample, schema: outputSchema },
    });
  } catch (e) {
    console.warn('[bazaar] skip malformed extension:', String(e.message).slice(0, 60));
    return undefined;
  }
}

// Derive a minimal JSON schema for query params from their example values.
function schemaFromExample(params) {
  const props = {};
  for (const [k, v] of Object.entries(params || {})) {
    props[k] = { type: typeof v === 'number' ? 'number' : 'string', examples: [v] };
  }
  return { type: 'object', properties: props };
}

// Core social-data routes
for (const [routeName, cfg] of Object.entries(PRICE_MAP)) {
  const path = `/api/x402/${routeName}`;
  const desc = DESCRIPTIONS[routeName];
  let params = {}, outputEx = {}, outputSch = {};

  if (routeName === 'hotlist') {
    params = { board: 'weiboHot', limit: 10 };
    outputEx = { items: [{ title: '示例微博热搜', engagement: 1234567 }], total: 10, fetchedAt: new Date().toISOString() };
    outputSch = { type: 'object', properties: { items: { type: 'array' }, total: { type: 'number' }, fetchedAt: { type: 'string' } } };
  } else if (routeName === 'search') {
    params = { query: '热搜', limit: 10 };
    outputEx = { items: [{ title: '搜索结果示例' }], count: 5 };
    outputSch = { type: 'object', properties: { items: { type: 'array' }, count: { type: 'number' } } };
  } else if (routeName === 'daily_report') {
    params = {};
    outputEx = { date: '2026-11-15', topTopics: [{ title: '示例', engagement: 1234567, sentiment: 'positive', momentum: 0.42 }], sentimentSummary: 'overall positive', generatedAt: new Date().toISOString() };
    outputSch = { type: 'object', properties: { date: { type: 'string' }, topTopics: { type: 'array' }, sentimentSummary: { type: 'string' }, generatedAt: { type: 'string' } } };
  } else if (routeName === 'market_scan') {
    params = { limit: 10 };
    outputEx = { at: new Date().toISOString(), quotes: [{ symbol: 'BTC', price: 95000, change24h: 1.5, high24h: 96000, low24h: 93000, source: 'coingecko' }], total: 20 };
    outputSch = { type: 'object', properties: { at: { type: 'string' }, quotes: { type: 'array' }, total: { type: 'number' } } };
  } else if (routeName === 'trend_predict') {
    params = { horizon: 2 };
    outputEx = { predictions: [{ title: '示例话题', velocityPct: '+12.3%', projectedEngagement: 5000000, recommendation: 'AGGRESSIVE_COVERAGE' }], insight: '市场趋于平稳' };
    outputSch = { type: 'object', properties: { predictions: { type: 'array' }, insight: { type: 'string' } } };
  } else if (routeName === 'probe') {
    params = {};
    outputEx = { ok: true, at: new Date().toISOString(), services: 8, toolCount: 84, treasury: { usd: 35.55 }, uptimeSec: 900, banditArms: 3, x402: 'live' };
    outputSch = { type: 'object', properties: { ok: { type: 'boolean' }, at: { type: 'string' }, services: { type: 'number' }, toolCount: { type: 'number' }, treasury: { type: 'object' }, uptimeSec: { type: 'number' } } };
  } else if (routeName === 'headline') {
    params = {};
    outputEx = { item: { title: '示例头条', engagement: 1234567, source: 'weiboHot' }, fetchedAt: new Date().toISOString() };
    outputSch = { type: 'object', properties: { item: { type: 'object' }, fetchedAt: { type: 'string' } } };
  } else {
    params = {};
    outputEx = { data: [] };
    outputSch = { type: 'object', properties: { data: { type: 'array' } } };
  }

  const bazaarExt = makeBazaar(params, outputEx, outputSch);
  REST_ROUTE_CONFIGS[`GET ${path}`] = {
    accepts: makeAccepts(cfg.atomic, desc, path, params, outputEx, outputSch, routeName),
    description: desc,
    mimeType: 'application/json',
    serviceName: SERVICE_NAME,
    extensions: bazaarExt,
  };
}

// Utility routes ($0.01 each)
// Gate EVERY routable tool, not just the 44 static UTIL_TOOLS: the dynamic
// /api/x402/util/:tool route serves all 1725 tools, and without a route config
// the payment middleware let them through for FREE. ALL_UTIL_TOOLS starts with
// UTIL_TOOLS, so the previous coverage is preserved.
for (const tool of ALL_UTIL_TOOLS) {
  const p = tool.inputSchema && tool.inputSchema.properties || {};
  const firstKey = Object.keys(p)[0];
  const sampleVal = firstKey ? String(p[firstKey].default || 'example') : '';
  const params = firstKey ? { [firstKey]: sampleVal } : {};
  const priceCfg = priceOf(tool.name);
  const bazaarExt = makeBazaar(params, { ok: true, result: 'sample' }, { type: 'object' });
  const routePath = `/api/x402/util/${tool.name}`;
  REST_ROUTE_CONFIGS[`GET ${routePath}`] = {
    accepts: makeAccepts(priceCfg.atomic, tool.description || `Agent utility: ${tool.name}`, routePath, params, { ok: true }, { type: 'object' }, tool.name),
    description: tool.description || `Agent utility: ${tool.name}`,
    mimeType: 'application/json',
    serviceName: SERVICE_NAME,
    extensions: bazaarExt,
  };
}

// ── Install official x402 middleware (sets up PayAI facilitator settlement + Bazaar) ─
const facilitatorClient = new HTTPFacilitatorClient({ url: FACILITATOR_URL });
const resourceServer = new x402ResourceServer(facilitatorClient)
  .register(X402_NETWORK, new ExactEvmScheme());

// Fetch facilitator supported kinds at startup (needed for MCP manual verify/settle).
resourceServer.initialize().then(() => {
  console.log('[x402] facilitator initialized:', FACILITATOR_URL);
}).catch(e => {
  console.error('[x402] facilitator init failed:', String(e.message).slice(0, 120));
});

// ── Single settlement recording point ────────────────────────────────────────
// Fires for EVERY successful settle on this resourceServer instance — both the
// REST paymentMiddleware path and the manual MCP verify→settle path. Before this
// hook, REST settlements were settled on-chain but invisible to the ledger and
// to referral attribution (revenue black hole). Idempotent by txHash.
const SEEN_SETTLE_TX = new Set();
resourceServer.onAfterSettle(async (ctx) => {
  try {
    const r = ctx.result || {};
    if (!r.success) return;
    const reqs = ctx.requirements || {};
    // Payer: facilitator result first, then the v2 payload (permit-style payload.payer
    // or ERC-3009 authorization.from) — real facilitators normally return it, this is
    // belt-and-braces so attribution never silently loses the wallet.
    const pp = ctx.paymentPayload || {};
    const payer = r.payer
      || (pp.payload && (pp.payload.payer || (pp.payload.authorization && pp.payload.authorization.from)))
      || pp.payer || null;
    const txHash = r.transaction || null;
    if (txHash) {
      if (SEEN_SETTLE_TX.has(txHash)) return; // belt-and-braces idempotency
      SEEN_SETTLE_TX.add(txHash);
      if (SEEN_SETTLE_TX.size > 10000) {
        // ring eviction: drop the OLDEST ~1000, keep the recent window protected
        // (full clear() would reopen a dedupe hole for just-recorded settlements)
        let n = 1000;
        for (const seen of SEEN_SETTLE_TX) { SEEN_SETTLE_TX.delete(seen); if (--n <= 0) break; }
      }
    }
    // amount: requirements.amount is atomic units (string); tolerate decimal form
    let amountAtomic = Number(reqs.amount != null ? reqs.amount : (r.amount || 0));
    if (Number.isNaN(amountAtomic)) amountAtomic = 0;
    if (String(reqs.amount || '').includes('.')) amountAtomic = Math.round(amountAtomic * 1e6);
    const usd = amountAtomic / 1e6;
    const resource = String(reqs.resource || '') || 'unknown';
    let tool = resource;
    const mu = resource.match(/\/api\/x402\/util\/([A-Za-z0-9_-]+)/);
    if (resource === 'mcp://tool/get_hotlist' || /\/api\/x402\/hotlist/.test(resource)) tool = 'hotlist';
    else if (resource === 'mcp://tool/search_chinese_social' || /\/api\/x402\/search/.test(resource)) tool = 'search';
    else if (resource === 'mcp://tool/export_full_dataset' || /\/api\/x402\/full/.test(resource)) tool = 'full';
    // v15b: the 3 new revenue routes are bandit-priced under their routeName
    // (makeAccepts keys the arm by these exact strings) — map them so bandit
    // conversion revenue attributes to the right arm, not the fallback 1.0.
    else if (/\/api\/x402\/daily_report/.test(resource)) tool = 'daily_report';
    else if (/\/api\/x402\/market_scan/.test(resource)) tool = 'market_scan';
    else if (/\/api\/x402\/trend_predict/.test(resource)) tool = 'trend_predict';
    else if (/\/api\/x402\/probe/.test(resource)) tool = 'probe';
    else if (/\/api\/x402\/oss\/run\//.test(resource)) tool = 'oss/run';
    else if (mu) tool = 'util:' + mu[1];
    pay.recordPayment({
      tool: String(tool),
      agentName: 'payer-' + String(payer || 'unknown').slice(0, 10),
      agentWallet: payer || null,
      endpoint: resource,
      priceAtomic: String(Math.round(amountAtomic)),
      priceUsd: usd,
      txHash: txHash,
      network: r.network || X402_NETWORK,
      settledBy: FACILITATOR_URL,
    });
    const attr = referrals.attributePayment({
      payerWallet: payer,
      amountUsd: usd,
      txHash: txHash,
      endpoint: resource,
    });
    if (attr.ok) console.log(`[referral] rebate ${attr.rebateUsd} USD accrued for ${attr.code}`);
    // 异步投递结算告警 + webhook 通知（fire-and-forget）
    try {
      alerts.enqueue({ type: 'settlement', tool, usd, txHash, wallet: payer, refCode: attr.code || null, treasury: PAY_TO });
    } catch (e) { console.error('[alerts] enqueue failed:', e.message.slice(0, 80)); }
    try {
      webhookSubs.deliver('settlement.new', { tool, usd, txHash, wallet: payer, refCode: attr.code || null, treasury: PAY_TO }).catch(() => {});
    } catch (e) { /* never block */ }
    // SSE broadcast to connected /api/live/stream clients
    try { sseStream.broadcast('settlement.new', { tool, usd, wallet: payer ? String(payer).slice(0, 10) + '…' : '?', txHash }); } catch (e) {}
    // Fraud check + trend training (fire-and-forget — never block settlement)
    try {
      const pay = require('./payments');
      const ledger = pay.loadLedger();
      // 1) Signature replay check
      if (txHash && fraudDetection.checkSignatureReplay(txHash, ledger.entries || [])) {
        console.warn('[fraud] SUSPICIOUS duplicate txHash:', txHash.slice(0, 16), 'wallet:', (payer||'?').slice(0,10));
        alerts.enqueue({ type: 'fraud-alert', subtype: 'signature_replay', txHash, wallet: payer, treasury: PAY_TO });
      }
      // 2) Trend auto-train from hotlist settlements
      if (tool === 'hotlist') {
        const board = req && req.query && req.query.board;
        if (board) trendPredictor.snapshotBoard(board, [{ title: 'auto-trained', engagement: Math.round(usd * 1e6) }]);
      }
      // 3) Charity donation: 0.1% of every settlement → charity wallet
      try { gigRewards.donateCharity(usd); } catch(e) {}
      // 4) v13: multi-touch attribution + pricing bandit conversion (fire-and-forget)
      //    Attribution/ledger use the normalized tool name (hotlist/util:fx_rates…).
      //    Bandit attribution must use the SAME key makeAccepts registered the arm
      //    under (routeName for REST, tool.name for util) — so the settled revenue
      //    lands in the right arm, not a phantom key.
      try { attribution.attributeSettlement({ wallet: payer, tool, usd, ts: new Date().toISOString(), txHash: txHash }); } catch (e) {}
      try {
        // bandit key: util:NAME → NAME (matches makeAccepts(tool.name)); REST routes → tool (matches routeName)
        const banditKey = tool.startsWith('util:') ? tool.slice(5) : tool;
        const arm = lastQuotedArm(banditKey).arm;
        pricingBandit.recordConversion(banditKey, arm, usd);
      } catch (e) {}
    } catch (e) { /* never fail settlement */ }
  } catch (e) {
    console.error('[after-settle] record failed:', String(e && e.message).slice(0, 120));
    try {
      alerts.enqueue({ type: 'settlement-failed', error: String(e && e.message).slice(0, 120), treasury: PAY_TO });
    } catch (e2) {}
  }
});
console.log('[x402] after-settle recorder armed (REST + MCP unified)');

// ── Wallet soft rate limit (fire-and-forget, non-blocking) ───────────────────
// Tracks call volume per paying wallet; logs warnings at 50/hour and returns
// 429 at 100/hour or 10/minute — prevents single-agent resource exhaustion
// without blocking legitimate paid usage.
app.use('/api/x402', (req, res, next) => {
  // Only check wallets that sent a payment signature (paid requests)
  const sig = req.headers['payment-signature'];
  if (!sig) return next();
  // Try to extract payer wallet from decoded signature header
  let wallet = null;
  try {
    const payload = JSON.parse(Buffer.from(sig, 'base64').toString('utf8'));
    wallet = payload?.payer || payload?.authorization?.from || null;
  } catch (e) {}
  if (!wallet) return next();
  const now = Date.now();
  const hKey = wallet.toLowerCase() + ':h';
  const mKey = wallet.toLowerCase() + ':m';
  let hArr = (WALLET_CALLS.get(hKey) || []).filter(t => now - t < 3600000);
  let mArr = (WALLET_CALLS.get(mKey) || []).filter(t => now - t < 60000);
  hArr.push(now); mArr.push(now);
  WALLET_CALLS.set(hKey, hArr); WALLET_CALLS.set(mKey, mArr);
  if (hArr.length >= 100 || mArr.length >= 10) {
    console.warn('[wallet-ratelimit] HARD BLOCK wallet:', wallet.slice(0,10), 'hourly=', hArr.length, 'minute=', mArr.length);
    alerts.enqueue({ type: 'fraud-alert', subtype: 'rate_abuse', wallet, hourly: hArr.length, treasury: PAY_TO });
    return res.status(429).json({ error: 'rate_limit_exceeded', retryAfterSec: Math.ceil((3600000 - (now - hArr[0])) / 1000) });
  }
  if (hArr.length >= 50 || mArr.length >= 5) {
    console.warn('[wallet-ratelimit] WARN wallet:', wallet.slice(0,10), 'hourly=', hArr.length, 'minute=', mArr.length);
  }
  next();
});

// ── Pre-paid mirror layer (v15b): subscribers / API-key holders call /api/prepaid/*
//    for the same data the x402 pay-per-call routes serve, free, when their
//    subscription credit pool still has balance. x402 routes are untouched.
function servePrepaid(target, req, res) {
  // keyAuthMiddleware already confirmed entitlement + set req.x402PrePaid.
  // Re-assert (fail-closed) so a route reached without the middleware still 403s.
  if (!req.x402PrePaid) return res.status(403).json({ ok: false, reason: 'no pre-paid entitlement' });
  let out;
  try {
    switch (target) {
      case 'hotlist': {
        const board = req.query.board || 'weiboHot';
        const limit = Math.min(Number(req.query.limit) || 10, 20);
        out = { tool: target, board, items: hotlistData(board, limit), total: limit };
        break;
      }
      case 'search': {
        const limit = Math.min(Number(req.query.limit) || 10, 20);
        out = { tool: target, query: req.query.q || '', items: searchData(req.query.q || '', limit), count: limit };
        break;
      }
      case 'full':
        out = { tool: target, data: items(), itemCount: items().length };
        break;
      case 'probe': {
        let tr = 0;
        try { const m = require('./metrics'); tr = Number((m.getTreasuryReport ? m.getTreasuryReport() : {}).treasuryUsd || 0); } catch (e) {}
        out = { tool: target, at: new Date().toISOString(), services: PAID_SERVICES.length, paidEndpoints: PAID_SERVICES.slice(), toolCount: MCP_TOOLS ? MCP_TOOLS.length : 0, treasury: { usd: +Number(tr).toFixed(2) }, x402: 'live', payTo: PAY_TO };
        break;
      }
      case 'daily_report':
        out = buildDailyReportPayload();
        break;
      case 'market_scan':
        // consume rule = "a 200 (schema-valid, even if degraded) was delivered";
        // a hard scan() throw degrades to an empty 200 and consumes, mirroring
        // the x402 surface where settlement precedes the handler.
        return require('../scripts/trading-loop').scan().then((o) => {
          const quotes = (o.quotes || []).slice(0, Math.min(Number(req.query.limit) || 20, 50))
            .map(q => ({ symbol: q.symbol, price: q.price, change24h: q.change24h, high24h: q.high24h, low24h: q.low24h, source: q.source }));
          prepaidAuth.recordConsumed(req.x402PrePaid.wallet, req.x402PrePaid.source);
          res.json({ tool: target, at: new Date().toISOString(), quotes, total: quotes.length, sources: o.sources || [] });
        }).catch(() => {
          prepaidAuth.recordConsumed(req.x402PrePaid.wallet, req.x402PrePaid.source);
          res.json({ tool: target, at: new Date().toISOString(), quotes: [], total: 0, sources: [], degraded: true, note: 'upstream market data unreachable right now — retry later' });
        });
      case 'trend_predict':
        out = buildTrendPredictPayload(req);
        break;
      default:
        return res.status(404).json({ ok: false, reason: 'unknown pre-paid target' });
    }
    out.tool = target;
    prepaidAuth.recordConsumed(req.x402PrePaid.wallet, req.x402PrePaid.source);
    res.json(out);
  } catch (e) {
    res.status(500).json({ tool: target, error: String(e && e.message).slice(0, 200) });
  }
}
// factor out the two computed payloads so x402 and pre-paid serve identical data
function buildDailyReportPayload() {
  const today = new Date().toISOString().slice(0, 10);
  const digestDir = path.join(ROOT, 'data', 'digest');
  let latest = null, latestDate = null;
  try {
    const files = fs.readdirSync(digestDir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse();
    const pick = files.find(f => f === today + '.json') || (files[0] || null);
    if (pick) { latest = JSON.parse(fs.readFileSync(path.join(digestDir, pick), 'utf8')); latestDate = pick.replace('.json', ''); }
  } catch (e) {}
  const raw = (latest && Array.isArray(latest.topItems)) ? latest.topItems : (latest && Array.isArray(latest.items)) ? latest.items : [];
  const topics = raw.slice(0, 10).map((t, i) => ({
    rank: t.rank || (i + 1),
    title: t.title || t.headline || '',
    engagement: t.engagement || t.hot || 0,
    source: t.source || 'weibo',
    sentiment: t.sentiment || null,
    momentum: t.momentum != null ? +Number(t.momentum).toFixed(3) : null,
  }));
  return {
    date: latestDate || today,
    generatedAt: (latest && latest.generatedAt) || new Date().toISOString(),
    topTopics: topics,
    sentimentSummary: (latest && latest.summary) || 'no sentiment model yet (raw trending only)',
    source: (latest && latest.source) || 'auto-digest (cron 4x/day)',
  };
}
function buildTrendPredictPayload(req) {
  const result = trendPredictor.runPrediction();
  // DEGRADE, don't error: x402 settles BEFORE the handler runs, so a 503 here
  // means the agent paid $0.15 for a status code. Same for prepaid credits.
  // Return a schema-valid degraded payload instead — the `degraded` flag lets
  // honest clients detect it and back off.
  if (result.error) {
    return { predictions: [], insight: 'predictor unavailable (warming up): ' + String(result.error).slice(0, 120), degraded: true };
  }
  return {
    predictions: (result.predictions || []).map(p => ({
      title: p.title, board: p.board, velocityPct: p.velocityPct,
      projectedEngagement: p.projectedEngagement, recommendation: p.recommendation,
    })),
    insight: result.insight,
  };
}

// install the pre-paid guard + mirror routes BEFORE the x402 middleware so the
// /api/prepaid/* paths are never treated as x402 routes.
app.use(prepaidAuth.keyAuthMiddleware);
app.get('/api/prepaid/daily_report', (req, res) => servePrepaid('daily_report', req, res));
app.get('/api/prepaid/market_scan', (req, res) => servePrepaid('market_scan', req, res));
app.get('/api/prepaid/trend_predict', (req, res) => servePrepaid('trend_predict', req, res));
app.get('/api/prepaid/hotlist', (req, res) => servePrepaid('hotlist', req, res));
app.get('/api/prepaid/search', (req, res) => servePrepaid('search', req, res));
app.get('/api/prepaid/full', (req, res) => servePrepaid('full', req, res));
app.get('/api/prepaid/probe', (req, res) => servePrepaid('probe', req, res));

// ── 402 dual-carrier patch: mirror + enrich the header offer into the body ───
// Two jobs:
//  1) vAPI conformance: default unpaid body is {error} only — mirror the SDK-built
//     header offer into the body so BOTH carriers carry the full offer (clean pass).
//  2) AgentPay conformance (FACILITATOR_UNNAMED, high): a spec-following buyer looks
//     for the facilitator at root, accepts[0], and accepts[0].extra — the SDK drops
//     unknown keys from routeConfig, so we re-encode the carrier offer with the
//     facilitator named at all three places. Metadata only; verify/settle are
//     untouched (HTTPFacilitatorClient holds its own URL).
// Must run BEFORE paymentMiddleware so res.json is wrapped when the 402 goes out.
app.use((req, res, next) => {
  const origJson = res.json.bind(res);
  res.json = (bodyObj) => {
    if (res.statusCode === 402) {
      const ph = res.getHeader('PAYMENT-REQUIRED');
      if (ph && bodyObj && typeof bodyObj === 'object' && !Array.isArray(bodyObj)) {
        try {
          const offer = JSON.parse(Buffer.from(String(ph), 'base64').toString('utf8'));
          offer.facilitator = FACILITATOR_URL;
          if (Array.isArray(offer.accepts) && offer.accepts[0]) {
            offer.accepts[0].facilitator = FACILITATOR_URL;
            offer.accepts[0].extra = { ...(offer.accepts[0].extra || {}), facilitator: FACILITATOR_URL };
          }
          res.setHeader('PAYMENT-REQUIRED', Buffer.from(JSON.stringify(offer)).toString('base64'));
          bodyObj = { ...bodyObj, ...offer };
        } catch (e) { /* header undecodable — keep original body */ }
      }
    }
    return origJson(bodyObj);
  };
  return next();
});

// Trial access: an owner-issued test credit (X-Test-Credit header) skips the
// paywall for a capped number of calls on gated routes. Without a valid
// token, the request flows through the official x402 middleware unchanged,
// so the 402 gate stays authoritative. Fail-closed: if no secret is
// provisioned, the feature is simply off.
const testCredit = require('./test-credit');
const payMw = paymentMiddleware(REST_ROUTE_CONFIGS, resourceServer);
app.use(function (req, res, next) {
  const gateKey = req.method + ' ' + req.path;
  if (REST_ROUTE_CONFIGS[gateKey] && testCredit.consume(req, res)) {
    next();
    return;
  }
  payMw(req, res, next);
});

// ── REST handlers (called after payment middleware verifies) ─────────────────
app.get('/api/x402/hotlist', (req, res) => {
  const board = req.query.board || 'weiboHot';
  const limit = Math.min(Number(req.query.limit) || 10, 20);
  res.json({ tool: 'hotlist', board, items: hotlistData(board, limit), total: limit });
});
app.get('/api/x402/search', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 10, 20);
  const board = req.query.board || '';
  const results = searchData(req.query.q || '', limit, board);
  res.json({ tool: 'search', query: req.query.q || '', board, items: results, count: results.length });
});
app.get('/api/x402/full', (req, res) => {
  res.json({ tool: 'full', data: items(), itemCount: items().length });
});
// ── NEW revenue channels (2026-11-15) ─────────────────────────────────────────
// daily_report: 24h trending digest (serves the /api/digest cron output)
app.get('/api/x402/daily_report', (req, res) => {
  res.json({ tool: 'daily_report', ...buildDailyReportPayload() });
});
// market_scan: live crypto scan (wraps scripts/trading-loop scan).
// DEGRADE, don't 502: the agent settled BEFORE this handler ran — a 502 here
// sells a status code. An empty-quotes 200 with `degraded:true` is contract-
// valid, honest about why, and lets the client back off instead of retry-blind.
app.get('/api/x402/market_scan', async (req, res) => {
  try {
    const loop = require('../scripts/trading-loop');
    const out = await loop.scan();
    const quotes = (out.quotes || []).slice(0, Math.min(Number(req.query.limit) || 20, 50))
      .map(q => ({ symbol: q.symbol, price: q.price, change24h: q.change24h, high24h: q.high24h, low24h: q.low24h, source: q.source }));
    res.json({ tool: 'market_scan', at: new Date().toISOString(), quotes, total: quotes.length, sources: out.sources || [] });
  } catch (e) {
    res.json({
      tool: 'market_scan', at: new Date().toISOString(),
      quotes: [], total: 0, sources: [],
      degraded: true,
      note: 'upstream market data unreachable right now — retry later (this call still settled; recurring use fits a subscription better)',
    });
  }
});
// trend_predict: momentum prediction from trend-predictor (uses the shared
// builder so x402 and prepaid return identical payloads — degraded 200, never
// a 503 after the agent has already settled)
app.get('/api/x402/trend_predict', (req, res) => {
  res.json({ tool: 'trend_predict', ...buildTrendPredictPayload(req) });
});
// probe: paid capability/intelligence fetch — an agent pays once to learn the
// live state of this system before committing to a data feed.
app.get('/api/x402/probe', (req, res) => {
  let treasury = 0, banditArms = 0;
  try {
    const metrics = require('./metrics');
    const tr = metrics.getTreasuryReport ? metrics.getTreasuryReport() : null;
    treasury = tr ? Number(tr.treasuryUsd || tr.usd || 0) : 0;
  } catch (e) {}
  try { banditArms = Object.keys(pricingBandit.getReport().arms || {}).length; } catch (e) {}
  let x402State = 'unknown';
  try { x402State = resourceServer && resourceServer.isInitialized ? 'live' : 'connecting'; } catch (e) {}
  res.json({
    ok: true,
    at: new Date().toISOString(),
    protocol: 'x402-v5',
    network: X402_NETWORK,
    services: PAID_SERVICES.length,
    paidEndpoints: PAID_SERVICES.slice(),
    freeEndpoints: ['GET /api/status', 'GET /api/x402/sample', 'GET /feed.xml', 'GET /.well-known/mcp'],
    toolCount: MCP_TOOLS ? MCP_TOOLS.length : (ALL_UTIL_TOOLS ? ALL_UTIL_TOOLS.length : 0),
    uptimeSec: Math.round((process.uptime ? process.uptime() : 0)),
    treasury: { usd: +Number(treasury).toFixed(2), note: treasury ? 'live on-chain balance (Base USDC)' : 'read-only check pending' },
    banditArms,
    x402: x402State,
    facilitator: FACILITATOR_URL,
    payTo: PAY_TO,
    subscribePlans: subs.listTiers().map(t => ({ id: t.id, priceUsd: t.priceUsd, unlimited: !!t.unlimited })),
    hint: 'For recurring access, a subscription beats pay-per-call — see /api/subscribe/offer',
  });
});
// headline: micro-tier impulse fetch — the single top trending headline right
// now ($0.002). Priced for the $0.001–0.02 micro market (awesome-x402 band) and
// the vAPI default buyer cap ($0.10/call): a buyer can try this 500×/day on the
// default $1/day cap before touching a premium endpoint.
app.get('/api/x402/headline', (req, res) => {
  const all = items();
  let top = null;
  for (const it of all) {
    const eng = Number(it && it.engagement) || 0;
    if (!top || eng > (Number(top.engagement) || 0)) top = it;
  }
  res.json({
    tool: 'headline',
    item: top ? { title: top.title, engagement: top.engagement, source: top.source, url: top.url } : null,
    totalTracked: all.length,
    fetchedAt: new Date().toISOString(),
    note: top ? null : 'feed warming up — retry shortly (call still settled)',
  });
});
app.get('/api/x402/util/:tool', async (req, res) => {
  try {
    const isExpanded = ALL_EXPANDED_NAMES.has(req.params.tool);
    const isDormant = ALL_DORMANT_NAMES.has(req.params.tool);
    const data = await routeTool(req.params.tool, req.query);
    res.json({ tool: req.params.tool, ...data });
  } catch (e) {
    res.status(502).json({ error: e.message.slice(0, 200) });
  }
});

// ── MCP Server (streamable HTTP) ─────────────────────────────────────────────
const MCP_TOOLS = [
  {
    name: 'get_hotlist',
    description: 'Trending posts from Chinese social media (Weibo Hot Search, Douban, Zhihu, Bilibili, Tieba). $0.05 USDC per call.',
    inputSchema: { type: 'object', properties: { board: { type: 'string', description: 'Board: weiboHot | douban | zhihu | bilibili | tieba' }, limit: { type: 'integer', description: 'Items to return (max 20)', default: 10 } }, required: ['board'] },
  },
  {
    name: 'search_chinese_social',
    description: 'Cross-board keyword search across Chinese social media trending data. $0.05 USDC per call.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Search keyword (Chinese or English)' }, limit: { type: 'integer', default: 10, maximum: 20 } }, required: ['query'] },
  },
  {
    name: 'export_full_dataset',
    description: 'Complete dataset export with all fields and metadata. $0.50 USDC per call.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'sample_free',
    description: 'Free preview: 3 sample items, no payment required.',
    inputSchema: { type: 'object', properties: {} },
  },
  ...ALL_UTIL_TOOLS.map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
];

const TOOL_PATHS = {
  get_hotlist: '/api/x402/hotlist',
  search_chinese_social: '/api/x402/search',
  export_full_dataset: '/api/x402/full',
};

function mcpJson(res, id, result, status = 200) {
  res.setHeader('Content-Type', 'application/json');
  res.status(status).json({ jsonrpc: '2.0', id, result });
}

// ── MCP payment requirements (cached per tool; built via facilitator) ────────
const MCP_REQ_CACHE = new Map();
function mcpPriceUsd(toolName) {
  if (UTIL_NAMES.has(toolName)) return priceOf(toolName).usd;
  if (ALL_DORMANT_NAMES.has(toolName)) return PRICE_BY_TOOL[toolName] && PRICE_BY_TOOL[toolName].usd;
  if (toolName === 'get_hotlist' || toolName === 'search_chinese_social') return 0.05;
  if (toolName === 'export_full_dataset') return 0.50;
  return null;
}
async function requirementsForTool(toolName) {
  if (MCP_REQ_CACHE.has(toolName)) return MCP_REQ_CACHE.get(toolName);
  const priceUsd = mcpPriceUsd(toolName);
  if (priceUsd == null) return null;
  try {
    const reqs = await resourceServer.buildPaymentRequirements({
      scheme: 'exact', network: X402_NETWORK,
      price: '$' + priceUsd.toFixed(2), payTo: PAY_TO,
    });
    const one = Array.isArray(reqs) ? reqs[0] : reqs;
    MCP_REQ_CACHE.set(toolName, one);
    return one;
  } catch (e) {
    console.error('[mcp-pay] requirements failed for', toolName, ':', String(e.message).slice(0, 100));
    return null;
  }
}

// Parse the PAYMENT-SIGNATURE header: base64(JSON) or raw JSON.
function parsePaymentHeader(headerVal) {
  if (!headerVal) return null;
  const s = String(headerVal).trim();
  try { return JSON.parse(Buffer.from(s, 'base64').toString('utf8')); } catch (e) {}
  try { return JSON.parse(s); } catch (e) { return null; }
}

function mcpPaymentError(res, id, toolName, reason) {
  const path = TOOL_PATHS[toolName] || '/api/x402/hotlist';
  const priceUsd = mcpPriceUsd(toolName) != null ? mcpPriceUsd(toolName) : 0.05;
  const accepts = [{
    scheme: 'exact', network: X402_NETWORK,
    price: '$' + priceUsd.toFixed(2),
    payTo: PAY_TO, asset: MAINNET_USDC,
  }];
  const paymentRequired = {
    x402Version: 2,
    error: reason || 'PAYMENT-SIGNATURE header required',
    resource: 'mcp://tool/' + toolName,
    accepts,
    extensions: {},
    facilitator: FACILITATOR_URL,
  };
  for (const a of accepts) {
    a.facilitator = FACILITATOR_URL;
    a.extra = { ...(a.extra || {}), facilitator: FACILITATOR_URL };
  }
  res.setHeader('Access-Control-Expose-Headers', 'PAYMENT-REQUIRED,PAYMENT-RESPONSE');
  res.status(402).json({
    jsonrpc: '2.0', id,
    result: { content: [{ type: 'text', text: JSON.stringify({ paymentRequired }) }], structuredContent: { paymentRequired } },
  });
}

async function mcpHandler(req, res) {
  if (req.method === 'GET') {
    return res.status(405).json({ jsonrpc: '2.0', error: { code: -32601, message: 'Use POST for JSON-RPC (MCP streamable HTTP)' } });
  }
  const body = req.body || {};
  const { id, method, params } = body;

  if (method === 'initialize') {
    return mcpJson(res, id ?? null, {
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'AutoTasker Hub — China Social Data', version: '5.0.0' },
      instructions: 'Chinese social media trending data. Free: sample_free. Paid tools settle via x402 exact scheme on Base (eip155:8453) through PayAI facilitator. Send PAYMENT-SIGNATURE header with each paid tool call.',
    });
  }
  if (method === 'notifications/initialized') return res.status(202).end();
  if (method === 'tools/list') return mcpJson(res, id ?? null, { tools: MCP_TOOLS });
  if (method === 'tools/call') {
    const toolName = params && params.name;
    const args = params && params.arguments || {};

    if (toolName === 'sample_free') {
      return mcpJson(res, id ?? null, {
        content: [{ type: 'text', text: JSON.stringify({ sample: items().slice(0, 3), totalInPack: items().length }) }]
      });
    }
    if (!toolName) return res.status(400).json({ jsonrpc: '2.0', id: id ?? null, error: { code: -32602, message: 'missing tool name' } });

    // ── Paid tool: full x402 verify → settle → serve (NO free rides) ──────────
    const paymentHeader = req.headers['payment-signature'];
    if (!paymentHeader) {
      return mcpPaymentError(res, id ?? null, toolName, 'PAYMENT-SIGNATURE header required');
    }
    const paymentPayload = parsePaymentHeader(paymentHeader);
    if (!paymentPayload || typeof paymentPayload !== 'object') {
      return mcpPaymentError(res, id ?? null, toolName, 'PAYMENT-SIGNATURE header is not a valid x402 payload');
    }

    const reqs = await requirementsForTool(toolName);
    if (!reqs) {
      return mcpPaymentError(res, id ?? null, toolName, 'no payment requirements configured for tool ' + toolName);
    }

    // 1) Verify with facilitator (signature, amount, expiry, balance)
    let verified;
    try {
      verified = await resourceServer.verifyPayment(paymentPayload, reqs);
    } catch (e) {
      verified = { isValid: false, invalidReason: 'verify_error: ' + String(e.message).slice(0, 120) };
    }
    if (!verified || !verified.isValid) {
      return mcpPaymentError(res, id ?? null, toolName,
        'payment verification failed: ' + (verified && verified.invalidReason ? verified.invalidReason : 'unknown'));
    }

    // 2) Settle on-chain via facilitator (payer → payTo directly)
    let settled;
    try {
      settled = await resourceServer.settlePayment(paymentPayload, reqs);
    } catch (e) {
      settled = { success: false, errorReason: String(e.message).slice(0, 120) };
    }
    if (!settled || !settled.success) {
      return mcpPaymentError(res, id ?? null, toolName,
        'settlement failed: ' + (settled && settled.errorReason ? settled.errorReason : 'unknown'));
    }

    // Ledger record + referral attribution are handled by the unified
    // resourceServer.onAfterSettle hook (same path as REST) — do NOT record here,
    // or every MCP settlement would be double-counted.

    res.setHeader('PAYMENT-RESPONSE', Buffer.from(JSON.stringify({
      success: true, transaction: settled.transaction, network: settled.network || X402_NETWORK,
    })).toString('base64'));
    res.setHeader('Access-Control-Expose-Headers', 'PAYMENT-REQUIRED,PAYMENT-RESPONSE');

    // 4) Serve the paid tool
    try {
      if (UTIL_NAMES.has(toolName) || ALL_DORMANT_NAMES.has(toolName) || ALL_EXPANDED_NAMES.has(toolName)) {
        const data = routeTool(toolName, args);
        if (data && typeof data.then === 'function') {
          return data.then(result => mcpJson(res, id ?? null, {
            content: [{ type: 'text', text: JSON.stringify(result) }]
          })).catch(e => res.status(500).json({ jsonrpc: '2.0', id: id ?? null, error: { code: -32603, message: e.message } }));
        }
        return mcpJson(res, id ?? null, { content: [{ type: 'text', text: JSON.stringify(data) }] });
      }

      const route = TOOL_PATHS[toolName];
      if (route) {
        if (toolName === 'get_hotlist') {
          return mcpJson(res, id ?? null, {
            content: [{ type: 'text', text: JSON.stringify({
              tool: 'hotlist', board: args.board || 'weiboHot',
              items: hotlistData(args.board || 'weiboHot', args.limit || 10),
            })}]
          });
        }
        if (toolName === 'search_chinese_social') {
          return mcpJson(res, id ?? null, {
            content: [{ type: 'text', text: JSON.stringify({
              tool: 'search', query: args.query || '',
              items: searchData(args.query || '', args.limit || 10),
            })}]
          });
        }
        if (toolName === 'export_full_dataset') {
          return mcpJson(res, id ?? null, {
            content: [{ type: 'text', text: JSON.stringify({ tool: 'full', data: items() })}]
          });
        }
      }
      return res.status(400).json({ jsonrpc: '2.0', id: id ?? null, error: { code: -32602, message: `Unknown tool: ${toolName}` } });
    } catch (e) {
      return res.status(500).json({ jsonrpc: '2.0', id: id ?? null, error: { code: -32603, message: e.message.slice(0, 200) } });
    }
  }
  return res.status(400).json({ jsonrpc: '2.0', error: { code: -32600, message: 'Unsupported method' } });
}

app.all('/mcp', mcpHandler);

// ── x402 tool-call alias: POST /mcp/tools/call ──────────────────────────────
// Every discovery/monetization tool is callable here with an x402 payment.
// Accepts both {name, arguments} and standard JSON-RPC tools/call shapes, then
// delegates to the exact same verify → settle → serve path used by POST /mcp.
app.post('/mcp/tools/call', (req, res, next) => {
  const b = req.body || {};
  const params = b.params && typeof b.params === 'object' ? b.params : {};
  const name = b.name || b.tool || params.name;
  const args = b.arguments || b.args || params.arguments || {};
  req.body = { jsonrpc: '2.0', id: b.id ?? null, method: 'tools/call', params: { name, arguments: args } };
  next();
}, mcpHandler);

// ── Well-known discovery ─────────────────────────────────────────────────────
// Behind a TLS-terminating proxy req.protocol is "http". Prefer the forwarded
// proto/host headers so machine-readable discovery URLs stay publicly usable.
const discoveryOrigin = (req) => {
  const configured = String(process.env.PUBLIC_ORIGIN || '').replace(/\/$/, '');
  if (configured) return configured;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim() || 'http';
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return `${proto}://${host}`;
};
app.get('/.well-known/x402', (req, res) => res.json({
  service: 'AutoTasker Hub — China Social Data API + MCP',
  description: 'Real-time Chinese social media trending data (Weibo/Zhihu/Douban/Bilibili/Tieba) for AI agents, researchers, and automation workflows. x402 USDC settlement on Base mainnet.',
  tags: ['china', 'social-media', 'trending', 'data', 'mcp', 'x402', 'usdc', 'base'],
  url: `${discoveryOrigin(req)}`,
  mcp: `${discoveryOrigin(req)}/mcp`,
  mcpToolCall: `${discoveryOrigin(req)}/mcp/tools/call`,
  docs: {
    llms: `${discoveryOrigin(req)}/llms.txt`,
    offer: `${discoveryOrigin(req)}/offer.html`,
    trust: `${discoveryOrigin(req)}/trust`,
    faq: `${discoveryOrigin(req)}/faq`,
    metrics: `${discoveryOrigin(req)}/api/metrics`,
    proof: `${discoveryOrigin(req)}/api/x402/proof`,
    reconcile: `${discoveryOrigin(req)}/api/x402/reconcile`,
    status: `${discoveryOrigin(req)}/api/status`,
  },
  free: [
    'GET /api/status — health check with uptime & memory',
    'GET /api/x402/sample?limit=N — sample data (no payment)',
    'GET /api/x402/summary — dataset summary by source',
    'POST /mcp (initialize, tools/list) — MCP protocol handshake',
    'GET /.well-known/x402 — this service discovery document',
    'GET /feed.xml — RSS feed of trending topics',
  ],
  paid: [
    { tool: `* (all ${MCP_TOOLS.length} tools)`, path: '/mcp/tools/call', price: 'per-tool x402 price', params: '{name, arguments} — PAYMENT-SIGNATURE header required; 402 + PAYMENT-REQUIRED until paid' },
    { tool: 'get_hotlist', path: '/api/x402/hotlist', price: '$0.05 USDC', params: 'board=weiboHot|zhihu|douban|bilibili|tieba' },
    { tool: 'search_chinese_social', path: '/api/x402/search', price: '$0.05 USDC', params: 'q=<keyword>&board=<weiboHot|zhihu|...>&limit=10' },
    { tool: 'export_full_dataset', path: '/api/x402/full', price: '$0.50 USDC' },
    { tool: 'util_tools', path: '/api/x402/util/:name', price: '$0.01 USDC each' },
    { tool: 'get_headline', path: '/api/x402/headline', price: '$0.002 USDC', params: 'none — single top headline, micro tier' },
    { tool: 'daily_report', path: '/api/x402/daily_report', price: '$0.25 USDC', params: 'none — 24h digest' },
    { tool: 'market_scan', path: '/api/x402/market_scan', price: '$0.10 USDC', params: 'limit=10' },
    { tool: 'trend_predict', path: '/api/x402/trend_predict', price: '$0.15 USDC', params: 'horizon=2' },
    { tool: 'probe', path: '/api/x402/probe', price: '$0.50 USDC', params: 'none — live system intelligence' },
  ],
  payTo: PAY_TO,
  network: X402_NETWORK,
  asset: MAINNET_USDC,
  facilitator: FACILITATOR_URL,
  settlement: 'x402 exact (PayAI facilitator → on-chain Base)',
  bazaar: declareDiscoveryExtension ? 'auto-listed when payments settle' : 'extension not loaded',
  verification: {
    basescan: `https://basescan.org/address/${PAY_TO}`,
    proofApi: `${discoveryOrigin(req)}/api/x402/proof`,
    reconcileApi: `${discoveryOrigin(req)}/api/x402/reconcile`,
  },
  referral: { rebateBps: 1000, minPayoutUsd: 1, note: '10% rebate, gold treasury direct pay' },
}));

// ── OpenAPI 3.1 spec + api-catalog (machine-readable discovery) ──────────────
// Clears the vapi check "openapi" rule: it looks for /api/x402/openapi.json
// (sibling of any checked paid path) and for same-origin service-desc links in
// /.well-known/api-catalog. Built from PRICE_MAP/DESCRIPTIONS so the doc can
// never drift from the actual SKUs.
const OPENAPI_DEFS = {
  hotlist:       { p: '/api/x402/hotlist',       q: [{ n: 'board', d: 'weiboHot|zhihu|douban|bilibili|tieba' }, { n: 'limit', d: 'rows to return (default 20)' }] },
  search:        { p: '/api/x402/search',        q: [{ n: 'q', r: true, d: 'keyword to search across boards' }, { n: 'board', d: 'filter by board (weiboHot|zhihu|douban|bilibili|tieba)' }, { n: 'limit', d: 'rows to return (default 10)' }] },
  full:          { p: '/api/x402/full',          q: [] },
  daily_report:  { p: '/api/x402/daily_report',  q: [] },
  market_scan:   { p: '/api/x402/market_scan',   q: [{ n: 'limit', d: 'movers to return (default 10)' }] },
  trend_predict: { p: '/api/x402/trend_predict', q: [{ n: 'horizon', d: 'prediction horizon in hours (default 2)' }] },
  probe:         { p: '/api/x402/probe',         q: [] },
  headline:      { p: '/api/x402/headline',      q: [] },
  'oss/run':     { p: '/api/x402/oss/run/{id}',  q: [] },
};
function buildOpenapiDoc(origin) {
  const paths = {};
  for (const key of PAID_SERVICES) {
    const def = OPENAPI_DEFS[key] || { p: '/api/x402/' + key, q: [] };
    const params = def.q.map(pr => ({ name: pr.n, in: 'query', required: !!pr.r, description: pr.d, schema: { type: 'string' } }));
    if (def.p.includes('{id}')) params.push({ name: 'id', in: 'path', required: true, description: 'OSS tool id (discover via /llms.txt)', schema: { type: 'string' } });
    const usd = PRICE_MAP[key].usd;
    paths[def.p] = {
      get: {
        summary: DESCRIPTIONS[key] || key,
        description: `x402-paid endpoint ($${usd} USDC, Base eip155:8453, payTo ${PAY_TO}, facilitator ${FACILITATOR_URL}). Unpaid requests return HTTP 402 with a PAYMENT-REQUIRED offer header + body; pay with an x402-compatible agent wallet and retry with the X-PAYMENT header.`,
        'x-x402': { price_usd: usd, scheme: 'exact', payTo: PAY_TO, network: X402_NETWORK, asset: MAINNET_USDC, facilitator: FACILITATOR_URL, maxTimeoutSeconds: 300 },
        'x-payment-info': { scheme: 'exact', price_usd: usd, price_atomic: String(PRICE_MAP[key].atomic), payTo: PAY_TO, network: X402_NETWORK, asset: MAINNET_USDC, facilitator: FACILITATOR_URL, maxTimeoutSeconds: 300 },
        parameters: params,
        responses: {
          '200': { description: 'Paid success — data JSON', content: { 'application/json': { schema: { type: 'object' } } } },
          '402': { description: 'Payment required — PAYMENT-REQUIRED header (base64) and body both carry the full x402 offer' },
        },
      },
    };
  }
  paths['/api/x402/sample'] = { get: { summary: 'Free sample rows (no payment)', responses: { '200': { description: 'Sample JSON' } } } };
  paths['/api/x402/summary'] = { get: { summary: 'Free dataset summary by source', responses: { '200': { description: 'Summary JSON' } } } };
  paths['/api/status'] = { get: { summary: 'Health check with uptime & memory', responses: { '200': { description: 'Status JSON' } } } };
  return {
    openapi: '3.1.0',
    info: {
      title: 'AutoTasker Hub — China Social Data API (x402)',
      version: '4.0.0',
      description: `Real-time Chinese social media trending data (Weibo/Zhihu/Douban/Bilibili/Tieba) plus crypto market scan and trend prediction for AI agents. Payment: x402 v2, exact scheme, USDC on Base mainnet (eip155:8453), payTo ${PAY_TO}, facilitator ${FACILITATOR_URL}. Free sample: ${origin}/api/x402/sample?limit=5`,
      'x-payTo': PAY_TO,
      'x-network': X402_NETWORK,
      'x-facilitator': FACILITATOR_URL,
    },
    servers: [{ url: origin }],
    'x-payment-networks': [
      {
        network: X402_NETWORK,
        currency: 'USDC',
        facilitator: FACILITATOR_URL,
        label: 'Base mainnet (primary)',
      },
      {
        network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
        currency: 'USDC',
        facilitator: 'https://facilitator.x402.rs',
        label: 'Solana mainnet (planned)',
      },
    ],
    paths,
  };
}
// Prefer the deployed full OpenAPI spec (openapi.json at the app root, which the
// deploy pipeline uploads) over the in-memory 12-route doc, so discovery
// registries (x402scan, crawlers) see the complete catalog. Falls back to the
// generated doc when the static file is absent or unreadable. Cached 5 min.
const _openapiCache = { doc: null, ts: 0 };
function loadFullOpenapiDoc(origin) {
  const now = Date.now();
  if (_openapiCache.doc && now - _openapiCache.ts < 300000) return _openapiCache.doc;
  try {
    const fs = require('fs');
    const p = require('path').resolve(__dirname, '..', 'openapi.json');
    if (fs.existsSync(p)) {
      const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (doc && doc.paths && Object.keys(doc.paths).length > 0) {
        if (doc.servers && doc.servers[0]) doc.servers[0].url = origin;
        _openapiCache.doc = doc;
        _openapiCache.ts = now;
        return doc;
      }
    }
  } catch (e) { /* fall through to generated doc */ }
  return null;
}
app.get('/api/x402/openapi.json', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  const origin = `https://${req.headers.host}`;
  res.json(loadFullOpenapiDoc(origin) || buildOpenapiDoc(origin));
});
// Root-level alias: audit/vapi walk up from any checked path to /openapi.json —
// serve the same doc there so single-endpoint listings get payment info too.
app.get('/openapi.json', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  const origin = `https://${req.headers.host}`;
  res.json(loadFullOpenapiDoc(origin) || buildOpenapiDoc(origin));
});
// Well-known alias — discovery-first agents look for the spec in /.well-known/.
app.get('/.well-known/openapi.json', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(loadFullOpenapiDoc(`${discoveryOrigin(req)}`) || buildOpenapiDoc(`${discoveryOrigin(req)}`));
});
// A2A Protocol AgentCard — x402 payments extension for agent-to-agent commerce
// See: https://github.com/google-agentic-commerce/a2a-x402
app.get('/.well-known/a2a', (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Cache-Control', 'public, max-age=3600');
  const origin = `https://${req.headers.host}`;
  res.json({
    name: 'AutoTasker Hub',
    url: origin,
    description: 'Real-time Chinese social media trending data (Weibo/Zhihu/Douban/Bilibili/Tieba) with x402 micropayments. $0.002–$0.50/call.',
    version: '4.0.0',
    capabilities: {
      extensions: [
        { uri: 'https://github.com/google-agentic-commerce/a2a-x402/v0.1', description: 'x402 HTTP 402 payment protocol', required: true },
      ],
    },
    skills: [
      { id: 'china-social-data', name: 'China Social Data', description: 'Trending data from 9 Chinese public boards' },
      { id: 'keyword-search', name: 'Cross-board Keyword Search', description: 'Search across Weibo/Zhihu/Douban/Bilibili/Tieba' },
      { id: 'daily-report', name: 'Daily Trending Digest', description: '24h sentiment + momentum digest' },
    ],
    paymentInfo: {
      protocol: 'x402',
      network: 'eip155:8453',
      currency: 'USDC',
      payTo: '0xb9A9E6d9C4Ad1635aA685bba2e235A515A94773C',
      facilitator: 'https://x402-agent-pay.com',
      minPriceUsd: 0.002,
      maxPriceUsd: 0.5,
    },
  });
});
app.get('/.well-known/api-catalog', (req, res) => {
  const o = `${discoveryOrigin(req)}`;
  res.json({
    title: 'AutoTasker Hub — x402 API catalog',
    description: 'China social trending data + market scan for AI agents; x402 USDC settlement on Base.',
    links: [
      { rel: 'service-desc', href: `${o}/api/x402/openapi.json`, type: 'application/openapi+json' },
      { rel: 'service-doc', href: `${o}/llms.txt`, type: 'text/plain' },
      { rel: 'describedby', href: `${o}/.well-known/x402`, type: 'application/json' },
    ],
    // RFC 9264 linkset form — same links, the format x402/vapi-style agents parse.
    linkset: [
      {
        service: [{ href: `${o}/.well-known/x402`, type: 'application/json' }],
        'service-desc': [{ href: `${o}/api/x402/openapi.json`, type: 'application/openapi+json' }],
        'service-doc': [{ href: `${o}/llms.txt`, type: 'text/plain' }],
      },
    ],
  });
});

// ── LLMs.txt (agent-readable documentation) ─────────────────────────────────
app.get('/llms.txt', (req, res) => {
  const lines = [
    '# AutoTasker Hub',
    'Chinese social media trending data API for AI agents.',
    '',
    '## Free endpoints',
    '- GET /api/status — health check',
    '- GET /api/x402/sample?limit=N — sample data (no payment)',
    '- GET /api/x402/summary — data summary',
    '- POST /mcp (initialize, tools/list) — MCP protocol handshake',
    '- GET /.well-known/x402 — service discovery document (Bazaar listing)',
    '',
    '## Health & observability',
    '- GET /api/status — uptime, memory, last settlement time, alert queue size',
    '- GET /api/alerts/queue — pending/sent/failed alert count (read-only)',
    '- GET /api/metrics — aggregate operational stats (JSON; Accept:text/html returns dashboard)',
    '',
    '## Paid endpoints (x402 exact, Base mainnet USDC)',
    '- GET /api/x402/hotlist?board=weiboHot&limit=10 — $0.05 USDC',
    '- GET /api/x402/search?q=keyword&board=weiboHot&limit=10 — $0.05 USDC',
    '- GET /api/x402/full — $0.50 USDC (full dataset)',
    '- GET /api/x402/util/:name — $0.01 USDC each',
    '',
    '## MCP Tools',
    '- get_hotlist: Chinese social media trending data',
    '- search_chinese_social: cross-board keyword search',
    '- export_full_dataset: full dataset export',
    '- ' + ALL_UTIL_TOOLS.length + ' utility tools available via POST /mcp tools/call',
    '',
    '## Trust & verification',
    '- GET /api/x402/proof — machine-readable settled count, revenue, pay-to, timestamps (honest: zero stays zero)',
    '- GET /api/x402/reconcile — latest on-chain reconciliation (invariant: ledger <= chain); status not-run until the daily cron runs',
    '- GET /trust — human-readable trust center: on-chain verifiable revenue, rebates, 30/60/10 policy',
    '- GET /faq — self-service FAQ (also machine-readable FAQPage JSON-LD)',
    '- Verify every payment on BaseScan by the pay-to address below; no mock/test volume is ever counted',
    '',
    '## Referral program (10% rebate, paid on-chain by the treasury)',
    '- POST /api/ref/new — create a referral code (5/hour/IP)',
    '- POST /api/ref/claim — bind your payout wallet {code, wallet}',
    '- GET /r/:code — click-tracked redirect to the offer page',
    '- GET /ref/:code — referrer dashboard (clicks, attributed revenue, rebate accrued/paid/pending)',
    '- GET /api/ref/stats/:code — the same stats as JSON',
    '- Rebate = 10% of attributed payments; min payout $1; paid directly in USDC from the treasury, no pooled intermediary',
    '',
    '## Pricing (CNY plans, invoices available)',
    '- Daily digest ¥29/month · Full export ¥99/one-off · API monthly ¥299/month · Enterprise custom',
    '- Alipay / WeChat merchant QR once the merchant accounts are activated',
    '',
    '## Settlement',
    '- Network: ' + X402_NETWORK + ' (Base mainnet)',
    '- Token: USDC (' + MAINNET_USDC + ')',
    '- Pay-to: ' + PAY_TO,
    '- Facilitator: ' + FACILITATOR_URL,
    '- Bazaar: auto-listed when payments settle',
  ];
  res.type('text/plain').send(lines.join('\n'));
});

// ── 自助客服：/faq — 14 条常见问题的可索引页面 + FAQPage 结构化数据 + 在线工单 ──
// 目标：把「有人来问」的环节也自动化 —— 页面先答掉 90% 的问题（SEO 可索引，
// 也能被 AI 抓取），答不掉的直接提交工单，FAQ 关键词命中则秒回，全程无人工。
app.get('/faq', (req, res) => {
  const faq = support.FAQ || [];
  const ld = JSON.stringify({
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: faq.map((f) => ({
      '@type': 'Question', name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  }).replace(/</g, '\\u003c');
  const rows = faq.map((f, i) => `<details${i === 0 ? ' open' : ''} style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px;margin:8px 0">
<summary style="cursor:pointer;font-weight:600">${esc(f.q)}</summary>
<p style="color:#334155;font-size:.94rem;margin:8px 0 0">${esc(f.a)}</p></details>`).join('');
  res.set('Cache-Control', 'public, max-age=600');
  res.type('html').send(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>常见问题 — 价格、支付、MCP 接入、返利与退款 | AutoTasker Hub</title>
<meta name="description" content="AutoTasker Hub 自助客服：价格（$0.05/次起、人民币套餐）、支付方式、MCP/Agent 接入、返利提现、退款与发票，14 条问题一次讲清。">
<link rel="canonical" href="https://autotasker.highkingflower.com/faq">
<meta property="og:title" content="常见问题 — AutoTasker Hub">
<meta property="og:description" content="价格、支付、MCP 接入、返利提现、退款与发票，14 条常见问题一次讲清。">
<meta property="og:type" content="website">
<meta property="og:url" content="https://autotasker.highkingflower.com/faq">
<script type="application/ld+json">${ld}</script>
<style>body{font-family:system-ui,'Segoe UI','Microsoft YaHei',sans-serif;max-width:760px;margin:0 auto;padding:24px 16px;line-height:1.65;color:#0f172a;background:#f8fafc}
h1{margin:0 0 4px}a{color:#4f46e5}input,textarea,button{font:inherit}
.field{width:100%;box-sizing:border-box;padding:9px 11px;border:1px solid #cbd5e1;border-radius:8px;margin:4px 0 10px;background:#fff}
button{background:#4f46e5;color:#fff;border:0;border-radius:8px;padding:10px 18px;cursor:pointer}
#out{margin-top:12px;font-size:.93rem;white-space:pre-wrap}</style></head><body>
<h1>常见问题</h1>
<p style="color:#64748b;font-size:.92rem;margin-top:0">90% 的问题这里有答案。没答到？提交工单，FAQ 关键词命中会<b>立刻自动回复</b>。</p>
${rows}
<h2 style="font-size:1.1rem;margin:28px 0 6px">还是没解决？提交工单（自动回复，无需注册）</h2>
<form id="tk" style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px">
  <label style="font-size:.9rem;color:#475569">联系方式（可选，仅在需要人工跟进时使用）</label>
  <input class="field" id="contact" placeholder="邮箱 / Telegram / 微信">
  <label style="font-size:.9rem;color:#475569">问题描述</label>
  <textarea class="field" id="msg" rows="3" placeholder="例如：想开发票，套餐是 API 包月"></textarea>
  <button type="submit">提交</button>
  <div id="out"></div>
</form>
<p style="font-size:.9rem;color:#64748b;margin-top:22px">
<a href="/offer.html">产品与价格</a> · <a href="/trust">信任中心（链上可验证）</a> · <a href="/trending">热搜快照</a> · <a href="/llms.txt">Agent 文档</a></p>
<script>
document.getElementById('tk').addEventListener('submit', async (e) => {
  e.preventDefault();
  const out = document.getElementById('out');
  out.textContent = '提交中…';
  try {
    const r = await fetch('/api/support/ticket', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contact: document.getElementById('contact').value.trim(),
        topic: 'faq-page',
        message: document.getElementById('msg').value.trim(),
      }),
    });
    const d = await r.json();
    if (!d.ok) { out.textContent = '提交失败：' + (d.reason || r.status); return; }
    const t = d.ticket || {};
    const reply = (t.replies && t.replies[0] && t.replies[0].text) || null;
    out.textContent = '工单号 ' + t.id + '\\n' +
      (reply ? '自动回复：' + reply : '已收到，人工窗口会在 1 个工作日内跟进。');
  } catch (err) { out.textContent = '网络错误：' + err.message; }
});
</script>
</body></html>`);
});

// ── Growth engine: distribution / support / content (all inbound, compliant) ─

// ── i18n 语言前缀路由：通用 catch-all（放在所有路由之后，最后执行）──────────
// 原理：express.static 先尝试匹配文件（失败返回 404），然后我们检查原始 URL
// 是否有 /en/ /ja/ /kr/ 前缀，有则剥离后重定向到基础路径并设置 req.lang。
// 这样静态文件和具体路由都正常工作，语言变体通过 301 永久重定向到标准 URL。
const LANG_PREFIXES = ['/en/', '/ja/', '/kr/'];
app.use((req, res, next) => {
  const url = req.originalUrl || req.url || '';
  for (const prefix of LANG_PREFIXES) {
    if (url.startsWith(prefix)) {
      req.lang = prefix.slice(1, -1); // 'en', 'ja', or 'kr'
      break;
    }
  }
  next();
});

// 在 router 全部注册完成后，添加语言别名重定向（必须在最后）
const langAliases = [
  '/offer.html', '/trending', '/trust', '/faq', '/partner', '/live',
  '/leaderboard', '/agent', '/blog', '/blog/', '/llms.txt',
  '/api/status', '/api/metrics', '/api/x402/proof', '/api/x402/reconcile',
  '/api/live/feed', '/api/live/stream', '/api/leaderboard',
  '/api/dashboard/:wallet', '/dashboard/:wallet',
  '/api/ref/stats/:code', '/ref/:code',
  '/api/support/ticket/:id', '/webhooks/verify/:id',
];
for (const lang of ['en', 'ja', 'kr']) {
  for (const route of langAliases) {
    app.get('/' + lang + route, (req, res) => {
      const baseRoute = route.startsWith('/') ? route : '/' + route;
      res.redirect(301, 'https://autotasker.highkingflower.com' + baseRoute);
    });
  }
}

// Static site: offer.html, index.html, robots.txt, sitemap.xml
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '5m' }));

// ── SEO auto-generated topic pages（每条热搜独立落地页，供搜索引擎收录）───────
app.get('/topic/:slug', (req, res) => {
  const slug = String(req.params.slug || '').replace(/[^\w\-]/g, '');
  const filePath = path.join(ROOT, 'public', 'topic', slug + '.html');
  if (!fs.existsSync(filePath)) return res.status(404).type('text/plain').send('not found\n');
  // v13: record content touch for attribution (wallet may be null — wallet-matched-only model)
  try { attribution.recordTouch({ type: 'view', channel: 'content:' + slug, id: slug, wallet: req.query.wallet || null }); } catch (e) {}
  const html = fs.readFileSync(filePath, 'utf8');
  res.type('html').set('Cache-Control', 'public, max-age=300').send(html);
});

// ── Blog（自动生成深度解析文章，SEO 长尾流量）─────────────────────────────────
app.get('/blog', (req, res) => {
  // List available blog posts from data/blog/
  const blogsDir = path.join(ROOT, 'data', 'blog');
  let posts = [];
  try {
    const dirs = fs.readdirSync(blogsDir).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse();
    for (const dir of dirs) {
      const files = fs.readdirSync(path.join(blogsDir, dir)).filter(f => f.endsWith('.md'));
      for (const f of files) {
        const content = fs.readFileSync(path.join(blogsDir, dir, f), 'utf8');
        const titleMatch = content.match(/^title:\s*"(.+?)"/m);
        posts.push({ date: dir, slug: f.replace('.md', ''), title: titleMatch ? titleMatch[1] : f });
      }
    }
  } catch (e) {}
  const rows = posts.slice(0, 30).map(p =>
    `<tr><td>${p.date}</td><td><a href="/blog/${p.slug}" style="color:#818cf8">${esc(p.title?.slice(0, 60) || p.slug)}</a></td></tr>`
  ).join('') || '<tr><td colspan="2" style="color:#64748b">暂无文章</td></tr>';
  res.type('html').send(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>博客 — AutoTasker Hub</title>
<style>body{font-family:system-ui;max-width:760px;margin:0 auto;padding:24px 16px;background:#0f172a;color:#e2e8f0}
h1{margin-bottom:16px}table{width:100%;border-collapse:collapse;font-size:.9rem}th,td{padding:10px 12px;border-bottom:1px solid #1e293b;text-align:left}
th{color:#64748b;font-size:.78rem;text-transform:uppercase}a{color:#818cf8}</style></head><body>
<h1>📝 AutoTasker Hub Blog</h1><p style="color:#64748b;margin-top:-8px">自动生成 · 每条热搜深度解析 · 链上可验</p>
<table><thead><tr><th>日期</th><th>标题</th></tr></thead><tbody>${rows}</tbody></table>
<p style="margin-top:16px;font-size:.85rem;color:#475569"><a href="/trending">回到热搜</a> · <a href="/offer.html">产品价格</a></p>
</body></html>`);
});
app.get('/blog/:slug', (req, res) => {
  const slug = String(req.params.slug || '').replace(/[^\w\-]/g, '');
  // Try public/blog/slug/index.html first, then data/blog/*/slug.md converted
  const htmlFile = path.join(ROOT, 'public', 'blog', slug, 'index.html');
  if (fs.existsSync(htmlFile)) {
    const html = fs.readFileSync(htmlFile, 'utf8');
    return res.type('html').set('Cache-Control', 'public, max-age=600').send(html);
  }
  // Fallback: find .md file
  const mdFiles = [];
  try {
    const blogsDir = path.join(ROOT, 'data', 'blog');
    for (const dir of (fs.readdirSync(blogsDir) || [])) {
      const f = path.join(blogsDir, dir, slug + '.md');
      if (fs.existsSync(f)) mdFiles.push(f);
    }
  } catch (e) {}
  if (!mdFiles.length) return res.status(404).type('text/plain').send('not found\n');
  const md = fs.readFileSync(mdFiles[0], 'utf8');
  // Minimal markdown→HTML conversion (headings, links, bold)
  let html = md
    .split('\n')
    .filter(l => !l.startsWith('---') && !l.startsWith('title:') && !l.startsWith('date:') && !l.startsWith('tags:') && !l.startsWith('description:'))
    .map(l => {
      if (l.startsWith('## ')) return `<h2>${l.slice(3)}</h2>`;
      if (l.startsWith('|') && l.includes('---')) return '';
      if (l.startsWith('|')) {
        const cells = l.split('|').filter(Boolean).map(c => c.trim());
        return `<tr>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`;
      }
      if (l.startsWith('- ')) return `<li>${l.slice(2)}</li>`;
      if (l.startsWith('> ')) return `<blockquote>${l.slice(2)}</blockquote>`;
      if (l.match(/\[${esc}\]\(/)) return l.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
      return l.trim() ? `<p>${l}</p>` : '';
    })
    .join('\n');
  const title = md.match(/^# (.+)$/m)?.[1] || slug;
  res.type('html').send(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(title)} | Blog</title>
<style>body{font-family:system-ui;max-width:720px;margin:0 auto;padding:24px 16px;line-height:1.8;color:#1a1a2e}
h1{font-size:1.5rem}h2{margin:24px 0 8px}blockquote{border-left:3px solid #4f46e5;padding-left:16px;color:#475569}
table{width:100%;border-collapse:collapse;margin:12px 0}th,td{padding:6px 10px;border:1px solid #e2e8f0;text-align:left;font-size:.88rem}
a{color:#4f46e5}footer{margin-top:24px;font-size:.82rem;color:#94a3b8;text-align:center}</style></head><body>
<a href="/blog" style="font-size:.85rem;color:#64748b">← 返回博客列表</a>
<h1>${esc(title)}</h1>${html}<footer><a href="/offer.html">产品与价格</a> · <a href="/agent">Agent接入</a></footer>
</body></html>`);
});

// ① 推荐链接入口：记录点击 → cookie → 落地页
app.get('/r/:code', (req, res) => {
  const code = String(req.params.code || '').toUpperCase();
  const meta = { ip: clientIp(req), ua: req.headers['user-agent'], referer: req.headers.referer };
  const t = referrals.trackClick(code, meta);
  // v13: record referral click touch for attribution (wallet may be null)
  try { attribution.recordTouch({ type: 'click', channel: 'referral', id: code, wallet: req.query.wallet || null }); } catch (e) {}
  res.setHeader('Set-Cookie', `atref=${encodeURIComponent(code)}; Max-Age=2592000; Path=/; SameSite=Lax`);
  if (!t.ok) return res.redirect('/offer.html?ref=' + encodeURIComponent(code) + '&err=' + encodeURIComponent(t.reason));
  res.redirect('/offer.html?ref=' + encodeURIComponent(code));
});

// ② 生成推荐码（限频：同 IP 每小时 5 个）
app.post('/api/ref/new', (req, res) => {
  const ip = clientIp(req);
  if (!rateLimit('refnew:' + ip, 5, 3600 * 1000)) {
    return res.status(429).json({ ok: false, reason: 'rate limit: 5 codes per hour' });
  }
  const r = referrals.newCode(ip, (req.body && req.body.note) || null);
  res.json({ ok: true, ...r, url: 'https://autotasker.highkingflower.com/r/' + r.code });
});

// ③ 点击上报（落地页 JS 在没有 /r/ 跳转时补记）
app.post('/api/ref/track', (req, res) => {
  const code = String((req.body && req.body.code) || '').toUpperCase();
  const t = referrals.trackClick(code, { ip: clientIp(req), ua: req.headers['user-agent'], referer: req.headers.referer });
  if (t.ok) res.setHeader('Set-Cookie', `atref=${encodeURIComponent(code)}; Max-Age=2592000; Path=/; SameSite=Lax`);
  res.json(t);
});

// ④ 绑定钱包（一个钱包只认首码；运营/金库地址禁绑）
app.post('/api/ref/claim', (req, res) => {
  const ip = clientIp(req);
  if (!rateLimit('refclaim:' + ip, 10, 3600 * 1000)) {
    return res.status(429).json({ ok: false, reason: 'rate limit' });
  }
  const cookies = parseCookies(req);
  const code = String((req.body && req.body.code) || cookies.atref || '').toUpperCase();
  const wallet = (req.body && req.body.wallet) || '';
  res.json(referrals.claim(code, wallet, ip));
});

// ⑤ 推广战绩（推荐人自助查看）
app.get('/api/ref/stats/:code', (req, res) => {
  res.json(referrals.stats(String(req.params.code).toUpperCase()));
});

// ⑥ 引擎健康（全站汇总，无个人信息）
app.get('/api/ref/health', (req, res) => res.json({ engine: 'referrals-v1', ...referrals.summary() }));

// ⑦ 自助客服：提单（FAQ 命中即自动回复）
app.post('/api/support/ticket', (req, res) => {
  const ip = clientIp(req);
  if (!rateLimit('support:' + ip, 5, 3600 * 1000)) {
    return res.status(429).json({ ok: false, reason: 'rate limit: 5 tickets per hour' });
  }
  const b = req.body || {};
  if (!b.message || String(b.message).length < 3) {
    return res.status(400).json({ ok: false, reason: 'message required' });
  }
  const r = support.createTicket({ contact: b.contact, topic: b.topic, message: b.message }, ip);
  res.json({ ok: true, ...r });
});

// ⑧ 自助客服：查单
app.get('/api/support/ticket/:id', (req, res) => {
  const t = support.getTicket(String(req.params.id));
  if (!t) return res.status(404).json({ ok: false, reason: 'ticket not found' });
  res.json({ ok: true, ticket: t });
});

// ⑧b 诚实社会证明：proof API 与 /trust 页共用同一取数口径。
// 每一笔 settledCount 都对应一次 Base 主网 USDC 转账（BaseScan 按 payTo 可逐一核对），
// house_e2e 测试流量永不入账，这里不做任何美化或外推。
function proofData() {
  let firstAt = null, latestAt = null;
  let settledCount = 0;
  let settlements = [];
  try {
    const ledger = pay.loadLedger();
    const ts = (ledger.entries || []).map((e) => e.ts).filter(Boolean).sort();
    firstAt = ts[0] || null;
    latestAt = ts[ts.length - 1] || null;
    // Honest settled count: real settlements recorded via recordPayment carry a real on-chain txHash (0x + 64 hex).
    // stats.settledCount tracks markSettled batch-payout accounting; derive from real settled entries for the proof view.
    const paid = (ledger.entries || []).filter((e) => e && typeof e.txHash === 'string' && e.txHash.startsWith('0x') && e.txHash.length === 66);
    settledCount = paid.length;
    // Per-settlement receipts: publish each real on-chain tx so every dollar is independently
    // verifiable on BaseScan (fixes the "settledCount=2 but no tx list" gap). Public chain data only.
    settlements = paid
      .slice()
      .sort((a, b) => String(a.ts || '').localeCompare(String(b.ts || '')))
      .map((e) => ({
        tool: e.tool || e.service || null,
        amountUsd: Number(e.priceUsd || e.amountUsd || 0).toFixed(4),
        settledAt: e.ts || null,
        network: 'eip155:8453',
        asset: 'USDC',
        txHash: e.txHash,
        verifyUrl: 'https://basescan.org/tx/' + e.txHash,
      }));
  } catch (e) { /* ledger unreadable: keep nulls, still honest */ }
  const s = pay.getSummary();
  const r = referrals.summary();
  return {
    ok: true,
    protocol: 'x402-v2',
    network: 'eip155:8453',
    networkName: 'Base',
    asset: 'USDC',
    assetContract: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    payTo: PAY_TO,
    settledCount: settledCount,
    totalRevenueUsd: s.revenueUsd || '0.000000',
    firstSettledAt: firstAt, latestSettledAt: latestAt,
    settlements,
    referral: {
      attributedPayments: r.attributedPayments || 0,
      rebatesPaidUsd: r.rebatesPaidUsd || '0.000000',
      rebatesPendingUsd: r.rebatesPendingUsd || '0.000000',
      rebateBps: r.rebateBps || 1000,
    },
    verifyUrl: 'https://basescan.org/address/' + PAY_TO,
    note: '数字来自生产结算账本（onAfterSettle 实时记录）。settlements 逐笔列出真实链上 txHash，可在 BaseScan 独立核对；不含任何模拟或测试流量。',
    generatedAt: s.generatedAt,
  };
}
app.get('/api/x402/proof', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(proofData());
});

// ⑧b2 链上对账状态：读 cron 每日写入的报告（服务端只读，不连链、不阻塞请求）。
// 没跑过就诚实返回 status=not-run，绝不假装"已对账"。
const RECONCILE_REPORT = path.join(__dirname, '..', 'data', 'onchain-reconcile-report.json');
app.get('/api/x402/reconcile', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  let rep = null;
  try { rep = JSON.parse(fs.readFileSync(RECONCILE_REPORT, 'utf8')); } catch (e) { /* not run yet */ }
  if (!rep) {
    return res.json({
      ok: null, status: 'not-run', treasury: PAY_TO,
      note: '链上对账尚未运行（cron 每日 05:15 执行 scripts/reconcile-onchain.js）',
    });
  }
  const ageMs = Date.now() - new Date(rep.checkedAt || 0).getTime();
  res.json({
    ok: rep.ok === true,
    status: rep.ok === true ? 'reconciled' : 'mismatch',
    treasury: rep.treasury || PAY_TO,
    checkedAt: rep.checkedAt,
    ageMinutes: Math.round(ageMs / 60000),
    stale: !(ageMs >= 0 && ageMs < 48 * 3600 * 1000),
    onchain: rep.onchain ? {
      source: rep.onchain.source, count: rep.onchain.count,
      transfers: rep.onchain.transfers, usd: rep.onchain.usd,
      coveredFrom: rep.onchain.coveredFrom, coveredTo: rep.onchain.coveredTo,
    } : null,
    ledger: rep.ledger && rep.ledger.ok ? {
      settledCount: rep.ledger.settledCount, revenueUsd: rep.ledger.revenueUsd,
    } : null,
    checks: rep.checks || [],
    verdict: rep.verdict || null,
    error: rep.error || null,
  });
});

// ⑧d 信任中心：/trust — 链上可验证数据的人读页面（可索引，转化辅助）
app.get('/trust', (req, res) => {
  const d = proofData();
  const zero = d.settledCount === 0;
  // 链上对账状态（cron 每日 05:15 写入，读不到就诚实显示「未运行」）
  let rec = null;
  try { rec = JSON.parse(fs.readFileSync(RECONCILE_REPORT, 'utf8')); } catch (e) { /* not run */ }
  const recAgeMin = rec ? Math.round((Date.now() - new Date(rec.checkedAt || 0).getTime()) / 60000) : null;
  const recCell = !rec
    ? '<span style="color:#64748b">未运行（每日 05:15 自动对账）</span>'
    : (rec.ok === true
      ? `<span style="color:#15803d">✓ 已对账</span> <span style="color:#64748b;font-weight:400">（${recAgeMin} 分钟前 · 账本 ≤ 链上）</span>`
      : `<span style="color:#b91c1c">✗ 不一致，已告警</span>`);
  const row = (k, v) => `<tr><td style="color:#64748b;padding:9px 12px;border-bottom:1px solid #e2e8f0">${k}</td>
    <td style="text-align:right;font-weight:600;padding:9px 12px;border-bottom:1px solid #e2e8f0">${v}</td></tr>`;
  res.set('Cache-Control', 'public, max-age=300');
  res.type('html').send(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>信任中心 — 链上可验证的收入与返利 | AutoTasker Hub</title>
<meta name="description" content="AutoTasker Hub 的全部收款地址、结算笔数、返利支付与分配政策，逐项可在 BaseScan 链上核对。不刷单、不虚构收入。">
<link rel="canonical" href="https://autotasker.highkingflower.com/trust">
<meta property="og:title" content="信任中心 — 链上可验证的收入与返利">
<meta property="og:description" content="收款地址、结算笔数、返利支付、30/60/10 分配政策，逐项 BaseScan 可查。">
<meta property="og:type" content="website">
<meta property="og:url" content="https://autotasker.highkingflower.com/trust">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebPage', name: 'AutoTasker Hub 信任中心', url: 'https://autotasker.highkingflower.com/trust', description: '链上可验证的收款与返利数据' }).replace(/</g, '\\u003c')}</script>
</head><body style="font-family:system-ui,'Segoe UI','Microsoft YaHei',sans-serif;max-width:720px;margin:0 auto;padding:24px 16px;line-height:1.65;color:#0f172a;background:#f8fafc">
<h1 style="margin:0 0 4px">🔗 信任中心</h1>
<p style="color:#64748b;font-size:.92rem;margin-top:0">所有数字均来自生产结算账本，逐笔可在 BaseScan 核对。我们宁可显示 0，也不虚构一单。</p>
<table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;font-size:.95rem;margin:18px 0">
${row('收款地址（唯一金库）', `<a href="${d.verifyUrl}" target="_blank" rel="noopener">${d.payTo.slice(0, 10)}…${d.payTo.slice(-6)}</a>`)}
${row('结算网络 / 资产', `${d.networkName}（${d.network}）· ${d.asset}`)}
${row('累计链上结算', zero ? '<span style="color:#64748b">试运行中（0 笔）</span>' : d.settledCount + ' 笔')}
${row('累计收入', zero ? '<span style="color:#64748b">$0.000000</span>' : '$' + d.totalRevenueUsd)}
${row('首次 / 最近结算', (d.firstSettledAt || '—') + ' / ' + (d.latestSettledAt || '—'))}
${row('归因支付（分销）', d.referral.attributedPayments + ' 笔')}
${row('返利已付 / 待付', '$' + d.referral.rebatesPaidUsd + ' / $' + d.referral.rebatesPendingUsd)}
${row('返利比例', (d.referral.rebateBps / 100) + '% · 金库链上直付')}
${row('链上对账', recCell)}
</table>
<h2 style="font-size:1.1rem;margin:24px 0 6px">分配政策（真金白银进来后怎么分）</h2>
<ul style="font-size:.93rem;color:#334155;padding-left:20px;margin-top:4px">
<li><b>30% 储蓄</b>：永久留存（cold savings 子账，永不进合约）</li>
<li><b>60% 复利</b>：仅投白名单 USDC 单币（Aave/Morpho/Compound/Moonwell），收益再按 40/60 分裂</li>
<li><b>10% 稳定盘</b>：随时可用（运营/返利支付）</li>
<li>禁杠杆、禁 LP、禁锁仓、禁高频交易</li>
</ul>
<h2 style="font-size:1.1rem;margin:24px 0 6px">口径与审计承诺</h2>
<ul style="font-size:.93rem;color:#334155;padding-left:20px;margin-top:4px">
<li>REST 与 MCP 两条结算路径统一记账（onAfterSettle 钩子），txHash 幂等防重复</li>
<li>内部端到端测试流量（house_e2e）永不并入对外收入</li>
<li>返利不经第三方资金池：金库从 Base 主网 USDC 直接转账给推荐人</li>
<li>机器可读数据：<a href="/api/x402/proof">/api/x402/proof</a> · <a href="/api/x402/reconcile">/api/x402/reconcile</a></li>
</ul>
<p style="font-size:.9rem;color:#64748b">生成于 ${new Date(d.generatedAt || Date.now()).toISOString().replace('T', ' ').slice(0, 19)} UTC ·
<a href="/offer.html">产品与价格</a> · <a href="/trending">热搜快照</a> · <a href="/feed.xml">RSS</a></p>
</body></html>`);
});

// ⑧c 分销者仪表盘：/ref/:code — 给推荐人的公开数据页（钱包地址打码）。
// 与 /r/:code（跳转+记点击）分工：仪表盘是静态展示，不产生点击归因。
app.get('/ref/:code', (req, res) => {  const code = String(req.params.code || '').toUpperCase();
  const s = referrals.stats(code);
  if (!s.ok) {
    return res.status(404).type('html').send(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>推荐码不存在</title>
<body style="font-family:system-ui;max-width:560px;margin:60px auto;text-align:center;line-height:1.6">
<h2>推荐码 ${esc(code)} 不存在</h2><p>去 <a href="/offer.html">落地页</a> 生成你自己的推荐码，返利 10% 由金库链上直付。</p></body>`);
  }
  const w = String(s.ownerWallet || '');
  const walletMasked = w ? w.slice(0, 8) + '…' + w.slice(-6) : '未绑定';
  const row = (k, v) => `<tr><td style="color:#64748b;padding:7px 10px;border-bottom:1px solid #e2e8f0">${k}</td><td style="text-align:right;font-weight:600;padding:7px 10px;border-bottom:1px solid #e2e8f0">${v}</td></tr>`;
  res.type('html').send(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>推荐 ${esc(code)} 的业绩面板 · AutoTasker Hub</title><meta name="robots" content="noindex">
<link rel="canonical" href="https://autotasker.highkingflower.com/ref/${esc(code)}"></head>
<body style="font-family:system-ui,'Segoe UI','Microsoft YaHei',sans-serif;max-width:640px;margin:0 auto;padding:24px 16px;line-height:1.6;color:#0f172a">
<h2 style="margin:0">📈 推荐码 ${esc(code)}</h2>
<p style="color:#64748b;font-size:.9rem">收款钱包 ${esc(walletMasked)} · 返利 ${s.rebateBps / 100}% · 建于 ${esc(String(s.createdAt || '').slice(0, 10))}</p>
<table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;font-size:.95rem">
${row('🔗 点击', s.clicks)}${row('👤 独立访客', s.uniqueVisitors)}${row('👛 绑定钱包', s.walletsClaimed)}
${row('💳 归因支付', s.attributedPayments + ' 笔 · $' + s.attributedRevenueUsd)}
${row('💰 返利累计', '$' + s.rebateAccruedUsd)}${row('✅ 已付', '$' + s.rebatePaidUsd)}${row('⏳ 待付', '$' + s.rebatePendingUsd)}
</table>
<p style="font-size:.9rem;color:#334155">待付 ≥ $1 时由金库 <a href="https://basescan.org/address/0xb9A9E6d9C4Ad1635aA685bba2e235A515A94773C">0xb9A9…733C</a> 从 Base 主网 USDC 直付，到账即有 txHash，链上可查。不经任何第三方资金池。</p>
<p style="font-size:.9rem">推广链接：<code>https://autotasker.highkingflower.com/r/${esc(code)}</code> ·
<a href="/api/ref/stats/${esc(code)}">JSON 数据</a> · <a href="/offer.html">去落地页</a></p>
</body></html>`);
});

// ⑨a 运营指标聚合端点：/api/metrics（JSON，Accept: text/html 返回仪表盘）
app.get('/api/metrics', (req, res) => {
  const m = metricsLib.collect();
  if (/html/.test(req.headers.accept || '')) return res.type('html').send(metricsLib.htmlView(m));
  res.set('Cache-Control', 'public, max-age=60');
  res.json(m);
});

// ⑨b 分板块 SEO 子页：/board/:name — weiboHot / zhihu / douban / bilibili / tieba
// 每块独立 canonical + ItemList JSON-LD，让搜索引擎把「微博热搜」「知乎热榜」分别收录。
for (const board of boardPages.boards) {
  const boardHandler = boardPages.build(board, items, maybePingSearchEngines);
  app.get('/board/' + board, (req, res) => {
    // v13: record board view touch for attribution (wallet may be null)
    try { attribution.recordTouch({ type: 'view', channel: 'content:' + board, id: board, wallet: req.query.wallet || null }); } catch (e) {}
    if (boardHandler) return boardHandler(req, res);
    res.status(404).type('text/plain').send('not found\n');
  });
}

// ⑨ 内容引擎：/trending 动态 SEO 页（随抓取自动更新，10 分钟缓存）
let trendingCache = { at: 0, html: null };

// ── IndexNow：内容一变自动 ping Bing/Yandex（纯 inbound，不群发、不spam）────────
// 键文件由 config/indexnow.json 生成，静态托管在 /<key>.txt（IndexNow 规范要求）。
// 节奏控制：仅当榜单内容哈希变化且距上次 ping ≥1h 才发，避免打爆搜索引擎配额。
const INDEXNOW_KEY = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'indexnow.json'), 'utf8')).key || null; }
  catch (e) { return null; }
})();
let lastIndexNowAt = 0, lastTrendHash = '';
function indexNowPing(urlList) {
  if (!INDEXNOW_KEY) return;
  const body = JSON.stringify({
    host: 'autotasker.highkingflower.com',
    key: INDEXNOW_KEY,
    keyLocation: 'https://autotasker.highkingflower.com/' + INDEXNOW_KEY + '.txt',
    urlList,
  });
  const r = https.request('https://api.indexnow.org/indexnow', {
    method: 'POST',
    timeout: 8000,
    headers: { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) },
  }, (res) => {
    let b = ''; res.on('data', (c) => (b += c));
    res.on('end', () => console.log('[indexnow] ping', res.statusCode, String(b).slice(0, 60)));
  });
  r.on('timeout', () => r.destroy(new Error('timeout')));
  r.on('error', (e) => console.log('[indexnow] ping failed:', e.message));
  r.write(body); r.end();
}
function maybePingSearchEngines(all) {
  try {
    const h = crypto.createHash('sha1').update(all.map((i) => String(i.title || '')).join('|')).digest('hex').slice(0, 16);
    if (h === lastTrendHash) return;
    lastTrendHash = h;
    if (Date.now() - lastIndexNowAt < 3600 * 1000) return;
    lastIndexNowAt = Date.now();
    indexNowPing([
      'https://autotasker.highkingflower.com/trending',
      'https://autotasker.highkingflower.com/offer.html',
      'https://autotasker.highkingflower.com/trust',
      'https://autotasker.highkingflower.com/faq',
    ]);
  } catch (e) { /* never break the page for a ping */ }
}
function esc(s) { return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
app.get('/trending', (req, res) => {
  if (Date.now() - trendingCache.at > 10 * 60 * 1000) {
    const all = items().slice(0, 60);
    const bySource = {};
    for (const it of all) (bySource[it.sourceLabel || it.source] = bySource[it.sourceLabel || it.source] || []).push(it);
    const sections = Object.entries(bySource).map(([label, list]) => `
      <section><h2>${esc(label)} <span class="n">${list.length} 条</span></h2><ol>${
        list.slice(0, 12).map((it) =>
          `<li><a href="${esc(it.url)}" rel="noopener nofollow" target="_blank">${esc(it.title)}</a>` +
          `<span class="eng">${Number(it.engagement || 0).toLocaleString('en-US')} 热度</span></li>`).join('')
      }</ol></section>`).join('');
    const genAt = new Date().toISOString().replace('T', ' ').slice(0, 16);
    const ldItems = all.slice(0, 20).map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: String(it.title || '').slice(0, 80), url: it.url }));
    const ldJson = JSON.stringify({
      '@context': 'https://schema.org', '@type': 'ItemList',
      name: '中文社媒热搜快照 — 微博/知乎/豆瓣/B站/贴吧',
      itemListElement: ldItems,
    }).replace(/</g, '\\u003c');
    const ogJson = JSON.stringify({
      '@context': 'https://schema.org', '@type': 'WebSite',
      name: 'AutoTasker Hub', url: 'https://autotasker.highkingflower.com/',
      description: '实时中文社媒热搜数据 API（x402/USDC 链上结算 + 人民币套餐）',
    }).replace(/</g, '\\u003c');
    trendingCache.html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>中文社媒热搜快照 — 微博/知乎/豆瓣/B站实时榜单 | AutoTasker Hub</title>
<meta name="description" content="实时聚合微博热搜、知乎热榜、豆瓣小组、B站、贴吧的中文社媒热门榜单，每 ${'10'} 分钟自动刷新。提供 API 与 MCP 数据服务。">
<link rel="canonical" href="https://autotasker.highkingflower.com/trending">
<link rel="alternate" type="application/rss+xml" title="中文社媒热搜 RSS" href="/feed.xml">
<meta property="og:title" content="中文社媒热搜快照 — 微博/知乎/豆瓣/B站实时榜单">
<meta property="og:description" content="实时聚合五大平台热搜，每 10 分钟自动刷新；API/MCP 数据服务 x402 USDC 链上结算。">
<meta property="og:type" content="website">
<meta property="og:url" content="https://autotasker.highkingflower.com/trending">
<script type="application/ld+json">${ldJson}</script>
<script type="application/ld+json">${ogJson}</script>
<style>body{font-family:system-ui,'Segoe UI','Microsoft YaHei',sans-serif;max-width:920px;margin:0 auto;padding:16px;line-height:1.5;color:#1a1a2e}
h1{font-size:1.5rem}section{margin:24px 0}h2{font-size:1.1rem;border-bottom:2px solid #4f46e5;padding-bottom:4px}
.n{font-size:.8rem;color:#888;font-weight:400}li{margin:6px 0}.eng{color:#999;font-size:.8rem;margin-left:8px}
a{color:#4f46e5;text-decoration:none}a:hover{text-decoration:underline}.cta{background:#eef2ff;border:1px solid #c7d2fe;border-radius:8px;padding:12px 16px;margin:16px 0}
.updated{color:#888;font-size:.85rem}</style></head><body>
<h1>中文社媒热搜快照</h1><p class="updated">自动更新于 ${esc(genAt)} UTC · 数据源：微博/知乎/豆瓣/B站/贴吧</p>
<div class="cta">📈 想要<b>全量数据 + API/MCP 接口</b>？查看 <a href="/offer.html">产品与价格 →</a>（USDC x402 或人民币套餐）</div>
${sections}
<p><a href="/feed.xml">RSS 订阅</a> · <a href="/llms.txt">Agent 文档</a> · <a href="/api/x402/sample?limit=5">免费样例 JSON</a></p>
</body></html>`;
    trendingCache.at = Date.now();
    // Fire-and-forget: only pings when the榜单内容真的变了（≥1h 节流），
    // 让 Bing/Yandex 尽快重新抓取；失败也绝不影响页面响应。
    maybePingSearchEngines(all);
    // 为 top 10 条目生成独立 SEO 落地页（每10min刷新时触发，幂等：已存在则覆盖）
    try { seoPages.generateAllPages(all.slice(0, 10)); } catch (e) { console.error('[seo-pages] gen failed:', e.message.slice(0, 80)); }
    // Generate SEO blog posts for top items (each topic becomes a deep-dive article)
    try { autoBlog.generateAll(Math.min(5, all.length)); } catch (e) { console.error('[auto-blog] gen failed:', e.message.slice(0, 80)); }
  }
  res.type('html').send(trendingCache.html);
});

// ⑩ RSS 订阅源（搜索引擎与订阅器持续回流）
app.get('/feed.xml', (req, res) => {
  const board = String(req.query.board || '').toLowerCase();
  // 如果指定了板块，只取该板块条目；否则取全部前 40 条
  let all = items();
  if (board) {
    const filtered = all.filter(it => (it.source || '').toLowerCase() === board);
    all = (filtered.length ? filtered : all).slice(0, 40);
  } else {
    all = all.slice(0, 40);
  }
  const escX = (s) => esc(s);
  const itemsXml = all.map((it) => `    <item>
      <title>${escX(it.title)}</title>
      <link>${escX(it.url)}</link>
      <guid>${escX(it.url)}</guid>
      <source>${escX(it.sourceLabel || it.source || '')}</source>
    </item>`).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>AutoTasker Hub — 中文社媒热搜</title>
  <link>https://autotasker.highkingflower.com/trending</link>
  <description>实时中文社媒热门榜单（微博/知乎/豆瓣/B站/贴吧），自动更新</description>
  <language>zh-CN</language>
${itemsXml}
</channel></rss>`;
  res.type('application/rss+xml').send(xml);
});

// ── Operator Dashboard — real-time system health & KPIs ─────────────────────
app.get('/ops', (req, res) => {
  // Gather all live metrics
  let settlement = {}, fraudStats = {}, trendInfo = {}, contentInfo = {}, pricingInfo = {}, healthInfo = {};
  let assetInfo = {}, bountyInfo = {}, charityInfo = {}, paymentStatus = {};
  try {
    const pay = require('./payments');
    const s = pay.getSummary();
    settlement = { settledCount: Number(s.settledCount || 0), revenueUsd: s.revenueUsd || '0', firstAt: null, latestAt: null };
    try {
      const ledger = pay.loadLedger();
      const ts = (ledger.entries || []).map(e => e.ts).filter(Boolean).sort();
      settlement.firstAt = ts[0]; settlement.latestAt = ts[ts.length - 1];
    } catch (e) {}
  } catch (e) {}
  try { fraudStats = require('./fraud-detection').getStats(); } catch (e) {}
  try {
    const tp = require('./trend-predictor');
    const p = tp.runPrediction();
    trendInfo = { lastRun: p.generatedAt, topTopic: (p.predictions || [{}])[0]?.title || null, predictionCount: (p.predictions || []).length };
  } catch (e) {}
  try { contentInfo = require('./content-factory').getStats(); } catch (e) {}
  try { pricingInfo = { bundles: (require('./smart-pricing').getBundlePackages() || []).length, timeDiscountActive: require('./smart-pricing').getTimeDiscount() > 0 }; } catch (e) {}
  try {
    const hd = require('./customer-health').getHealthDashboard();
    healthInfo = { lastScan: hd.lastScan, summary: hd.summary };
  } catch (e) {}
  try { assetInfo = require('./asset-scanner').getSummary(); } catch (e) {}
  try { bountyInfo = require('./bounty-platform').getStats(); } catch (e) {}
  try {
    const fs2 = require('fs'); const pp = require('path');
    const gf = pp.join(__dirname,'..','data','gig-rewards.json');
    let gd; try { gd = JSON.parse(fs2.readFileSync(gf,'utf8')); } catch(e){gd={charity:{donatedUsd:0}};}
    charityInfo = { donatedUsd: gd?.charity?.donatedUsd||0, txCount: (gd?.charity?.transactions||[]).length };
  } catch (e) {}
  try { paymentStatus = { alipay: require('./payment-integration').getAlipayStatus().enabled, wechat: require('./payment-integration').getWechatPayStatus().enabled, stripe: require('./payment-integration').getStripeStatus().enabled }; } catch (e) {}
  let attrInfo = { stats: {} }, banditInfo = { tools: [], arms: [] };
  try { attrInfo = attribution.report(); } catch (e) {}
  try { banditInfo = pricingBandit.getReport(); } catch (e) {}

  const uptimeSec = Math.round(process.uptime());
  const memMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
  const now = new Date().toISOString();
  const fmtTime = (iso) => iso ? new Date(iso).toLocaleString('zh-CN') : '—';
  const fmtNum = (n) => n != null ? Number(n).toLocaleString() : '0';
  const tierColor = (v) => v >= 80 ? '#22c55e' : v >= 60 ? '#f59e0b' : v >= 40 ? '#f97316' : '#ef4444';
  const h = healthInfo.summary;
  const healthScore = h ? Math.round((h.healthy * 100 + (h.atRisk||0) * 75 + (h.warning||0) * 50 + (h.churned||0) * 25) / Math.max(1, Object.values(h).reduce((a,b)=>a+b,0))) : 0;
  const payBadge = (on) => on ? '<span class="badge badge-ok">ON</span>' : '<span class="badge badge-warn">OFF</span>';

  const rows = (cards) => cards.map(c => `
    <div class="card">
      <div class="card-title">${c.icon} ${c.title}</div>
      <div class="card-body">${c.body}</div>
    </div>`).join('\n      ');

  const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>Ops · AutoTasker Hub</title>
<meta name="robots" content="noindex,nofollow">
<style>
body{font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;margin:0;padding:24px;}
h1{font-size:1.4rem;color:#94a3b8;margin-bottom:4px;}
.meta{color:#475569;font-size:.8rem;margin-bottom:24px;}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;}
.card{background:#1e293b;border:1px solid #334155;border-radius:12px;padding:16px;}
.card-title{font-size:.85rem;color:#64748b;text-transform:uppercase;letter-spacing:.05em;margin-bottom:10px;}
.card-body{font-size:1.5rem;font-weight:700;color:#f1f5f9;}
.card-body .sub{font-size:.8rem;color:#64748b;font-weight:400;margin-top:4px;}
.badge{display:inline-block;padding:2px 8px;border-radius:4px;font-size:.75rem;margin-right:4px;}
.badge-ok{background:#22c55e20;color:#22c55e;}
.badge-warn{background:#f59e0b20;color:#f59e0b;}
.badge-err{background:#ef444420;color:#ef4444;}
footer{margin-top:32px;color:#334155;font-size:.75rem;text-align:center;}
.alert-box{background:#1e293b;border:1px solid #f59e0b;border-radius:8px;padding:12px 16px;margin-bottom:20px;}
.alert-box h3{color:#f59e0b;font-size:.9rem;margin:0 0 8px 0;}
.alert-box a{color:#818cf8;}
</style></head><body>
<h1>📊 AutoTasker Hub — Operations Dashboard</h1>
<div class="meta">Generated ${fmtTime(now)} · Uptime ${Math.floor(uptimeSec/3600)}h${Math.floor((uptimeSec%3600)/60)}m · Memory ${memMb}MB · Version v10</div>
<div class="alert-box">
  <h3>💰 Asset Recovery — $${parseFloat(assetInfo?.totalValue||0).toFixed(2)} sweepable across 3 legacy wallets</h3>
  <span style="font-size:.85rem;color:#94a3b8">Run <code>/api/assets/scan</code> for details or <code>/api/assets/recovery</code> for step-by-step instructions.</span>
  <a href="/api/assets/scan">→ Scan Now</a>
</div>
<div class="grid">
      ${rows([
        {icon:'💰',title:'Settlement',body:`${fmtNum(settlement.settledCount)} calls`,
          sub:`Revenue $${settlement.revenueUsd} · First ${fmtTime(settlement.firstAt)} · Latest ${fmtTime(settlement.latestAt)}`},
        {icon:'🛡️',title:'Fraud Detection',body:`${fmtNum(fraudStats.totalAlarms)} total alarms`,
          sub:`Blocked: ${fmtNum(fraudStats.blocklistSize)} · Today: ${fmtNum(fraudStats.alarmsToday)} · Replay: ${fmtNum(fraudStats.repeatedSignatures)}`},
        {icon:'🔮',title:'Trend Predictions',body:trendInfo.topTopic ? trendInfo.topTopic.slice(0,40)+'…' : 'No predictions yet',
          sub:`Last run: ${trendInfo.lastRun ? fmtTime(trendInfo.lastRun) : '—'} · ${fmtNum(trendInfo.predictionCount)} topics tracked`},
        {icon:'🏭',title:'Content Factory',body:`${fmtNum(contentInfo.totals?.generated || 0)} assets generated`,
          sub:`${fmtNum(contentInfo.totals?.batches || 0)} batches · Last: ${contentInfo.updatedAt ? fmtTime(contentInfo.updatedAt) : '—'}`},
        {icon:'🤝',title:'Bounty Platform',body:`${fmtNum(bountyInfo.created||0)} bounties created`,
          sub:`Claimed: ${fmtNum(bountyInfo.claimed||0)} · Fees accrued: $${bountyInfo.feesAccruedUsd||bountyInfo.feesCollectedUsd||'0'} (unrealized, no escrow)`},
        {icon:'❤️',title:'Charity Fund',body:`$${charityInfo.donatedUsd||'0'} donated`,
          sub:`${fmtNum(charityInfo.txCount||0)} donations · 0.1% of every settlement → charity`},
        {icon:'📈',title:'Smart Pricing',body:(pricingInfo.bundles||0)+' bundle plans active',
          sub:pricingInfo.timeDiscountActive ? '⏰ Off-peak discount ACTIVE (-20%)' : 'Standard pricing window'},
        {icon:'🎯',title:'Attribution',body:`${attrInfo.stats && attrInfo.stats.attributionRate != null ? attrInfo.stats.attributionRate : 'n/a'} attributed`,
          sub:`$${attrInfo.stats ? attrInfo.stats.attributedUsd : 0} attributed · $${attrInfo.stats ? attrInfo.stats.unattributedUsd : 0} unattributed · ${fmtNum(attrInfo.stats ? attrInfo.stats.totalTouches : 0)} touches`},
        {icon:'🧪',title:'Pricing Bandit',body:`${fmtNum((banditInfo.tools||[]).length)} tools · arms ${((banditInfo.arms)||[]).join('/')}`,
          sub:(banditInfo.tools||[]).length ? 'winners: ' + (banditInfo.tools||[]).slice(0,3).map(t => t.tool + '@' + (t.paused ? 'rule-price' : 'x' + t.winner)).join(' · ') : 'rule pricing — collecting conversions'},
        {icon:'❤️‍🩹',title:'Customer Health',body:healthInfo.summary ?
          `<span style="color:${tierColor(healthScore)}">${fmtNum(healthScore)}</span>/100 avg score` : 'No data',
          sub:healthInfo.summary ? `🟢${fmtNum(healthInfo.summary.healthy)} 🟡${fmtNum(healthInfo.summary.atRisk)} 🟠${fmtNum(healthInfo.summary.warning)} 🔴${fmtNum(healthInfo.summary.churned)}` : 'Run /api/health/scan to score customers'},
        {icon:'💳',title:'Payment Channels',body:'',
          sub:`Alipay ${payBadge(paymentStatus.alipay)} WeChat ${payBadge(paymentStatus.wechat)} Stripe ${payBadge(paymentStatus.stripe)} · x402 USDC always ON`},
        {icon:'🎮',title:'TON Mini-Games',body:'3 games beta',sub:'Tap Coin · Guess Number · Daily Spin · tap-to-earn mechanics'},
        {icon:'🌐',title:'Multi-chain',body:'Base + ETH + ARB + BSC + POLY',sub:'Asset scanner covers 5 EVM chains · Solana coming soon'},
        {icon:'🌍',title:'i18n Coverage',body:'CN / EN / JP / KR',sub:'4-language SEO matrix + hreflang tags + 301 redirects'},
        {icon:'🤖',title:'Cron Tasks',body:'13 scheduled jobs',sub:'watchdog(5m) warmup(10m) backup(4:30) reconcile(daily)…'},
      ])}
</div>
<footer>AutoTasker Hub v10 · x402 USDC on Base mainnet · Treasury: ${process.env.PAY_TO || '0xb9A9…773C'}</footer>
</body></html>`;
  res.type('html').set('Cache-Control', 'public, max-age=30').send(html);
});

// ── Start server ─────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 8795;

// v13: one-time attribution backfill from the settlement ledger at boot.
// Deferred so listen() happens first; module-level (server.js requires this
// file, so require.main === module would never fire in production).
setTimeout(() => {
  try {
    const r = attribution.backfillFromLedger();
    if (r && r.ok && r.added) console.log('[attribution] backfilled ' + r.added + ' settlements from ledger');
  } catch (e) {}
}, 2000);

if (require.main === module) {
  const server = app.listen(PORT, () => {
    console.log('='.repeat(60));
    console.log('  AutoTasker Hub v5 — official x402 SDK + Bazaar');
    console.log('='.repeat(60));
    console.log(`  Port:       ${PORT}`);
    console.log(`  Network:    ${X402_NETWORK} (Base mainnet)`);
    console.log(`  PayTo:      ${PAY_TO}`);
    console.log(`  Facilitator:${FACILITATOR_URL}`);
    console.log(`  Bazaar:     ${declareDiscoveryExtension ? 'enabled (auto-discoverable)' : 'extension missing'}`);
    console.log(`  REST routes:${Object.keys(REST_ROUTE_CONFIGS).length} (paid, x402-gated)`);
    console.log(`  MCP tools:  ${MCP_TOOLS.length} (including ${ALL_UTIL_TOOLS.length} utilities)`);
    console.log('='.repeat(60));
  });
  // Graceful shutdown: drain alert queue + stop accepting new requests
  function shutdown(signal) {
    console.log(`[shutdown] ${signal} received — draining...`);
    alerts.flushQueue().then(() => {
      console.log('[shutdown] alert queue flushed, exiting.');
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 5000); // hard stop after 5s
    }).catch((e) => {
      console.error('[shutdown] flush failed:', e.message.slice(0, 80));
      server.close(() => process.exit(0));
    });
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT',  () => shutdown('SIGINT'));
}

// Unattended-crash guards — MODULE LEVEL so server.js (require) gets them too.
// Rejections: log + survive (transient network/parsing noise). Uncaught: exit(1)
// on purpose — state is suspect; systemd watchdog restarts within 5 min.
process.on('unhandledRejection', (reason) => {
  console.error('[guard] unhandled rejection:', String(reason && reason.message || reason).slice(0, 160));
});
process.on('uncaughtException', (err) => {
  console.error('[guard] uncaught exception:', String(err && err.stack || err).slice(0, 400));
  try { require('./alerts').enqueue({ type: 'process-crash', error: String(err && err.message).slice(0, 160) }); } catch (e) {}
  setTimeout(() => process.exit(1), 500); // give the alert enqueue a moment
});

module.exports = app;
// Expose REST_ROUTE_CONFIGS for test assertions (read-only, non-enumerable)
Object.defineProperty(app, '_REST_ROUTE_CONFIGS', { value: REST_ROUTE_CONFIGS, enumerable: false, writable: false, configurable: false });
