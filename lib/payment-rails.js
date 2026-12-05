/**
 * payment-rails.js -- multi-rail payment requests + commission splits.
 *
 * NON-CUSTODIAL: this module only builds payment URIs / request payloads and
 * computes commission splits. It never holds private keys, never signs, never
 * broadcasts transactions. Merchant rails (Alipay/WeChat/Stripe) require
 * credentials that live outside this repo (env / merchant accounts).
 *
 * Rails covered:
 *   x402        Base USDC HTTP 402 (production rail)
 *   evm_base    EIP-681 ERC-20 transfer request on Base
 *   solana_pay  Solana Pay transfer request
 *   lightning   Lightning address (LUD-16) request
 *   paypal_me   PayPal.me link
 *   alipay / wechat / stripe   merchant rails (config required)
 *   mpp / ap2 / acp           agent-payment protocols (metadata only)
 *
 * Commission model: partner/reseller bps + platform bps are taken from each
 * payment and recorded by the caller; the module returns the exact split.
 */
'use strict';

var DEFAULT_EVM_TO = '0xb9A9E6d9C4Ad1635aA685bba2e235A515A94773C';
var BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
var BASE_CHAIN_ID = 8453;
var SOLANA_USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

var RAILS = {
  x402: {
    name: 'x402 (Base USDC)', kind: 'http402', settlement: 'on-chain',
    feeBps: 0, invoiceable: true,
    note: 'Production rail: 402 challenge + signed authorization via facilitator.',
  },
  evm_base: {
    name: 'Base direct (EIP-681)', kind: 'uri', settlement: 'on-chain',
    feeBps: 0, invoiceable: true,
    note: 'Wallet-to-wallet USDC transfer request; no facilitator.',
  },
  solana_pay: {
    name: 'Solana Pay', kind: 'uri', settlement: 'on-chain',
    feeBps: 0, invoiceable: true,
    note: 'SPL USDC transfer request; wallet signs.',
  },
  lightning: {
    name: 'Lightning (L402)', kind: 'uri', settlement: 'instant',
    feeBps: 10, invoiceable: true,
    note: 'Lightning address request; ~0.1% routing fees.',
  },
  paypal_me: {
    name: 'PayPal.me', kind: 'uri', settlement: 'merchant',
    feeBps: 349, invoiceable: true,
    note: '3.49% + fixed fee on the merchant side.',
  },
  alipay: {
    name: 'Alipay', kind: 'merchant-qr', settlement: 'merchant',
    feeBps: 60, invoiceable: false, requiresConfig: ['ALIPAY_MERCHANT_QR'],
    note: 'CNY settlement; ~0.6% merchant fee. Key rail for China revenue.',
  },
  wechat: {
    name: 'WeChat Pay', kind: 'merchant-qr', settlement: 'merchant',
    feeBps: 60, invoiceable: false, requiresConfig: ['WECHAT_MERCHANT_QR'],
    note: 'CNY settlement; ~0.6% merchant fee.',
  },
  stripe: {
    name: 'Stripe Checkout', kind: 'link', settlement: 'merchant',
    feeBps: 290, invoiceable: false, requiresConfig: ['STRIPE_PAYMENT_LINK'],
    note: '2.9% + $0.30; cards/subscriptions worldwide.',
  },
  mpp: {
    name: 'MPP (Machine Payments Protocol)', kind: 'protocol', settlement: 'varies',
    feeBps: 0, invoiceable: false,
    note: 'Agent-to-agent payment protocol; adapter needed when the network opens.',
  },
  ap2: {
    name: 'AP2 (Agent Payments Protocol)', kind: 'protocol', settlement: 'varies',
    feeBps: 0, invoiceable: false,
    note: 'Google-led agent payments; mandate-based.',
  },
  acp: {
    name: 'ACP (Agentic Commerce Protocol)', kind: 'protocol', settlement: 'varies',
    feeBps: 0, invoiceable: false,
    note: 'OpenAI/Stripe commerce protocol for agent checkout.',
  },
  evm: {
    name: 'Any EVM chain (EIP-681)', kind: 'uri', settlement: 'on-chain',
    feeBps: 0, invoiceable: true,
    note: 'Generic wallet transfer request on any of 2941 EVM chains (chain registry).',
  },
};

// ── non-EVM networks (named, real chains) ─────────────────────────────────
var NETWORKS = [
  'Bitcoin', 'Lightning', 'Solana', 'TON', 'TRON', 'Sui', 'Aptos', 'Near',
  'Cosmos Hub (IBC)', 'Osmosis', 'Polkadot', 'Kusama', 'Stellar', 'XRP Ledger',
  'Litecoin', 'Dogecoin', 'Bitcoin Cash', 'Monero', 'Zcash', 'Algorand', 'Tezos',
  'Hedera', 'Flow', 'MultiversX', 'Radix', 'Arweave', 'Filecoin',
  'Internet Computer', 'Cardano', 'Casper', 'Secret Network', 'Fuel', 'Mina',
  'Oasis', 'Nano', 'Ergo', 'Qubic', 'Starknet',
];

