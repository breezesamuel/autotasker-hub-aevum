/** Verify all 58 L36-L45 crypto tools are x402-gated via POST /mcp/tools/call.
 *  Run against production AFTER deploying the crypto expansion:
 *    node scripts/test-crypto-mcp-gating.js https://autotasker.highkingflower.com
 */
'use strict';
const MODULES = [
  ['level36-crypto-market', 'L36_TOOLS'],
  ['level37-defillama', 'L37_TOOLS'],
  ['level38-onchain', 'L38_TOOLS'],
  ['level39-dex-token', 'L39_TOOLS'],
  ['level40-token-security', 'L40_TOOLS'],
  ['level41-hyperliquid', 'L41_TOOLS'],
  ['level42-crosschain', 'L42_TOOLS'],
  ['level43-prediction-markets', 'L43_TOOLS'],
  ['level44-solana', 'L44_TOOLS'],
  ['level45-nft', 'L45_TOOLS'],
];
const TOOLS = [];
for (const [file, key] of MODULES) {
  const m = require('../lib/utils-tools-' + file);
  TOOLS.push(...(m[key] || []));
}
const BASE = (process.argv[2] || 'http://127.0.0.1:8795').replace(/\/$/, '');
const PAYTO = '0xb9a9e6d9c4ad1635aa685bba2e235a515a94773c';
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';

function findOffer(body, depth) {
  if (!body || typeof body !== 'object' || depth > 6) return null;
  if (body.x402Version !== undefined && body.accepts) return body;
  for (const v of Object.values(body)) {
    if (typeof v === 'string' && v.trim().startsWith('{')) {
      let nested; try { nested = JSON.parse(v); } catch { continue; }
      const hit = findOffer(nested, depth + 1); if (hit) return hit;
    } else if (v && typeof v === 'object') {
      const hit = findOffer(v, depth + 1); if (hit) return hit;
    }
  }
  return null;
}

(async () => {
  console.log('Testing ' + TOOLS.length + ' crypto tools for x402 gating at ' + BASE);
  let bad = 0, pass = 0;
  for (const t of TOOLS) {
    try {
      const r = await fetch(BASE + '/mcp/tools/call', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: t.name, arguments: {} }),
      });
      const text = await r.text();
      let body; try { body = JSON.parse(text); } catch {}
      const offer = findOffer(body, 0);
      const a = (offer && offer.accepts && offer.accepts[0]) || {};
      const ok = r.status === 402 && offer && offer.resource === `mcp://tool/${t.name}` &&
        String(a.payTo || '').toLowerCase() === PAYTO &&
        String(a.asset || '').toLowerCase() === USDC && a.network === 'eip155:8453';
      if (ok) pass++; else { bad++; console.log('  FAIL ' + t.name + ' http=' + r.status + ' resource=' + (offer && offer.resource)); }
    } catch (e) { bad++; console.log('  FAIL ' + t.name + ' ' + e.message); }
  }
  console.log(`\n${pass}/${TOOLS.length} crypto tools gated. ${bad} failed.`);
  if (bad) process.exitCode = 1;
})();
