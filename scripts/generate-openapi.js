#!/usr/bin/env node
/**
 * generate-openapi.js — Auto-generate OpenAPI 3.0 spec for all x402 endpoints.
 * Run: node scripts/generate-openapi.js > openapi-crypto.json
 * Purpose: Agent auto-discovery + documentation + x402scan enrichment.
 */
'use strict';

var fs = require('fs');
var path = require('path');

// Load all tool modules
// Silence the tool modules' startup console.log so stdout stays pure JSON.
// They print "[levelXX] loaded N tools" at require time — redirect to stderr.
var _realLog = console.log;
console.log = console.error;
var modules = {
  L36: require('../lib/utils-tools-level36-crypto-market'),
  L37: require('../lib/utils-tools-level37-defillama'),
  L38: require('../lib/utils-tools-level38-onchain'),
  L39: require('../lib/utils-tools-level39-dex-token'),
  L40: require('../lib/utils-tools-level40-token-security'),
  L41: require('../lib/utils-tools-level41-hyperliquid'),
  L42: require('../lib/utils-tools-level42-crosschain'),
  L43: require('../lib/utils-tools-level43-prediction-markets'),
  L44: require('../lib/utils-tools-level44-solana'),
  L45: require('../lib/utils-tools-level45-nft'),
  L46: require('../lib/utils-tools-level46-sentiment'),
  L47: require('../lib/utils-tools-level47-premium'),
  L48: require('../lib/utils-tools-level48-sports'),
  L49: require('../lib/utils-tools-level49-weather'),
};
console.log = _realLog;

var BASE = 'https://autotasker.highkingflower.com';

function buildSpec() {
  var paths = {};
  var categories = {};

  Object.keys(modules).forEach(function(key) {
    var mod = modules[key];
    var tools = mod[key + '_TOOLS'] || [];

    tools.forEach(function(t) {
      var ep = '/api/x402/' + t.name;
      var price = t._price || 0.05;
      categories[t.name] = key;

      paths[ep] = {
        get: {
          operationId: t.name,
          summary: t.description.replace(/\s*\(\$[\d.]+ USDC\/call\)/, ''),
          tags: [key],
          parameters: buildParams(t),
          responses: {
            '200': {
              description: 'Success — returns structured JSON data',
              content: { 'application/json': { schema: { type: 'object', additionalProperties: true } } }
            },
            '402': {
              description: 'Payment Required (x402 protocol)',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      accepts: { type: 'array', description: 'Payment requirements' },
                      error: { type: 'string' }
                    }
                  }
                }
              }
            }
          },
          'x-x402': {
            price_usd: price,
            price_atomic: Math.round(price * 1e6),
            network: 'eip155:8453',
            asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
            payTo: '0xb9A9E6d9C4Ad1635aA685bba2e235A515A94773C',
            facilitator: 'https://facilitator.payai.network'
          }
        }
      };
    });
  });

  return {
    openapi: '3.0.3',
    info: {
      title: 'AutoTasker Hub — Crypto & Digital Asset Data API',
      version: '2.0',
      description: '86 pay-per-call x402 data endpoints beyond the base catalog: 70 crypto/digital-asset + 16 sports/weather/FX (ESPN, Open-Meteo, ExchangeRate-API). All on Base USDC via PayAI facilitator.',
      contact: { name: 'AutoTasker Hub', url: BASE }
    },
    servers: [{ url: BASE, description: 'Production (Base USDC)' }],
    tags: [
      { name: 'L36', description: 'Crypto Market Intelligence (CoinGecko)' },
      { name: 'L37', description: 'DeFi Live Data (DefiLlama)' },
      { name: 'L38', description: 'On-chain Analytics (Base RPC)' },
      { name: 'L39', description: 'DEX & Token Data (GeckoTerminal/DEXScreener)' },
      { name: 'L40', description: 'Token Security & Airdrop (GoPlus/Blockscout)' },
      { name: 'L41', description: 'Hyperliquid Perpetuals' },
      { name: 'L42', description: 'Cross-chain Bridge & L2 Data' },
      { name: 'L43', description: 'Prediction Markets' },
      { name: 'L44', description: 'Solana Ecosystem (Jupiter/RPC)' },
      { name: 'L45', description: 'NFT & Collectibles Data' },
      { name: 'L46', description: 'Market Sentiment & On-chain Composite' },
      { name: 'L47', description: 'Premium Bundled Briefings (high-ARPU)' },
      { name: 'L48', description: 'Sports Live Data (ESPN, free)' },
      { name: 'L49', description: 'Weather, Air Quality & FX (Open-Meteo, ExchangeRate-API)' },
    ],
    paths: paths,
    'x-stats': {
      total_endpoints: Object.keys(paths).length,
      categories: Object.keys(modules).length,
      price_range: '$0.02-$0.30 USDC/call',
      network: 'Base (eip155:8453)',
      payment: 'x402 EIP-3009 USDC'
    }
  };
}

function buildParams(tool) {
  var props = tool.inputSchema.properties || {};
  var required = tool.inputSchema.required || [];
  return Object.keys(props).map(function(k) {
    var p = props[k];
    return {
      name: k,
      in: 'query',
      required: required.indexOf(k) >= 0,
      schema: { type: p.type || 'string', description: p.description || '' },
      example: p.default || undefined
    };
  });
}

// Optional: merge into an existing production openapi.json (base file path as argv[2]).
// Output path as argv[3]; defaults to stdout.
var spec = buildSpec();
var baseFile = process.argv[2];
var outFile = process.argv[3];
if (baseFile && fs.existsSync(baseFile)) {
  try {
    var base = JSON.parse(fs.readFileSync(baseFile, 'utf8'));
    var merged = Object.assign({}, base, spec);
    merged.paths = Object.assign({}, base.paths || {}, spec.paths);
    merged.info = Object.assign({}, base.info, spec.info, {
      description: (base.info && base.info.description ? base.info.description + ' | ' : '') + spec.info.description,
    });
    merged.tags = (base.tags || []).concat(spec.tags);
    merged['x-stats'] = Object.assign({}, base['x-stats'], spec['x-stats'], {
      total_endpoints: Object.keys(merged.paths).length,
      crypto_endpoints: Object.keys(spec.paths).length,
    });
    spec = merged;
    console.error('[openapi] merged base (' + Object.keys(base.paths || {}).length + ' paths) + crypto (' + Object.keys(spec.paths).length + ' new)');
  } catch (e) { console.error('[openapi] base merge failed:', e.message); }
}
var out = JSON.stringify(spec, null, 2);
if (outFile) {
  fs.writeFileSync(outFile, out, 'utf8');
  console.error('[openapi] wrote ' + outFile + ' (' + Object.keys(spec.paths).length + ' paths, ' + out.length + ' bytes)');
} else {
  console.log(out);
}
