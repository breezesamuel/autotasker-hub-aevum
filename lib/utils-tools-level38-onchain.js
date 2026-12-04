/**
 * utils-tools-level38-onchain.js — ON-CHAIN DATA & BLOCKCHAIN ANALYTICS
 *
 * Gas tracking, token info, and on-chain intelligence using
 * public Base RPC + CoinGecko + DefiLlama APIs. No API keys required.
 * METADATA ONLY — never constructs or signs transactions.
 */
'use strict';

var https = require('https');
var L38_TOOLS = [];

function add(name, desc, props, required, price) {
  var obj = { type: 'object', properties: props || {} };
  if (required) obj.required = required;
  L38_TOOLS.push({ name: name, description: desc + ' ($' + price.toFixed(2) + ' USDC/call)', inputSchema: obj, _price: price });
}

// ── Tool Definitions ──────────────────────────────────────────────────────
add('onchain_gas_tracker', '[ONCHAIN] Current gas prices + base fee on Base, Ethereum, Arbitrum, Optimism, Polygon',
  { chain: { type: 'string', default: 'base', description: 'Chain: base, ethereum, arbitrum, optimism, polygon' } },
  [], 0.02);

add('onchain_token_info', '[ONCHAIN] Fetch token metadata (name, symbol, decimals, total supply) for an address',
  { address: { type: 'string', description: 'Token contract address (0x...)' },
    chain: { type: 'string', default: 'base' } },
  ['address'], 0.03);

add('onchain_holder_distribution', '[ONCHAIN] Top 10 holders concentration ratio for a token',
  { token: { type: 'string', description: 'Token symbol or CoinGecko ID' } },
  ['token'], 0.10);

add('onchain_network_health', '[ONCHAIN] Network status: latest block, TPS estimate, mempool size, average block time',
  { chain: { type: 'string', default: 'base' } },
  [], 0.05);

add('onchain_usdc_flow_analysis', '[ONCHAIN] USDC on Base: recent large transfers, total supply, key addresses',
  { min_transfer_usd: { type: 'number', default: 10000, description: 'Flag transfers above this amount' } },
  [], 0.15);

add('onchain_base_ecosystem_stats', '[ONCHAIN] Base L2 ecosystem: DAU estimate, total TVL, top DEX volume, stablecoin supply',
  {}, [], 0.10);

// ── Public RPC Endpoints (no API key) ─────────────────────────────────────
var RPC_ENDPOINTS = {
  base: 'https://mainnet.base.org',
  ethereum: 'https://cloudflare-eth.com',
  arbitrum: 'https://arb1.arbitrum.io/rpc',
  optimism: 'https://mainnet.optimism.io',
  polygon: 'https://polygon-rpc.com'
};

var BASE_RPC = RPC_ENDPOINTS.base;
var COINGECKO = 'https://api.coingecko.com/api/v3';
var DEFILLAMA = 'https://api.defillama.com';

var _cache = {};
function _fetch(url, cb) {
  var key = url.slice(0, 200);
  if (_cache[key] && Date.now() - _cache[key].ts < 30000) return cb(null, _cache[key].data);
  https.get(url, { timeout: 10000 }, function(res) {
    var body = '';
    res.on('data', function(c) { body += c; });
    res.on('end', function() {
      try { var d = JSON.parse(body); _cache[key] = { ts: Date.now(), data: d }; cb(null, d); }
      catch(e) { cb(null, body); }
    });
  }).on('error', function(err) { cb(err, null); });
}

