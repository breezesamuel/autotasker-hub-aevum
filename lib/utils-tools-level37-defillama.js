/**
 * utils-tools-level37-defillama.js — DEFI PROTOCOL LIVE DATA (DefiLlama API)
 *
 * Real-time TVL, yields, protocol listings from DefiLlama (free, no key, unlimited).
 * METADATA ONLY — never interacts with DeFi protocols.
 */
'use strict';

var https = require('https');
var L37_TOOLS = [];

function add(name, desc, props, required, price) {
  var obj = { type: 'object', properties: props || {} };
  if (required) obj.required = required;
  L37_TOOLS.push({ name: name, description: desc + ' ($' + price.toFixed(2) + ' USDC/call)', inputSchema: obj, _price: price });
}

// ── Tool Definitions ──────────────────────────────────────────────────────
add('defi_tvl_leaderboard', '[DEFI-LIVE] Top protocols by TVL on a specific chain (DefiLlama)',
  { chain: { type: 'string', default: 'base', description: 'Chain: base, ethereum, arbitrum, optimism, polygon, solana' },
    limit: { type: 'integer', default: 15 } },
  [], 0.10);

add('defi_yield_search', '[DEFI-LIVE] Search current DeFi yield opportunities (APY, TVL, chain, pool)',
  { chain: { type: 'string', default: 'base' },
    min_apy_pct: { type: 'number', default: 1 },
    max_apy_pct: { type: 'number', default: 100 },
    search: { type: 'string', description: 'Filter by project name or symbol' },
    limit: { type: 'integer', default: 20 } },
  [], 0.15);

add('defi_protocol_status', '[DEFI-LIVE] Current status and metrics for a specific DeFi protocol',
  { protocol: { type: 'string', description: 'Protocol name or DefiLlama slug, e.g. "aave-v3", "uniswap-v3"' } },
  ['protocol'], 0.05);

add('defi_category_breakdown', '[DEFI-LIVE] TVL distribution by DeFi category (Lending, AMM, Stablecoins, etc.)',
  { chain: { type: 'string', description: 'Optional chain filter' } },
  [], 0.10);

add('defi_anomalous_volume_detector', '[DEFI-LIVE] Detect protocols with unusual volume spikes or TVL drops',
  { chain: { type: 'string', default: 'base' },
    tvl_drop_pct: { type: 'number', default: 20, description: 'Flag if TVL dropped more than X% in 24h' } },
  [], 0.20);

// ── HTTP Helper ────────────────────────────────────────────────────────────
var DEFILLAMA_BASE = 'https://api.defillama.com';
var _cache = {};

function dlFetch(path, cb) {
  var url = DEFILLAMA_BASE + path;
  var cacheKey = path;
  if (_cache[cacheKey] && Date.now() - _cache[cacheKey].ts < 60000) {
    return cb(null, _cache[cacheKey].data);
  }
  https.get(url, { timeout: 15000 }, function(res) {
    var body = '';
    res.on('data', function(chunk) { body += chunk; });
    res.on('end', function() {
      try {
        var data = JSON.parse(body);
        _cache[cacheKey] = { ts: Date.now(), data: data };
        cb(null, data);
      } catch(e) { cb(e, null); }
    });
  }).on('error', function(err) { cb(err, null); });
}

// ── Handler Table ─────────────────────────────────────────────────────────
var RUN_L37_TABLE = {};

RUN_L37_TABLE.defi_tvl_leaderboard = async function(a) {
  var chain = (a.chain || 'base').toLowerCase();
  var limit = a.limit || 15;
  return new Promise(function(resolve) {
    dlFetch('/protocols', function(err, data) {
      if (err || !data) return resolve({ tool: 'defi_tvl_leaderboard', error: String(err || 'no data'), fallback: true });
      var protocols = (data.protocols || []).filter(function(p) {
        var chains = p.chains || [];
        if (chain === 'all') return true;
        return chains.some(function(c) { return c.toLowerCase() === chain; });
      }).sort(function(a, b) {
        var aTvl = a.tvl || {};
        var bTvl = b.tvl || {};
        var aVal = aTvl[chain] || aTvl[chain.toUpperCase()] || aTvl['Base'] || aTvl['base'] || 0;
        var bVal = bTvl[chain] || bTvl[chain.toUpperCase()] || bTvl['Base'] || bTvl['base'] || 0;
        return bVal - aVal;
      }).slice(0, limit).map(function(p) {
        var tvl = p.tvl || {};
        var tvlVal = tvl[chain] || tvl[chain.toUpperCase()] || tvl['Base'] || tvl['base'] || (p.tvl && p.tvl['Ethereum']) || 0;
        return {
          name: p.name, slug: p.slug, category: p.category,
          tvl_usd: Math.round(tvlVal),
          chains: (p.chains || []).slice(0, 5),
          description: (p.description || '').slice(0, 120)
        };
      });
      resolve({ tool: 'defi_tvl_leaderboard', chain: chain, protocols: protocols, source: 'defillama', ts: new Date().toISOString() });
    });
  });
};

