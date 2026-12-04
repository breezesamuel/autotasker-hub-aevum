/**
 * pricing-bandit.js — v17: Thompson sampling price experimentation.
 *
 * smart-pricing.js sets prices by RULES (time-of-day, volume tiers).
 * This module adds LEARNING: per-tool price arms compete; the bandit shifts
 * traffic toward the arm with the best posterior probability of being best.
 *
 * Arms per tool: multipliers [0.7, 1.0, 1.3] around the rule price.
 *   impression = a 402 payment challenge issued at that arm's price
 *   conversion = a settled payment at that arm's price
 * Objective: revenue per impression (reported); arm choice by Thompson sampling
 *   on Beta(1+conversions, 1+impressions-conversions) — works from zero data.
 *
 * Cold start (v17 fix): the old `MIN_CONVS_FOR_EXPLOIT = 3` gate made a
 * mathematical deadlock — paused → only rule price → too few conversions →
 * never reaches 3 → permanently paused. Unlock is now IMPRESSION-based
 * (MIN_IMPRESSIONS_FOR_EXPLOIT), which real traffic already satisfies.
 *
 * Exploration: Thompson posterior sampling with a deterministic PRNG seeded by
 *   (tool, 15-min window). epsilonFor() is retained as a legacy diagnostic only.
 * Guardrails: no arm below 0.5x (ARMS already bounded); experiment locked below
 *   $0.02 (MIN_ATOMIC_FOR_EXPERIMENT) by x402-v4's banditPrice().
 *
 * API:
 *   pickArm(tool)                    → { arm, multiplier, epsilon, paused, policy }
 *   pickArmWindow(tool)              → same + { window } (frozen per 15-min window)
 *   recordImpression(tool, arm)      → called when 402 challenge issued
 *   recordConversion(tool, arm, usd) → called from onAfterSettle
 *   getReport()                      → arms table + decisions for /ops
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const atomicWrite = require('./atomic-write');

const ROOT = path.resolve(__dirname, '..');
const STATE_FILE = path.join(ROOT, 'data', 'pricing-bandit.json');

const ARMS = [0.7, 1.0, 1.3];
const MIN_IMPRESSIONS_FOR_EXPLOIT = 10; // v17: impressions, not conversions (cold-start deadlock fix)
const EPS_START = 0.20, EPS_FLOOR = 0.05; // legacy diagnostic only
const IMPRESSIONS_PER_EPS_STEP = 50;
const MIN_ATOMIC_FOR_EXPERIMENT = 20000; // $0.02 — USDC 2-decimal floor; below, 0.7x rounds back to the base price

// Single source of truth for "is it worth experimenting on this price?" —
// x402-v4's banditPrice() consults this so the 2-decimal constraint lives in
// one testable place instead of a scattered magic number.
function shouldExperiment(priceAtomic) {
  return Number(priceAtomic) >= MIN_ATOMIC_FOR_EXPERIMENT;
}

function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); }
  catch (e) {
    return { version: 1, tools: {}, stats: { totalImpressions: 0, totalConversions: 0, totalRevenueUsd: 0 } };
  }
}
function saveState(s) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    atomicWrite.writeJsonAtomic(STATE_FILE, s);
  } catch (e) {}
}

function toolState(s, tool) {
  if (!s.tools[tool]) {
    s.tools[tool] = {
      arms: {},
      lastArm: 1.0,
      paused: false,
    };
    for (const a of ARMS) s.tools[tool].arms[a] = { impressions: 0, conversions: 0, revenueUsd: 0 };
  }
  return s.tools[tool];
}

function epsilonFor(t) {
  const totalImps = Object.values(t.arms).reduce((x, a) => x + a.impressions, 0);
  const eps = Math.max(EPS_FLOOR, EPS_START - Math.floor(totalImps / IMPRESSIONS_PER_EPS_STEP) * 0.05);
  return eps;
}

function revenuePerImpression(arm) {
  return arm.impressions > 0 ? arm.revenueUsd / arm.impressions : 0;
}

function totalImpressions(t) {
  return Object.values(t.arms).reduce((x, a) => x + (Number(a.impressions) || 0), 0);
}

// v17: experiment unlocks on observed exposure, not on a rare settled payment.
function experimentUnlocked(t) {
  return totalImpressions(t) >= MIN_IMPRESSIONS_FOR_EXPLOIT;
}

// ── Thompson sampling: Beta(1+conv, 1+imp-conv) posterior per arm ─────────────
// Deterministic PRNG (mulberry32) seeded from (tool, window) → identical arm
// for the same window even if the cached arm is lost on restart.
function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function standardNormal(rng) {
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// Marsaglia–Tsang gamma sampler (shape >= 1 path + boost for shape < 1).
function gammaSample(shape, rng) {
  if (shape < 1) {
    const u = Math.max(rng(), Number.MIN_VALUE);
    return gammaSample(shape + 1, rng) * Math.pow(u, 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x, v;
    do {
      x = standardNormal(rng);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rng();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

function betaSample(a, b, rng) {
  const x = gammaSample(a, rng);
  const y = gammaSample(b, rng);
  return x / (x + y);
}

function seedFor(tool, bucket) {
  return parseInt(crypto.createHash('md5').update(tool + ':thompson:' + bucket).digest('hex').slice(0, 8), 16);
}

function thompsonArm(t, seedWord) {
  const rng = makeRng(seedWord);
  let best = ARMS[0], bestDraw = -Infinity;
  for (const arm of ARMS) {
    const a = t.arms[arm] || { impressions: 0, conversions: 0 };
    const imps = Math.max(0, Number(a.impressions) || 0);
    const convs = Math.max(0, Math.min(imps, Number(a.conversions) || 0));
    const draw = betaSample(1 + convs, 1 + imps - convs, rng);
    if (draw > bestDraw) { bestDraw = draw; best = arm; }
  }
  return best;
}

function pickArm(tool) {
  const s = loadState();
  const t = toolState(s, tool);
  const unlocked = experimentUnlocked(t);
  if (t.paused || !unlocked) {
    saveState(s); // ensure tool row exists
    return { arm: 1.0, multiplier: 1.0, epsilon: 0, paused: true, policy: 'rule-price', note: 'rule price (insufficient impressions or paused)' };
  }
  const arm = thompsonArm(t, seedFor(tool, Date.now()));
  t.lastArm = arm;
  saveState(s);
  return { arm, multiplier: arm, epsilon: epsilonFor(t), paused: false, policy: 'thompson-beta' };
}

const WINDOW_MS = 15 * 60 * 1000; // price stable within a 15-min window

/**
 * v15/v17: DETERMINISTIC windowed arm — same arm for all requests in a 15-min bucket.
 *
 * Why: per-request random arms break x402 — the 402 challenge quotes a price,
 * the client pays THAT amount, and verify re-computes requirements; if the arm
 * re-rolled between challenge and payment the amounts mismatch and the
 * settlement fails. Windowed determinism makes 402 and verify agree while
 * still exploring across windows. v17 keeps this invariant; only the arm
 * selection rule changed from epsilon-greedy to Thompson sampling.
 */
