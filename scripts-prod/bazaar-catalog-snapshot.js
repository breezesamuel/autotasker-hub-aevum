#!/usr/bin/env node
/**
 * bazaar-catalog-snapshot.js — PURE GET snapshot of our PayAI Bazaar catalog state.
 *
 * HARD BOUNDARIES: GET only. No POST, no signing, no keys, no funds, no /verify, no /settle.
 * Used before and after the user runs the signed /verify refresh, so the catalog-row
 * change (http -> https, null -> serviceName/tags) is captured with timestamps.
 *
 * USAGE:
 *   node scripts-prod/bazaar-catalog-snapshot.js [resourceUrl]
 * Output: single JSON object to stdout.
 */
'use strict';

const FAC = process.env.FACILITATOR_URL || 'https://facilitator.payai.network';
const DEFAULT_RES = 'https://autotasker.highkingflower.com/api/x402/util/uuid';
// 2026-11-24: +5 finance keywords so the BEFORE/AFTER snapshot also covers the
// two A-share endpoints added to bazaar-refresh-hotsearch.ps1 (eastmoney_ashare /
// eastmoney_index). Pure GET; more keywords only means more read-only searches.
const KEYWORDS = ['uuid', 'hash', 'base64', 'ip', 'chinese social media', 'zhihu douban bilibili trending today', 'baidu hot search', 'weibo hot search', 'china hot search', 'china trending topics', 'a-share', 'stock quote', 'china stock market', 'eastmoney', 'ipo'];

async function get(url) {
  try {
    const r = await fetch(url, { headers: { 'user-agent': 'bazaar-catalog-snapshot/1.0', accept: 'application/json' } });
    const text = await r.text();
    let body = null;
    try { body = JSON.parse(text); } catch (_) { body = text.slice(0, 200); }
    return { http: r.status, body };
  } catch (e) {
    return { error: String(e && e.message || e).slice(0, 160) };
  }
}

function asArray(body) {
  if (Array.isArray(body)) return body;
  if (body && typeof body === 'object') return body.resources || body.results || body.data || [];
  return [];
}

async function main() {
  const resource = process.argv[2] || DEFAULT_RES;
  const out = {
    checked_at: new Date().toISOString(),
    resource,
    listing_status: await get(FAC + '/discovery/listing-status?resource=' + encodeURIComponent(resource)),
    search: {}
  };

  for (const kw of KEYWORDS) {
    const got = await get(FAC + '/discovery/search?query=' + encodeURIComponent(kw) + '&limit=100');
    const arr = asArray(got.body);
    const idx = arr.findIndex(x => JSON.stringify(x).toLowerCase().includes('autotasker.highkingflower.com'));
    const hit = idx >= 0 ? arr[idx] : null;
    const resUrl = (hit && hit.resource) || '';
    out.search[kw] = {
      rank: idx >= 0 ? idx + 1 : -1,
      total: arr.length,
      serviceName: hit ? hit.serviceName : null,
      tags: hit ? hit.tags : null,
      resource: resUrl || null,
      lastUpdated: hit ? (hit.lastUpdated || hit.updatedAt || null) : null,
      is_https: resUrl.startsWith('https://'),
      identified: !!(hit && hit.serviceName)
    };
  }

  console.log(JSON.stringify(out, null, 2));
}

main().catch(e => { console.error('FATAL:', e && e.message || e); process.exit(1); });
