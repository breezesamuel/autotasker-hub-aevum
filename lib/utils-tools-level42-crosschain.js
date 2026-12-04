/**
 * utils-tools-level42-crosschain.js — CROSS-CHAIN BRIDGE & L2 DATA
 *
 * Bridge volumes, L2 TVL distribution, cross-chain asset tracking
 * using DefiLlama bridges API + public chain explorers.
 * METADATA ONLY — never executes cross-chain transfers.
 */
'use strict';

var https = require('https');
var L42_TOOLS = [];

function add(name, desc, props, required, price) {
  var obj = { type: 'object', properties: props || {} };
  if (required) obj.required = required;
  L42_TOOLS.push({ name: name, description: desc + ' ($' + price.toFixed(2) + ' USDC/call)', inputSchema: obj, _price: price });
}

// ── Tool Definitions ──────────────────────────────────────────────────────
add('bridge_volume_leaderboard', '[BRIDGE] Top cross-chain bridges by 24h/7d volume (DefiLlama)',
  { limit: { type: 'integer', default: 10 } },
  [], 0.10);

add('bridge_route_comparison', '[BRIDGE] Compare bridge options between two chains: fee, speed, trust level',
  { from_chain: { type: 'string', description: 'e.g. "ethereum", "base"' },
    to_chain: { type: 'string', description: 'e.g. "arbitrum", "polygon"' },
    asset: { type: 'string', default: 'USDC', description: 'Token to bridge' } },
  ['from_chain', 'to_chain'], 0.15);

add('l2_tvl_distribution', '[BRIDGE] Total value locked distribution across all L2s',
  {}, [], 0.10);

add('chain_cost_comparison', '[BRIDGE] Compare transaction costs across EVM chains (gas + bridge fee estimate)',
  { action: { type: 'string', default: 'swaptoken', description: 'swaptoken | nft | deposit | withdraw' },
    chains: { type: 'array', items: { type: 'string' }, default: ['base', 'arbitrum', 'optimism', 'polygon'] } },
  [], 0.10);

add('crosschain_asset_tracking', '[BRIDGE] Track a specific asset across multiple chains (supply, volume, TVL)',
  { asset: { type: 'string', default: 'USDC', description: 'Token symbol to track' } },
  ['asset'], 0.15);

add('bridge_security_rating', '[BRIDGE] Security rating and incident history for a bridge protocol',
  { bridge: { type: 'string', description: 'Bridge name, e.g. "stargate", "layerzero", "wormhole"' } },
  ['bridge'], 0.10);

// ── API Endpoints ────────────────────────────────────────────────────────
var DEFILLAMA = 'https://api.defillama.com';
var _cache = {};

