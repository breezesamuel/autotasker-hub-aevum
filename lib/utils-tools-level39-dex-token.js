/**
 * utils-tools-level39-dex-token.js — DEX & TOKEN DATA (GeckoTerminal + DEXScreener)
 *
 * Real-time DEX pool data, trending tokens, and cross-chain token info
 * using GeckoTerminal + DEXScreener free public APIs (no key required).
 * METADATA ONLY — never executes swaps or interacts with contracts.
 */
'use strict';

var https = require('https');
var L39_TOOLS = [];

function add(name, desc, props, required, price) {
  var obj = { type: 'object', properties: props || {} };
  if (required) obj.required = required;
  L39_TOOLS.push({ name: name, description: desc + ' ($' + price.toFixed(2) + ' USDC/call)', inputSchema: obj, _price: price });
}

// ── Tool Definitions ──────────────────────────────────────────────────────
add('dex_trending_pools', '[DEX] Trending DEX pools across all supported chains (GeckoTerminal)',
  { network: { type: 'string', default: 'base', description: 'Chain: base, ethereum, arbitrum, solana, bsc, polygon, avalanche' },
    limit: { type: 'integer', default: 15 } },
  [], 0.10);

add('dex_pool_lookup', '[DEX] Get specific DEX pool data: price, volume, liquidity, fee, 24h change',
  { pool_address: { type: 'string', description: 'Pool token address or GeckoTerminal pool ID' },
    network: { type: 'string', default: 'base' } },
  ['pool_address'], 0.05);

add('dexscreener_token_lookup', '[DEX] DEXScreener real-time token price + best pairs for a contract',
  { token_address: { type: 'string', description: '0x... contract address' },
    chain: { type: 'string', default: 'base' } },
  ['token_address'], 0.03);

add('dex_token_search', '[DEX] Search tokens by name/symbol across all chains (DEXScreener)',
  { query: { type: 'string', description: 'Token name or symbol to search' },
    chain: { type: 'string', description: 'Optional chain filter' } },
  ['query'], 0.05);

add('dex_volume_leaderboard', '[DEX] Top DEXes by 24h volume on a specific chain (GeckoTerminal)',
  { network: { type: 'string', default: 'base' },
    limit: { type: 'integer', default: 10 } },
  [], 0.10);

add('dex_new_pairs_today', '[DEX] Newly listed DEX pairs on a chain in last 24h (GeckoTerminal)',
  { network: { type: 'string', default: 'base' },
    min_liquidity_usd: { type: 'number', default: 1000 } },
  [], 0.15);

// ── HTTP Helpers ──────────────────────────────────────────────────────────
var GTERMINAL = 'https://api.geckoterminal.com/api/v2';
var DEXSCREENER = 'https://api.dexscreener.com';
var _cache = {};

function _fetchJson(url, cb) {
  var key = url.slice(0, 200);
  if (_cache[key] && Date.now() - _cache[key].ts < 45000) return cb(null, _cache[key].data);
  https.get(url, { timeout: 12000, headers: { 'Accept': 'application/json', 'User-Agent': 'AutoTasker/1.0' } }, function(res) {
    var body = '';
    res.on('data', function(c) { body += c; });
    res.on('end', function() {
      try { var d = JSON.parse(body); _cache[key] = { ts: Date.now(), data: d }; cb(null, d); }
      catch(e) { cb(null, body); }
    });
  }).on('error', function(err) { cb(err, null); });
}

// ── Handler Table ─────────────────────────────────────────────────────────
var RUN_L39_TABLE = {};

