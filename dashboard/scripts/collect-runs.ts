import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { buildRecord, reclassify, withPr } from '../lib/normalize.ts';
import { ciResultOf, prStateOf } from '../lib/classify.ts';
import type { ApiRun } from '../lib/classify.ts';
import { needsRefresh, recordKey, sinceDate, upsert } from '../lib/merge.ts';
import { sanitizeError, sanitizeRecord } from '../lib/sanitize.ts';
import type { CollectionReport, RepositoryRecord, RunRecord } from '../lib/types.ts';
import { DATA_DIR, loadConfig, parseArgs } from './lib/config.ts';
import type { MonitorConfig } from './lib/config.ts';
import { readJson, writeFileAtomic, writeJson } from './lib/files.ts';
import { createGh } from './lib/gh.ts';
import type { AwRun, Gh } from './lib/gh.ts';

const DAY = 86_400_000;

interface ApiRunFull extends ApiRun {
  name?: string;
}

export interface RepoResult {
  records: RunRecord[];
  repository: RepositoryRecord;
  report: CollectionReport['repositories'][number];
}

// gh-aw only has telemetry for runs that reached the agent: skipped and cancelled runs have none.
const mayHaveTelemetry = (a: ApiRun) => a.status === 'completed' && (a.conclusion === 'success' || a.conclusion === 'failure' || a.conclusion === 'timed_out');

const toApiRun = (r: ApiRunFull): ApiRun => ({ id: r.id, run_attempt: r.run_attempt ?? 1, status: r.status, conclusion: r.conclusion, created_at: r.created_at, run_started_at: r.run_started_at, updated_at: r.updated_at });

/**
 * Collects one repository incrementally:
 *  1. list all workflow runs since the newest known one (Actions API: includes skipped and cancelled runs)
 *  2. fetch gh-aw telemetry only for runs that are new or lack it
 *  3. upsert by (repo, run id, attempt)
 *  4. refresh CI result and pull request state of records that can still change
 * Every step that can fail degrades to "unknown" and is reported, it never stops the other repositories.
 */
export async function collectRepository(gh: Gh, repo: RepositoryRecord, existing: RunRecord[], config: MonitorConfig, now: string, opts: { backfillDays?: number } = {}): Promise<RepoResult> {
  const notes: string[] = [];
  const known = new Map(existing.map((r) => [recordKey(r), r]));
  const since = sinceDate(opts.backfillDays ? [] : existing, now, { backfillDays: opts.backfillDays ?? config.backfillDays, overlapDays: config.overlapDays });

  const apiRuns = (await gh.getPages<ApiRunFull>(`/repos/${repo.name}/actions/workflows/${basename(config.lockFile)}/runs`, 'workflow_runs', { created: `>=${since.slice(0, 10)}` })).map(toApiRun);

  const ageDays = (a: ApiRun) => (Date.parse(now) - Date.parse(a.created_at)) / DAY;
  const wantsTelemetry = (a: ApiRun) => {
    if (!mayHaveTelemetry(a)) return false;
    const old = known.get(recordKey({ repo: repo.name, runId: a.id, attempt: a.run_attempt ?? 1 }));
    if (!old) return true;
    return old.kind === 'running' || (!old.telemetry && ageDays(a) < config.refreshDays);
  };
  const isNew = (a: ApiRun) => !known.has(recordKey({ repo: repo.name, runId: a.id, attempt: a.run_attempt ?? 1 }));
  const changed = (a: ApiRun) => {
    const old = known.get(recordKey({ repo: repo.name, runId: a.id, attempt: a.run_attempt ?? 1 }));
    return old !== undefined && (old.kind === 'running') !== (a.status !== 'completed');
  };

  const telemetryIds = apiRuns.filter(wantsTelemetry).map((a) => a.id);
  const telemetry = new Map<number, AwRun>();
  if (telemetryIds.length) {
    try {
      const { runs } = await gh.awLogs(repo.name, config.workflow, { afterRunId: Math.min(...telemetryIds) - 1, beforeRunId: Math.max(...telemetryIds) + 1 });
      for (const r of runs) telemetry.set(r.run_id, r);
    } catch (err) {
      notes.push(`telemetry unavailable: ${sanitizeError(err)}`);
    }
  }

  const incoming = apiRuns
    .filter((a) => isNew(a) || changed(a) || telemetry.has(a.id))
    .map((a) => buildRecord({ repo: repo.name, api: a, telemetry: telemetry.get(a.id) ?? null, now, refreshDays: config.refreshDays }));

  const merged = upsert(existing, incoming, now, config.refreshDays);
  let records = merged.records;

  // Step 4: results that can still change.
  let refreshed = 0;
  const enriched: RunRecord[] = [];
  for (const rec of records) {
    if (rec.kind !== 'agent' || !needsRefresh(rec, now, config.refreshDays)) {
      enriched.push(rec);
      continue;
    }
    refreshed++;
    try {
      enriched.push(await refresh(gh, repo, rec, now, config));
    } catch (err) {
      notes.push(`refresh failed: ${sanitizeError(err)}`);
      enriched.push(rec);
    }
  }
  records = enriched;

  const createdAts = records.map((r) => Date.parse(r.createdAt));
  const note = notes.length ? [...new Set(notes)].slice(0, 3).join('; ') : null;
  const status = note ? 'partial' : 'ok';
  const repository: RepositoryRecord = { ...repo, firstRunAt: createdAts.length ? new Date(Math.min(...createdAts)).toISOString() : repo.firstRunAt, lastCollectedAt: now, status, note };
  return { records, repository, report: { name: repo.name, status, runs: merged.added + merged.updated, refreshed, note } };
}