function _fetchJson(url, cb) {
  var key = url.slice(0, 200);
  if (_cache[key] && Date.now() - _cache[key].ts < 60000) return cb(null, _cache[key].data);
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
var RUN_L42_TABLE = {};

RUN_L42_TABLE.bridge_volume_leaderboard = async function(a) {
  var limit = a.limit || 10;
  return new Promise(function(resolve) {
    _fetchJson(DEFILLAMA + '/bridges', function(err, data) {
      if (err || !data) return resolve({ tool: 'bridge_volume_leaderboard', error: String(err || 'no data'), fallback: true });
      var bridges = (data || []).slice(0, limit).map(function(b) {
        return {
          name: b.name,
          tvl_usd: b.tvl ? Math.round(b.tvl) : 0,
          vol24h_usd: b.volume24h ? Math.round(b.volume24h) : 0,
          vol7d_usd: b.volume7d ? Math.round(b.volume7d) : 0,
          chains: b.chains ? b.chains.slice(0, 5) : []
        };
      });
      resolve({ tool: 'bridge_volume_leaderboard', bridges: bridges, source: 'defillama', ts: new Date().toISOString() });
    });
  });
};

RUN_L42_TABLE.bridge_route_comparison = async function(a) {
  var from = (a.from_chain || 'ethereum').toLowerCase();
  var to = (a.to_chain || 'arbitrum').toLowerCase();
  var asset = a.asset || 'USDC';
  // Curated bridge options (static knowledge base)
  var routes = [
    { name: 'Canonical (Native)', fee_est_usd: 0, time_min: 12, trust: 'native', note: 'Native bridge, no smart contract risk' },
    { name: 'LayerZero', fee_est_usd: 0.01, time_min: 2, trust: 'medium', note: 'Cross-chain messaging, verify destination' },
    { name: 'Stargate', fee_est_usd: 0.005, time_min: 1, trust: 'medium', note: 'Fast, centralized oracle' },
    { name: 'Wormhole', fee_est_usd: 0.003, time_min: 3, trust: 'medium', note: 'Light-client based, check guardian set' },
    { name: 'Polygon zkEVM Bridge', fee_est_usd: 0.02, time_min: 15, trust: 'high', note: 'ZK-verified, higher cost' }
  ];
  // Filter by chain relevance
  var relevant = routes.filter(function(r) {
    if (from === 'ethereum' && to === 'base') return r.name.indexOf('Canonical') >= 0 || r.name.indexOf('LayerZero') >= 0;
    if (from === 'base' && to === 'ethereum') return r.name.indexOf('Canonical') >= 0;
    return true;
  });
  return {
    tool: 'bridge_route_comparison', from: from, to: to, asset: asset,
    routes: relevant,
    recommendation: relevant[0] ? relevant[0].name : 'Check DefiLlama for available bridges',
    note: 'Fee estimates are approximate; actual gas + bridge fee varies by block conditions',
    source: 'curated+defillama', ts: new Date().toISOString()
  };
};

RUN_L42_TABLE.l2_tvl_distribution = async function() {
  return new Promise(function(resolve) {
    _fetchJson(DEFILLAMA + '/v2/chains', function(err, data) {
      if (err || !Array.isArray(data)) return resolve({ tool: 'l2_tvl_distribution', error: String(err || 'no data'), fallback: true });
      var l2Chains = data.filter(function(c) {
        var name = (c.name || '').toLowerCase();
        return name.indexOf('l2') >= 0 || /arbitrum|optimism|base|zksync|scroll|linea|blast|manta/.test(name);
      }).map(function(c) {
        return { chain: c.name, tvl_usd: c.tvl ? Math.round(c.tvl) : 0 };
      }).sort(function(a, b) { return b.tvl_usd - a.tvl_usd; });
      var total = l2Chains.reduce(function(s, c) { return s + c.tvl_usd; }, 0);
      l2Chains.forEach(function(c) { c.share_pct = total > 0 ? Math.round(c.tvl_usd / total * 10000) / 100 : 0; });
      resolve({ tool: 'l2_tvl_distribution', total_l2_tvl_usd: total, chains: l2Chains.slice(0, 10), source: 'defillama', ts: new Date().toISOString() });
    });
  });
};

RUN_L42_TABLE.chain_cost_comparison = async function(a) {
  var action = a.action || 'swaptoken';
  var chains = a.chains || ['base', 'arbitrum', 'optimism', 'polygon'];
  // Approximate gas costs (updated periodically)
  var costs = {
    base:     { gas_gwei: 0.01, gas_units: 21000, fee_usd_approx: 0.0002, avg_block_time_s: 2, note: 'Cheapest L2' },
    arbitrum: { gas_gwei: 0.01, gas_units: 21000, fee_usd_approx: 0.001, avg_block_time_s: 1, note: 'Sub-second blocks' },
    optimism: { gas_gwei: 0.01, gas_units: 21000, fee_usd_approx: 0.0005, avg_block_time_s: 2, note: 'Fast finality' },
    polygon:  { gas_gwei: 30, gas_units: 21000, fee_usd_approx: 0.0001, avg_block_time_s: 2, note: 'Very low cost' },
    ethereum: { gas_gwei: 5, gas_units: 21000, fee_usd_approx: 0.5, avg_block_time_s: 12, note: 'Most expensive' }
  };
  var result = chains.map(function(c) {
    var cost = costs[c.toLowerCase()] || costs.ethereum;
    var multiplier = action === 'nft' ? 3 : action === 'deposit' ? 1.5 : 1;
    return {
      chain: c,
      gas_price_gwei: cost.gas_gwei,
      est_fee_usd: Math.round(cost.fee_usd_approx * multiplier * 10000) / 10000,
      avg_block_time_s: cost.avg_block_time_s,
      note: cost.note
    };
  }).sort(function(a, b) { return a.est_fee_usd - b.est_fee_usd; });
  return { tool: 'chain_cost_comparison', action: action, chains: result, source: 'curated', ts: new Date().toISOString() };
};

RUN_L42_TABLE.crosschain_asset_tracking = async function(a) {
  var asset = a.asset || 'USDC';
  return new Promise(function(resolve) {
    _fetchJson(DEFILLAMA + '/stablecoins?stablecoin=' + encodeURIComponent(asset), function(err, data) {
      if (err || !data) {
        // Fallback to general stablecoin data
        _fetchJson(DEFILLAMA + '/stablecoins', function(err2, data2) {
          if (err2 || !data2) return resolve({ tool: 'crosschain_asset_tracking', asset: asset, error: String(err2 || 'no data'), fallback: true });
          var all = data2;
          resolve({ tool: 'crosschain_asset_tracking', asset: asset, note: 'Per-chain breakdown not available, showing aggregate', data: all, source: 'defillama', ts: new Date().toISOString() });
        });
        return;
      }
      var result = (data.data || data).slice ? (data.data || data).slice(0, 5) : [data];
      resolve({ tool: 'crosschain_asset_tracking', asset: asset, chains: result, source: 'defillama', ts: new Date().toISOString() });
    });
  });
};

RUN_L42_TABLE.bridge_security_rating = async function(a) {
  var bridge = (a.bridge || '').toLowerCase();
  // Curated security knowledge
  var known = {
    stargate: { trust_level: 'medium', incidents: 0, note: 'Centralized oracle, low attack surface. No known exploits.' },
    layerzero: { trust_level: 'medium', incidents: 0, note: 'Cross-chain messaging via relayers. Check relayer decentralization.' },
    wormhole: { trust_level: 'medium-low', incidents: 2, note: 'Hacked in 2022 (~$320M). Guardian set is 5/9 BFT. Improved since.' },
    'canonical': { trust_level: 'high', incidents: 0, note: 'Native L2 bridges use shared sequencer. Lowest trust assumption.' },
    'polygon zkevm': { trust_level: 'high', incidents: 0, note: 'Zero-knowledge proof verification. Mathematically sound.' },
    'polygon pos': { trust_level: 'high', incidents: 0, note: 'Mature, battle-tested. Validator set is large.' },
    axon: { trust_level: 'high', incidents: 0, note: 'Axelar network, multi-sig validator set.' }
  };
  var found = known[bridge] || { trust_level: 'unknown', incidents: null, note: 'No security data. Research bridge docs + audit status before use.' };
  return { tool: 'bridge_security_rating', bridge: a.bridge, ...found, source: 'curated', ts: new Date().toISOString() };
};

// ── Export ────────────────────────────────────────────────────────────────
function runL42(name, args) {
  var fn = RUN_L42_TABLE[name];
  if (!fn) throw new Error('unknown level42 tool: ' + name);
  return fn(args || {});
}

module.exports = {
  L42_TOOLS: L42_TOOLS,
  runL42: runL42,
  PRICE_BY_TOOL: (function() {
    var m = {};
    L42_TOOLS.forEach(function(t) { m[t.name] = { usd: t._price || 0.10, atomic: Math.round((t._price || 0.10) * 1e6) }; });
    return m;
  })()
};

console.log('[level42-crosschain] loaded', L42_TOOLS.length, 'tools');