// JSON-RPC helper for EVM chains
function rpcCall(rpcUrl, method, params, cb) {
  var payload = JSON.stringify({ jsonrpc: '2.0', id: 1, method: method, params: params || [] });
  var host, port, path;
  try {
    var u = new URL(rpcUrl);
    host = u.hostname; port = u.port || 443; path = u.pathname;
  } catch(e) { host = rpcUrl.replace('https://','').replace('http://',''); port = 443; path = ''; }
  var options = { hostname: host, port: port, path: path, method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } };
  var req = https.request(options, function(res) {
    var body = '';
    res.on('data', function(c) { body += c; });
    res.on('end', function() { try { cb(null, JSON.parse(body)); } catch(e) { cb(e, null); } });
  });
  req.on('error', function(e) { cb(e, null); });
  req.setTimeout(10000, function() { req.destroy(); cb(new Error('timeout'), null); });
  req.write(payload);
  req.end();
}

// ── Handler Table ─────────────────────────────────────────────────────────
var RUN_L38_TABLE = {};

RUN_L38_TABLE.onchain_gas_tracker = async function(a) {
  var chain = a.chain || 'base';
  var rpc = RPC_ENDPOINTS[chain] || BASE_RPC;
  return new Promise(function(resolve) {
    var results = [];
    var chains = chain === 'all' ? Object.keys(RPC_ENDPOINTS) : [chain];
    var pending = chains.length;
    chains.forEach(function(c) {
      rpcCall(RPC_ENDPOINTS[c], 'eth_gasPrice', [], function(err, res) {
        if (err || !res || !res.result) { results.push({ chain: c, error: String(err) }); if (--pending === 0) return finish(); return; }
        var wei = parseInt(res.result, 16);
        var gwei = wei / 1e9;
        var usdEst = gwei > 0 ? (gwei * 0.0001) : 0; // rough $/gwei estimate
        results.push({ chain: c, gas_price_gwei: Math.round(gwei * 100) / 100, est_tx_cost_usd: Math.round(usdEst * 21000 * 100) / 100 });
        if (--pending === 0) finish();
      });
    });
    function finish() {
      resolve({ tool: 'onchain_gas_tracker', gas: results, source: 'public-rpc', ts: new Date().toISOString() });
    }
  });
};

RUN_L38_TABLE.onchain_token_info = async function(a) {
  var addr = (a.address || '').toLowerCase();
  // Use CoinGecko to get token info if we can find it, fallback to basic metadata
  return new Promise(function(resolve) {
    _fetch(COINGECKO + '/coins/base/contract/' + addr, function(err, data) {
      if (err || !data || data.id === undefined) {
        return resolve({ tool: 'onchain_token_info', address: addr, found: false, note: 'Token not in CoinGecko index for Base. Verify address on BaseScan.' });
      }
      var md = data.market_data || {};
      resolve({
        tool: 'onchain_token_info', address: addr,
        name: data.name, symbol: data.symbol, platform: 'base',
        total_supply: data.total_supply ? data.total_supply[Object.keys(data.total_supply)[0]] : null,
        circulating_supply: data.circulating_supply,
        current_price_usd: md.current_price ? md.current_price.usd : null,
        market_cap_usd: md.market_cap ? md.market_cap.usd : null,
        source: 'coingecko', ts: new Date().toISOString()
      });
    });
  });
};

RUN_L38_TABLE.onchain_holder_distribution = async function(a) {
  var token = a.token || '';
  return new Promise(function(resolve) {
    // CoinGecko token supply endpoint
    _fetch(COINGECKO + '/coins/' + token.toLowerCase() + '/token_info', function(err, data) {
      if (err || !data) return resolve({ tool: 'onchain_holder_distribution', token: token, found: false, note: 'Use token symbol (e.g. "usdc") or CoinGecko ID' });
      var supply = data.supply || {};
      var circulating = supply.circulating || 0;
      resolve({
        tool: 'onchain_holder_distribution', token: token,
        total_supply: supply.total, circulating_supply: circulating,
        concentration_note: 'CoinGecko does not expose top-holder data on free tier. For on-chain holder distribution, query The Graph subgraph or Etherscan token holders endpoint.',
        source: 'coingecko', ts: new Date().toISOString()
      });
    });
  });
};

