import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attemptOnPr, byModel, byRepo, dailySeries, DAY, filterRuns, inputTotal, needsHuman, prResults, summarize } from '../lib/aggregate.ts';
import { estimatedUsd, priceRun } from '../lib/cost.ts';
import { makeRun, repo } from './helpers.ts';
import type { RunRecord } from '../lib/types.ts';

const NOW_MS = Date.parse('2027-01-01T12:00:00.000Z');
const at = (daysAgo: number) => new Date(NOW_MS - daysAgo * DAY).toISOString();

const runs: RunRecord[] = [
  makeRun({ runId: 1, createdAt: at(1), outcome: 'repaired', aic: 100 }),
  makeRun({ runId: 2, createdAt: at(1), outcome: 'repaired', aic: 200, pr: { number: 8, title: 't', state: 'open', mergedAt: null } }),
  makeRun({ runId: 3, createdAt: at(2), outcome: 'failed', failReason: 'ci_red', aic: 300, ci: 'red' }),
  makeRun({ runId: 4, createdAt: at(2), outcome: 'escalated', fixCommit: null, escalated: true, ci: null, aic: 50, pr: { number: 9, title: 't', state: 'open', mergedAt: null } }),
  makeRun({ runId: 5, createdAt: at(3), outcome: 'noop', fixCommit: null, ci: null, aic: 400, pr: null }),
  makeRun({ runId: 6, createdAt: at(3), outcome: 'pending', ci: 'pending', aic: 10 }),
  makeRun({ runId: 7, createdAt: at(3), outcome: 'repaired', aic: null, telemetry: false }),
  makeRun({ runId: 8, createdAt: at(1), kind: 'skipped', outcome: null, aic: null, pr: null, fixCommit: null, ci: null, telemetry: false }),
  makeRun({ runId: 9, createdAt: at(1), kind: 'cancelled', outcome: null, aic: null, pr: null, fixCommit: null, ci: null, telemetry: false }),
  makeRun({ runId: 10, createdAt: at(0.01), kind: 'running', outcome: 'running', aic: null, pr: null, fixCommit: null, ci: null, telemetry: false }),
];

test('workflow runs, skipped runs and agent executions are counted separately', () => {
  const s = summarize(runs, 1);
  assert.equal(s.workflowRuns, 10);
  assert.equal(s.skipped, 1);
  assert.equal(s.cancelled, 1);
  assert.equal(s.agentRuns, 8, 'seven finished agent runs plus the one that is still running');
  assert.equal(s.running, 1);
});

test('repair outcomes and the success rate', () => {
  const s = summarize(runs, 1);
  assert.equal(s.repaired, 3);
  assert.equal(s.failed, 1);
  assert.equal(s.escalated, 1);
  assert.equal(s.noop, 1);
  assert.equal(s.pending, 1);
  assert.equal(s.decided, 5, 'noop, pending and running are not decided');
  assert.equal(s.successRate, 3 / 5);
});

test('merging is tracked separately from the repair', () => {
  const s = summarize(runs, 1);
  assert.equal(s.merged, 2, 'repaired runs 1 and 7 have a merged pull request, run 2 is still open');
  assert.equal(s.repaired, 3);
});

test('cost: known spend only, coverage shown, unknown is not zero', () => {
  const s = summarize(runs, 1);
  // known: 100 + 200 + 300 + 50 + 400 + 10 = 1060 AIC = $10.60, run 7 has no cost
  assert.ok(Math.abs(s.usd - 10.6) < 1e-9);
  assert.equal(s.costCoverage, 6 / 7, 'six of seven finished agent runs carry a cost');
  assert.ok(Math.abs(s.usdRepaired - 3) < 1e-9);
  assert.ok(Math.abs(s.usdOther - 7.6) < 1e-9);
});

test('cost per successful repair includes what failed runs cost', () => {
  const s = summarize(runs, 1);
  assert.ok(Math.abs((s.costPerRepair ?? 0) - 10.6 / 3) < 1e-9);
  assert.equal(summarize([makeRun({ outcome: 'failed', aic: 100 })], 1).costPerRepair, null, 'no repair, no cost per repair');
});

test('an empty selection yields nulls, not NaN', () => {
  const s = summarize([], 0);
  assert.equal(s.successRate, null);
  assert.equal(s.costCoverage, null);
  assert.equal(s.costPerRepair, null);
  assert.equal(s.avgDurationSec, null);
  assert.equal(s.usd, 0);
});

test('estimated cost of a run is null when unknown', () => {
  assert.equal(estimatedUsd({ aic: null }), null);
  assert.equal(estimatedUsd({ aic: 150 }), 1.5);
  assert.equal(estimatedUsd({ aic: 0 }), 0);
});

test('repair attempts per pull request', () => {
  const two = [makeRun({ runId: 1, pr: { number: 7, title: null, state: 'open', mergedAt: null } }), makeRun({ runId: 2, pr: { number: 7, title: null, state: 'open', mergedAt: null } }), makeRun({ runId: 3, pr: { number: 8, title: null, state: 'open', mergedAt: null } })];
  const s = summarize(two, 1);
  assert.equal(s.prsTouched, 2);
  assert.equal(s.avgAttemptsPerPr, 1.5);
});

