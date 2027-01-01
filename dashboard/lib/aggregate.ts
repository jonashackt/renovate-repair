import { costBasisOf, costUsd, estimatedUsd } from './cost.ts';
import { modelLabel } from './format.ts';
import type { Dataset, Filter, RepositoryRecord, RunRecord } from './types.ts';

// Metric definitions shared by the collector, the tests and the site:
// - workflow run:      any execution of the renovate-repair workflow, including skipped and cancelled ones
// - agent execution:   a run where the agent actually started (kind agent, or still running)
// - successful repair: a fix was pushed AND the CI run after the push is green
// - failed repair:     no working fix (CI still red, workflow failure, timeout)
// - escalation:        the agent stopped on purpose and left a review comment
// - success rate:      repaired / (repaired + failed + escalated); noop, pending, running and unknown are not decided yet or not informative
// - merged:            a successful repair whose pull request was merged (tracked separately from the repair itself)
// - cost:              tokens of the run at the price list of its model (see cost.ts). Where that is not possible,
//                      gh-aw's estimate (AI Credits of the agent job, 1 AIC = 0.01 USD, without the threat detection job).
//                      Unknown is never zero.
// - cost per repair:   all known spend (also failed and escalated runs) / successful repairs
// - input tokens:      everything sent to the model, cache reads and writes included

export const DAY = 86_400_000;

export function filterRuns(runs: RunRecord[], f: Filter, now: number): RunRecord[] {
  const from = f.days === null ? -Infinity : now - f.days * DAY;
  return runs.filter((r) => Date.parse(r.createdAt) >= from && f.repos.has(r.repo));
}

export const isAgent = (r: RunRecord) => r.kind === 'agent' || r.kind === 'running';

/**
 * All tokens sent to the model, including cached ones. With prompt caching almost all input of an
 * agent run is cache read or write, the plain `inputTokens` field alone would look tiny.
 */
