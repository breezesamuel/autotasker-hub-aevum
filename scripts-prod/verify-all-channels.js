#!/usr/bin/env node
/**
 * 一键核验所有变现通道（纯只读 / GET，不签名、不付款、不 POST、不打印私钥）
 *
 * 用途：车主跑完两个签名动作（Bazaar 批量刷新 + x402scan SIWX 登记）后，
 *       运行本脚本，一次性看到每个通道是否打通。也可随时跑来看现状。
 *
 * 运行：node verify-all-channels.js
 */
const SELLER = 'https://autotasker.highkingflower.com';
const PAYTO  = '0xb9A9E6d9C4Ad1635aA685bba2e235A515A94773C';
const BAZAAR = 'https://facilitator.payai.network';
const A402   = 'https://agent402.tools';
const ORIGIN = 'https://www.x402scan.com';

const j = (...a) => console.log(...a);
const pad = (s, n) => String(s).padEnd(n);
function ok(b) { return b ? 'PASS' : 'MISS'; }
async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function section(name, fn) {
  j('\n=== ' + name + ' ===');
  try { await fn(); } catch (e) { j('  [ERR] ' + String(e.message || e).slice(0, 120)); }
}

(async () => {
  j('变现通道核验 @ ' + new Date().toISOString());
  j('seller=' + SELLER + '  payTo=' + PAYTO);

  // 0. 资金面（永远先确认零回归）
  await section('0. 资金面 proof', async () => {
    const p = await getJSON(SELLER + '/api/x402/proof');
    j('  settled=' + p.settledCount + '  revenue=' + p.totalRevenueUsd);
    j('  payTo=' + p.payTo + '  ' + ok(String(p.payTo).toLowerCase() === PAYTO.toLowerCase()) + ' (gold vault)');
    j('  facilitator=' + (p.facilitator || '(not in proof)'));
  });

  // 1. Bazaar 目录：买方热搜词是否搜到我方 https 行
  await section('1. Bazaar 发现（需车主签名刷新后才生效）', async () => {
    for (const q of ['baidu hot search', 'china hot search', 'trending']) {
      try {
        const r = await fetch(BAZAAR + '/discovery/search?query=' + encodeURIComponent(q));
        const t = await r.text();
        const ours = /autotasker\.highkingflower\.com/i.test(t) && /https:\/\/autotasker/i.test(t);
        j('  ' + pad(q, 20) + ' HTTP ' + r.status + '  ours(https)=' + ok(ours));
      } catch (e) { j('  ' + q + ' ERR ' + String(e.message).slice(0, 60)); }
    }
  });

  // 2. agent402 索引：裸词 slug + 招牌 + verdict
  await section('2. agent402 索引 / SOR', async () => {
    const idx = await getJSON(A402 + '/api/index?seller=' + encodeURIComponent(SELLER));
    j('  fetchedAt=' + idx.fetchedAt + '  toolCount=' + idx.toolCount);
    const want = ['hash','uuid','time','random','baidu_hot','hash_get','uuid_get','baidu_hot_get'];
    const slugs = (idx.tools || []).map(t => t.slug);
    j('  bare/exact slugs: ' + want.filter(w => slugs.includes(w)).join(', '));
    if ('routerDispatchEligible' in idx) {
      j('  routerDispatchEligible=' + idx.routerDispatchEligible + '  reason=' + (idx.routerDispatchReason || ''));
    }
    for (const q of ['baidu hot search', 'hash', 'uuid']) {
      try {
        const r = await getJSON(A402 + '/api/route?q=' + encodeURIComponent(q) + '&count=10');
        const ours = (r.results || []).map((x, i) => ({ x, rank: i + 1 }))
          .filter(o => /autotasker|highkingflower/i.test(JSON.stringify(o.x)));
        j('  route[' + q + ']: ' + (ours.length
          ? ours.map(o => '#' + o.rank + ' ' + o.x.slug + ' ' + o.x.price + ' ' + (o.x.executeViaLane || '')).join('; ')
          : 'MISS'));
      } catch (e) { j('  route[' + q + '] ERR'); }
    }
    try {
      const rep = await getJSON(A402 + '/api/reputation?seller=' + encodeURIComponent(SELLER));
      j('  reputation=' + (rep.reputation && rep.reputation.overall && rep.reputation.overall.score) + '  ' +
        (rep.reputation && rep.reputation.overall && rep.reputation.overall.status));
    } catch (e) {}
  });

  // 3. 402 挑战招牌（生产实时，非缓存）
  await section('3. 实时 402 招牌', async () => {
    for (const ep of ['/api/x402/hotlist', '/api/x402/util/baidu_hot', '/api/x402/util/hash']) {
      try {
        const r = await fetch(SELLER + ep);
        const pr = r.headers.get('payment-required');
        if (r.status === 402 && pr) {
          const c = JSON.parse(Buffer.from(pr, 'base64').toString('utf8'));
          const a = (c.accepts || [])[0] || {};
          const tag = (c.resource && c.resource.tags || []).slice(0, 3).join('/');
          j('  ' + pad(ep, 30) + ' ' + (c.resource && c.resource.serviceName) + ' | $' +
            (Number(a.amount) / 1e6).toFixed(3) + ' | ' + tag);
        } else j('  ' + ep + ' HTTP ' + r.status);
      } catch (e) { j('  ' + ep + ' ERR'); }
    }
  });

  // 4. 免费 sample 新鲜度（转化入口）
  await section('4. 免费 sample 转化面', async () => {
    const s = await getJSON(SELLER + '/api/x402/sample?limit=5');
    j('  fetchedAt=' + s.fetchedAt + '  ageSec=' + s.cacheAgeSeconds + '  boards=' + s.boardCount);
    j('  sample boards=' + [...new Set((s.sample || []).map(x => x.source))].join(','));
    j('  ' + ok(!!s.fetchedAt && s.boardCount > 1) + ' (freshness + cross-board)');
  });

  // 5. x402scan / AgentCash registry（需车主 SIWX 登记后才有数据）
  await section('5. x402scan registry（需 SIWX 登记）', async () => {
    const r = await fetch(ORIGIN + '/api/x402/registry/origin?url=' + encodeURIComponent(SELLER));
    const t = await r.text();
    j('  registry/origin HTTP ' + r.status + ' (402=未登记或需付款查, 200=已登记)');
    if (r.ok) j('  body: ' + t.replace(/\s+/g, ' ').slice(0, 300));
    const m = await getJSON('https://api.agentic.market/v1/services/search?q=autotasker');
    j('  agentic.market autotasker results=' + (m.total != null ? m.total : (m.services || []).length));
  });

  // 6. AgentCash discovery spec（官方验证器口径的只读近似）
  await section('6. OpenAPI discovery 合规', async () => {
    const o = await getJSON(SELLER + '/openapi.json');
    const paths = Object.keys(o.paths || {});
    let pay = 0, r402 = 0;
    for (const p of paths) {
      const g = o.paths[p].get || o.paths[p].post || {};
      if (g['x-payment-info']) pay++;
      if (g.responses && g.responses['402']) r402++;
    }
    j('  openapi=' + o.openapi + '  paths=' + paths.length + '  x-payment-info=' + pay + '  responses.402=' + r402);
    j('  x-guidance=' + (!!(o.info && o.info['x-guidance'])) + '  contact.email=' + (!!(o.info && o.info.contact && o.info.contact.email)));
    j('  ' + ok(pay === paths.length && r402 === paths.length) + ' (all paths payable)');
  });

  j('\n完成。PASS=已打通, MISS=待对应开关(见各节标题)。');
})();