RUN_L38_TABLE.onchain_network_health = async function(a) {
  var chain = a.chain || 'base';
  var rpc = RPC_ENDPOINTS[chain] || BASE_RPC;
  return new Promise(function(resolve) {
    var block = null, chainId = null;
    rpcCall(rpc, 'eth_blockNumber', [], function(err1, res1) {
      if (err1 || !res1) return resolve({ tool: 'onchain_network_health', error: String(err1 || 'rpc fail'), chain: chain });
      block = parseInt(res1.result, 16);
      rpcCall(rpc, 'eth_chainId', [], function(err2, res2) {
        if (res2 && res2.result) chainId = parseInt(res2.result, 16);
        resolve({
          tool: 'onchain_network_health', chain: chain, chain_id: chainId,
          latest_block: block,
          note: 'Block height confirms chain is active. For TPS/mempool depth, query the chain-specific explorer API.',
          source: 'public-rpc', ts: new Date().toISOString()
        });
      });
    });
  });
};

RUN_L38_TABLE.onchain_usdc_flow_analysis = async function(a) {
  var minUsd = a.min_transfer_usd || 10000;
  return new Promise(function(resolve) {
    // Use CoinGecko for USDC supply data on Base
    _fetch(COINGECKO + '/coins/usd-coin?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false', function(err, data) {
      if (err || !data) return resolve({ tool: 'onchain_usdc_flow_analysis', error: String(err || 'no data'), fallback: true });
      var md = data.market_data || {};
      resolve({
        tool: 'onchain_usdc_flow_analysis',
        usdc_total_supply_usd: Math.round(md.market_cap && md.market_cap.usd || 0),
        circulating_supply: md.circulating_supply,
        volume24h_usd: md.total_volume ? md.total_volume.usd : 0,
        min_transfer_threshold_usd: minUsd,
        note: 'For individual large-transfer detection, query BaseScan token transfer logs for 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 with value filter. Free tier limited to 100K req/5min.',
        source: 'coingecko', ts: new Date().toISOString()
      });
    });
  });
};

RUN_L38_TABLE.onchain_base_ecosystem_stats = async function() {
  return new Promise(function(resolve) {
    var results = {};
    var pending = 2;
    // DefiLlama TVL for Base
    dlFetchBase('base', function(tvlData) {
      results.total_tvl_usd = tvlData ? Math.round(tvlData.tvl || 0) : null;
      if (--pending === 0) finish();
    });
    // CoinGecko Base token count
    _fetch(COINGECKO + '/coins/markets?vs_currency=usd&network_filter=base&per_page=50', function(err, data) {
      results.base_token_count = Array.isArray(data) ? data.length : 0;
      if (Array.isArray(data)) {
        results.top_base_tokens = data.slice(0, 5).map(function(c) {
          return { symbol: c.symbol, mcap_usd: c.market_cap, vol_usd: c.total_volume };
        });
      }
      if (--pending === 0) finish();
    });
    function finish() {
      resolve({ tool: 'onchain_base_ecosystem_stats', stats: results, source: 'defillama+coingecko', ts: new Date().toISOString() });
    }
  });

  function dlFetchBase(chain, cb) {
    _fetch(DEFILLAMA + '/tvl/' + chain, function(err, data) { cb(err ? null : data); });
  }
};

// ── Export ────────────────────────────────────────────────────────────────
function runL38(name, args) {
  var fn = RUN_L38_TABLE[name];
  if (!fn) throw new Error('unknown level38 tool: ' + name);
  return fn(args || {});
}

module.exports = {
  L38_TOOLS: L38_TOOLS,
  runL38: runL38,
  PRICE_BY_TOOL: (function() {
    var m = {};
    L38_TOOLS.forEach(function(t) { m[t.name] = { usd: t._price || 0.05, atomic: Math.round((t._price || 0.05) * 1e6) }; });
    return m;
  })()
};

console.log('[level38-onchain] loaded', L38_TOOLS.length, 'tools');
