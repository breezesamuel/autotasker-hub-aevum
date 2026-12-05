#!/usr/bin/env node
'use strict';
// Smoke test for lib/payment-rails.js
var pr = require('../lib/payment-rails');

console.log('--- rails ---');
Object.keys(pr.RAILS).forEach(function (id) {
  var r = pr.RAILS[id];
  console.log('  ' + id + ' | ' + r.name + ' | fee ' + r.feeBps + 'bps | ' + r.kind);
});

console.log('\n--- commission splits ---');
[[100, 1000, 0], [100, 1000, 500], [4000, 2000, 500], [35000, 1000, 1000]].forEach(function (t) {
  var s = pr.commissionSplit(t[0], { partnerBps: t[1], platformBps: t[2] });
  console.log('  $' + t[0] + ' partner ' + t[1] + 'bps platform ' + t[2] + 'bps -> partner $' +
    s.partnerUsd + ' platform $' + s.platformUsd + ' net $' + s.netUsd);
});

console.log('\n--- payment requests ---');
['x402', 'evm_base', 'solana_pay', 'lightning', 'paypal_me', 'alipay', 'stripe'].forEach(function (rail) {
  var q = pr.buildPaymentRequest({ rail: rail, amountUsd: 4.5, partnerBps: 1000, platformBps: 500 });
  console.log('  ' + rail + ': available=' + q.available +
    (q.uri ? ' uri=' + q.uri : '') +
    (q.needs && q.needs.length ? ' needs=' + q.needs.join(',') : '') +
    ' | partner $' + q.commission.partnerUsd + ' platform $' + q.commission.platformUsd);
});

process.env.PAYPAL_ME_USER = 'autotasker';
process.env.SOLANA_PAY_TO = '11111111111111111111111111111111';
process.env.LIGHTNING_ADDRESS = 'pay@autotasker.example';
process.env.BTC_USD = '100000';
console.log('\n--- with env configured ---');
['solana_pay', 'lightning', 'paypal_me'].forEach(function (rail) {
  var q = pr.buildPaymentRequest({ rail: rail, amountUsd: 10 });
  console.log('  ' + rail + ': ' + (q.uri || 'MISSING'));
});
console.log('\navailable rails:', pr.availableRails().join(', '));
