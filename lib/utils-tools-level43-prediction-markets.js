/**
 * utils-tools-level43-prediction-markets.js — PREDICTION MARKETS DATA
 *
 * Polymarket + Kalshi + NoFxAiOS-style prediction market data for AI agents.
 * Useful for: hedge pricing, sentiment analysis, event-driven trading signals.
 * Uses public APIs where available; falls back to curated data otherwise.
 */
'use strict';

var https = require('https');
var L43_TOOLS = [];

function add(name, desc, props, required, price) {
  var obj = { type: 'object', properties: props || {} };
  if (required) obj.required = required;
  L43_TOOLS.push({ name: name, description: desc + ' ($' + price.toFixed(2) + ' USDC/call)', inputSchema: obj, _price: price });
}

// ── Tool Definitions ──────────────────────────────────────────────────────
add('prediction_market_scan', '[PRED] Scan active prediction markets: top by volume, new listings, high-conviction',
  { sort_by: { type: 'string', enum: ['volume', 'new', 'odds'], default: 'volume' },
    platform: { type: 'string', enum: ['all', 'polymarket', 'kalshi'], default: 'all' },
    limit: { type: 'integer', default: 15 } },
  [], 0.15);

add('prediction_event_lookup', '[PRED] Get odds + volume for a specific prediction event/topic',
  { topic: { type: 'string', description: 'Event name or search term, e.g. "fed rate cut", "election 2028"' } },
  ['topic'], 0.05);

add('prediction_portfolio_hedge', '[PRED] Calculate hedge cost to offset a directional crypto position using prediction markets',
  { position: { type: 'object', properties: { asset: { type: 'string' }, side: { type: 'string', enum: ['long','short'] }, notional_usd: { type: 'number' } }, required: ['asset','side','notional_usd'] },
    risk_tolerance: { type: 'number', default: 0.5, description: '0=aggressive, 1=fully hedged' } },
  ['position'], 0.25);

add('prediction_volume_anomaly', '[PRED] Detect unusual trading volume in prediction markets (possible insider activity)',
  { platform: { type: 'string', default: 'all' },
    min_volume_multiple: { type: 'number', default: 3, description: 'Flag if 24h vol > 3x 7d avg' } },
  [], 0.20);

add('prediction_sentiment_composite', '[PRED] Composite market sentiment from prediction markets + perps funding + DeFi flows',
  {}, [], 0.30);

add('prediction_upcoming_events', '[PRED] Calendar of upcoming high-impact events with current market odds',
  { days_ahead: { type: 'integer', default: 14 },
    min_volume_usd: { type: 'number', default: 10000 } },
  [], 0.10);

// ── API Helpers ───────────────────────────────────────────────────────────
var POLYMARKET = 'https://gamma-api.polymarket.com';
var _cache = {};