RUN_L37_TABLE.defi_yield_search = async function(a) {
  var chain = a.chain || 'base';
  var minApy = a.min_apy_pct || 1;
  var maxApy = a.max_apy_pct || 100;
  var search = (a.search || '').toLowerCase();
  var limit = a.limit || 20;
  return new Promise(function(resolve) {
    dlFetch('/yields?chain=' + chain + '&limit=100', function(err, data) {
      if (err || !data) return resolve({ tool: 'defi_yield_search', error: String(err || 'no data'), fallback: true });
      var pools = (data.data || []).filter(function(p) {
        var apy = p.apy || 0;
        if (apy < minApy || apy > maxApy) return false;
        if (search && !(p.project && p.project.toLowerCase().indexOf(search) >= 0) && !(p.symbol && p.symbol.toLowerCase().indexOf(search) >= 0)) return false;
        return true;
      }).slice(0, limit).map(function(p) {
        return {
          project: p.project, chain: p.chain, symbol: p.symbol,
          apy_pct: Math.round((p.apy || 0) * 100) / 100,
          apy_base_pct: p.apyBase !== undefined ? Math.round(p.apyBase * 100) / 100 : null,
          apy_reward_pct: p.apyReward !== undefined ? Math.round(p.apyReward * 100) / 100 : null,
          tvl_usd: Math.round(p.tvlUsd || 0),
          stablecoin: p.stablecoin || false,
          il_risk: p.ilRisk || 'no'
        };
      }).sort(function(a, b) { return b.apy_pct - a.apy_pct; });
      resolve({ tool: 'defi_yield_search', chain: chain, results: pools.length, pools: pools, source: 'defillama', ts: new Date().toISOString() });
    });
  });
};

RUN_L37_TABLE.defi_protocol_status = async function(a) {
  var proto = (a.protocol || '').toLowerCase();
  return new Promise(function(resolve) {
    dlFetch('/protocols', function(err, data) {
      if (err || !data) return resolve({ tool: 'defi_protocol_status', error: String(err || 'no data'), fallback: true });
      var found = (data.protocols || []).filter(function(p) {
        return p.slug === proto || p.name.toLowerCase() === proto || (p.slug && p.slug.indexOf(proto) >= 0);
      })[0];
      if (!found) {
        // Try searching by name substring
        var matches = (data.protocols || []).filter(function(p) {
          return p.name && p.name.toLowerCase().indexOf(proto) >= 0;
        }).slice(0, 5);
        return resolve({ tool: 'defi_protocol_status', query: a.protocol, found: false, candidates: matches.map(function(m) { return { name: m.name, slug: m.slug, category: m.category }; }) });
      }
      resolve({
        tool: 'defi_protocol_status',
        name: found.name, slug: found.slug, category: found.category,
        chains: found.chains || [],
        tvl: found.tvl || {},
        description: (found.description || '').slice(0, 200),
        source: 'defillama', ts: new Date().toISOString()
      });
    });
  });
};

RUN_L37_TABLE.defi_category_breakdown = async function(a) {
  var chain = a.chain;
  return new Promise(function(resolve) {
    dlFetch('/protocols', function(err, data) {
      if (err || !data) return resolve({ tool: 'defi_category_breakdown', error: String(err || 'no data'), fallback: true });
      var byCat = {};
      (data.protocols || []).forEach(function(p) {
        var cat = p.category || 'Uncategorized';
        var tvl = 0;
        if (p.tvl) {
          if (chain) {
            var c = chain.toLowerCase();
            tvl = p.tvl[c] || p.tvl[chain] || 0;
          } else {
            Object.keys(p.tvl).forEach(function(k) { tvl += p.tvl[k] || 0; });
          }
        }
        byCat[cat] = (byCat[cat] || 0) + tvl;
      });
      var sorted = Object.keys(byCat).map(function(k) { return { category: k, tvl_usd: Math.round(byCat[k]) }; }).sort(function(a, b) { return b.tvl_usd - a.tvl_usd; }).slice(0, 15);
      resolve({ tool: 'defi_category_breakdown', chain: chain || 'all', categories: sorted, source: 'defillama', ts: new Date().toISOString() });
    });
  });
};

RUN_L37_TABLE.defi_anomalous_volume_detector = async function(a) {
  var chain = a.chain || 'base';
  var threshold = a.tvl_drop_pct || 20;
  return new Promise(function(resolve) {
    dlFetch('/protocols', function(err, data) {
      if (err || !data) return resolve({ tool: 'defi_anomalous_volume_detector', error: String(err || 'no data'), fallback: true });
      var alerts = (data.protocols || []).filter(function(p) {
        if (!p.tvl) return false;
        var tvlVal = p.tvl[chain] || p.tvl[chain.toUpperCase()] || 0;
        if (tvlVal < 100000) return false; // skip protocols with < $100K TVL
        // Use TVL change if available
        var tvlChange = p.tvlChange1d !== undefined ? p.tvlChange1d : null;
        if (tvlChange === null) return false;
        return tvlChange <= -threshold; // TVL dropped by threshold %
      }).map(function(p) {
        return {
          name: p.name, category: p.category,
          tvl_change_pct: p.tvlChange1d,
          tvl_usd: p.tvl[chain] || p.tvl[chain.toUpperCase()] || 0,
          risk_level: (p.tvlChange1d || 0) <= -50 ? 'critical' : 'warning'
        };
      }).sort(function(a, b) { return a.tvl_change_pct - b.tvl_change_pct; }).slice(0, 10);
      resolve({ tool: 'defi_anomalous_volume_detector', chain: chain, threshold_pct: threshold, anomalies_detected: alerts.length, alerts: alerts, source: 'defillama', ts: new Date().toISOString() });
    });
  });
};

// ── Export ────────────────────────────────────────────────────────────────
function runL37(name, args) {
  var fn = RUN_L37_TABLE[name];
  if (!fn) throw new Error('unknown level37 tool: ' + name);
  return fn(args || {});
}

module.exports = {
  L37_TOOLS: L37_TOOLS,
  runL37: runL37,
  PRICE_BY_TOOL: (function() {
    var m = {};
    L37_TOOLS.forEach(function(t) { m[t.name] = { usd: t._price || 0.10, atomic: Math.round((t._price || 0.10) * 1e6) }; });
    return m;
  })()
};

console.log('[level37-defillama] loaded', L37_TOOLS.length, 'tools');