test('filters by time range and repository', () => {
  const all = { days: null, repos: new Set(['acme/app']) };
  assert.equal(filterRuns(runs, all, NOW_MS).length, 10);
  assert.equal(filterRuns(runs, { days: 1.5, repos: new Set(['acme/app']) }, NOW_MS).length, 5);
  assert.equal(filterRuns(runs, { days: null, repos: new Set(['other/repo']) }, NOW_MS).length, 0);
});

test('daily series has one entry per day, cumulative cost and a rolling cost per repair', () => {
  const days = dailySeries(runs, NOW_MS - 4 * DAY, NOW_MS);
  assert.equal(days.length, 5);
  const last = days.at(-1)!;
  assert.ok(Math.abs(last.cumulativeUsd - 10.6) < 1e-9);
  assert.ok(Math.abs(days.at(-2)!.usd - 3) < 1e-9, 'the day before yesterday: 100 + 200 AIC');
  assert.equal(days[0]!.usd, 0, 'quiet days stay in the series');
  assert.ok(Math.abs((last.costPerRepair7d ?? 0) - 10.6 / 3) < 1e-9);
});

test('per-model breakdown uses model labels and keeps unknown costs out of the sum', () => {
  const rows = byModel([makeRun({ model: 'vertex/claude-sonnet-5@eu', aic: 100 }), makeRun({ runId: 2, model: 'tensorx/qwen4-35b-a3b', aic: 1000, outcome: 'failed' }), makeRun({ runId: 3, model: 'vertex/claude-sonnet-5@eu', aic: null })]);
  assert.equal(rows[0]!.label, 'tensorx/qwen4-35b-a3b');
  assert.equal(rows[0]!.costPerRepair, null, 'no repair, no cost per repair');
  assert.equal(rows[1]!.label, 'claude-sonnet-5');
  assert.equal(rows[1]!.runs, 2);
  assert.equal(rows[1]!.usd, 1, 'the run without a cost adds nothing');
  assert.equal(rows[1]!.costPerRepair, 0.5);
});

test('repository rows carry health and last run', () => {
  const rows = byRepo({ repositories: [repo] }, runs, { days: 30, repos: new Set(['acme/app']) }, NOW_MS);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.agentRuns, 8);
  assert.equal(rows[0]!.daily.length, 30);
  assert.ok(['healthy', 'attention'].includes(rows[0]!.health));
});

test('escalations with an open pull request need a human', () => {
  assert.deepEqual(needsHuman(runs).map((r) => r.runId), [4]);
});

test('attempt number on a pull request counts agent runs in time order', () => {
  const pr = { number: 7, title: null, state: 'open' as const, mergedAt: null };
  const list = [
    makeRun({ runId: 2, createdAt: '2026-12-30T12:00:00.000Z', pr }),
    makeRun({ runId: 1, createdAt: '2026-12-30T10:00:00.000Z', pr }),
    makeRun({ runId: 3, createdAt: '2026-12-30T11:00:00.000Z', pr: { ...pr, number: 8 } }),
    makeRun({ runId: 4, kind: 'skipped', outcome: null, pr: null }),
  ];
  const a = attemptOnPr(list);
  assert.equal(a.get('acme/app#1#1'), 1);
  assert.equal(a.get('acme/app#2#1'), 2);
  assert.equal(a.get('acme/app#3#1'), 1);
  assert.equal(a.has('acme/app#4#1'), false);
});

test('input tokens include cache reads and writes', () => {
  const r = makeRun({ inputTokens: 100, cacheReadTokens: 5000, cacheWriteTokens: 300 });
  assert.equal(inputTotal(r), 5400);
  assert.equal(inputTotal(makeRun({ inputTokens: null })), null, 'unknown stays unknown');
  assert.equal(summarize([r, makeRun({ runId: 2, inputTokens: null })], 1).inputTokens, 5400);
  assert.equal(byModel([r])[0]!.inputTokens, 5400);
});

test('summary uses list prices where available and reports the fallback and the gh-aw estimate separately', () => {
  const pricing = { 'vertex/claude-sonnet-5@eu': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 } };
  const base = { inputTokens: 1_000_000, outputTokens: 100_000, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const listed = priceRun(makeRun({ runId: 1, ...base, aic: 5000 }), pricing); // 2 + 1 = $3 list, $50 estimate
  const fallback = priceRun(makeRun({ runId: 2, model: 'other/model', ...base, aic: 200 }), pricing); // $2 estimate
  const unknown = priceRun(makeRun({ runId: 3, model: null, inputTokens: null, outputTokens: null, aic: null }), pricing);
  const s = summarize([listed, fallback, unknown], 1);
  assert.equal(s.usd, 5);
  assert.equal(s.usdGhAw, 52);
  assert.equal(s.listPriced, 1);
  assert.equal(s.estimated, 1);
  assert.equal(s.costCoverage, 2 / 3);
  const models = byModel([listed, fallback]);
  assert.equal(models.find((m) => m.model === 'other/model')!.listPriced, 0);
  assert.equal(models.find((m) => m.model === 'vertex/claude-sonnet-5@eu')!.usdGhAw, 50);
});

