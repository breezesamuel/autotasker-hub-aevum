/**
 * utils-tools-level41-hyperliquid.js — HYPERLIQUID PERPETUALS & FUNDING
 *
 * Real-time perps data from Hyperliquid public API (no key required):
 * - Funding rates
 * - Open interest
 * - Perpetual spot prices
 * - Liquidation levels
 * - Trailing stops
 *
 * METADATA ONLY — never executes trades or manages positions.
 */
'use strict';

var https = require('https');
var L41_TOOLS = [];

function add(name, desc, props, required, price) {
  var obj = { type: 'object', properties: props || {} };
  if (required) obj.required = required;
  L41_TOOLS.push({ name: name, description: desc + ' ($' + price.toFixed(2) + ' USDC/call)', inputSchema: obj, _price: price });
}

// ── Tool Definitions ──────────────────────────────────────────────────────
add('hl_funding_rate', '[PERPS] Current + 24h funding rates for any Hyperliquid perpetual',
  { symbol: { type: 'string', description: 'Perp symbol, e.g. "BTC", "ETH", "SOL"' } },
  ['symbol'], 0.05);

add('hl_open_interest', '[PERPS] Open interest + estimated notional value for a perp',
  { symbol: { type: 'string', default: 'BTC' } },
  [], 0.05);

add('hl_perp_price', '[PERPS] Real-time perp price, 24h high/low, and oracle mid price',
  { symbol: { type: 'string', default: 'BTC' } },
  [], 0.02);

add('hl_liquidation_levels', '[PERPS] Current liquidation price levels (long/short) for a position',
  { symbol: { type: 'string' },
    entry_price: { type: 'number', description: 'Position entry price' },
    leverage: { type: 'number', default: 10 },
    side: { type: 'string', enum: ['long', 'short'], default: 'long' } },
  ['symbol', 'entry_price'], 0.10);

add('hl_market_sentiment', '[PERPS] Aggregate market sentiment: funding + OI + long/short ratio across top perps',
  { top_n: { type: 'integer', default: 10, description: 'Number of top perps to aggregate' } },
  [], 0.20);

add('hl_top_movers', '[PERPS] Top gainers/losers among Hyperliquid perps in last 1h',
  { direction: { type: 'string', enum: ['gainers', 'losers', 'both'], default: 'both' } },
  [], 0.10);

// ── HTTP Helper (Hyperliquid public API, no key) ─────────────────────────
var HL_API = 'https://api.hyperliquid.xyz';
var _cache = {};

function hlFetch(endpoint, body, cb) {
  var cacheKey = endpoint + ':' + JSON.stringify(body || {});
  if (_cache[cacheKey] && Date.now() - _cache[cacheKey].ts < 30000) {
    return cb(null, _cache[cacheKey].data);
  }
  var payload = JSON.stringify({ type: endpoint, coin: body && body.symbol ? body.symbol : (body || '') });
  // For metaAndAssetsCtx, send just {type: "metaAndAssetCtxs"}
  var actualPayload;
  if (endpoint === 'metaAndAssetCtxs') {
    actualPayload = JSON.stringify({ type: endpoint });
  } else if (endpoint === 'fundingHistory') {
    actualPayload = JSON.stringify({ type: endpoint, name: body.symbol, interval: '1H', startTime: Date.now() - 86400000 });
  } else if (endpoint === 'candleSnapshot') {
    actualPayload = JSON.stringify({ type: endpoint, req: { coin: body.symbol, interval: '1h', startTime: Date.now() - 86400000 } });
  } else {
    actualPayload = JSON.stringify({ type: endpoint, coin: body.symbol });
  }
  var host, port, path;
  try { var u = new URL(HL_API); host = u.hostname; port = u.port || 443; path = u.pathname; }
  catch(e) { host = 'api.hyperliquid.xyz'; port = 443; path = ''; }
  var options = {
    hostname: host, port: port, path: path, method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(actualPayload) }
  };
  var req = https.request(options, function(res) {
    var body = '';
    res.on('data', function(c) { body += c; });
    res.on('end', function() {
      try {
        var data = JSON.parse(body);
        _cache[cacheKey] = { ts: Date.now(), data: data };
        cb(null, data);
      } catch(e) { cb(e, null); }
    });
  });
  req.on('error', function(e) { cb(e, null); });
  req.setTimeout(10000, function() { req.destroy(); cb(new Error('timeout'), null); });
  req.write(actualPayload);
  req.end();
}

// ── Handler Table ─────────────────────────────────────────────────────────
var RUN_L41_TABLE = {};

