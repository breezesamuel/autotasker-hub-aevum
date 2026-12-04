/**
 * utils-tools-level45-nft.js — NFT & COLLECTIBLES MARKET DATA
 *
 * NFT floor prices, volume leaders, rarity data via CoinGecko NFT API
 * and OpenSea (free tier). METADATA ONLY — never mints or trades.
 */
'use strict';

var https = require('https');
var L45_TOOLS = [];

function add(name, desc, props, required, price) {
  var obj = { type: 'object', properties: props || {} };
  if (required) obj.required = required;
  L45_TOOLS.push({ name: name, description: desc + ' ($' + price.toFixed(2) + ' USDC/call)', inputSchema: obj, _price: price });
}

// ── Tool Definitions ──────────────────────────────────────────────────────
add('nft_collection_stats', '[NFT] Collection floor/avg/volume + 7d change (CoinGecko NFT)',
  { collection_id: { type: 'string', description: 'CoinGecko NFT collection ID or slug' } },
  ['collection_id'], 0.05);

add('nft_volume_leaderboard', '[NFT] Top NFT collections by 24h/7d volume (CoinGecko)',
  { chain: { type: 'string', default: 'all', description: 'Chain filter: all, ethereum, solana, polygon, base' },
    limit: { type: 'integer', default: 15 } },
  [], 0.10);

add('nft_floor_tracker', '[NFT] Current floor price for a specific collection',
  { collection: { type: 'string', description: 'Collection name or CoinGecko ID' } },
  ['collection'], 0.05);

add('nft_rarity_estimate', '[NFT] Heuristic rarity score based on trait distribution',
  { collection: { type: 'string' },
    traits: { type: 'object', description: 'Trait name → value → supply count' } },
  ['collection', 'traits'], 0.15);

add('nft_market_sentiment', '[NFT] Aggregate NFT market sentiment: volume trend, floor drift, listing ratio',
  { chain: { type: 'string', default: 'ethereum' } },
  [], 0.20);

add('nft_new_collection_alerts', '[NFT] Recently launched collections with early trading volume',
  { chain: { type: 'string', default: 'all' },
    min_volume_usd: { type: 'number', default: 1000 } },
  [], 0.15);

// ── API Endpoints ────────────────────────────────────────────────────────
var COINGECKO_NFT = 'https://api.coingecko.com/api/nft3';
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
var RUN_L45_TABLE = {};

RUN_L45_TABLE.nft_collection_stats = async function(a) {
  var id = a.collection_id;
  return new Promise(function(resolve) {
    _fetchJson(COINGECKO_NFT + '/collections/' + id, function(err, data) {
      if (err || !data) return resolve({ tool: 'nft_collection_stats', collection: id, error: String(err || 'not found'), fallback: true });
      resolve({
        tool: 'nft_collection_stats', collection: id,
        name: data.name, floor_price_usd: data.floor_price,
        last_price_usd: data.last_price,
        volume24h_usd: data.volume24h, volume7d_usd: data.volume7d,
        volume30d_usd: data.volume30d,
        market_cap_usd: data.market_cap, total_supply: data.total_supply,
        floor_change_7d_pct: data.floor_price_change_percentage_7d || null,
        source: 'coingecko-nft', ts: new Date().toISOString()
      });
    });
  });
};

RUN_L45_TABLE.nft_volume_leaderboard = async function(a) {
  var chain = a.chain || 'all';
  var limit = a.limit || 15;
  var params = 'limit=' + Math.min(limit, 50);
  if (chain !== 'all') params += '&chain=' + chain;
  return new Promise(function(resolve) {
    _fetchJson(COINGECKO_NFT + '/collections?' + params + '&order=volume24h&sort=desc&filter=volume24h', function(err, data) {
      if (err || !data) return resolve({ tool: 'nft_volume_leaderboard', error: String(err || 'no data'), fallback: true });
      var collections = (data.collections || data).slice(0, limit).map(function(c) {
        return {
          name: c.name, collection_id: c.id,
          floor_usd: c.floor_price, volume24h_usd: c.volume24h,
          volume7d_usd: c.volume7d, change7d_pct: c.floor_price_change_percentage_7d || null
        };
      });
      resolve({ tool: 'nft_volume_leaderboard', chain: chain, collections: collections, source: 'coingecko-nft', ts: new Date().toISOString() });
    });
  });
};

