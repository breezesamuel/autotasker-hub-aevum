/**
 * utils-tools-level50-devutils.js -- DEVELOPER UTILITIES
 *
 * Pure, dependency-free helpers that AI agents call constantly. The legacy
 * discovery document already advertised these names (uuid, hash, base64_encode,
 * base64_decode, time, random, jwt_decode, url_encode, json_format) but nothing
 * implemented them (the dynamic route answered "unknown util"). This module
 * makes every advertised name real.
 *
 * No network, no keys, no side effects.
 */
'use strict';

var crypto = require('crypto');
var L50_TOOLS = [];

function add(name, desc, props, required, price) {
  var obj = { type: 'object', properties: props || {} };
  if (required) obj.required = required;
  L50_TOOLS.push({ name: name, description: desc + ' ($' + price.toFixed(2) + ' USDC/call)', inputSchema: obj, _price: price });
}

// -- Tool Definitions --------------------------------------------------------
add('uuid', '[DEV] Generate UUID v4 identifiers',
  { count: { type: 'integer', default: 1, description: 'how many (1-50)' } }, [], 0.01);

add('hash', '[DEV] Hash a string (md5, sha1, sha256, sha512)',
  { text: { type: 'string' }, algorithm: { type: 'string', default: 'sha256', enum: ['md5', 'sha1', 'sha256', 'sha512'] } },
  ['text'], 0.01);

add('base64_encode', '[DEV] Base64-encode a UTF-8 string',
  { text: { type: 'string' } }, ['text'], 0.01);

add('base64_decode', '[DEV] Decode a Base64 string to UTF-8',
  { text: { type: 'string' } }, ['text'], 0.01);

add('time', '[DEV] Current time: ISO-8601, Unix seconds/ms, UTC offset',
  {}, [], 0.01);

add('random', '[DEV] Random number or token',
  { kind: { type: 'string', default: 'int', enum: ['int', 'float', 'token'] },
    min: { type: "number", default: 0 }, max: { type: "number", default: 100 },
    length: { type: 'integer', default: 16, description: 'token length when kind=token' } }, [], 0.01);

add('jwt_decode', '[DEV] Decode a JWT header + payload WITHOUT verification',
  { token: { type: 'string' } }, ['token'], 0.01);

add('url_encode', '[DEV] URL-encode a string',
  { text: { type: 'string' }, mode: { type: 'string', default: 'component', enum: ['component', 'full'] } },
  ['text'], 0.01);

add('json_format', '[DEV] Validate / pretty-print / minify JSON',
  { text: { type: 'string' }, indent: { type: 'integer', default: 2 }, minify: { type: 'boolean', default: false } },
  ['text'], 0.01);

// -- Handlers ----------------------------------------------------------------
var RUN_L50_TABLE = {};

RUN_L50_TABLE.uuid = async function(a) {
  var n = Math.max(1, Math.min(50, a.count || 1));
  var ids = [];
  for (var i = 0; i < n; i++) ids.push(crypto.randomUUID());
  return { tool: 'uuid', count: n, uuids: ids };
};

RUN_L50_TABLE.hash = async function(a) {
  var algo = a.algorithm || 'sha256';
  var h = crypto.createHash(algo).update(String(a.text), 'utf8').digest('hex');
  return { tool: 'hash', algorithm: algo, text_length: String(a.text).length, hex: h };
};

RUN_L50_TABLE.base64_encode = async function(a) {
  return { tool: 'base64_encode', base64: Buffer.from(String(a.text), 'utf8').toString('base64') };
};

RUN_L50_TABLE.base64_decode = async function(a) {
  try {
    return { tool: 'base64_decode', text: Buffer.from(String(a.text), 'base64').toString('utf8') };
  } catch (e) {
    return { tool: 'base64_decode', error: 'invalid base64' };
  }
};

RUN_L50_TABLE.time = async function() {
  var now = new Date();
  return { tool: 'time', iso: now.toISOString(), unix_s: Math.floor(now.getTime() / 1000),
           unix_ms: now.getTime(), utc_offset_min: now.getTimezoneOffset(), tz: 'server local time (offset in minutes)' };
};

RUN_L50_TABLE.random = async function(a) {
  var kind = a.kind || 'int';
  if (kind === 'token') {
    var len = Math.max(4, Math.min(128, a.length || 16));
    return { tool: 'random', kind: kind, token: crypto.randomBytes(Math.ceil(len / 2)).toString('hex').slice(0, len) };
  }
  var lo = Number(a.min != null ? a.min : 0);
  var hi = Number(a.max != null ? a.max : 100);
  if (hi < lo) { var t = lo; lo = hi; hi = t; }
  if (kind === 'float') return { tool: 'random', kind: kind, value: lo + Math.random() * (hi - lo), min: lo, max: hi };
  return { tool: 'random', kind: 'int', value: Math.floor(lo + Math.random() * (hi - lo + 1)), min: lo, max: hi };
};

RUN_L50_TABLE.jwt_decode = async function(a) {
  var parts = String(a.token).split('.');
  if (parts.length < 2) return { tool: 'jwt_decode', error: 'not a JWT (need header.payload.signature)' };
  function dec(seg) {
    var s = seg.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    return JSON.parse(Buffer.from(s, 'base64').toString('utf8'));
  }
  try {
    return { tool: 'jwt_decode', header: dec(parts[0]), payload: dec(parts[1]),
             signature_present: parts.length > 2, verified: false,
             note: 'decoded only - signature NOT verified' };
  } catch (e) {
    return { tool: 'jwt_decode', error: 'malformed JWT: ' + String(e.message).slice(0, 80) };
  }
};

RUN_L50_TABLE.url_encode = async function(a) {
  var text = String(a.text);
  var out = (a.mode === 'full') ? encodeURI(text) : encodeURIComponent(text);
  return { tool: 'url_encode', mode: a.mode || 'component', encoded: out };
};

RUN_L50_TABLE.json_format = async function(a) {
  try {
    var obj = JSON.parse(String(a.text));
    var out = a.minify ? JSON.stringify(obj) : JSON.stringify(obj, null, Math.max(0, Math.min(8, a.indent || 2)));
    return { tool: 'json_format', valid: true, output: out,
             keys: (obj && typeof obj === 'object') ? Object.keys(obj).length : 0 };
  } catch (e) {
    return { tool: 'json_format', valid: false, error: String(e.message).slice(0, 120) };
  }
};

// -- Export ------------------------------------------------------------------
function runL50(name, args) {
  var fn = RUN_L50_TABLE[name];
  if (!fn) throw new Error('unknown level50 tool: ' + name);
  return fn(args || {});
}

module.exports = {
  L50_TOOLS: L50_TOOLS,
  runL50: runL50,
  PRICE_BY_TOOL: (function() {
    var m = {};
    L50_TOOLS.forEach(function(t) { m[t.name] = { usd: t._price || 0.01, atomic: Math.round((t._price || 0.01) * 1e6) }; });
    return m;
  })()
};

console.log('[level50-devutils] loaded', L50_TOOLS.length, 'tools');
