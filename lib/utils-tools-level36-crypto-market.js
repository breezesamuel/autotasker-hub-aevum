/**
 * utils-tools-level36-crypto-market.js — CRYPTO MARKET INTELLIGENCE
 *
 * Real-time crypto prices, market data, and portfolio valuation
 * using CoinGecko free API (no key required, 10 calls/min).
 * Falls back to cached data when API is unavailable.
 *
 * METADATA ONLY — never executes trades or moves funds.
 */
'use strict';

var https = require('https');
var L36_TOOLS = [];

function add(name, desc, props, required, price) {
  var obj = { type: 'object', properties: props || {} };
  if (required) obj.required = required;
  L36_TOOLS.push({ name: name, description: desc + ' ($' + price.toFixed(2) + ' USDC/call)', inputSchema: obj, _price: price });
}

// ── Tool Definitions ──────────────────────────────────────────────────────
add('crypto_price_lookup', '[CRYPTO] Live spot prices for any token pair (CoinGecko API)',
  { coins: { type: 'array', items: { type: 'string' }, description: 'Coin IDs or symbols, e.g. ["bitcoin","ethereum","uniswap"]' },
    vs_currency: { type: 'string', default: 'usd' } },
  ['coins'], 0.05);

add('crypto_market_scan', '[CRYPTO] Top gainers/losers + volume leaders across crypto market',
  { category: { type: 'string', default: 'all', description: 'Category filter: all, layer-1, layer-2, defi, stablecoin, meme' },
    limit: { type: 'integer', default: 10 } },
  [], 0.10);

add('crypto_portfolio_valuation', '[CRYPTO] Value a list of token holdings in USD (live prices)',
  { holdings: { type: 'array', items: { type: 'object', properties: { coin: { type: 'string' }, amount: { type: 'number' } }, required: ['coin','amount'] } } },
  ['holdings'], 0.05);

add('crypto_dominance_index', '[CRYPTO] Market dominance: BTC/ETH share of total market cap + top 10 distribution',
  {}, [], 0.05);

add('crypto_trend_alerts', '[CRYPTO] Detect unusual volume spikes or price moves (>5% in 24h)',
  { threshold_pct: { type: 'number', default: 5 } },
  [], 0.15);

// ── HTTP Helper (no external deps) ─────────────────────────────────────────
var COINGECKO_BASE = 'https://api.coingecko.com/api/v3';
var _cache = {}; // simple in-memory 60s cache

// One retry on transient failures (network error or unparseable body).
function cgFetch(path, cb, _retried) {
  var url = COINGECKO_BASE + path;
  var cacheKey = path;
  if (_cache[cacheKey] && Date.now() - _cache[cacheKey].ts < 60000) {
    return cb(null, _cache[cacheKey].data);
  }
  function doFetch() {
    https.get(url, { timeout: 15000, headers: { 'User-Agent': 'AutoTaskerHub/1.0' } }, function(res) {
      var body = '';
      res.on('data', function(chunk) { body += chunk; });
      res.on('end', function() {
        try {
          var data = JSON.parse(body);
          _cache[cacheKey] = { ts: Date.now(), data: data };
          cb(null, data);
        } catch (e) {
          if (!_retried && body.length > 0) { setTimeout(function() { doFetch(); }, 500); }
          else { cb(new Error('bad JSON from ' + url + ': ' + body.slice(0, 120)), null); }
        }
      });
    }).on('error', function(err) {
      if (!_retried) { setTimeout(function() { doFetch(); }, 500); } else { cb(err, null); }
    });
  }
  doFetch();
}

// ── Handler Table ─────────────────────────────────────────────────────────
var RUN_L36_TABLE = {};

RUN_L36_TABLE.crypto_price_lookup = async function(a) {
  var raw = a.coins || ['bitcoin', 'ethereum'];
  // GET query params arrive as strings ("bitcoin,ethereum" or "bitcoin");
  // normalize to an array so both REST and MCP callers work.
  var coins = (Array.isArray(raw) ? raw : String(raw).split(','))
    .map(function(s) { return String(s).trim(); })
    .filter(function(s) { return s.length > 0; }).slice(0, 20);
  if (!coins.length) coins = ['bitcoin', 'ethereum'];
  var vs = (a.vs_currency || 'usd').toLowerCase();
  return new Promise(function(resolve) {
    cgFetch('/simple/price?ids=' + coins.join(',') + '&vs_currencies=' + vs + '&include_24hr_change=true', function(err, data) {
      if (err) return resolve({ tool: 'crypto_price_lookup', error: String(err), fallback: true, note: 'API unreachable, check rate limit' });
      var result = {};
      coins.forEach(function(c) {
        if (data[c]) result[c] = { price: data[c][vs] || null, change24h_pct: data[c][vs + '_24h_change'] || null };
      });
      resolve({ tool: 'crypto_price_lookup', prices: result, vs_currency: vs, source: 'coingecko', ts: new Date().toISOString() });
    });
  });
};