async function refresh(gh: Gh, repo: RepositoryRecord, rec: RunRecord, now: string, config: MonitorConfig): Promise<RunRecord> {
  let next = rec;
  if (next.fixCommit && next.ci !== 'green' && next.ci !== 'red') {
    const res = await gh.get<{ workflow_runs: (ApiRunFull & { name: string })[] }>(`/repos/${repo.name}/actions/runs`, { head_sha: next.fixCommit, per_page: 50 });
    const ci = (res?.workflow_runs ?? []).filter((r) => r.name === repo.ciWorkflow);
    next = { ...next, ci: ciResultOf(ci) };
  }
  if (next.pr) {
    const pr = await gh.get<{ state: string; merged?: boolean; merged_at?: string | null; title?: string }>(`/repos/${repo.name}/pulls/${next.pr.number}`);
    if (pr) next = withPr(next, { number: next.pr.number, title: pr.title, state: prStateOf(pr), mergedAt: pr.merged_at ?? null });
  }
  return reclassify(next, now, config.refreshDays);
}

// --- storage: one JSONL file per repository, newest first -------------------------------------

export const runsFile = (dataDir: string, repo: string) => `${dataDir.replace(/\/$/, '')}/runs/${repo.replace('/', '__')}.jsonl`;

export function readRuns(path: string): { records: RunRecord[]; dropped: number } {
  if (!existsSync(path)) return { records: [], dropped: 0 };
  const records: RunRecord[] = [];
  let dropped = 0;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const rec = sanitizeRecord(JSON.parse(line));
      if (rec) records.push(rec);
      else dropped++;
    } catch {
      dropped++;
    }
  }
  return { records, dropped };
}

export const writeRuns = (path: string, records: RunRecord[]) => writeFileAtomic(path, records.map((r) => JSON.stringify(r)).join('\n') + (records.length ? '\n' : ''));

// --- all repositories --------------------------------------------------------------------------

export interface Store {
  read(repo: string): RunRecord[];
  write(repo: string, records: RunRecord[]): void;
}

export async function collectAll(gh: Gh, config: MonitorConfig, repositories: RepositoryRecord[], store: Store, opts: { now: string; backfillDays?: number; log?: (m: string) => void }) {
  const log = opts.log ?? (() => {});
  const results: RepositoryRecord[] = [];
  const report: CollectionReport['repositories'] = [];
  let rateLimitRemaining: number | null = null;

  for (const repo of repositories) {
    rateLimitRemaining = await gh.rateLimitRemaining();
    if (rateLimitRemaining !== null && rateLimitRemaining < config.rateLimitReserve) {
      const note = 'skipped: GitHub API rate limit reserve reached';
      log(`${repo.name}: ${note} (${rateLimitRemaining} left)`);
      results.push({ ...repo, status: 'partial', note });
      report.push({ name: repo.name, status: 'partial', runs: 0, refreshed: 0, note });
      continue;
    }
    try {
      const r = await collectRepository(gh, repo, store.read(repo.name), config, opts.now, { backfillDays: opts.backfillDays });
      store.write(repo.name, r.records);
      results.push(r.repository);
      report.push(r.report);
      log(`${repo.name}: ${r.report.status}, ${r.report.runs} new or updated, ${r.report.refreshed} refreshed${r.report.note ? ` (${r.report.note})` : ''}`);
    } catch (err) {
      const note = sanitizeError(err);
      log(`${repo.name}: failed (${note})`);
      results.push({ ...repo, status: 'failed', note });
      report.push({ name: repo.name, status: 'failed', runs: 0, refreshed: 0, note });
    }
  }
  return { repositories: results, report, rateLimitRemaining };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = loadConfig();
  const dataDir = typeof args['data-dir'] === 'string' ? args['data-dir'] : DATA_DIR;
  const repoFile = `${dataDir.replace(/\/$/, '')}/repositories.json`;
  const stored = readJson<{ repositories: RepositoryRecord[]; discovery?: unknown }>(repoFile, { repositories: [] });
  const only = typeof args.repo === 'string' ? args.repo : null;
  const repositories = stored.repositories.filter((r) => !only || r.name === only);
  if (!repositories.length) {
    console.error('No repositories to collect. Run "npm run discover" first.');
    process.exit(1);
  }
  const backfillDays = typeof args['backfill-days'] === 'string' ? Number(args['backfill-days']) : undefined;
  const now = new Date().toISOString();

  const store: Store = {
    read: (repo) => {
      const { records, dropped } = readRuns(runsFile(dataDir, repo));
      if (dropped) console.warn(`warning: ${repo}: dropped ${dropped} unreadable line(s) from the history`);
      return records;
    },
    write: (repo, records) => writeRuns(runsFile(dataDir, repo), records),
  };

  const { repositories: updated, report, rateLimitRemaining } = await collectAll(createGh(), config, repositories, store, { now, backfillDays, log: (m) => console.log(m) });

  const byName = new Map(updated.map((r) => [r.name, r]));
  writeJson(repoFile, { ...stored, repositories: stored.repositories.map((r) => byName.get(r.name) ?? r) });
  writeJson(`${dataDir.replace(/\/$/, '')}/collection-report.json`, { generatedAt: now, mode: backfillDays ? 'backfill' : 'incremental', repositories: report, rateLimitRemaining } satisfies CollectionReport);

  const failed = report.filter((r) => r.status === 'failed').length;
  if (process.env.GITHUB_ACTIONS) for (const r of report) if (r.status !== 'ok') console.log(`::warning title=Collection ${r.status}::${r.name}: ${r.note ?? ''}`);
  if (failed === report.length) {
    console.error('Every repository failed, see the messages above.');
    process.exitCode = 1;
  }
}

if (import.meta.main) await main();