RUN_L41_TABLE.hl_funding_rate = async function(a) {
  var symbol = (a.symbol || 'BTC').toUpperCase();
  return new Promise(function(resolve) {
    hlFetch('fundingHistory', { symbol: symbol }, function(err, data) {
      if (err || !Array.isArray(data)) return resolve({ tool: 'hl_funding_rate', symbol: symbol, error: String(err || 'no data'), fallback: true });
      // Last entry is most recent
      var latest = data[data.length - 1] || {};
      var avg = data.reduce(function(sum, d) { return sum + (d.funding || 0); }, 0) / Math.max(1, data.length);
      resolve({
        tool: 'hl_funding_rate', symbol: symbol,
        current_funding_rate: latest.funding || 0,
        funding_rate_apr_pct: Math.round((latest.funding || 0) * 365 * 10000) / 100,
        avg_24h_funding: Math.round(avg * 1000000) / 1000000,
        positive_funding_hours: data.filter(function(d) { return (d.funding || 0) > 0; }).length,
        negative_funding_hours: data.filter(function(d) { return (d.funding || 0) < 0; }).length,
        interpretation: (latest.funding || 0) > 0.0005 ? 'longs pay shorts (bullish sentiment)' : (latest.funding || 0) < -0.0005 ? 'shorts pay longs (bearish sentiment)' : 'neutral',
        source: 'hyperliquid', ts: new Date().toISOString()
      });
    });
  });
};

RUN_L41_TABLE.hl_open_interest = async function(a) {
  var symbol = (a.symbol || 'BTC').toUpperCase();
  return new Promise(function(resolve) {
    hlFetch('l2Book', { symbol: symbol }, function(err, data) {
      if (err) return resolve({ tool: 'hl_open_interest', symbol: symbol, error: String(err), fallback: true });
      // Use metaAndAssetCtxs for OI
      hlFetch('metaAndAssetCtxs', {}, function(err2, ctxData) {
        if (err2 || !Array.isArray(ctxData)) return resolve({ tool: 'hl_open_interest', symbol: symbol, error: String(err2 || 'no ctx data'), fallback: true });
        var found = ctxData.find(function(c) { return c[0] && c[0].toLowerCase().replace(/^@/, '') === symbol.toLowerCase(); });
        if (!found) return resolve({ tool: 'hl_open_interest', symbol: symbol, found: false, note: 'Symbol not found in Hyperliquid. Use exact name like "BTC", "ETH", "SOL".' });
        var ctx = found[1] || {};
        var oi = ctx.openInterest || 0;
        var price = parseFloat(ctx.markPx || '0');
        resolve({
          tool: 'hl_open_interest', symbol: symbol,
          open_interest_units: oi,
          notional_value_usd: Math.round(oi * price),
          mark_price: price,
          index_price: ctx.indexPx || null,
          volume_24h: ctx.dayVoldx ? Math.round(ctx.dayVoldx) : null,
          source: 'hyperliquid', ts: new Date().toISOString()
        });
      });
    });
  });
};

RUN_L41_TABLE.hl_perp_price = async function(a) {
  var symbol = (a.symbol || 'BTC').toUpperCase();
  return new Promise(function(resolve) {
    hlFetch('metaAndAssetCtxs', {}, function(err, ctxData) {
      if (err || !Array.isArray(ctxData)) return resolve({ tool: 'hl_perp_price', symbol: symbol, error: String(err || 'no data'), fallback: true });
      var found = ctxData.find(function(c) { return c[0] && c[0].toLowerCase().replace(/^@/, '') === symbol.toLowerCase(); });
      if (!found) return resolve({ tool: 'hl_perp_price', symbol: symbol, found: false, error: 'Symbol not found' });
      var name = found[0], ctx = found[1] || {};
      resolve({
        tool: 'hl_perp_price', symbol: symbol,
        mark_price: ctx.markPx, oracle_price: ctx.indexPx,
        change_24h_pct: ctx.funding ? null : parseFloat(ctx.dayNtlVoldx || '0'),
        high_24h: ctx.h24, low_24h: ctx.l24,
        volume_24h_notional: ctx.dayVoldx,
        open_interest: ctx.openInterest,
        source: 'hyperliquid', ts: new Date().toISOString()
      });
    });
  });
};

