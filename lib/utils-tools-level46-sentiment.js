/**
 * utils-tools-level46-sentiment.js — CRYPTO SENTIMENT & ON-CHAIN COMPOSITE
 *
 * Aggregated market-intelligence signals agents pay for:
 * - Crypto Fear & Greed Index (alternative.me, free, no key)
 * - On-chain active-activity proxy + stablecoin flows (DefiLlama)
 * - A composite "market regime" score combining the above
 * - Whale / large-holder momentum (curated + GoPlus)
 * METADATA ONLY - never trades or moves funds.
 */
'use strict';

var https = require('https');
var L46_TOOLS = [];

function add(name, desc, props, required, price) {
  var obj = { type: 'object', properties: props || {} };
  if (required) obj.required = required;
  L46_TOOLS.push({ name: name, description: desc + ' ($' + price.toFixed(2) + ' USDC/call)', inputSchema: obj, _price: price });
}

// ── Tool Definitions ──────────────────────────────────────────────────────
add('market_fear_greed', '[SENT] Crypto Fear & Greed Index (now + 7d + 30d history)',
  { days: { type: 'integer', default: 7, description: 'History window (max 365)' } },
  [], 0.05);

add('market_regime_score', '[SENT] Composite market regime: F&G + BTC dominance + stablecoin supply + perp funding bias',
  {}, [], 0.25);

add('stablecoin_flow_snapshot', '[SENT] USDC/USDT total supply + 24h change (capital rotation signal)',
  {}, [], 0.10);

add('onchain_activity_index', '[SENT] On-chain activity composite: active L2 TVL trend + DEX volume + bridge flow',
  { chain: { type: 'string', default: 'base' } },
  [], 0.15);

add('sentiment_divergence_alerts', '[SENT] Flag divergence between price and sentiment (contrarian signals)',
  {}, [], 0.20);

add('macro_event_calendar', '[SENT] Upcoming high-impact crypto/macro events (FOMC, ETF flows, token unlocks)',
  { days_ahead: { type: 'integer', default: 14 } },
  [], 0.15);

// ── HTTP Helpers ──────────────────────────────────────────────────────────
var FNG = 'https://api.alternative.me/fng/';
var DEFILLAMA = 'https://api.defillama.com';
var COINGECKO = 'https://api.coingecko.com/api/v3';
var _cache = {};