RUN_L39_TABLE.dex_trending_pools = async function(a) {
  var network = a.network || 'base';
  var limit = a.limit || 15;
  return new Promise(function(resolve) {
    _fetchJson(GTERMINAL + '/networks/' + network + '/trending_pools?page=1', function(err, data) {
      if (err || !data || !data.data) return resolve({ tool: 'dex_trending_pools', error: String(err || 'no data'), fallback: true });
      var pools = (data.data || []).slice(0, limit).map(function(p) {
        var a = p.attributes || {};
        var d = p.data || a;
        var token = (d.base_token_price_usd !== undefined) ? d : (a.base_token_price_usd !== undefined ? a : {});
        return {
          name: d.name || a.name || p.id,
          price_usd: d.base_token_price_usd !== undefined ? Math.round(d.base_token_price_usd * 1e6) / 1e6 : null,
          volume24h_usd: d.volume_usd_24h !== undefined ? Math.round(d.volume_usd_24h) : (a.volume_usd_24h || 0),
          liquidity_usd: d.reserve_in_usd !== undefined ? Math.round(d.reserve_in_usd) : (a.reserve_in_usd || 0),
          txn_success_rate_pct: d.transaction_success_rate !== undefined ? d.transaction_success_rate : null,
          dex_name: (d.dex_name || a.dex_name || ''),
          url: 'https://www.geckoterminal.com/' + network + '/pools/' + p.id.split('_')[1] || p.id
        };
      });
      resolve({ tool: 'dex_trending_pools', network: network, pools: pools, source: 'geckoterminal', ts: new Date().toISOString() });
    });
  });
};

RUN_L39_TABLE.dex_pool_lookup = async function(a) {
  var addr = a.pool_address;
  var network = a.network || 'base';
  return new Promise(function(resolve) {
    _fetchJson(GTERMINAL + '/networks/' + network + '/pools/' + addr, function(err, data) {
      if (err || !data || !data.data) return resolve({ tool: 'dex_pool_lookup', address: addr, found: false, error: String(err || 'not found'), note: 'Check pool address on GeckoTerminal' });
      var p = data.data.attributes || data.data;
      resolve({
        tool: 'dex_pool_lookup', pool: addr,
        name: p.name, dex: p.dex_id || '',
        base_token: p.base_token_symbol, quote_token: p.quote_token_symbol,
        price_usd: p.base_token_price_usd,
        volume24h_usd: p.volume_usd_24h, volume24h_change_pct: p.volume_change_24h,
        liquidity_usd: p.reserve_in_usd,
        txn24h_count: p.transaction_count_h24,
        source: 'geckoterminal', ts: new Date().toISOString()
      });
    });
  });
};

RUN_L39_TABLE.dexscreener_token_lookup = async function(a) {
  var addr = a.token_address;
  var chain = a.chain || 'base';
  var chainId = { base: '8453', ethereum: '1', arbitrum: '42161', polygon: '137', solana: 'solana' }[chain] || '8453';
  return new Promise(function(resolve) {
    _fetchJson(DEXSCREENER + '/tokens/v1/' + chainId + '/' + addr, function(err, data) {
      if (err || !data) return resolve({ tool: 'dexscreener_token_lookup', address: addr, error: String(err || 'no data'), fallback: true });
      var pairs = (data.pairs || []).slice(0, 5).map(function(p) {
        return {
          dex: p.dexId, chain: p.chainId,
          base_symbol: p.baseToken.symbol, quote_symbol: p.quoteToken.symbol,
          price_usd: p.priceUsd, liquidity_usd: p.liquidity ? Math.round(p.liquidity.usd || 0) : 0,
          volume24h_usd: p.volume ? Math.round(p.volume.h24 || 0) : 0,
          fdv_usd: p.fdv ? Math.round(p.fdv) : null,
          txns24h: p.txns ? { buys: p.txns.h24.buys, sells: p.txns.h24.sells } : null
        };
      });
      resolve({ tool: 'dexscreener_token_lookup', address: addr, chain: chain, pairs: pairs, source: 'dexscreener', ts: new Date().toISOString() });
    });
  });
};