const pr = (n: number, state: 'open' | 'merged' = 'merged') => ({ number: n, title: null, state, mergedAt: null });

test('pull request outcome: retries that end in a repair make the PR repaired', () => {
  const list = [
    makeRun({ runId: 1, createdAt: at(3), outcome: 'failed', failReason: 'ci_red', ci: 'red', pr: pr(7) }),
    makeRun({ runId: 2, createdAt: at(2), outcome: 'failed', failReason: 'ci_red', ci: 'red', pr: pr(7) }),
    makeRun({ runId: 3, createdAt: at(1), outcome: 'repaired', pr: pr(7) }),
  ];
  const res = prResults(list);
  assert.equal(res.length, 1);
  assert.deepEqual(res[0], { repo: 'acme/app', number: 7, outcome: 'repaired', runs: 3, merged: true });
  const s = summarize(list, 1);
  assert.equal(s.successRate, 1 / 3, 'the run level still shows the two failed tries');
  assert.equal(s.prRepairRate, 1, 'the pull request level shows that the PR was repaired');
  assert.equal(s.prsRepaired, 1);
  assert.equal(s.prsMerged, 1);
});

test('pull request outcome: escalated, failed and open pull requests', () => {
  const list = [
    makeRun({ runId: 1, outcome: 'escalated', escalated: true, fixCommit: null, ci: null, pr: pr(1, 'open') }),
    makeRun({ runId: 2, outcome: 'failed', failReason: 'ci_red', ci: 'red', pr: pr(2, 'open') }),
    makeRun({ runId: 3, outcome: 'pending', ci: 'pending', pr: pr(3, 'open') }),
    makeRun({ runId: 4, outcome: 'escalated', escalated: true, fixCommit: null, ci: null, pr: pr(4, 'open') }),
    makeRun({ runId: 5, outcome: 'pending', ci: 'pending', pr: pr(4, 'open') }),
    makeRun({ runId: 6, outcome: 'repaired', pr: pr(5) }),
  ];
  const byNumber = new Map(prResults(list).map((p) => [p.number, p.outcome]));
  assert.equal(byNumber.get(1), 'escalated');
  assert.equal(byNumber.get(2), 'failed');
  assert.equal(byNumber.get(3), 'open');
  assert.equal(byNumber.get(4), 'open', 'a pending fix after an escalation is not decided yet');
  assert.equal(byNumber.get(5), 'repaired');
  const s = summarize(list, 1);
  assert.equal(s.prs, 5);
  assert.equal(s.prRepairRate, 1 / 3, 'repaired / (repaired + escalated + failed), open PRs are left out');
  assert.equal(s.prsEscalated, 1);
  assert.equal(s.prsOpen, 2);
});

test('runs without a pull request link are not part of the pull request figures', () => {
  const list = [makeRun({ runId: 1, outcome: 'failed', failReason: 'workflow_failure', fixCommit: null, ci: null, pr: null }), makeRun({ runId: 2, outcome: 'noop', fixCommit: null, ci: null, pr: null })];
  const s = summarize(list, 1);
  assert.equal(s.prs, 0);
  assert.equal(s.prRepairRate, null);
  assert.equal(s.failed, 1, 'the failed run is still counted on the run level');
});

test('repository health: a failed try that a later run repaired is fine, an unresolved failure is not', () => {
  const recent = (daysAgo: number) => new Date(NOW_MS - daysAgo * DAY).toISOString();
  const fixed = [
    makeRun({ runId: 1, createdAt: recent(2), outcome: 'failed', failReason: 'ci_red', ci: 'red', pr: pr(7) }),
    makeRun({ runId: 2, createdAt: recent(1), outcome: 'repaired', pr: pr(7) }),
  ];
  const f = { days: 30, repos: new Set(['acme/app']) };
  assert.equal(byRepo({ repositories: [repo] }, fixed, f, NOW_MS)[0]!.health, 'healthy');
  const stuck = [makeRun({ runId: 3, createdAt: recent(1), outcome: 'failed', failReason: 'ci_red', ci: 'red', pr: pr(8) })];
  assert.equal(byRepo({ repositories: [repo] }, stuck, f, NOW_MS)[0]!.health, 'attention');
  const noPrFailure = [makeRun({ runId: 4, createdAt: recent(1), outcome: 'failed', failReason: 'workflow_failure', fixCommit: null, ci: null, pr: null })];
  assert.equal(byRepo({ repositories: [repo] }, noPrFailure, f, NOW_MS)[0]!.health, 'attention', 'a failure without a PR cannot be resolved by a later run');
  assert.equal(byRepo({ repositories: [repo] }, [], f, NOW_MS)[0]!.health, 'idle');
});
