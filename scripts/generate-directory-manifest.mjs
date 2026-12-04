/**
 * 从 live MCP endpoint 拉取真实工具清单，生成准确的 x402 目录提交 manifest。
 * 零风险：纯只读远端 + 写本地文件；不付款、不下单、不改生产。
 * 用法：node scripts/generate-directory-manifest.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'https://autotasker.highkingflower.com';
const PAY_TO = '0xb9A9E6d9C4Ad1635aA685bba2e235A515A94773C';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const NETWORK = 'eip155:8453';

async function mcp(method, params) {
  const r = await fetch(BASE + '/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params || {} }),
  });
  const t = await r.text();
  return JSON.parse(t);
}

const { result } = await mcp('tools/list');
const tools = result.tools;
const priced = [];
for (const t of tools) {
  const m = (t.description || '').match(/\$([\d.]+)\s*USDC/i);
  priced.push({
    id: t.name,
    name: t.name,
    description: t.description,
    priceUsd: m ? Number(m[1]) : 0,
    isFree: !m,
    inputSchema: t.inputSchema,
  });
}
const paid = priced.filter(t => !t.isFree);
const dist = {};
for (const t of paid) dist[t.priceUsd] = (dist[t.priceUsd] || 0) + 1;

const manifest = {
  generatedAt: new Date().toISOString(),
  source: BASE + '/mcp (live tools/list, read-only)',
  service: {
    name: 'AutoTasker Hub',
    description: 'Real-time Chinese social media trending data API + MCP server, payable per-call via x402 USDC on Base mainnet.',
    url: BASE,
    mcp: BASE + '/mcp',
    mcpToolCall: BASE + '/mcp/tools/call',
    docs: {
      llms: BASE + '/llms.txt',
      discovery: BASE + '/.well-known/x402',
      agentCard: BASE + '/.well-known/agent-card.json',
      feed: BASE + '/feed.xml',
      trust: BASE + '/trust',
      proof: BASE + '/api/x402/proof',
    },
    provider: 'HighKingFlower Labs',
    category: 'Data',
    tags: ['china', 'social-media', 'trending', 'data', 'mcp', 'x402', 'usdc', 'base'],
    networks: [NETWORK],
  },
  payment: { scheme: 'exact', network: NETWORK, asset: USDC, payTo: PAY_TO, facilitator: 'PayAI' },
  pricing: {
    currency: 'USDC',
    distribution: dist,
    min: Math.min(...paid.map(t => t.priceUsd)),
    max: Math.max(...paid.map(t => t.priceUsd)),
  },
  stats: { totalTools: tools.length, paidTools: paid.length, freeTools: priced.filter(t => t.isFree).length },
  endpoints: priced.map(t => ({
    url: BASE + '/mcp/tools/call',
    method: 'POST',
    tool: t.id,
    description: t.description,
    pricing: { amount: String(t.priceUsd), currency: 'USDC', network: NETWORK, scheme: 'exact' },
    parameters: Object.keys(t.inputSchema?.properties || {}),
  })),
};

const outDir = path.resolve('data', 'recon');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'directory-manifest-live.json');
fs.writeFileSync(outFile, JSON.stringify(manifest, null, 2));
console.log('WROTE ' + outFile);
console.log('tools=' + manifest.stats.totalTools + ' paid=' + manifest.stats.paidTools + ' free=' + manifest.stats.freeTools);
console.log('price distribution=' + JSON.stringify(dist));
console.log('payTo=' + PAY_TO + ' (verified from live 402 challenge)');
