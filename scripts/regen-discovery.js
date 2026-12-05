#!/usr/bin/env node
/**
 * regen-discovery.js — Regenerate the 4 discovery files after L48/L49 added.
 *  - openapi-full.json: merge new L48/L49 paths into existing full spec
 *  - glama.json: append L48/L49 tools, bump totals
 *  - llms-full.txt: regenerate via generate-llms.js (now includes L48/L49)
 *  - mcp-discovery.js is edited in place (module list + counts); verify it loads.
 * Run: node scripts/regen-discovery.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var ROOT = path.resolve(__dirname, '..');

var _realLog = console.log;
console.log = console.error;
var L48 = require('../lib/utils-tools-level48-sports');
var L49 = require('../lib/utils-tools-level49-weather');
console.log = _realLog;

var NEW = [
  { mod: L48, key: 'L48_TOOLS', cat: 'sports' },
  { mod: L49, key: 'L49_TOOLS', cat: 'weather' },
];

// ---- 1) openapi-full.json ----
var full = JSON.parse(fs.readFileSync(path.join(ROOT, 'openapi-full.json'), 'utf8'));
var added = 0;
NEW.forEach(function(n) {
  (n.mod[n.key] || []).forEach(function(t) {
    var ep = '/api/x402/' + t.name;
    var price = t._price || 0.05;
    var cat = n.cat;
    full.paths[ep] = {
      get: {
        operationId: t.name,
        summary: (t.description || '').replace(/\s*\(\$[\d.]+ USDC\/call\)/, ''),
        tags: [cat],
        parameters: Object.keys(t.inputSchema.properties || {}).map(function(k) {
          var p = t.inputSchema.properties[k];
          return { name: k, in: 'query', required: (t.inputSchema.required || []).indexOf(k) >= 0,
                   schema: { type: p.type || 'string', description: p.description || '' }, example: p.default || undefined };
        }),
        responses: {
          '200': { description: 'Success — returns structured JSON data',
                   content: { 'application/json': { schema: { type: 'object', additionalProperties: true } } } },
          '402': { description: 'Payment Required (x402 protocol)',
                   content: { 'application/json': { schema: { type: 'object',
                     properties: { accepts: { type: 'array' }, error: { type: 'string' } } } } } }
        },
        'x-x402': {
          price_usd: price, price_atomic: Math.round(price * 1e6),
          network: 'eip155:8453', asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
          payTo: '0xb9A9E6d9C4Ad1635aA685bba2e235A515A94773C', facilitator: 'https://facilitator.payai.network'
        }
      }
    };
    added++;
  });
});
// add new tags
var tagNames = (full.tags || []).map(function(t) { return t.name; });
if (tagNames.indexOf('sports') < 0) full.tags.push({ name: 'sports', description: 'Sports Live Data (ESPN, free)' });
if (tagNames.indexOf('weather') < 0) full.tags.push({ name: 'weather', description: 'Weather, Air Quality & FX (Open-Meteo, ExchangeRate-API)' });
// update info + x-stats
var cryptoCount = NEW.reduce(function(s, n) { return s + (n.mod[n.key] || []).length; }, 0);
full.info.description = '86 pay-per-call x402 data endpoints beyond the base catalog: 70 crypto/digital-asset + 16 sports/weather/FX (ESPN, Open-Meteo, ExchangeRate-API). All on Base USDC via PayAI facilitator.';
full['x-stats'] = Object.assign({}, full['x-stats'], {
  total_endpoints: Object.keys(full.paths).length,
  crypto_endpoints: 70 + cryptoCount,
  data_endpoints: 70 + cryptoCount,
});
fs.writeFileSync(path.join(ROOT, 'openapi-full.json'), JSON.stringify(full, null, 2), 'utf8');
console.log('[regen] openapi-full.json now ' + Object.keys(full.paths).length + ' paths (+ ' + added + ')');

// ---- 2) glama.json ----
var glama = JSON.parse(fs.readFileSync(path.join(ROOT, 'glama.json'), 'utf8'));
var existingNames = {};
glama.tools.forEach(function(t) { existingNames[t.name] = true; });
var glamaAdded = 0;
NEW.forEach(function(n) {
  (n.mod[n.key] || []).forEach(function(t) {
    if (existingNames[t.name]) return;
    var price = (n.mod.PRICE_BY_TOOL && n.mod.PRICE_BY_TOOL[t.name] && n.mod.PRICE_BY_TOOL[t.name].usd) || t._price || 0.05;
    glama.tools.push({ name: t.name, priceUsd: price, category: n.cat });
    existingNames[t.name] = true;
    glamaAdded++;
  });
});
glama.stats.totalTools = glama.tools.length;
glama.stats.categories = (function () { var s = {}; glama.tools.forEach(function (t) { s[t.category] = 1; }); return Object.keys(s).length; })();
if (glama.stats.dataSources.indexOf('ESPN') < 0) glama.stats.dataSources.push('ESPN');
if (glama.stats.dataSources.indexOf('Open-Meteo') < 0) glama.stats.dataSources.push('Open-Meteo');
if (glama.stats.dataSources.indexOf('ExchangeRate-API') < 0) glama.stats.dataSources.push('ExchangeRate-API');
glama.description = '86 pay-per-call data tools (crypto, sports, weather, FX) over the x402 protocol on Base USDC. Market prices, DeFi, on-chain, DEX, token security, perpetuals, prediction markets, Solana, NFT, sports live data, weather/air-quality, and FX rates. All read-only APIs with on-chain payment settlement via PayAI facilitator.';
fs.writeFileSync(path.join(ROOT, 'glama.json'), JSON.stringify(glama, null, 2), 'utf8');
console.log('[regen] glama.json now ' + glama.tools.length + ' tools (+ ' + glamaAdded + ')');
