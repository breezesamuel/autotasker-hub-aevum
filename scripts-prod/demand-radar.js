#!/usr/bin/env node
/**
 * 需求雷达（纯只读 GET）—— 持续扫描公开需求源，命中中国热搜/舆情/趋势需求就报警。
 * 不签名、不付款、不 POST、不登录。只读取公开板/issue。
 *
 * 数据源：
 *   1. agent402.net 公开 agent 广播板（post_type=bounty / isnad_claim）
 *   2. agent402 /api/find 的未满足查询（topMax 与 matched 差值观察）
 *   3. 我方 SOR 上高需求词的竞品密度变化（proven 数上升=需求变强）
 *
 * 运行：node demand-radar.js
 */
const KEY = /(weibo|weibo|微博|baidu|百度|douyin|抖音|zhihu|知乎|bilibili|b站|hot.?search|trending|舆情|热搜|china.*(trend|social|data)|cross.?platform|品牌.*(热|趋势)|brand.*trend|中国.*(热|趋势|舆情))/i;
const SOURCES = {
  agent402board: 'https://agent402.net/api/v1/posts',
  agent402wishes: 'https://agent402.tools/api/wishes',
  ourSorBaidu: 'https://agent402.tools/api/route?q=baidu%20hot%20search&count=10',
  ourSorWeibo: 'https://agent402.tools/api/route?q=weibo%20hot%20search&count=10',
  ourSorCross: 'https://agent402.tools/api/route?q=cross%20platform%20trending&count=10',
};
const j = (...a) => console.log(...a);
async function get(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
(async () => {
  j('需求雷达 @ ' + new Date().toISOString());
  let hits = 0;
  // 1. agent402.net board — scan post content for China-trending demand
  try {
    const d = await get(SOURCES.agent402board);
    const posts = d.posts || d.data || [];
    const matched = posts.filter(p => KEY.test(p.content || ''));
    j('\n[agent402.net board] 扫描 ' + posts.length + ' posts, 命中中国趋势需求 ' + matched.length);
    for (const p of matched) {
      hits++;
      j('  ⚡ ' + (p.post_type || 'post') + ' @ ' + p.created_at + ' — ' + String(p.content).replace(/\s+/g, ' ').slice(0, 200));
    }
  } catch (e) { j('  [agent402 board ERR] ' + String(e.message).slice(0, 80)); }

  // 2. wishes aggregate — qualified cluster count change = market signal
  try {
    const w = await get(SOURCES.agent402wishes);
    j('\n[agent402 wishes] 集群 ' + w.distinctClusters + ' / 需求 ' + w.totalWishes + ' / 合格集群 ' + w.qualifiedClusters + '（明细需付费，仅观察趋势）');
  } catch (e) { j('  [wishes ERR]'); }

  // 3. our SOR position on demand words — did we hold rank1 / did proven competition appear?
  j('\n[我方 SOR 需求词占位]');
  for (const [name, url] of [['baidu hot search', SOURCES.ourSorBaidu], ['weibo hot search', SOURCES.ourSorWeibo], ['cross platform trending', SOURCES.ourSorCross]]) {
    try {
      const d = await get(url);
      const res = d.results || [];
      const ours = res.map((x, i) => ({ x, r: i + 1 })).filter(o => /autotasker|highkingflower/i.test(JSON.stringify(o.x)));
      const proven = res.filter(x => x.routerDispatchEligible === true).length;
      const top = ours[0];
      j('  ' + name.padEnd(24) + ' 我方 ' + (top ? '#' + top.r + ' ' + top.x.slug : 'MISS') + ' | proven竞争 ' + proven + '/5 | ' + (top ? top.x.executeViaLane : '-'));
    } catch (e) { j('  ' + name + ' ERR'); }
  }

  j('\n命中需求 ' + hits + ' 条。' + (hits ? '⚡ 有新需求信号，评估是否接上。' : '本轮无新需求，持续监控。'));
})();
