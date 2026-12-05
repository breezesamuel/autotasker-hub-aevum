/**
 * test-credit.js -- Trial access for prospective buyers (fail-closed).
 *
 * An owner-issued, HMAC-signed token lets a buyer call x402-gated REST
 * routes a capped number of times without funding a wallet. The 402
 * paywall stays authoritative: any request without a valid token flows
 * through the normal x402 gate exactly as before.
 *
 * Token format:  base64url(JSON payload) + "." + base64url(HMAC-SHA256)
 * Payload:       { i: label, c: cap (max calls), e: expiry (unix seconds) }
 *
 * Secret resolution (first hit wins, none => feature disabled):
 *   1. process.env.X402_TEST_CREDIT_SECRET
 *   2. /www/autotasker/data/test-credit-secret   (ECS, created by deploy)
 *   3. <cwd>/data/test-credit-secret             (local dev)
 *
 * Usage counters persist to <cwd>/data/test-credit-usage.json (atomic
 * synchronous write, single-node process => no race).
 *
 * Security model: the token grants NO payment or signing capability; it
 * only skips settlement for a capped number of calls. Worst case per
 * token: cap * per-call price of the routes called (acquisition cost,
 * by design). Revoke by rotating the secret file.
 */
'use strict';

var crypto = require('crypto');
var fs = require('fs');
var path = require('path');

var USAGE_FILE = path.join(process.cwd(), 'data', 'test-credit-usage.json');
var SECRET_CANDIDATES = [
  '/www/autotasker/data/test-credit-secret',
  path.join(process.cwd(), 'data', 'test-credit-secret'),
];

function b64url(buf) {
  return Buffer.from(buf).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unB64url(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Buffer.from(s, 'base64');
}

function getSecret() {
  if (process.env.X402_TEST_CREDIT_SECRET) {
    return process.env.X402_TEST_CREDIT_SECRET.trim();
  }
  for (var i = 0; i < SECRET_CANDIDATES.length; i++) {
    try {
      var s = fs.readFileSync(SECRET_CANDIDATES[i], 'utf8').trim();
      if (s.length >= 32) return s;
    } catch (e) { /* try next */ }
  }
  return null;
}

function loadUsage() {
  try {
    var d = JSON.parse(fs.readFileSync(USAGE_FILE, 'utf8'));
    if (d && typeof d === 'object' && d.tokens) return d;
  } catch (e) { /* first run */ }
  return { tokens: {} };
}

function saveUsage(d) {
  var dir = path.dirname(USAGE_FILE);
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* ignore */ }
  var tmp = USAGE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(d, null, 2));
  fs.renameSync(tmp, USAGE_FILE);
}

function tokenKey(tok) {
  return crypto.createHash('sha256').update(tok).digest('hex').slice(0, 24);
}

/**
 * createToken({ label, cap, days, secret }) -> token string
 * Owner-side issuance (used by scripts-prod/issue-test-credit.js).
 */
function createToken(opts) {
  var o = opts || {};
  var secret = o.secret;
  if (!secret) throw new Error('secret required');
  var cap = Math.max(1, Math.min(Number(o.cap) || 50, 200));
  var days = Math.max(1, Math.min(Number(o.days) || 14, 30));
  var payload = {
    i: String(o.label || 'trial').slice(0, 64),
    c: cap,
    e: Math.floor(Date.now() / 1000) + days * 86400,
  };
  var p = b64url(JSON.stringify(payload));
  var sig = b64url(crypto.createHmac('sha256', secret).update(p).digest());
  return p + '.' + sig;
}

/**
 * consume(req, res) -> true if this request may skip the paywall (1 credit
 * used), false if the normal x402 gate should handle it.
 * Must only be called for gated REST routes by the caller.
 */
function consume(req, res) {
  var tok = req.headers['x-test-credit'];
  if (!tok || typeof tok !== 'string') return false;
  var secret = getSecret();
  if (!secret) return false; // feature disabled -> paywall stays authoritative
  var parts = String(tok).split('.');
  if (parts.length !== 2) return false;
  var payloadB64 = parts[0];
  var expect = b64url(crypto.createHmac('sha256', secret).update(payloadB64).digest());
  var got = parts[1];
  if (expect.length !== got.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(expect), Buffer.from(got))) return false;
  var payload;
  try { payload = JSON.parse(unB64url(payloadB64).toString('utf8')); } catch (e) { return false; }
  var nowSec = Math.floor(Date.now() / 1000);
  if (!payload.e || nowSec > payload.e) return false; // expired
  var cap = Number(payload.c) || 50;
  var key = tokenKey(payloadB64 + '.' + got);
  var usage = loadUsage();
  var t = usage.tokens[key];
  if (!t) {
    t = { label: payload.i || 'trial', cap: cap, used: 0, firstUsed: nowSec, lastUsed: null };
    usage.tokens[key] = t;
  }
  if (t.used >= cap) return false; // cap reached -> back to the paywall
  t.used += 1;
  t.lastUsed = nowSec;
  saveUsage(usage);
  try { res.setHeader('X-Test-Credit-Remaining', String(cap - t.used)); } catch (e) { /* ignore */ }
  return true;
}

/**
 * status() -> owner-side snapshot (not exposed as a public route).
 */
function status() {
  var secret = getSecret();
  var usage = loadUsage();
  var keys = Object.keys(usage.tokens);
  var active = 0;
  var nowSec = Math.floor(Date.now() / 1000);
  for (var i = 0; i < keys.length; i++) {
    var t = usage.tokens[keys[i]];
    if (t.used < t.cap) active += 1;
  }
  return {
    enabled: !!secret,
    tokensIssued: keys.length,
    tokensActive: active,
    totalCallsUsed: keys.reduce(function (s, k) { return s + (usage.tokens[k].used || 0); }, 0),
    usage: usage.tokens,
    ts: nowSec,
  };
}

module.exports = { createToken: createToken, consume: consume, status: status, getSecret: getSecret };
