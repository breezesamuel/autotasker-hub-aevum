#!/usr/bin/env node
/**
 * bazaar-verify-refresh.js — force-refresh PayAI Bazaar metadata WITHOUT moving funds.
 *
 * WHY: The Bazaar catalogs resources on /verify as well as /settle (since 2026-07-29).
 * Verification checks a signed payload but NEVER settles / broadcasts / moves USDC.
 * Our 402 declaration was upgraded 2026-11-21 (https resource URL + buyer-keyword
 * serviceName/tags) but the catalog row still shows the stale 2026-11-19 entry.
 * One verify-shaped payment through an echoing client refreshes the row.
 *
 * HONEST BOUNDARIES:
 *   - Calls ONLY POST /verify on the facilitator. NEVER /settle. No funds move.
 *   - The signature is an EIP-3009 authorization produced locally by YOUR key.
 *     It is valid on-chain but is NOT broadcast, so no USDC leaves your wallet.
 *   - You run this yourself with YOUR wallet. No private key is sent anywhere
 *     except the local signing call; it is read from env and never logged.
 *   - This is metadata refresh only (not self-buying / not fake settlement).
 *
 * USAGE (on your own machine, npm deps: @x402/core @x402/evm viem):
 *   $env:REFRESH_PRIVATE_KEY="0xYOURKEY"          # PowerShell
 *   node scripts-prod/bazaar-verify-refresh.js https://autotasker.highkingflower.com/api/x402/util/uuid
 *
 * Requires the wallet to hold enough USDC on Base for /verify's balance check,
 * but NOTHING is debited because /settle is never called.
 */
'use strict';

const BASE = process.env.FACILITATOR_URL || 'https://facilitator.payai.network';
const KEY = process.env.REFRESH_PRIVATE_KEY || '';

async function main() {
  const resourceUrl = process.argv[2] || 'https://autotasker.highkingflower.com/api/x402/util/uuid';
  if (!KEY) {
    console.error('REFRESH_PRIVATE_KEY env is required (set it to a wallet that holds USDC on Base).');
    process.exit(2);
  }

  // 1) fetch the 402 declaration from our own endpoint
  const resp = await fetch(resourceUrl, { headers: { 'user-agent': 'bazaar-verify-refresh/1.0' } });
  const prHeader = resp.headers.get('payment-required');
  if (resp.status !== 402 || !prHeader) {
    console.error('Expected 402 + PAYMENT-REQUIRED header, got', resp.status);
    process.exit(3);
  }
  const paymentRequired = JSON.parse(Buffer.from(prHeader, 'base64').toString('utf8'));
  console.log('402 declaration:', paymentRequired.resource && paymentRequired.resource.url);
  console.log('serviceName:', paymentRequired.resource && paymentRequired.resource.serviceName);
  console.log('tags:', paymentRequired.resource && paymentRequired.resource.tags);

  // 2) build the x402 client with a local EVM signer (no network tx)
  const { x402Client } = require('@x402/core/client');
  const { registerExactEvmScheme } = require('@x402/evm/exact/client');
  const { privateKeyToAccount } = require('viem/accounts');
  const account = privateKeyToAccount(KEY);
  const client = new x402Client();
  registerExactEvmScheme(client, { signer: account, networks: ['eip155:8453'] });

  // 3) locally sign a payment payload that echoes the server's bazaar extension.
  //    createPaymentPayload consumes the full payment-required (incl. extensions),
  //    so the bazaar declaration travels with the payload. NO funds move here.
  const payload = await client.createPaymentPayload(paymentRequired);
  // SDK 2.x payload shape: { x402Version, payload:{authorization,signature}, extensions, resource, accepted }
  // The bazaar extension is already echoed into payload.extensions by createPaymentPayload().
  console.log('signed payload x402Version:', payload.x402Version,
    '| has authorization:', !!(payload.payload && payload.payload.authorization),
    '| echoed extensions:', Object.keys(payload.extensions || {}).join(','));

  // 4) /verify ONLY. This catalogs + moves no funds. Never call /settle.
  // Use the SDK-selected requirement (payload.accepted) as paymentRequirements.
  const verifyBody = {
    x402Version: payload.x402Version || paymentRequired.x402Version || 1,
    paymentPayload: payload,
    paymentRequirements: payload.accepted || (paymentRequired.accepts && paymentRequired.accepts[0]),
  };
  const vr = await fetch(BASE + '/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(verifyBody),
  });
  const text = await vr.text();
  const ext = vr.headers.get('extension-responses');
  console.log('/verify status:', vr.status);
  console.log('/verify body:', text.slice(0, 500));
  console.log('EXTENSION-RESPONSES:', ext);

  let ok = false;
  if (ext) {
    try {
      const decoded = JSON.parse(Buffer.from(ext, 'base64').toString('utf8'));
      ok = !!(decoded && decoded.bazaar && /processing|updated|listed/i.test(decoded.bazaar.status || ''));
      console.log('decoded extension status:', JSON.stringify(decoded));
    } catch (e) { console.log('extension decode failed:', e.message); }
  }
  if (ok) {
    console.log('SUCCESS: bazaar catalog refresh queued. Check in seconds:');
    console.log('  https://facilitator.payai.network/discovery/listing-status?resource=' + encodeURIComponent(resourceUrl));
  } else if (text && /invalid_exact_evm_signature/.test(text)) {
    console.log('SIGNATURE REJECTED — your wallet key does not match a funded Base-USDC payer.');
    console.log('Use a key whose address holds USDC on Base. Nothing was debited (/settle never called).');
  } else {
    console.log('NO processing header — check /verify body for a rejection reason.');
  }
}

main().catch(e => { console.error('FATAL:', e.message); process.exit(1); });
