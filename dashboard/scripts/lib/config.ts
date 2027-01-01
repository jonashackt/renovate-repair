import { readFileSync } from 'node:fs';
import { isRepoName } from '../../lib/sanitize.ts';
import type { ModelPrice } from '../../lib/types.ts';

export interface RepoOverride {
  ciWorkflow?: string;
}

export interface MonitorConfig {
  workflow: string;
  lockFile: string;
  defaultCiWorkflow: string;
  sources: string[];
  searchOwners: string[];
  exclude: string[];
  /** Repositories the owner explicitly approved for the public dashboard. */
  approved: string[];
  overrides: Record<string, RepoOverride>;
  /** Caveats shown next to a model's costs on the public dashboard. */
  modelNotes: Record<string, string>;
  /** USD per million tokens, per model id as gh-aw reports it. Costs are computed from tokens with these prices. */
  modelPricing: Record<string, ModelPrice>;
  backfillDays: number;
  overlapDays: number;
  refreshDays: number;
  publishDays: number;
  rateLimitReserve: number;
}

export const CONFIG_PATH = new URL('../../config/monitor.json', import.meta.url);

export function parseConfig(raw: string): MonitorConfig {
  const c = JSON.parse(raw) as MonitorConfig;
  for (const key of ['workflow', 'lockFile', 'defaultCiWorkflow'] as const) {
    if (typeof c[key] !== 'string' || !c[key]) throw new Error(`config: ${key} must be a non-empty string`);
  }
  for (const key of ['sources', 'searchOwners', 'exclude', 'approved'] as const) {
    if (!Array.isArray(c[key])) throw new Error(`config: ${key} must be an array`);
  }
  const bad = [...c.approved, ...c.exclude].filter((n) => !isRepoName(n));
  if (bad.length) throw new Error(`config: not an owner/name repository: ${bad.join(', ')}`);
  for (const key of ['backfillDays', 'overlapDays', 'refreshDays', 'publishDays', 'rateLimitReserve'] as const) {
    if (!Number.isFinite(c[key]) || c[key] < 0) throw new Error(`config: ${key} must be a non-negative number`);
  }
  c.overrides ??= {};
  c.modelNotes ??= {};
  c.modelPricing ??= {};
  for (const [model, price] of Object.entries(c.modelPricing)) {
    for (const key of ['input', 'output', 'cacheRead'] as const) {
      if (!Number.isFinite(price[key]) || price[key] < 0) throw new Error(`config: modelPricing.${model}.${key} must be a non-negative number`);
    }
    if (price.cacheWrite !== undefined && (!Number.isFinite(price.cacheWrite) || price.cacheWrite < 0)) throw new Error(`config: modelPricing.${model}.cacheWrite must be a non-negative number`);
  }
  return c;
}

export const loadConfig = (): MonitorConfig => parseConfig(readFileSync(CONFIG_PATH, 'utf8'));

/** Tiny argument parser: `--flag`, `--key value`. */
export function parseArgs(argv: string[]): Record<string, string | true> {
  const out: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      out[a.slice(2)] = next;
      i++;
    } else out[a.slice(2)] = true;
  }
  return out;
}

export const DATA_DIR = new URL('../../data/', import.meta.url).pathname;
