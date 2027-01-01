import { DAY } from '../lib/aggregate.ts';
import { priceRun } from '../lib/cost.ts';
import { assertPublicDataset } from '../lib/sanitize.ts';
import { SCHEMA_VERSION } from '../lib/types.ts';
import type { CollectionReport, Dataset, DiscoveryStats, RepositoryRecord, RunRecord } from '../lib/types.ts';
import { readRuns, runsFile } from './collect-runs.ts';
import { DATA_DIR, loadConfig, parseArgs } from './lib/config.ts';
import type { MonitorConfig } from './lib/config.ts';
import { readJson, writeJson } from './lib/files.ts';

/**
 * Builds the one file the site is made from. This is the publication boundary: only
 * approved repositories, only the allowlisted record fields, only the configured time window.
 * assertPublicDataset throws instead of writing anything that should not be public.
 */
export function buildDataset(input: {
  repositories: RepositoryRecord[];
  runsByRepo: (repo: string) => RunRecord[];
  collection: CollectionReport | null;
  discovery: DiscoveryStats | null;
  config: MonitorConfig;
  now: string;
}): Dataset {
  const { config, now } = input;
  const approved = new Set(config.approved);
  const repositories = input.repositories.filter((r) => approved.has(r.name));
  const from = Date.parse(now) - config.publishDays * DAY;
  const runs = repositories
    .flatMap((r) => input.runsByRepo(r.name))
    .filter((r) => approved.has(r.repo) && Date.parse(r.createdAt) >= from)
    // The history stays free of prices. They are applied here, so a changed price list also fixes old runs.
    .map((r) => priceRun(r, config.modelPricing))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.runId - a.runId);

  const collection = input.collection ? { ...input.collection, repositories: input.collection.repositories.filter((r) => approved.has(r.name)) } : null;
  const ds: Dataset = { schemaVersion: SCHEMA_VERSION, generatedAt: now, now, repositories, runs, collection, discovery: input.discovery, modelNotes: config.modelNotes, modelPricing: config.modelPricing };
  assertPublicDataset(ds, approved);
  return ds;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = loadConfig();
  const dataDir = typeof args['data-dir'] === 'string' ? args['data-dir'] : DATA_DIR;
  const out = typeof args.out === 'string' ? args.out : new URL('../src/data/dashboard.json', import.meta.url).pathname;
  const base = dataDir.replace(/\/$/, '');

  const stored = readJson<{ repositories: RepositoryRecord[]; discovery?: DiscoveryStats }>(`${base}/repositories.json`, { repositories: [] });
  if (!stored.repositories.length) {
    console.error(`No repositories in ${base}/repositories.json. Run "npm run discover" and "npm run collect" first.`);
    process.exit(1);
  }
  const ds = buildDataset({
    repositories: stored.repositories,
    runsByRepo: (repo) => readRuns(runsFile(base, repo)).records,
    collection: readJson<CollectionReport | null>(`${base}/collection-report.json`, null),
    discovery: stored.discovery ?? null,
    config,
    now: new Date().toISOString(),
  });
  writeJson(out, ds);
  const agent = ds.runs.filter((r) => r.kind === 'agent' || r.kind === 'running').length;
  console.log(`Wrote ${out}: ${ds.repositories.length} repositories, ${ds.runs.length} workflow runs (${agent} agent executions).`);
}

if (import.meta.main) await main();
