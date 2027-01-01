import { readFileSync } from 'node:fs';
import { parseConfig } from '../scripts/lib/config.ts';
import type { AwRun, Gh } from '../scripts/lib/gh.ts';
import type { RepositoryRecord, RunRecord } from '../lib/types.ts';

export const NOW = '2027-01-01T12:00:00.000Z';

export const config = parseConfig(readFileSync(new URL('../config/monitor.json', import.meta.url), 'utf8'));

export const fixtureRuns = (JSON.parse(readFileSync(new URL('./fixtures/aw-logs.json', import.meta.url), 'utf8')) as { runs: AwRun[] }).runs;
export const fixture = (id: number) => {
  const r = fixtureRuns.find((x) => x.run_id === id);
  if (!r) throw new Error(`no fixture run ${id}`);
  return r;
};

// Real run ids in the fixture:
export const RUN_PUSH = 49051111471; // pushed a fix (PR 105)
export const RUN_ESCALATED = 48861337603; // review comment only
export const RUN_FAILED = 48856072457; // driver exit, no safe output
export const RUN_NOOP = 48832222059; // success without any output
export const RUN_QWEN = 53122086458; // cheaper model, push and review
export const RUN_NO_COST = 50289087839; // failure, aic unavailable

export const repo: RepositoryRecord = { name: 'acme/app', version: 'v0.1', stack: 'npm', ciWorkflow: 'ci', firstRunAt: null, lastCollectedAt: null, status: 'pending', note: null };

export function makeRun(over: Partial<RunRecord> = {}): RunRecord {
  return {
    v: 1, repo: 'acme/app', runId: 1, attempt: 1, createdAt: '2026-12-30T10:00:00.000Z', durationSec: 300, kind: 'agent', conclusion: 'success',
    outcome: 'repaired', failReason: null, fixCommit: 'a'.repeat(40), escalated: false, ci: 'green',
    pr: { number: 7, title: 'Update dependency x', state: 'merged', mergedAt: '2026-12-30T11:00:00.000Z' },
    engine: 'claude', model: 'vertex/claude-sonnet-5@eu', inputTokens: 100, outputTokens: 2000, cacheReadTokens: 5000, cacheWriteTokens: 300, requests: 20,
    aic: 100, telemetry: true, collectedAt: NOW, final: true, ...over,
  };
}

export const apiRun = (id: number, over: Record<string, unknown> = {}) => ({
  id, run_attempt: 1, status: 'completed', conclusion: 'success', created_at: '2026-12-30T10:00:00Z', run_started_at: '2026-12-30T10:00:00Z', updated_at: '2026-12-30T10:05:00Z', name: 'renovate-repair', ...over,
});

export interface FakeHandlers {
  /** GET by path; return undefined for "not found" */
  get?: (path: string, query?: Record<string, string | number>) => unknown;
  pages?: (path: string, key: string | null, query?: Record<string, string | number>) => unknown[];
  logs?: (repo: string, range: { afterRunId: number; beforeRunId: number }) => AwRun[];
  rate?: () => number | null;
}

/** A Gh that records every call, so tests can assert what was (not) requested. */
export function fakeGh(h: FakeHandlers = {}) {
  const calls: string[] = [];
  const gh: Gh = {
    async get<T>(path: string, query?: Record<string, string | number>) {
      calls.push(`get ${path}`);
      const v = h.get?.(path, query);
      if (v instanceof Error) throw v;
      return (v === undefined ? null : v) as T | null;
    },
    async getPages<T>(path: string, key: string | null, query?: Record<string, string | number>) {
      calls.push(`pages ${path}`);
      return (h.pages?.(path, key, query) ?? []) as T[];
    },
    async awLogs(r, _workflow, range) {
      calls.push(`logs ${r} ${range.afterRunId}-${range.beforeRunId}`);
      if (!h.logs) throw new Error('gh aw not available');
      return { runs: h.logs(r, range), rateLimitRemaining: 4000 };
    },
    async rateLimitRemaining() {
      return h.rate ? h.rate() : 5000;
    },
  };
  return { gh, calls };
}

export const memoryStore = (initial: Record<string, RunRecord[]> = {}) => {
  const data = { ...initial };
  return { data, read: (r: string) => data[r] ?? [], write: (r: string, recs: RunRecord[]) => void (data[r] = recs) };
};
