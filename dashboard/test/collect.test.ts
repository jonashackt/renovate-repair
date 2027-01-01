import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectAll, collectRepository } from '../scripts/collect-runs.ts';
import { apiRun, config, fakeGh, fixture, memoryStore, NOW, repo, RUN_ESCALATED, RUN_NOOP, RUN_PUSH } from './helpers.ts';

const PUSH_SHA = fixture(RUN_PUSH).safe_outputs!.find((s) => s.type === 'push_to_pull_request_branch')!.after_state!.head_sha!;

/** A small repository history: one pushed fix, one escalation, one skipped and one cancelled run. */
const history = [
  apiRun(RUN_PUSH, { created_at: '2026-12-30T10:00:00Z' }),
  apiRun(RUN_ESCALATED, { created_at: '2026-12-30T09:00:00Z' }),
  apiRun(RUN_NOOP, { created_at: '2026-12-29T09:00:00Z' }),
  apiRun(900, { conclusion: 'skipped', created_at: '2026-12-30T08:00:00Z' }),
  apiRun(901, { conclusion: 'cancelled', created_at: '2026-12-30T07:00:00Z' }),
];

const handlers = (over: Parameters<typeof fakeGh>[0] = {}) => ({
  pages: () => history,
  logs: () => [fixture(RUN_PUSH), fixture(RUN_ESCALATED), fixture(RUN_NOOP)],
  get: (path: string, q?: Record<string, string | number>) => {
    if (path.endsWith('/actions/runs') && q?.head_sha === PUSH_SHA) return { workflow_runs: [{ name: 'ci', status: 'completed', conclusion: 'success' }, { name: 'other-workflow', status: 'completed', conclusion: 'failure' }] };
    if (path.endsWith('/pulls/105')) return { state: 'closed', merged: true, merged_at: '2026-12-30T11:00:00Z', title: 'Update dependency nuxt' };
    if (path.includes('/pulls/')) return { state: 'open', title: 'Update dependency other' };
    return undefined;
  },
  ...over,
});

test('first collection: kinds, outcomes, telemetry and the CI and merge refresh', async () => {
  const { gh } = fakeGh(handlers());
  const res = await collectRepository(gh, repo, [], config, NOW);
  const byId = new Map(res.records.map((r) => [r.runId, r]));

  assert.equal(res.records.length, 5);
  assert.equal(byId.get(900)!.kind, 'skipped');
  assert.equal(byId.get(901)!.kind, 'cancelled');
  assert.equal(byId.get(RUN_NOOP)!.outcome, 'noop');
  assert.equal(byId.get(RUN_ESCALATED)!.outcome, 'escalated');

  const fix = byId.get(RUN_PUSH)!;
  assert.equal(fix.ci, 'green', 'only the workflow named like the repository CI counts');
  assert.equal(fix.outcome, 'repaired');
  assert.equal(fix.pr?.state, 'merged');
  assert.equal(fix.pr?.title, 'Update dependency nuxt');
  assert.equal(fix.final, true);
  assert.equal(fix.aic, 103.472475);

  assert.equal(res.repository.status, 'ok');
  assert.equal(res.repository.lastCollectedAt, NOW);
  assert.equal(res.repository.firstRunAt, '2026-12-29T09:00:00.000Z');
});

test('telemetry is requested only for runs that can have it', async () => {
  const { gh, calls } = fakeGh(handlers());
  await collectRepository(gh, repo, [], config, NOW);
  const logCalls = calls.filter((c) => c.startsWith('logs'));
  assert.equal(logCalls.length, 1);
  assert.ok(!logCalls[0]!.includes('900') && !logCalls[0]!.includes('901'), 'skipped and cancelled runs are outside the requested range');
});

test('a second collection is idempotent and asks gh-aw for nothing', async () => {
  const first = fakeGh(handlers());
  const a = await collectRepository(first.gh, repo, [], config, NOW);
  const second = fakeGh(handlers());
  const b = await collectRepository(second.gh, repo, a.records, config, NOW);
  assert.deepEqual(b.records, a.records);
  assert.equal(b.report.runs, 0);
  assert.equal(second.calls.filter((c) => c.startsWith('logs')).length, 0);
});