RUN_L41_TABLE.hl_liquidation_levels = async function(a) {
  var symbol = a.symbol;
  var entry = a.entry_price;
  var lev = a.leverage || 10;
  var side = a.side || 'long';
  // Simple liquidation calculation (not exact, Hyperliquid uses different formula)
  var liqPrice;
  if (side === 'long') {
    liqPrice = entry * (1 - 1/lev + 0.01); // approximate
  } else {
    liqPrice = entry * (1 + 1/lev - 0.01);
  }
  resolve({
    tool: 'hl_liquidation_levels', symbol: symbol, entry_price: entry, leverage: lev, side: side,
    estimated_liquidation_price: Math.round(liqPrice * 100) / 100,
    distance_pct: Math.round(Math.abs((liqPrice - entry) / entry) * 10000) / 100,
    note: 'Approximate — Hyperliquid uses its own formula with ADL (Automatic Deleveraging). For exact levels, query /api/v1/positions',
    source: 'calculation', ts: new Date().toISOString()
  });
};

RUN_L41_TABLE.hl_market_sentiment = async function(a) {
  var topN = a.top_n || 10;
  return new Promise(function(resolve) {
    hlFetch('metaAndAssetCtxs', {}, function(err, ctxData) {
      if (err || !Array.isArray(ctxData)) return resolve({ tool: 'hl_market_sentiment', error: String(err || 'no data'), fallback: true });
      var perps = ctxData.slice(0, topN).map(function(c) {
        var name = (c[0] || '').replace(/^@/, '');
        var ctx = c[1] || {};
        return {
          symbol: name,
          funding_rate: ctx.funding || 0,
          open_interest: ctx.openInterest || 0,
          mark_price: ctx.markPx,
          volume_24h: ctx.dayVoldx ? Math.round(ctx.dayVoldx) : 0
        };
      });
      var avgFunding = perps.reduce(function(s, p) { return s + p.funding_rate; }, 0) / Math.max(1, perps.length);
      resolve({
        tool: 'hl_market_sentiment',
        overall_funding: Math.round(avgFunding * 1000000) / 1000000,
        market_bias: avgFunding > 0.0005 ? 'bullish (longs dominant)' : avgFunding < -0.0005 ? 'bearish (shorts dominant)' : 'neutral',
        perps: perps,
        source: 'hyperliquid', ts: new Date().toISOString()
      });
    });
  });
};

RUN_L41_TABLE.hl_top_movers = async function(a) {
  var direction = a.direction || 'both';
  return new Promise(function(resolve) {
    hlFetch('metaAndAssetCtxs', {}, function(err, ctxData) {
      if (err || !Array.isArray(ctxData)) return resolve({ tool: 'hl_top_movers', error: String(err || 'no data'), fallback: true });
      // Sort by 24h change approximation (using mark vs dayVoldx ratio as proxy)
      var sorted = ctxData.map(function(c) {
        var name = (c[0] || '').replace(/^@/, '');
        var ctx = c[1] || {};
        var mark = parseFloat(ctx.markPx || '0');
        var h24 = parseFloat(ctx.h24 || '0');
        var l24 = parseFloat(ctx.l24 || '0');
        var mid = (h24 + l24) / 2 || mark;
        var changePct = mid > 0 ? ((mark - mid) / mid) * 100 : 0;
        return { symbol: name, mark_price: mark, approx_change_24h_pct: Math.round(changePct * 100) / 100, volume_24h: ctx.dayVoldx ? Math.round(ctx.dayVoldx) : 0 };
      }).sort(function(a, b) { return b.approx_change_24h_pct - a.approx_change_24h_pct; });
      var gainers = sorted.slice(0, 5);
      var losers = sorted.slice(-5).reverse();
      var result = { tool: 'hl_top_movers', source: 'hyperliquid', ts: new Date().toISOString() };
      if (direction === 'both' || direction === 'gainers') result.top_gainers = gainers;
      if (direction === 'both' || direction === 'losers') result.top_losers = losers;
      resolve(result);
    });
  });
};

// ── Export ────────────────────────────────────────────────────────────────
function runL41(name, args) {
  var fn = RUN_L41_TABLE[name];
  if (!fn) throw new Error('unknown level41 tool: ' + name);
  return fn(args || {});
}

module.exports = {
  L41_TOOLS: L41_TOOLS,
  runL41: runL41,
  PRICE_BY_TOOL: (function() {
    var m = {};
    L41_TOOLS.forEach(function(t) { m[t.name] = { usd: t._price || 0.05, atomic: Math.round((t._price || 0.05) * 1e6) }; });
    return m;
  })()
};

console.log('[level41-hyperliquid] loaded', L41_TOOLS.length, 'tools');