function pickArmWindow(tool) {
  const s = loadState();
  const t = toolState(s, tool);
  const window = Math.floor(Date.now() / WINDOW_MS);

  // Arm is FROZEN once per (tool, window): the 402 challenge and the verify
  // recompute must see the SAME price even if impressions/conversions shift
  // mid-window (a re-roll would otherwise void in-flight settlements). Cached
  // arm also survives process restarts.
  if (t.windowArm && t.windowArm.window === window) {
    return {
      arm: t.windowArm.arm, multiplier: t.windowArm.multiplier,
      epsilon: t.windowArm.epsilon, window, paused: !!t.windowArm.paused,
      policy: t.windowArm.policy || 'thompson-beta', cached: true,
    };
  }

  let decision;
  if (t.paused || !experimentUnlocked(t)) {
    decision = { arm: 1.0, multiplier: 1.0, epsilon: 0, window, paused: true, policy: 'rule-price', note: 'rule price (insufficient impressions or paused)' };
  } else {
    const arm = thompsonArm(t, seedFor(tool, window));
    decision = { arm, multiplier: arm, epsilon: epsilonFor(t), window, paused: false, policy: 'thompson-beta' };
  }
  t.windowArm = {
    window, arm: decision.arm, multiplier: decision.multiplier,
    epsilon: decision.epsilon, paused: !!decision.paused, policy: decision.policy,
  };
  t.lastArm = decision.arm;
  saveState(s);
  return decision;
}

// resolve conversion arm: explicit arg wins; else the CURRENT window's arm
// (deterministic → same arm the challenge quoted, as long as settlement
// lands in the same or next window; cross-window drift is acceptable noise)
function recordConversion(tool, arm, usd) {
  const s = loadState();
  const t = toolState(s, tool);
  let resolved = Number(arm) || 0;
  if (!resolved || !t.arms[resolved]) {
    try { resolved = pickArmWindow(tool).arm; } catch (e) { resolved = 1.0; }
  }
  const a = t.arms[resolved];
  if (a) { a.conversions++; a.revenueUsd += Number(usd) || 0; s.stats.totalConversions++; s.stats.totalRevenueUsd += Number(usd) || 0; }
  saveState(s);
}

function recordImpression(tool, arm) {
  const s = loadState();
  const t = toolState(s, tool);
  const a = t.arms[Number(arm) || 1.0];
  if (a) { a.impressions++; s.stats.totalImpressions++; }
  saveState(s);
}

function getReport() {
  const s = loadState();
  const tools = Object.entries(s.tools).map(([tool, t]) => ({
    tool,
    paused: t.paused || !experimentUnlocked(t),
    lastArm: t.lastArm,
    arms: ARMS.map(a => ({
      multiplier: a,
      impressions: t.arms[a].impressions,
      conversions: t.arms[a].conversions,
      revenueUsd: +t.arms[a].revenueUsd.toFixed(4),
      revPerImpression: +revenuePerImpression(t.arms[a]).toFixed(6),
    })),
    winner: ARMS.slice().sort((x, y) => revenuePerImpression(t.arms[y]) - revenuePerImpression(t.arms[x]))[0],
    epsilon: epsilonFor(t),
  }));
  return {
    objective: 'revenue per impression',
    policy: 'thompson-beta',
    arms: ARMS,
    guardrail: 'unlock after ' + MIN_IMPRESSIONS_FOR_EXPLOIT + ' impressions per tool; arm = argmax Beta(1+conv,1+imp-conv)',
    stats: s.stats,
    tools,
  };
}

module.exports = {
  pickArm, pickArmWindow, recordImpression, recordConversion, getReport,
  ARMS, shouldExperiment, MIN_ATOMIC_FOR_EXPERIMENT,
  MIN_IMPRESSIONS_FOR_EXPLOIT, thompsonArm, experimentUnlocked,
};
