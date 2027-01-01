import assert from 'node:assert/strict';
import { test } from 'node:test';
import { costBasisOf, costUsd, estimatedUsd, listPriceUsd, priceRun } from '../lib/cost.ts';
import { buildRecord } from '../lib/normalize.ts';
import { parseConfig } from '../scripts/lib/config.ts';
import { apiRun, config, fixture, makeRun, NOW, RUN_PUSH, RUN_QWEN } from './helpers.ts';

const record = (id: number) => buildRecord({ repo: 'acme/app', api: apiRun(id), telemetry: fixture(id), now: NOW, refreshDays: 30 });
const near = (a: number | null, b: number, eps = 0.001) => assert.ok(a !== null && Math.abs(a - b) < eps, `${a} is not close to ${b}`);

test('a real Qwen run costs about 0.28 USD at list price, the gh-aw estimate says 14 USD', () => {
  const rec = record(RUN_QWEN);
  near(listPriceUsd(rec, config.modelPricing[rec.model!]), 0.2778);
  assert.equal(estimatedUsd(rec), 14.1100674);
  const priced = priceRun(rec, config.modelPricing);
  near(priced.usd ?? null, 0.2778);
  assert.equal(priced.costBasis, 'list');
});

test('a real Sonnet run: cache reads and the assumed cache-write price are part of the list price', () => {
  const rec = record(RUN_PUSH);
  // 74 in, 15826 out, 2371920 cache read, 86061 cache write
  near(priceRun(rec, config.modelPricing).usd ?? null, 0.6718);
  assert.equal(config.modelPricing['vertex/claude-sonnet-5@eu']!.cacheWrite, 2.75, 'assumed 1.25 x the input price of 2.20');
});

test('a token class that was used but has no price leaves the list price unknown, so the estimate takes over', () => {
  const noWritePrice = { input: 1, output: 1, cacheRead: 1 };
  const rec = makeRun({ cacheWriteTokens: 500, aic: 200 });
  assert.equal(listPriceUsd(rec, noWritePrice), null);
  const priced = priceRun(rec, { [rec.model!]: noWritePrice });
  assert.equal(priced.costBasis, 'estimate');
  assert.equal(priced.usd, 2);
  assert.notEqual(listPriceUsd(makeRun({ cacheWriteTokens: 0 }), noWritePrice), null, 'no cache writes, nothing to price');
});

test('no price entry or unknown tokens fall back to the estimate, and without any cost it stays unknown', () => {
  assert.equal(priceRun(makeRun({ model: 'some/other-model', aic: 100 }), config.modelPricing).costBasis, 'estimate');
  assert.equal(priceRun(makeRun({ inputTokens: null, aic: 100 }), config.modelPricing).costBasis, 'estimate');
  const none = priceRun(makeRun({ model: null, inputTokens: null, outputTokens: null, aic: null }), config.modelPricing);
  assert.equal(none.usd, null, 'unknown is never zero');
  assert.equal(none.costBasis, null);
});

test('zero tokens at list price is zero, not unknown', () => {
  const rec = makeRun({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });
  assert.equal(priceRun(rec, config.modelPricing).usd, 0);
});

test('pricing does not change the stored record, and records that were never priced count with the estimate', () => {
  const rec = makeRun({ aic: 150 });
  const priced = priceRun(rec, config.modelPricing);
  assert.ok(!('usd' in rec), 'the history stays free of prices');
  assert.notEqual(priced, rec);
  assert.equal(costUsd(rec), 1.5);
  assert.equal(costBasisOf(rec), 'estimate');
  assert.equal(costBasisOf(makeRun({ aic: null })), null);
});

test('the price list in the config is validated', () => {
  const base = JSON.stringify({ ...config });
  assert.doesNotThrow(() => parseConfig(base));
  const bad = { ...config, modelPricing: { m: { input: -1, output: 1, cacheRead: 1 } } };
  assert.throws(() => parseConfig(JSON.stringify(bad)), /modelPricing\.m\.input/);
  const bad2 = { ...config, modelPricing: { m: { input: 1, output: 1, cacheRead: 1, cacheWrite: 'x' } } };
  assert.throws(() => parseConfig(JSON.stringify(bad2)), /cacheWrite/);
});
