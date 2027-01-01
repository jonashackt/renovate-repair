import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeRecords, needsRefresh, recordKey, sinceDate, upsert } from '../lib/merge.ts';
import { makeRun, NOW } from './helpers.ts';

test('records are identified by repository, run id and attempt', () => {
  const a = makeRun({ runId: 5, attempt: 1 });
  const b = makeRun({ runId: 5, attempt: 2 });
  const c = makeRun({ runId: 5, repo: 'acme/other' });
  assert.equal(new Set([a, b, c].map(recordKey)).size, 3);
});

test('upsert deduplicates and is idempotent', () => {
  const a = makeRun({ runId: 1 });
  const b = makeRun({ runId: 2, createdAt: '2026-12-31T10:00:00.000Z' });
  const first = upsert([], [a, b, a], NOW, 30);
  assert.equal(first.records.length, 2);
  assert.equal(first.added, 2);
  assert.equal(first.updated, 1, 'the duplicate in the input is an update of the first insert');
  const second = upsert(first.records, [a, b], NOW, 30);
  assert.deepEqual(second.records, first.records);
  assert.equal(second.added, 0);
});

test('the same run id with another attempt is a separate record', () => {
  const out = upsert([makeRun({ runId: 1, attempt: 1 })], [makeRun({ runId: 1, attempt: 2 })], NOW, 30);
  assert.equal(out.records.length, 2);
});

test('records are sorted newest first', () => {
  const out = upsert([], [makeRun({ runId: 1, createdAt: '2026-12-01T00:00:00.000Z' }), makeRun({ runId: 2, createdAt: '2026-12-05T00:00:00.000Z' })], NOW, 30);
  assert.deepEqual(out.records.map((r) => r.runId), [2, 1]);
});

test('a later collection without artifacts does not erase known cost and evidence', () => {
  const old = makeRun({ runId: 1, aic: 120, model: 'vertex/claude-sonnet-5@eu', outputTokens: 999, fixCommit: 'd'.repeat(40) });
  const fresh = makeRun({ runId: 1, telemetry: false, aic: null, model: null, outputTokens: null, fixCommit: null, escalated: false });
  const merged = mergeRecords(old, fresh);
  assert.equal(merged.aic, 120);
  assert.equal(merged.model, 'vertex/claude-sonnet-5@eu');
  assert.equal(merged.outputTokens, 999);
  assert.equal(merged.fixCommit, 'd'.repeat(40));
  assert.equal(merged.telemetry, true);
});

test('fresh telemetry replaces old values', () => {
  const merged = mergeRecords(makeRun({ aic: 10 }), makeRun({ aic: 20 }));
  assert.equal(merged.aic, 20);
});

test('a re-collected run does not throw away a refreshed pull request state', () => {
  const old = makeRun({ pr: { number: 7, title: 'Update x', state: 'merged', mergedAt: '2026-12-30T11:00:00.000Z' } });
  const fresh = makeRun({ pr: { number: 7, title: null, state: 'unknown', mergedAt: null }, ci: null });
  const merged = mergeRecords(old, fresh);
  assert.equal(merged.pr?.state, 'merged');
  assert.equal(merged.ci, 'green');
});

test('pending outcomes are refreshed, final ones are not', () => {
  assert.equal(needsRefresh(makeRun({ final: false }), NOW, 30), true);
  assert.equal(needsRefresh(makeRun({ final: true }), NOW, 30), false);
  assert.equal(needsRefresh(makeRun({ final: false, createdAt: '2026-10-01T00:00:00.000Z' }), NOW, 30), false, 'too old');
});

test('incremental window: a small overlap behind the newest run, or the backfill window', () => {
  const since = sinceDate([makeRun({ createdAt: '2026-12-30T10:00:00.000Z' })], NOW, { backfillDays: 90, overlapDays: 2 });
  assert.equal(since, '2026-12-28T10:00:00.000Z');
  const first = sinceDate([], NOW, { backfillDays: 90, overlapDays: 2 });
  assert.equal(first, '2026-10-03T12:00:00.000Z');
  const ancient = sinceDate([makeRun({ createdAt: '2025-01-01T00:00:00.000Z' })], NOW, { backfillDays: 90, overlapDays: 2 });
  assert.equal(ancient, '2026-10-03T12:00:00.000Z', 'never reaches further back than the backfill window');
});