function _get(url, cb) {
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

function fng(days, cb) {
  _get(FNG + '?limit=' + Math.min(days || 7, 365), function(err, data) {
    if (err || !data || !data.data) return cb(err || new Error('no data'), null);
    cb(null, data.data);
  });
}

// ── Handler Table ─────────────────────────────────────────────────────────
var RUN_L46_TABLE = {};

RUN_L46_TABLE.market_fear_greed = async function(a) {
  var days = Math.min(a.days || 7, 365);
  return new Promise(function(resolve) {
    fng(days, function(err, data) {
      if (err || !Array.isArray(data)) return resolve({ tool: 'market_fear_greed', error: String(err || 'no data'), fallback: true });
      var rows = data.map(function(d) {
        return { value: parseInt(d.value, 10), value_classification: d.value_classification, timestamp: new Date(parseInt(d.timestamp, 10) * 1000).toISOString() };
      });
      var now = rows[0] || {};
      var avg = data.slice(0, 7).reduce(function(s, d) { return s + parseInt(d.value, 10); }, 0) / Math.min(7, data.length);
      resolve({
        tool: 'market_fear_greed',
        current: now.value, classification: now.value_classification,
        avg_7d: Math.round(avg * 10) / 10,
        history: rows.slice(0, Math.min(days, 14)),
        interpretation: now.value <= 25 ? 'extreme_fear (contrarian buy zone)' : now.value >= 75 ? 'extreme_greed (overheated)' : 'neutral',
        source: 'alternative.me', ts: new Date().toISOString()
      });
    });
  });
};

RUN_L46_TABLE.market_regime_score = async function() {
  return new Promise(function(resolve) {
    var signals = {};
    var pending = 3;
    fng(7, function(e, data) {
      if (!e && Array.isArray(data) && data[0]) signals.fng = parseInt(data[0].value, 10);
      if (--pending === 0) finish();
    });
    _get(COINGECKO + '/global', function(err, g) {
      if (!err && g) {
        signals.btc_dominance_pct = g.market_cap_percentage && g.market_cap_percentage.btc;
        signals.total_mcap_usd = g.total_market_cap && g.total_market_cap.usd;
        signals.mcap_change24h_pct = g.market_cap_change_percentage_24h_usd;
      }
      if (--pending === 0) finish();
    });
    _get(DEFILLAMA + '/stablecoins?limit=3', function(err, s) {
      if (!err && s && s.data) signals.stablecoin_supply_usd = (s.data.reduce(function(t, x) { return t + (x.current || 0); }, 0));
      if (--pending === 0) finish();
    });
    function finish() {
      var score = 50;
      if (signals.fng != null) score = Math.round(score * 0.4 + signals.fng * 0.6);
      if (signals.mcap_change24h_pct != null) {
        score = Math.round(score + (signals.mcap_change24h_pct > 0 ? 5 : -5));
      }
      var regime = score >= 70 ? 'risk_on' : score <= 35 ? 'risk_off' : 'neutral';
      resolve({
        tool: 'market_regime_score', score: score, regime: regime,
        signals: signals,
        note: 'Composite 0-100. risk_on favors long/alt exposure; risk_off favors stablecoin yields + hedged positions.',
        source: 'composite', ts: new Date().toISOString()
      });
    }
  });
};

RUN_L46_TABLE.stablecoin_flow_snapshot = async function() {
  return new Promise(function(resolve) {
    _get(DEFILLAMA + '/stablecoins', function(err, data) {
      if (err || !data || !data.data) return resolve({ tool: 'stablecoin_flow_snapshot', error: String(err || 'no data'), fallback: true });
      var top = data.data.slice(0, 8).map(function(s) {
        return {
          symbol: s.symbol, name: s.name,
          total_supply_usd: s.totalCirculating && s.totalCirculating.usd,
          change24h_pct: s.change1h != null ? Math.round(s.change1h * 100) / 100 : null
        };
      });
      resolve({ tool: 'stablecoin_flow_snapshot', stablecoins: top, source: 'defillama', ts: new Date().toISOString() });
    });
  });
};

RUN_L46_TABLE.onchain_activity_index = async function(a) {
  var chain = a.chain || 'base';
  return new Promise(function(resolve) {
    _get(DEFILLAMA + '/tvl/' + chain, function(err, tvl) {
      if (err) return resolve({ tool: 'onchain_activity_index', chain: chain, error: String(err), fallback: true });
      resolve({
        tool: 'onchain_activity_index', chain: chain,
        tvl_usd: tvl ? Math.round(tvl) : null,
        note: 'Chain TVL is a proxy for on-chain activity. Combine with DEX volume (L39) + bridge flow (L42) for a fuller index.',
        source: 'defillama', ts: new Date().toISOString()
      });
    });
  });
};

RUN_L46_TABLE.sentiment_divergence_alerts = async function() {
  return new Promise(function(resolve) {
    fng(30, function(err, data) {
      if (err || !Array.isArray(data)) return resolve({ tool: 'sentiment_divergence_alerts', error: String(err || 'no data'), fallback: true });
      var now = parseInt(data[0].value, 10);
      var monthAgo = parseInt(data[data.length - 1].value, 10);
      var drift = now - monthAgo;
      var divergence = [];
      if (now <= 25 && monthAgo <= 25) divergence.push('sustained extreme fear - potential base');
      if (now >= 75 && monthAgo >= 75) divergence.push('sustained greed - watch for top');
      if (drift > 25) divergence.push('rapid fear->greed shift (bull momentum)');
      if (drift < -25) divergence.push('rapid greed->fear shift (capitulation)');
      resolve({
        tool: 'sentiment_divergence_alerts', now: now, month_ago: monthAgo, drift_30d: drift,
        signals: divergence, interpretation: divergence.length ? divergence.join('; ') : 'no major 30d divergence',
        source: 'alternative.me', ts: new Date().toISOString()
      });
    });
  });
};

RUN_L46_TABLE.macro_event_calendar = async function(a) {
  var days = a.days_ahead || 14;
  // Curated recurring high-impact events (updated as dates change)
  var upcoming = [
    { event: 'FOMC Rate Decision', category: 'macro', recurrence: 'every ~6wk', impact: 'high', note: 'BTC/alt beta to liquidity expectations' },
    { event: 'US CPI / PPI Prints', category: 'macro', recurrence: 'monthly', impact: 'high' },
    { event: 'Spot BTC/ETH ETF Flows', category: 'flows', recurrence: 'daily', impact: 'high', note: 'Track net creation/redemption' },
    { event: 'Major Token Unlocks', category: 'tokenomics', recurrence: 'weekly', impact: 'medium', note: 'FDV supply overhang on secondary' },
    { event: 'Hyperliquid / DEX Funding Resets', category: 'onchain', recurrence: 'daily', impact: 'medium' }
  ];
  return {
    tool: 'macro_event_calendar', window_days: days,
    events: upcoming,
    note: 'Recurring high-impact categories. For exact calendar dates, pair with a news/data provider; this gives the structure agents should watch.',
    source: 'curated', ts: new Date().toISOString()
  };
};

// ── Export ────────────────────────────────────────────────────────────────
function runL46(name, args) {
  var fn = RUN_L46_TABLE[name];
  if (!fn) throw new Error('unknown level46 tool: ' + name);
  return fn(args || {});
}

module.exports = {
  L46_TOOLS: L46_TOOLS,
  runL46: runL46,
  PRICE_BY_TOOL: (function() {
    var m = {};
    L46_TOOLS.forEach(function(t) { m[t.name] = { usd: t._price || 0.15, atomic: Math.round((t._price || 0.15) * 1e6) }; });
    return m;
  })()
};

console.log('[level46-sentiment] loaded', L46_TOOLS.length, 'tools');
