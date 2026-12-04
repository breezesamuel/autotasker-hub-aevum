#!/usr/bin/env node
/**
 * register-x402scan.js — list this origin + all its endpoints on x402scan (and,
 * via x402scan's registry, the AgentCash catalog that powers agent search).
 *
 * WHY THIS EXISTS
 *   PayAI Bazaar only catalogs a resource when a funded Base wallet signs a
 *   /verify authorization. x402scan is different: it catalogues straight from
 *   the origin's discovery document (openapi.json / .well-known/x402). No key,
 *   no signature, no payment. This script uses that free public registry.
 *
 *   AgentCash's own /.well-known/x402 says: "Registration is handled directly
 *   by x402scan (POST /api/x402/registry/register-origin)". So one free
 *   x402scan registration is the intended path into the agent search catalog.
 *
 * WHAT IT DOES
 *   1. Calls the public tRPC mutation public.resources.registerFromOrigin.
 *      The x402scan server fetches our openapi.json, probes each paid endpoint
 *      (expects a 402), and writes the catalog rows. No funds move.
 *   2. Verifies by querying public.origins.search and reporting how many of
 *      our resources are now listed.
 *
 * USAGE
 *   node scripts-prod/register-x402scan.js
 *   node scripts-prod/register-x402scan.js https://some-other-origin.example
 *
 * HARD BOUNDARIES
 *   - Read-only against our own service (probe = GET, expects 402).
 *   - No wallet, no private key, no /verify, no /settle, no payment.
 */

const ORIGIN = (process.argv[2] || 'https://autotasker.highkingflower.com').replace(/\/+$/, '');
const SCAN = 'https://www.x402scan.com';

async function trpcMutation(procedure, input) {
  const res = await fetch(`${SCAN}/api/trpc/${procedure}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ json: input }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${procedure} HTTP ${res.status}: ${text.slice(0, 300)}`);
  const json = JSON.parse(text);
  return json?.result?.data?.json;
}

async function trpcQuery(procedure, input) {
  const qs = encodeURIComponent(JSON.stringify({ json: input }));
  const res = await fetch(`${SCAN}/api/trpc/${procedure}?input=${qs}`, {
    headers: { accept: 'application/json' },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${procedure} HTTP ${res.status}: ${text.slice(0, 300)}`);
  return (JSON.parse(text))?.result?.data?.json;
}

async function main() {
  console.log(`Origin: ${ORIGIN}`);
  console.log('Registering (free, discovery-document based)...');

  let result;
  try {
    result = await trpcMutation('public.resources.registerFromOrigin', { origin: ORIGIN });
  } catch (err) {
    // The server keeps working even if the client socket times out on a large
    // catalog; fall through to verification instead of failing hard.
    console.warn(`registerFromOrigin call did not return cleanly: ${err.message}`);
  }

  if (result) {
    console.log(`Server result: registered=${result.registered ?? '?'} failed=${result.failed ?? '?'} total=${result.total ?? '?'} originId=${result.originId ?? '?'}`);
    if (result.error) console.warn(`Server error: ${result.error.type} ${result.error.message || ''}`);
  }

  console.log('Verifying listing...');
  const host = new URL(ORIGIN).host;
  const matches = await trpcQuery('public.origins.search', { search: host });
  const mine = Array.isArray(matches) ? matches.find((o) => o.origin === ORIGIN) : null;

  if (!mine) {
    console.error('NOT LISTED YET. Discovery doc may be missing openapi.json / .well-known/x402.');
    process.exitCode = 1;
    return;
  }

  console.log(`LISTED: ${mine.resources?.length || 0} resources`);
  console.log(`Public page: ${SCAN}/server/${mine.id}`);
}

main().catch((err) => {
  console.error(`FATAL: ${err.message}`);
  process.exit(1);
});
