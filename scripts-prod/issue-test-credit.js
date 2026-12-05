/**
 * issue-test-credit.js -- Owner-side trial token issuance (run LOCALLY).
 *
 * Creates an HMAC-signed test-credit token that a prospective buyer can use
 * to call x402-gated REST routes a capped number of times without funding
 * a wallet. Paste the printed block into the buyer's GitHub thread
 * (outbound contact is user-owned).
 *
 * Usage:
 *   node scripts-prod/issue-test-credit.js --label vapi-network --cap 50 --days 14
 *   node scripts-prod/issue-test-credit.js --label paidfor-data --cap 25 --days 7 --secret-file <path>
 *
 * Secret source (first hit wins):
 *   1. --secret-file <path>            (owner-local copy of the ECS secret)
 *   2. env X402_TEST_CREDIT_SECRET
 *   3. data/test-credit-secret in the current working directory
 *
 * The secret must match /www/autotasker/data/test-credit-secret on ECS
 * (provisioned by the Deploy ECS workflow from the GitHub secret
 * TEST_CREDIT_SECRET). If it does not match, tokens will not be accepted.
 */
'use strict';

var fs = require('fs');
var path = require('path');
var tc = require('../lib/test-credit');

function arg(name) {
  var i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : null;
}

function loadSecret() {
  var f = arg('secret-file');
  if (f) {
    try { return fs.readFileSync(path.resolve(f), 'utf8').trim(); } catch (e) { /* fall through */ }
  }
  if (process.env.X402_TEST_CREDIT_SECRET) return process.env.X402_TEST_CREDIT_SECRET.trim();
  try { return fs.readFileSync(path.join(process.cwd(), 'data', 'test-credit-secret'), 'utf8').trim(); } catch (e) { return null; }
}

function main() {
  var label = arg('label') || 'trial';
  var cap = arg('cap') || '50';
  var days = arg('days') || '14';
  var secret = loadSecret();
  if (!secret || secret.length < 32) {
    console.error('no secret: pass --secret-file <path> or set X402_TEST_CREDIT_SECRET');
    console.error('the secret must match the one provisioned on ECS (GitHub secret TEST_CREDIT_SECRET)');
    process.exit(1);
  }
  var token = tc.createToken({ label: label, cap: Number(cap), days: Number(days), secret: secret });
  var c = Number(cap), d = Number(days);
  console.log('=== TEST CREDIT ISSUED (owner-local; paste into the buyer thread) ===');
  console.log('');
  console.log('label:  ' + label);
  console.log('cap:    ' + c + ' calls');
  console.log('valid:  ' + d + ' days from now');
  console.log('');
  console.log('TOKEN:');
  console.log(token);
  console.log('');
  console.log('--- ready-to-paste usage instructions for the buyer ---');
  console.log('Trial access to AutoTasker Hub x402 data API (no wallet needed):');
  console.log('');
  console.log('Add this header to any GET request on autotasker.highkingflower.com:');
  console.log('');
  console.log('  X-Test-Credit: ' + token);
  console.log('');
  console.log('Example:');
  console.log('  curl -s https://autotasker.highkingflower.com/api/x402/util/crypto_price_lookup' +
    '?coins=bitcoin,ethereum -H "X-Test-Credit: ' + token + '"');
  console.log('');
  console.log('Limits: ' + c + ' calls total, expires in ' + d + ' days. Response header');
  console.log('X-Test-Credit-Remaining shows your remaining calls. When the cap is');
  console.log('used, requests fall back to the normal x402/Base USDC paywall.');
  console.log('Live endpoints: https://autotasker.highkingflower.com/openapi.json');
  console.log('');
  console.log('=================================================================');
}

main();