// ── fiat / merchant providers (named, real) ───────────────────────────────
var FIAT_PROVIDERS = [
  'Alipay', 'WeChat Pay', 'UnionPay', 'Stripe', 'PayPal', 'Wise', 'Payoneer',
  'Adyen', 'Mollie', 'Klarna', 'Affirm', 'Square', 'Razorpay', 'PayU',
  'MercadoPago', 'Paystack', 'Flutterwave', 'M-Pesa', 'bKash', 'Paytm', 'UPI',
  'GrabPay', 'GoPay', 'OVO', 'DANA', 'PromptPay', 'PIX', 'SPEI', 'iDEAL',
  'Bancontact', 'SEPA', 'ACH', 'Wire', 'Zelle', 'Cash App', 'Venmo', 'Revolut',
  'KakaoPay', 'Toss', 'NaverPay', 'LINE Pay', 'AlipayHK', 'WeChat Pay HK',
];

// ── agent-payment protocols (named, real) ────────────────────────────────
var AGENT_PROTOCOLS = [
  'x402', 'L402 (Lightning HTTP)', 'MPP', 'AP2', 'ACP', 'Visa TAP',
  'Mastercard Agent Pay', 'MCP payments', 'Coinbase x402', 'Google AP2',
];

// ── EVM chain registry (lazy-loaded public dataset) ──────────────────────
var EVM_CHAINS = null;
function evmChains() {
  if (!EVM_CHAINS) {
    try { EVM_CHAINS = require('./data/evm-chains.json'); }
    catch (e) { EVM_CHAINS = []; }
  }
  return EVM_CHAINS;
}

function chainInfo(chainId) {
  var id = Number(chainId);
  var all = evmChains();
  for (var i = 0; i < all.length; i++) { if (all[i].chainId === id) return all[i]; }
  return null;
}

function listEvmChains(opts) {
  opts = opts || {};
  var q = (opts.q || '').toLowerCase();
  var limit = Math.min(500, opts.limit || 50);
  var rows = evmChains().filter(function (c) {
    return !q || c.name.toLowerCase().indexOf(q) >= 0 || String(c.chainId) === q;
  });
  if (q) {
    rows = rows.slice().sort(function (a, b) {
      function score(c) {
        var n = c.name.toLowerCase();
        if (String(c.chainId) === q || n === q) return 0;
        if (n.indexOf(q) === 0) return 1;
        if (n.indexOf(' ' + q) >= 0) return 2;
        return 3;
      }
      return score(a) - score(b) || a.chainId - b.chainId;
    });
  }
  return rows.slice(0, limit);
}

/** Total named payment channels this module knows about. */
function channelStats() {
  var chains = evmChains().length;
  return {
    evmChains: chains,
    nonEvmNetworks: NETWORKS.length,
    fiatProviders: FIAT_PROVIDERS.length,
    agentProtocols: AGENT_PROTOCOLS.length,
    namedRails: Object.keys(RAILS).length,
    totalChannels: chains + NETWORKS.length + FIAT_PROVIDERS.length + AGENT_PROTOCOLS.length,
  };
}