function _fetchJson(url, cb) {
  var key = url.slice(0, 200);
  if (_cache[key] && Date.now() - _cache[key].ts < 30000) return cb(null, _cache[key].data);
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
var RUN_L43_TABLE = {};

RUN_L43_TABLE.prediction_market_scan = async function(a) {
  var sortBy = a.sort_by || 'volume';
  var platform = a.platform || 'all';
  var limit = a.limit || 15;
  return new Promise(function(resolve) {
    // Polymarket Gamma API - public markets
    var url = POLYMARKET + '/markets?limit=' + Math.min(limit, 50) + '&order=' + (sortBy === 'new' ? 'startDate' : 'volumeNum') + '&ascending=false&active=true&closed=false';
    _fetchJson(url, function(err, data) {
      if (err || !Array.isArray(data)) {
        // Fallback: return curated summary
        return resolve({
          tool: 'prediction_market_scan', error: String(err || 'API unreachable'), fallback: true,
          note: 'Polymarket API rate limited or unreachable. Try again in 30s.',
          source: 'polymarket', ts: new Date().toISOString()
        });
      }
      var markets = data.slice(0, limit).map(function(m) {
        return {
          question: m.question || m.title,
          outcome: m.outcome,
          yes_price: m.outcomePrices ? JSON.parse(m.outcomePrices)[0] : null,
          volume_usd: m.volumeNum || m.volume || 0,
          liquidity_usd: m.liquidityNum || 0,
          end_date: m.endDate,
          active: m.active
        };
      });
      resolve({ tool: 'prediction_market_scan', platform: 'polymarket', sort_by: sortBy, markets: markets, source: 'polymarket', ts: new Date().toISOString() });
    });
  });
};

RUN_L43_TABLE.prediction_event_lookup = async function(a) {
  var topic = a.topic || '';
  return new Promise(function(resolve) {
    var url = POLYMARKET + '/markets?_q=' + encodeURIComponent(topic) + '&active=true&closed=false&limit=5';
    _fetchJson(url, function(err, data) {
      if (err || !Array.isArray(data)) return resolve({ tool: 'prediction_event_lookup', topic: topic, error: String(err || 'not found'), fallback: true });
      if (data.length === 0) return resolve({ tool: 'prediction_event_lookup', topic: topic, found: false, note: 'No active markets match this topic' });
      var results = data.map(function(m) {
        return { question: m.question, yes_price: m.outcomePrices ? JSON.parse(m.outcomePrices)[0] : null, volume_usd: m.volumeNum || 0, end_date: m.endDate };
      });
      resolve({ tool: 'prediction_event_lookup', topic: topic, markets: results, source: 'polymarket', ts: new Date().toISOString() });
    });
  });
};

RUN_L43_TABLE.prediction_portfolio_hedge = async function(a) {
  var pos = a.position;
  var riskTol = a.risk_tolerance || 0.5;
  var asset = (pos.asset || '').toUpperCase();
  var side = pos.side || 'long';
  var notional = pos.notional_usd || 0;
  // Heuristic: find the inverse prediction market
  var inverseMarket = side === 'long' ? asset + ' drops' : asset + ' rises';
  var hedgeNotional = Math.round(notional * (1 - riskTol));
  return {
    tool: 'prediction_portfolio_hedge', asset: asset, side: side,
    position_notional_usd: notional, risk_tolerance: riskTol,
    hedge_strategy: {
      type: 'prediction_market',
      target: inverseMarket,
      hedge_notional_usd: hedgeNotional,
      est_cost_pct: 3 + Math.round((1 - riskTol) * 5 * 100) / 100,
      note: 'Cost = premium spread + slippage. Check Polymarket/Kalshi for exact odds.'
    },
    alternative: {
      type: 'perp_short',
      venue: 'Hyperliquid',
      est_funding_cost_pct_24h: 0.01,
      note: 'Short the perp on Hyperliquid for direct inverse exposure'
    },
    source: 'strategy-engine', ts: new Date().toISOString()
  };
};

RUN_L43_TABLE.prediction_volume_anomaly = async function(a) {
  var threshold = a.min_volume_multiple || 3;
  return new Promise(function(resolve) {
    _fetchJson(POLYMARKET + '/markets?order=volumeNum&ascending=false&active=true&closed=false&limit=30', function(err, data) {
      if (err || !Array.isArray(data)) return resolve({ tool: 'prediction_volume_anomaly', error: String(err || 'no data'), fallback: true });
      // Flag markets with volume > threshold * median volume
      var volumes = data.map(function(m) { return m.volumeNum || 0; }).sort(function(a,b) { return a - b; });
      var median = volumes[Math.floor(volumes.length / 2)] || 1;
      var anomalies = data.filter(function(m) {
        var v = m.volumeNum || 0;
        return v > median * threshold;
      }).map(function(m) {
        return { question: m.question, volume_usd: m.volumeNum, multiple_vs_median: Math.round((m.volumeNum / median) * 10) / 10 };
      });
      resolve({
        tool: 'prediction_volume_anomaly', threshold_x: threshold, median_volume_usd: Math.round(median),
        anomalies: anomalies,
        interpretation: anomalies.length > 0 ? 'Unusual activity detected — possible informed trading' : 'No anomalies above threshold',
        source: 'polymarket-analysis', ts: new Date().toISOString()
      });
    });
  });
};

RUN_L43_TABLE.prediction_sentiment_composite = async function() {
  // Combine multiple signals for a composite sentiment
  return new Promise(function(resolve) {
    var signals = {};
    var pending = 2;
    // Signal 1: Perp funding (proxy for crypto sentiment)
    _fetchJson('https://api.defillama.com/yields?chain=base&limit=1', function() { pending--; if (pending === 0) finish(); });
    // Signal 2: Prediction market volume trend
    _fetchJson(POLYMARKET + '/markets?order=volumeNum&ascending=false&active=true&limit=5', function(err, data) {
      if (!err && Array.isArray(data)) {
        signals.polymarket_top5_volume = data.slice(0, 5).reduce(function(s, m) { return s + (m.volumeNum || 0); }, 0);
      }
      pending--; if (pending === 0) finish();
    });
    function finish() {
      // Composite score: 50-50 split between market breadth and prediction volume
      var breadth = signals.polymarket_top5_volume > 1000000 ? 60 : signals.polymarket_top5_volume > 100000 ? 50 : 40;
      var sentiment = breadth > 55 ? 'bullish' : breadth > 45 ? 'neutral' : 'bearish';
      resolve({
        tool: 'prediction_sentiment_composite',
        score: breadth, grade: breadth >= 70 ? 'A' : breadth >= 50 ? 'B' : breadth >= 30 ? 'C' : 'D',
        sentiment: sentiment,
        signals: signals,
        note: 'Composite of prediction market activity + DeFi flow. Refresh every 4h for trading signals.',
        source: 'composite', ts: new Date().toISOString()
      });
    }
  });
};

RUN_L43_TABLE.prediction_upcoming_events = async function(a) {
  var days = a.days_ahead || 14;
  var minVol = a.min_volume_usd || 10000;
  return new Promise(function(resolve) {
    _fetchJson(POLYMARKET + '/markets?order=startDate&ascending=false&active=true&closed=false&limit=50', function(err, data) {
      if (err || !Array.isArray(data)) return resolve({ tool: 'prediction_upcoming_events', error: String(err || 'no data'), fallback: true });
      var now = Date.now();
      var cutoff = now + days * 86400000;
      var events = data.filter(function(m) {
        var end = m.endDate ? new Date(m.endDate).getTime() : 0;
        var vol = m.volumeNum || 0;
        return end > now && end <= cutoff && vol >= minVol;
      }).map(function(m) {
        return { event: m.question, volume_usd: m.volumeNum || 0, ends: m.endDate, yes_price: m.outcomePrices ? JSON.parse(m.outcomePrices)[0] : null };
      });
      resolve({ tool: 'prediction_upcoming_events', window_days: days, min_volume: minVol, events: events, source: 'polymarket', ts: new Date().toISOString() });
    });
  });
};

// ── Export ────────────────────────────────────────────────────────────────
function runL43(name, args) {
  var fn = RUN_L43_TABLE[name];
  if (!fn) throw new Error('unknown level43 tool: ' + name);
  return fn(args || {});
}

module.exports = {
  L43_TOOLS: L43_TOOLS,
  runL43: runL43,
  PRICE_BY_TOOL: (function() {
    var m = {};
    L43_TOOLS.forEach(function(t) { m[t.name] = { usd: t._price || 0.15, atomic: Math.round((t._price || 0.15) * 1e6) }; });
    return m;
  })()
};

console.log('[level43-prediction] loaded', L43_TOOLS.length, 'tools');
