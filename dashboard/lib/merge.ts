import { reclassify } from './normalize.ts';
import type { RunRecord } from './types.ts';

const DAY = 86_400_000;

export const recordKey = (r: Pick<RunRecord, 'repo' | 'runId' | 'attempt'>) => `${r.repo}#${r.runId}#${r.attempt}`;

/**
 * Combines an old and a freshly collected record of the same run. The fresh one wins,
 * except where it lost information: gh-aw artifacts expire after about 90 days, and a
 * later collection must not turn known costs, tokens or evidence into "unknown".
 */
export function mergeRecords(old: RunRecord, next: RunRecord): RunRecord {
  const merged: RunRecord = { ...next };
  if (old.telemetry && !next.telemetry) {
    merged.telemetry = true;
    merged.aic = old.aic;
    merged.model = old.model;
    merged.engine = old.engine;
    merged.inputTokens = old.inputTokens;
    merged.outputTokens = old.outputTokens;
    merged.cacheReadTokens = old.cacheReadTokens;
    merged.cacheWriteTokens = old.cacheWriteTokens;
    merged.requests = old.requests;
    merged.durationSec = old.durationSec ?? next.durationSec;
    merged.fixCommit = old.fixCommit;
    merged.escalated = old.escalated;
  }
  merged.ci = next.ci ?? old.ci;
  // A fresh collection knows the pull request number but not its state yet, so do not throw away what a refresh found out.
  const keepOld = next.pr && old.pr && next.pr.state === 'unknown' && old.pr.number === next.pr.number;
  merged.pr = keepOld ? old.pr : next.pr ? { ...next.pr, title: next.pr.title ?? old.pr?.title ?? null } : old.pr;
  return merged;
}

/** Inserts or updates records by (repo, run id, attempt). Idempotent: applying the same input twice changes nothing. */
export function upsert(existing: RunRecord[], incoming: RunRecord[], now: string, refreshDays: number): { records: RunRecord[]; added: number; updated: number } {
  const byKey = new Map(existing.map((r) => [recordKey(r), r]));
  let added = 0;
  let updated = 0;
  for (const rec of incoming) {
    const key = recordKey(rec);
    const old = byKey.get(key);
    if (!old) {
      byKey.set(key, rec);
      added++;
    } else {
      byKey.set(key, reclassify(mergeRecords(old, rec), now, refreshDays));
      updated++;
    }
  }
  const records = [...byKey.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.runId - a.runId);
  return { records, added, updated };
}

/** Records whose result can still change: in progress, CI pending, or the pull request is still open. */
export function needsRefresh(rec: RunRecord, now: string, refreshDays: number): boolean {
  if (rec.final) return false;
  return (Date.parse(now) - Date.parse(rec.createdAt)) / DAY < refreshDays;
}

/** Oldest creation time to ask the API for: a small overlap behind the newest known run, or the backfill window. */
export function sinceDate(existing: RunRecord[], now: string, opts: { backfillDays: number; overlapDays: number }): string {
  const backfill = Date.parse(now) - opts.backfillDays * DAY;
  if (!existing.length) return new Date(backfill).toISOString();
  const newest = Math.max(...existing.map((r) => Date.parse(r.createdAt)));
  return new Date(Math.max(backfill, newest - opts.overlapDays * DAY)).toISOString();
}