test('missing artifacts: the run is kept with unknown cost and evidence, and retried later', async () => {
  const noLogs = fakeGh(handlers({ logs: () => [] }));
  const a = await collectRepository(noLogs.gh, repo, [], config, NOW);
  const rec = a.records.find((r) => r.runId === RUN_PUSH)!;
  assert.equal(rec.telemetry, false);
  assert.equal(rec.aic, null);
  assert.equal(rec.outcome, 'unknown');

  const later = fakeGh(handlers());
  const b = await collectRepository(later.gh, repo, a.records, config, NOW);
  assert.equal(b.records.find((r) => r.runId === RUN_PUSH)!.aic, 103.472475, 'telemetry showed up later and is merged in');
  assert.equal(later.calls.filter((c) => c.startsWith('logs')).length, 1);
});

test('a failing gh aw call degrades to a partial result instead of failing the repository', async () => {
  const { gh } = fakeGh(handlers({ logs: undefined }));
  const res = await collectRepository(gh, repo, [], config, NOW);
  assert.equal(res.repository.status, 'partial');
  assert.match(res.repository.note ?? '', /telemetry unavailable/);
  assert.equal(res.records.length, 5, 'the run list itself still arrived');
});

test('a failing CI lookup is reported and does not lose the record', async () => {
  const { gh } = fakeGh(handlers({ get: (path) => (path.endsWith('/actions/runs') ? new Error('boom') : undefined) }));
  const res = await collectRepository(gh, repo, [], config, NOW);
  assert.equal(res.repository.status, 'partial');
  assert.match(res.repository.note ?? '', /refresh failed/);
  assert.equal(res.records.find((r) => r.runId === RUN_PUSH)!.outcome, 'pending', 'the pushed fix stays unverified');
});

test('a pushed fix whose CI is still running is refreshed on the next collection', async () => {
  let ciState = 'in_progress';
  const h = () => handlers({ get: (path, q) => (path.endsWith('/actions/runs') && q?.head_sha === PUSH_SHA ? { workflow_runs: [{ name: 'ci', status: ciState, conclusion: ciState === 'completed' ? 'success' : null }] } : path.endsWith('/pulls/105') ? { state: 'open' } : undefined) });
  const a = await collectRepository(fakeGh(h()).gh, repo, [], config, NOW);
  assert.equal(a.records.find((r) => r.runId === RUN_PUSH)!.outcome, 'pending');
  ciState = 'completed';
  const b = await collectRepository(fakeGh(h()).gh, repo, a.records, config, '2027-01-01T18:00:00.000Z');
  assert.equal(b.records.find((r) => r.runId === RUN_PUSH)!.outcome, 'repaired');
});

test('one broken repository does not stop the others', async () => {
  const good = { ...repo, name: 'acme/good' };
  const bad = { ...repo, name: 'acme/bad' };
  const { gh } = fakeGh(handlers({ pages: (path) => { if (path.includes('/acme/bad/')) throw new Error('HTTP 500 for token ghp_' + 'x'.repeat(36)); return history; } }));
  const store = memoryStore();
  const out = await collectAll(gh, config, [bad, good], store, { now: NOW });
  assert.equal(out.report.find((r) => r.name === 'acme/bad')!.status, 'failed');
  assert.ok(!JSON.stringify(out).includes('ghp_'), 'error messages are sanitized');
  assert.equal(out.report.find((r) => r.name === 'acme/good')!.status, 'ok');
  assert.equal(store.data['acme/good']!.length, 5);
  assert.equal(store.data['acme/bad'], undefined, 'a failed repository keeps its old history untouched');
});

test('the rate limit reserve stops collection politely', async () => {
  const { gh, calls } = fakeGh(handlers({ rate: () => 10 }));
  const out = await collectAll(gh, config, [repo], memoryStore(), { now: NOW });
  assert.equal(out.report[0]!.status, 'partial');
  assert.match(out.report[0]!.note ?? '', /rate limit/);
  assert.equal(calls.filter((c) => c.startsWith('pages')).length, 0, 'no API calls once the reserve is hit');
});