function env(name) {
  return process.env[name] || '';
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function clampBps(bps) {
  var n = Number(bps) || 0;
  return Math.max(0, Math.min(10000, Math.round(n)));
}

/**
 * Split a payment into partner commission + platform fee + net to treasury.
 * All values in USD; bps are basis points (100 = 1%).
 */
function commissionSplit(amountUsd, opts) {
  opts = opts || {};
  var amount = Math.max(0, Number(amountUsd) || 0);
  var partnerBps = clampBps(opts.partnerBps);
  var platformBps = clampBps(opts.platformBps);
  if (partnerBps + platformBps > 10000) platformBps = 10000 - partnerBps;
  var partnerUsd = round4(amount * partnerBps / 10000);
  var platformUsd = round4(amount * platformBps / 10000);
  return {
    amountUsd: round4(amount),
    partnerBps: partnerBps,
    platformBps: platformBps,
    partnerUsd: partnerUsd,
    platformUsd: platformUsd,
    netUsd: round4(amount - partnerUsd - platformUsd),
  };
}

function eip681(amountUsd, to) {
  var atomic = Math.round(amountUsd * 1e6);
  return 'ethereum:' + BASE_USDC + '@' + BASE_CHAIN_ID +
    '/transfer?address=' + (to || DEFAULT_EVM_TO) + '&uint256=' + atomic;
}

function solanaPay(amountUsd) {
  var recipient = env('SOLANA_PAY_TO');
  if (!recipient) return null;
  return 'solana:' + recipient + '?spl-token=' + SOLANA_USDC +
    '&amount=' + amountUsd.toFixed(2) + '&label=AutoTasker&message=Data%20API';
}

function lightningRequest(amountUsd) {
  var addr = env('LIGHTNING_ADDRESS');
  if (!addr) return null;
  var btcUsd = Number(env('BTC_USD')) || 0;
  if (!btcUsd) return null; // need a BTC price to convert
  var sats = Math.round((amountUsd / btcUsd) * 1e8);
  return 'lightning:' + addr + '?amount=' + sats;
}

function paypalMe(amountUsd) {
  var user = env('PAYPAL_ME_USER');
  if (!user) return null;
  return 'https://paypal.me/' + user + '/' + amountUsd.toFixed(2);
}

/**
 * Build a payment request for one rail.
 * Returns { rail, available, uri?, amountUsd, feeBps, commission, memo, needs? }.
 */
function buildPaymentRequest(opts) {
  opts = opts || {};
  var rail = RAILS[opts.rail];
  if (!rail) throw new Error('unknown rail: ' + opts.rail);
  var amount = Math.max(0, Number(opts.amountUsd) || 0);
  var commission = commissionSplit(amount, {
    partnerBps: opts.partnerBps,
    platformBps: opts.platformBps,
  });
  var out = {
    rail: opts.rail,
    name: rail.name,
    amountUsd: round4(amount),
    feeBps: rail.feeBps,
    commission: commission,
    memo: opts.memo || 'AutoTasker data API',
    available: true,
  };

  if (opts.rail === 'x402') {
    out.instructions = 'HTTP 402 challenge: GET the endpoint, pay the PAYMENT-REQUIRED header with a signed authorization.';
    out.endpointExample = 'https://autotasker.highkingflower.com/api/x402/util/crypto_price_lookup';
  } else if (opts.rail === 'evm') {
    var chain = Number(opts.chainId || BASE_CHAIN_ID);
    var info = chainInfo(chain);
    var to = opts.to || DEFAULT_EVM_TO;
    if (!info) {
      out.available = false;
      out.needs = ['known chainId (see listEvmChains)'];
    } else if (opts.token) {
      var dec = opts.decimals == null ? 6 : Number(opts.decimals);
      var atomic = Math.round(amount * Math.pow(10, dec));
      out.uri = 'ethereum:' + opts.token + '@' + chain +
        '/transfer?address=' + to + '&uint256=' + atomic;
      out.chain = info.name;
      out.instructions = 'Open in a wallet on ' + info.name + ' and confirm the token transfer.';
    } else if (opts.nativeAmount != null) {
      var wei = Math.round(Number(opts.nativeAmount) * Math.pow(10, info.native.decimals));
      out.uri = 'ethereum:' + to + '@' + chain + '?value=' + wei;
      out.chain = info.name;
      out.instructions = 'Native ' + info.native.symbol + ' transfer request on ' + info.name + '.';
    } else {
      out.available = false;
      out.needs = ['token (+decimals) for USD amounts, or nativeAmount'];
    }
  } else if (opts.rail === 'evm_base') {
    out.uri = eip681(amount, opts.to);
    out.instructions = 'Open in a Base-compatible wallet and confirm the USDC transfer.';
  } else if (opts.rail === 'solana_pay') {
    out.uri = solanaPay(amount);
    out.available = !!out.uri;
    out.needs = out.available ? undefined : ['SOLANA_PAY_TO'];
  } else if (opts.rail === 'lightning') {
    out.uri = lightningRequest(amount);
    out.available = !!out.uri;
    out.needs = out.available ? undefined : ['LIGHTNING_ADDRESS', 'BTC_USD'];
  } else if (opts.rail === 'paypal_me') {
    out.uri = paypalMe(amount);
    out.available = !!out.uri;
    out.needs = out.available ? undefined : ['PAYPAL_ME_USER'];
  } else {
    out.available = false;
    out.needs = rail.requiresConfig || [];
    out.instructions = 'Merchant rail: requires configured merchant account / payment link.';
  }
  return out;
}

/** Rails currently usable in this environment (config present). */
function availableRails() {
  return Object.keys(RAILS).filter(function (id) {
    return buildPaymentRequest({ rail: id, amountUsd: 1 }).available;
  });
}

module.exports = {
  RAILS: RAILS,
  NETWORKS: NETWORKS,
  FIAT_PROVIDERS: FIAT_PROVIDERS,
  AGENT_PROTOCOLS: AGENT_PROTOCOLS,
  commissionSplit: commissionSplit,
  buildPaymentRequest: buildPaymentRequest,
  availableRails: availableRails,
  channelStats: channelStats,
  listEvmChains: listEvmChains,
  chainInfo: chainInfo,
  _eip681: eip681,
};