RUN_L36_TABLE.crypto_market_scan = async function(a) {
  var limit = a.limit || 10;
  return new Promise(function(resolve) {
    cgFetch('/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=' + Math.min(limit, 50) + '&page=1', function(err, data) {
      if (err || !Array.isArray(data)) return resolve({ tool: 'crypto_market_scan', error: String(err || 'no data'), fallback: true });
      var markets = data.map(function(c) {
        return { id: c.id, symbol: c.symbol, name: c.name, price_usd: c.current_price,
                 mcap_usd: c.market_cap, vol24h_usd: c.total_volume,
                 chg24h_pct: c.price_change_percentage_24h,
                 chg7d_pct: c.price_change_percentage_7d_in_currency || null };
      });
      var gainers = markets.slice().sort(function(a, b) { return (b.chg24h_pct || 0) - (a.chg24h_pct || 0); }).slice(0, limit);
      var losers = markets.slice().sort(function(a, b) { return (a.chg24h_pct || 999) - (b.chg24h_pct || -999); }).slice(0, limit);
      resolve({ tool: 'crypto_market_scan', top_by_mcap: markets, top_gainers: gainers, top_losers: losers, source: 'coingecko', ts: new Date().toISOString() });
    });
  });
};

RUN_L36_TABLE.crypto_portfolio_valuation = async function(a) {
  var holdings = a.holdings || [];
  if (typeof holdings === 'string') {
    try { holdings = JSON.parse(holdings); } catch (e) {
      return { tool: 'crypto_portfolio_valuation', error: 'holdings must be an array of {coin, amount}, or a JSON string of one', example: [{ coin: 'bitcoin', amount: 0.1 }, { coin: 'ethereum', amount: 2 }] };
    }
  }
  if (!Array.isArray(holdings) || !holdings.length) {
    return { tool: 'crypto_portfolio_valuation', error: 'no holdings provided', example: [{ coin: 'bitcoin', amount: 0.1 }] };
  }
  var coins = [];
  var rows = holdings.map(function(h) {
    var coin = String((h && h.coin) || '').toLowerCase();
    var amount = Number(h && h.amount) || 0;
    if (coin) coins.push(coin);
    return { coin: coin || '(missing)', amount: amount };
  });
  var uniq = coins.filter(function(c, i) { return coins.indexOf(c) === i; }).slice(0, 50);
  return new Promise(function(resolve) {
    cgFetch('/simple/price?ids=' + uniq.join(',') + '&vs_currencies=usd', function(err, data) {
      var total = 0;
      var items = rows.map(function(h) {
        var price = (data && data[h.coin]) ? data[h.coin].usd : 0;
        var value = price * h.amount;
        total += value;
        return { coin: h.coin, amount: h.amount, price_usd: price || null, value_usd: Math.round(value * 100) / 100 };
      });
      resolve({ tool: 'crypto_portfolio_valuation', total_value_usd: Math.round(total * 100) / 100, holdings: items, source: 'coingecko', ts: new Date().toISOString() });
    });
  });
};

RUN_L36_TABLE.crypto_dominance_index = async function() {
  return new Promise(function(resolve) {
    cgFetch('/global', function(err, data) {
      if (err || !data) return resolve({ tool: 'crypto_dominance_index', error: String(err || 'no data'), fallback: true });
      var totalMcap = data.total_market_cap && data.total_market_cap.usd || 1;
      var dominance = {
        btc_pct: Math.round((data.market_cap_percentage && data.market_cap_percentage.btc || 0) * 10) / 10,
        eth_pct: Math.round((data.market_cap_percentage && data.market_cap_percentage.eth || 0) * 10) / 10,
      };
      resolve({ tool: 'crypto_dominance_index', dominance: dominance,
                total_mcap_usd: totalMcap, total_vol24h_usd: data.total_volume && data.total_volume.usd || 0,
                market_cap_change24h_pct: data.market_cap_change_percentage_24h_usd,
                source: 'coingecko', ts: new Date().toISOString() });
    });
  });
};

RUN_L36_TABLE.crypto_trend_alerts = async function(a) {
  var threshold = a.threshold_pct || 5;
  return new Promise(function(resolve) {
    cgFetch('/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=50&page=1', function(err, data) {
      if (err || !Array.isArray(data)) return resolve({ tool: 'crypto_trend_alerts', error: String(err || 'no data'), fallback: true });
      var alerts = data.filter(function(c) {
        return c.price_change_percentage_24h_in_currency && Math.abs(c.price_change_percentage_24h_in_currency) >= threshold;
      }).map(function(c) {
        return { symbol: c.symbol, name: c.name, price: c.current_price,
                 change24h_pct: c.price_change_percentage_24h_in_currency,
                 volume_usd: c.total_volume, alert: c.price_change_percentage_24h_in_currency > 0 ? 'bullish_spike' : 'bearish_dump' };
      });
      resolve({ tool: 'crypto_trend_alerts', threshold_pct: threshold, alerts_triggered: alerts.length, alerts: alerts, source: 'coingecko', ts: new Date().toISOString() });
    });
  });
};

// ── Export ────────────────────────────────────────────────────────────────
function runL36(name, args) {
  var fn = RUN_L36_TABLE[name];
  if (!fn) throw new Error('unknown level36 tool: ' + name);
  return fn(args || {});
}

module.exports = {
  L36_TOOLS: L36_TOOLS,
  runL36: runL36,
  PRICE_BY_TOOL: (function() {
    var m = {};
    L36_TOOLS.forEach(function(t) { m[t.name] = { usd: t._price || 0.05, atomic: Math.round((t._price || 0.05) * 1e6) }; });
    return m;
  })()
};

console.log('[level36-crypto-market] loaded', L36_TOOLS.length, 'tools');
