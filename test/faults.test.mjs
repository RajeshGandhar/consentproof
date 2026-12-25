import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { RULES } from '../src/verdict.mjs';

const spec = JSON.parse(readFileSync(new URL('../demo-shop/faults.json', import.meta.url), 'utf8')), faults = Object.entries(spec.faults);
const key = (e) => `${e.vendor}|${e.vantage}|${e.event}`;

test('20 faults, each with its own signature, so one finding cannot stand in for two faults', () => {
  assert.equal(faults.length, 20);
  assert.equal(new Set(faults.map(([, f]) => key(f.expect))).size, 20);
  for (const [id, f] of faults) assert.ok(RULES[f.expect.rule], id);
});
test('five pairs of different faults', () => { assert.equal(spec.pairs.length, 5); assert.equal(new Set(spec.pairs.flat()).size, 10); });
test('the detector and the scenarios never mention a fault', () => {
  for (const f of ['src/verdict.mjs', 'src/finder.mjs', 'src/links.mjs', 'src/runner.mjs', 'src/adapters.mjs', 'src/proxy.mjs', 'src/report.mjs', 'demo-shop/consentproof.config.mjs']) assert.doesNotMatch(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), /\bF[012]\d\b|FAULTS|faults\.json/, f);
});