export const inputTotal = (r: Pick<RunRecord, 'inputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>): number | null =>
  r.inputTokens === null ? null : r.inputTokens + (r.cacheReadTokens ?? 0) + (r.cacheWriteTokens ?? 0);

export interface Summary {
  repos: number;
  workflowRuns: number;
  skipped: number;
  cancelled: number;
  agentRuns: number;
  decided: number;
  running: number;
  pending: number;
  noop: number;
  unknown: number;
  repaired: number;
  failed: number;
  escalated: number;
  merged: number;
  successRate: number | null;
  usd: number;
  usdRepaired: number;
  usdOther: number;
  /** gh-aw's own estimate for the same runs, to compare with the list-price figure. */
  usdGhAw: number;
  /** Completed agent runs costed at list price, and those that fall back to gh-aw's estimate. */
  listPriced: number;
  estimated: number;
  /** Share of completed agent runs that carry a cost value. */
  costCoverage: number | null;
  costPerRepair: number | null;
  inputTokens: number;
  outputTokens: number;
  requests: number;
  avgDurationSec: number | null;
  prsTouched: number;
  avgAttemptsPerPr: number | null;
}

const count = (runs: RunRecord[], outcome: string) => runs.filter((r) => r.outcome === outcome).length;
const sum = (xs: (number | null)[]) => xs.reduce<number>((s, x) => s + (x ?? 0), 0);

export function summarize(runs: RunRecord[], repoCount: number): Summary {
  const agent = runs.filter(isAgent);
  const completed = agent.filter((r) => r.kind === 'agent');
  const known = completed.filter((r) => costUsd(r) !== null);
  const repaired = count(agent, 'repaired');
  const failed = count(agent, 'failed');
  const escalated = count(agent, 'escalated');
  const decided = repaired + failed + escalated;
  const total = sum(known.map(costUsd));
  const usdRepaired = sum(known.filter((r) => r.outcome === 'repaired').map(costUsd));
  const withDuration = completed.filter((r) => r.durationSec !== null);
  const perPr = new Map<string, number>();
  for (const r of agent) if (r.pr) perPr.set(`${r.repo}#${r.pr.number}`, (perPr.get(`${r.repo}#${r.pr.number}`) ?? 0) + 1);

  return {
    repos: repoCount,
    workflowRuns: runs.length,
    skipped: runs.filter((r) => r.kind === 'skipped').length,
    cancelled: runs.filter((r) => r.kind === 'cancelled').length,
    agentRuns: agent.length,
    decided,
    running: count(agent, 'running'),
    pending: count(agent, 'pending'),
    noop: count(agent, 'noop'),
    unknown: count(agent, 'unknown'),
    repaired,
    failed,
    escalated,
    merged: agent.filter((r) => r.outcome === 'repaired' && r.pr?.state === 'merged').length,
    successRate: decided ? repaired / decided : null,
    usd: total,
    usdRepaired,
    usdOther: total - usdRepaired,
    usdGhAw: sum(completed.map(estimatedUsd)),
    listPriced: completed.filter((r) => costBasisOf(r) === 'list').length,
    estimated: completed.filter((r) => costBasisOf(r) === 'estimate').length,
    costCoverage: completed.length ? known.length / completed.length : null,
    costPerRepair: repaired ? total / repaired : null,
    inputTokens: sum(agent.map(inputTotal)),
    outputTokens: sum(agent.map((r) => r.outputTokens)),
    requests: sum(agent.map((r) => r.requests)),
    avgDurationSec: withDuration.length ? sum(withDuration.map((r) => r.durationSec)) / withDuration.length : null,
    prsTouched: perPr.size,
    avgAttemptsPerPr: perPr.size ? sum([...perPr.values()]) / perPr.size : null,
  };
}

export interface Day {
  date: string; // YYYY-MM-DD, UTC
  ts: number;
  repaired: number;
  failed: number;
  escalated: number;
  usd: number;
  usdRepaired: number;
  usdOther: number;
  inputTokens: number;
  outputTokens: number;
  cumulativeUsd: number;
  costPerRepair7d: number | null;
}

/** One entry per UTC day from `from` to `to`, so quiet days show up as zero instead of disappearing. */
export function dailySeries(runs: RunRecord[], from: number, to: number): Day[] {
  const startDay = Math.floor(from / DAY) * DAY;
  const n = Math.max(1, Math.floor(to / DAY) - Math.floor(startDay / DAY) + 1);
  const out: Day[] = Array.from({ length: n }, (_, i) => {
    const ts = startDay + i * DAY;
    return { date: new Date(ts).toISOString().slice(0, 10), ts, repaired: 0, failed: 0, escalated: 0, usd: 0, usdRepaired: 0, usdOther: 0, inputTokens: 0, outputTokens: 0, cumulativeUsd: 0, costPerRepair7d: null };
  });
  for (const r of runs) {
    if (!isAgent(r)) continue;
    const day = out[Math.floor((Date.parse(r.createdAt) - startDay) / DAY)];
    if (!day) continue;
    if (r.outcome === 'repaired') day.repaired++;
    if (r.outcome === 'failed') day.failed++;
    if (r.outcome === 'escalated') day.escalated++;
    day.inputTokens += inputTotal(r) ?? 0;
    day.outputTokens += r.outputTokens ?? 0;
    const c = costUsd(r);
    if (c !== null) {
      day.usd += c;
      if (r.outcome === 'repaired') day.usdRepaired += c;
      else day.usdOther += c;
    }
  }
  let cum = 0;
  out.forEach((day, i) => {
    cum += day.usd;
    day.cumulativeUsd = cum;
    const win = out.slice(Math.max(0, i - 6), i + 1);
    const rep = win.reduce((s, x) => s + x.repaired, 0);
    day.costPerRepair7d = rep ? win.reduce((s, x) => s + x.usd, 0) / rep : null;
  });
  return out;
}

export type Health = 'healthy' | 'attention' | 'idle';

export interface RepoRow extends Summary {
  name: string;
  stack: string | null;
  version: string | null;
  status: RepositoryRecord['status'];
  lastRun: RunRecord | null;
  health: Health;
  /** Decided executions per day, for sparklines. */
  daily: number[];
}

export function byRepo(ds: Pick<Dataset, 'repositories'>, runs: RunRecord[], f: Filter, now: number): RepoRow[] {
  const from = f.days === null ? Math.min(now, ...runs.map((r) => Date.parse(r.createdAt))) : now - f.days * DAY;
  return ds.repositories
    .filter((repo) => f.repos.has(repo.name))
    .map((repo) => {
      const mine = runs.filter((r) => r.repo === repo.name);
      const s = summarize(mine, 1);
      const agent = mine.filter(isAgent);
      const last = agent[0] ?? null;
      const recent = agent.filter((r) => Date.parse(r.createdAt) > now - 7 * DAY && ['repaired', 'failed', 'escalated'].includes(r.outcome ?? ''));
      const bad = recent.filter((r) => r.outcome !== 'repaired').length;
      const health: Health = !agent.length ? 'idle' : (recent.length >= 3 && bad / recent.length > 0.5) || last?.outcome === 'failed' ? 'attention' : 'healthy';
      const series = dailySeries(mine, Math.max(from, now - 29 * DAY), now);
      return { ...s, name: repo.name, stack: repo.stack, version: repo.version, status: repo.status, lastRun: last, health, daily: series.map((x) => x.repaired + x.failed + x.escalated) };
    });
}

export interface ModelRow {
  model: string;
  label: string;
  runs: number;
  usd: number;
  /** gh-aw's estimate for the same runs. */
  usdGhAw: number;
  listPriced: number;
  repaired: number;
  inputTokens: number;
  outputTokens: number;
  costPerRepair: number | null;
}

export function byModel(runs: RunRecord[]): ModelRow[] {
  const map = new Map<string, ModelRow>();
  for (const r of runs) {
    if (!isAgent(r) || !r.model) continue;
    const m = map.get(r.model) ?? { model: r.model, label: modelLabel(r.model), runs: 0, usd: 0, usdGhAw: 0, listPriced: 0, repaired: 0, inputTokens: 0, outputTokens: 0, costPerRepair: null };
    m.runs++;
    m.usd += costUsd(r) ?? 0;
    m.usdGhAw += estimatedUsd(r) ?? 0;
    m.listPriced += costBasisOf(r) === 'list' ? 1 : 0;
    m.repaired += r.outcome === 'repaired' ? 1 : 0;
    m.inputTokens += inputTotal(r) ?? 0;
    m.outputTokens += r.outputTokens ?? 0;
    map.set(r.model, m);
  }
  return [...map.values()].map((m) => ({ ...m, costPerRepair: m.repaired ? m.usd / m.repaired : null })).sort((a, b) => b.usd - a.usd);
}

/** Escalations whose pull request is still open: somebody has to look at them. */
export const needsHuman = (runs: RunRecord[]) => runs.filter((r) => r.outcome === 'escalated' && r.pr?.state === 'open');

export const emptyDataset = (): Dataset => ({ schemaVersion: 1, generatedAt: null, now: new Date(0).toISOString(), repositories: [], runs: [], collection: null, discovery: null, modelNotes: {}, modelPricing: {} });

/** Which attempt on its pull request an agent run was: the first agent run on a PR is attempt 1, the next one 2, and so on. */
export function attemptOnPr(runs: RunRecord[]): Map<string, number> {
  const byPr = new Map<string, RunRecord[]>();
  for (const r of runs) {
    if (!isAgent(r) || !r.pr) continue;
    const key = `${r.repo}#${r.pr.number}`;
    byPr.set(key, [...(byPr.get(key) ?? []), r]);
  }
  const out = new Map<string, number>();
  for (const list of byPr.values()) {
    list.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.runId - b.runId).forEach((r, i) => out.set(`${r.repo}#${r.runId}#${r.attempt}`, i + 1));
  }
  return out;
}