RUN_L39_TABLE.dex_token_search = async function(a) {
  var q = a.query || '';
  var chain = a.chain;
  var url = DEXSCREENER + '/search/v1?q=' + encodeURIComponent(q);
  if (chain) url += '&chainId=' + ({ base: '8453', ethereum: '1', solana: 'solana' }[chain] || '');
  return new Promise(function(resolve) {
    _fetchJson(url, function(err, data) {
      if (err || !data) return resolve({ tool: 'dex_token_search', query: q, error: String(err || 'no data'), fallback: true });
      var results = (data.pairs || []).slice(0, 10).map(function(p) {
        return {
          symbol: p.baseToken ? p.baseToken.symbol : '?',
          name: p.baseToken ? p.baseToken.name : '',
          chain: p.chainId, dex: p.dexId,
          price_usd: p.priceUsd, liquidity_usd: p.liquidity ? p.liquidity.usd : 0,
          volume24h_usd: p.volume ? p.volume.h24 : 0
        };
      });
      resolve({ tool: 'dex_token_search', query: q, results: results, source: 'dexscreener', ts: new Date().toISOString() });
    });
  });
};

RUN_L39_TABLE.dex_volume_leaderboard = async function(a) {
  var network = a.network || 'base';
  var limit = a.limit || 10;
  return new Promise(function(resolve) {
    _fetchJson(GTERMINAL + '/networks/' + network + '/dexs?page=1', function(err, data) {
      if (err || !data || !data.data) return resolve({ tool: 'dex_volume_leaderboard', error: String(err || 'no data'), fallback: true });
      var dexs = (data.data || []).slice(0, limit).map(function(d) {
        var a = d.attributes || {};
        return {
          name: a.name || d.id,
          volume24h_usd: a.volume_usd_24h ? Math.round(a.volume_usd_24h) : 0,
          volume7d_usd: a.volume_usd_7d ? Math.round(a.volume_usd_7d) : 0,
          pools_count: a.pool_count || 0
        };
      }).filter(function(d) { return d.volume24h_usd > 0; });
      resolve({ tool: 'dex_volume_leaderboard', network: network, dexs: dexs, source: 'geckoterminal', ts: new Date().toISOString() });
    });
  });
};

RUN_L39_TABLE.dex_new_pairs_today = async function(a) {
  var network = a.network || 'base';
  var minLiq = a.min_liquidity_usd || 1000;
  return new Promise(function(resolve) {
    _fetchJson(GTERMINAL + '/networks/' + network + '/pools?page=1&pool_sort=liquidity.usd&pool_filter=24h&verify_protocol=false', function(err, data) {
      if (err || !data || !data.data) return resolve({ tool: 'dex_new_pairs_today', error: String(err || 'no data'), fallback: true });
      var pools = (data.data || []).filter(function(p) {
        var a = p.attributes || {};
        var liq = a.reserve_in_usd || 0;
        return liq >= minLiq;
      }).slice(0, 20).map(function(p) {
        var a = p.attributes || {};
        return {
          name: a.name, dex: a.dex_id,
          base: a.base_token_symbol, quote: a.quote_token_symbol,
          liquidity_usd: Math.round(a.reserve_in_usd || 0),
          volume24h_usd: Math.round(a.volume_usd_24h || 0)
        };
      });
      resolve({ tool: 'dex_new_pairs_today', network: network, min_liquidity: minLiq, pools: pools, source: 'geckoterminal', ts: new Date().toISOString() });
    });
  });
};

// ── Export ────────────────────────────────────────────────────────────────
function runL39(name, args) {
  var fn = RUN_L39_TABLE[name];
  if (!fn) throw new Error('unknown level39 tool: ' + name);
  return fn(args || {});
}

module.exports = {
  L39_TOOLS: L39_TOOLS,
  runL39: runL39,
  PRICE_BY_TOOL: (function() {
    var m = {};
    L39_TOOLS.forEach(function(t) { m[t.name] = { usd: t._price || 0.05, atomic: Math.round((t._price || 0.05) * 1e6) }; });
    return m;
  })()
};

console.log('[level39-dex-token] loaded', L39_TOOLS.length, 'tools');