RUN_L45_TABLE.nft_floor_tracker = async function(a) {
  var coll = a.collection;
  return new Promise(function(resolve) {
    _fetchJson(COINGECKO_NFT + '/collections/' + coll, function(err, data) {
      if (err || !data) return resolve({ tool: 'nft_floor_tracker', collection: coll, found: false, error: String(err || 'not found'), note: 'Use CoinGecko collection ID (search via /nft/collections)' });
      resolve({
        tool: 'nft_floor_tracker', collection: coll,
        floor_price_usd: data.floor_price,
        floor_change_24h: data.floor_price_change_percentage_24h || null,
        floor_change_7d: data.floor_price_change_percentage_7d || null,
        last_price_usd: data.last_price,
        source: 'coingecko-nft', ts: new Date().toISOString()
      });
    });
  });
};

RUN_L45_TABLE.nft_rarity_estimate = async function(a) {
  var coll = a.collection;
  var traits = a.traits || {};
  // HHI-based rarity: lower concentration = rarer
  var values = Object.values(traits);
  var total = values.reduce(function(s, v) { return s + (typeof v === 'number' ? v : 1); }, 0) || 1;
  var hhi = 0;
  values.forEach(function(v) {
    var share = (typeof v === 'number' ? v : 1) / total;
    hhi += share * share;
  });
  var rarityScore = Math.round((1 - hhi) * 100);
  return {
    tool: 'nft_rarity_estimate', collection: coll,
    traits_analyzed: values.length,
    total_supply_in_sample: total,
    hhi_index: Math.round(hhi * 10000) / 10000,
    rarity_score: rarityScore,
    rarity_grade: rarityScore >= 80 ? 'legendary' : rarityScore >= 60 ? 'epic' : rarityScore >= 40 ? 'rare' : 'common',
    note: 'HHI-based estimate. For exact trait rarity, query on-chain token data via Tatum or OpenSea',
    source: 'calculation', ts: new Date().toISOString()
  };
};

RUN_L45_TABLE.nft_market_sentiment = async function(a) {
  var chain = a.chain || 'ethereum';
  return new Promise(function(resolve) {
    _fetchJson(COINGECKO_NFT + '/collections?limit=20&order=volume7d&sort=desc', function(err, data) {
      if (err || !data) return resolve({ tool: 'nft_market_sentiment', error: String(err || 'no data'), fallback: true });
      var collections = data.collections || data;
      var totalVol7d = collections.reduce(function(s, c) { return s + (c.volume7d || 0); }, 0);
      var floorDrift = collections.filter(function(c) { return c.floor_price_change_percentage_7d; })
        .reduce(function(s, c) { return s + (c.floor_price_change_percentage_7d || 0); }, 0) / Math.max(1, collections.length);
      resolve({
        tool: 'nft_market_sentiment', chain: chain,
        total_volume7d_usd: Math.round(totalVol7d),
        avg_floor_drift_7d_pct: Math.round(floorDrift * 100) / 100,
        market_mood: floorDrift > 5 ? 'hot' : floorDrift > -5 ? 'neutral' : 'cold',
        source: 'coingecko-nft', ts: new Date().toISOString()
      });
    });
  });
};

RUN_L45_TABLE.nft_new_collection_alerts = async function(a) {
  var minVol = a.min_volume_usd || 1000;
  return new Promise(function(resolve) {
    _fetchJson(COINGECKO_NFT + '/collections?limit=30&order=created_at&sort=desc', function(err, data) {
      if (err || !data) return resolve({ tool: 'nft_new_collection_alerts', error: String(err || 'no data'), fallback: true });
      var fresh = (data.collections || data).filter(function(c) {
        return (c.volume24h || 0) >= minVol;
      }).slice(0, 10).map(function(c) {
        return { name: c.name, floor_usd: c.floor_price, volume24h_usd: c.volume24h, supply: c.total_supply };
      });
      resolve({ tool: 'nft_new_collection_alerts', min_volume: minVol, new_collections: fresh, source: 'coingecko-nft', ts: new Date().toISOString() });
    });
  });
};

// ── Export ────────────────────────────────────────────────────────────────
function runL45(name, args) {
  var fn = RUN_L45_TABLE[name];
  if (!fn) throw new Error('unknown level45 tool: ' + name);
  return fn(args || {});
}

module.exports = {
  L45_TOOLS: L45_TOOLS,
  runL45: runL45,
  PRICE_BY_TOOL: (function() {
    var m = {};
    L45_TOOLS.forEach(function(t) { m[t.name] = { usd: t._price || 0.10, atomic: Math.round((t._price || 0.10) * 1e6) }; });
    return m;
  })()
};

console.log('[level45-nft] loaded', L45_TOOLS.length, 'tools');
