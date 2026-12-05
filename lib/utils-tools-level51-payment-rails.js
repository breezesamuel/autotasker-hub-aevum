/**
 * utils-tools-level51-payment-rails.js -- MULTI-RAIL PAYMENT CHANNELS
 *
 * Exposes the payment-rails engine (3032 named channels: 2941 EVM chains,
 * 38 non-EVM networks, 43 fiat/merchant providers, 10 agent protocols) as
 * x402 tools.
 *
 * NON-CUSTODIAL: builds payment requests and commission splits only.
 * Never holds keys, signs, or broadcasts.
 */
'use strict';

var rails = require('./payment-rails');
var L51_TOOLS = [];

function add(name, desc, props, required, price) {
  var obj = { type: 'object', properties: props || {} };
  if (required) obj.required = required;
  L51_TOOLS.push({ name: name, description: desc + ' ($' + price.toFixed(2) + ' USDC/call)', inputSchema: obj, _price: price });
}

// -- Tool Definitions --------------------------------------------------------
add('evm_chain_lookup', '[PAYMENT] Look up EVM chains by name/chainId from the public registry (2941 chains)',
  { q: { type: 'string', description: 'Chain name or chainId, e.g. "base" or "8453"' },
    limit: { type: 'integer', default: 20 } },
  ['q'], 0.02);

add('payment_request_build', '[PAYMENT] Build a non-custodial payment request (URI/instructions) for any rail with a commission split',
  { rail: { type: 'string', default: 'evm', enum: ['x402', 'evm', 'evm_base', 'solana_pay', 'lightning', 'paypal_me', 'alipay', 'wechat', 'stripe', 'mpp', 'ap2', 'acp'] },
    amountUsd: { type: 'number' },
    chainId: { type: 'integer', default: 8453, description: 'EVM chainId when rail=evm' },
    token: { type: 'string', description: 'ERC-20 token address (USD amounts)' },
    decimals: { type: 'integer', default: 6 },
    to: { type: 'string', description: 'recipient (defaults to treasury)' },
    partnerBps: { type: 'integer', default: 0 },
    platformBps: { type: 'integer', default: 0 } },
  ['amountUsd'], 0.05);

add('commission_split_calc', '[PAYMENT] Split an amount into partner commission / platform fee / net',
  { amountUsd: { type: 'number' }, partnerBps: { type: 'integer', default: 1000 }, platformBps: { type: 'integer', default: 500 } },
  ['amountUsd'], 0.01);

add('payment_channel_stats', '[PAYMENT] Payment channel registry summary (EVM chains, networks, fiat providers, agent protocols)',
  { include: { type: 'string', default: 'summary', enum: ['summary', 'networks', 'fiat', 'protocols', 'rails'] } },
  [], 0.02);

// -- Handler Table -----------------------------------------------------------
var RUN_L51_TABLE = {};

RUN_L51_TABLE.evm_chain_lookup = async function(a) {
  var rows = rails.listEvmChains({ q: a.q, limit: a.limit || 20 });
  return { tool: 'evm_chain_lookup', query: a.q, count: rows.length, chains: rows.map(function(c) {
    return { chainId: c.chainId, name: c.name, native: c.native.symbol, explorer: c.explorer };
  }), source: 'chainid.network' };
};

RUN_L51_TABLE.payment_request_build = async function(a) {
  var req = rails.buildPaymentRequest({
    rail: a.rail || 'evm', amountUsd: a.amountUsd, chainId: a.chainId,
    token: a.token, decimals: a.decimals, to: a.to,
    partnerBps: a.partnerBps, platformBps: a.platformBps,
  });
  return { tool: 'payment_request_build', request: req, nonCustodial: true };
};

RUN_L51_TABLE.commission_split_calc = async function(a) {
  var s = rails.commissionSplit(a.amountUsd, { partnerBps: a.partnerBps, platformBps: a.platformBps });
  return { tool: 'commission_split_calc', split: s };
};

RUN_L51_TABLE.payment_channel_stats = async function(a) {
  var include = a.include || 'summary';
  var out = { tool: 'payment_channel_stats', stats: rails.channelStats() };
  if (include === 'networks') out.networks = rails.NETWORKS;
  else if (include === 'fiat') out.fiatProviders = rails.FIAT_PROVIDERS;
  else if (include === 'protocols') out.agentProtocols = rails.AGENT_PROTOCOLS;
  else if (include === 'rails') out.rails = Object.keys(rails.RAILS).map(function(id) {
    return { id: id, name: rails.RAILS[id].name, kind: rails.RAILS[id].kind, feeBps: rails.RAILS[id].feeBps };
  });
  out.nonCustodial = true;
  return out;
};

// -- Export ------------------------------------------------------------------
function runL51(name, args) {
  var fn = RUN_L51_TABLE[name];
  if (!fn) throw new Error('unknown level51 tool: ' + name);
  return fn(args || {});
}

module.exports = {
  L51_TOOLS: L51_TOOLS,
  runL51: runL51,
  PRICE_BY_TOOL: (function() {
    var m = {};
    L51_TOOLS.forEach(function(t) { m[t.name] = { usd: t._price || 0.02, atomic: Math.round((t._price || 0.02) * 1e6) }; });
    return m;
  })()
};

console.log('[level51-payment-rails] loaded', L51_TOOLS.length, 'tools');
