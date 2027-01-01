import { isPublishable, isRepoName, sanitizeError } from '../lib/sanitize.ts';
import type { DiscoveryStats, RepositoryRecord } from '../lib/types.ts';
import { DATA_DIR, loadConfig, parseArgs } from './lib/config.ts';
import type { MonitorConfig } from './lib/config.ts';
import { readJson, writeJson } from './lib/files.ts';
import { createGh } from './lib/gh.ts';
import type { Gh } from './lib/gh.ts';

export interface Candidate {
  name: string;
  source: string;
}

type Source = (gh: Gh, config: MonitorConfig) => Promise<string[]>;

// Each source only answers "which repositories might use renovate-repair". Whether they really
// do is verified the same way for all of them (repository metadata and the lock file), so sources can be added freely.
export const SOURCES: Record<string, Source> = {
  // Repositories the GitHub App is installed on. Needs a GitHub App installation token, so it is
  // the right source in the workflow and not available with a personal gh login.
  async installation(gh) {
    const repos = await gh.getPages<{ full_name: string }>('/installation/repositories', 'repositories');
    return repos.map((r) => r.full_name);
  },

  // Code search for the lock file. Works with any token, but the index can lag behind and
  // the code search rate limit is 10 requests per minute.
  async search(gh, config) {
    const names: string[] = [];
    for (const owner of config.searchOwners) {
      const q = `filename:${config.lockFile.split('/').pop()} path:${config.lockFile.split('/').slice(0, -1).join('/')} user:${owner}`;
      const items = await gh.getPages<{ repository: { full_name: string } }>('/search/code', 'items', { q });
      names.push(...items.map((i) => i.repository.full_name));
    }
    return names;
  },
};

export async function findCandidates(gh: Gh, config: MonitorConfig, sources: string[], warn: (m: string) => void): Promise<Candidate[]> {
  const found = new Map<string, Candidate>();
  for (const name of sources) {
    const source = SOURCES[name];
    if (!source) {
      warn(`unknown discovery source "${name}"`);
      continue;
    }
    try {
      for (const repo of await source(gh, config)) if (isRepoName(repo) && !found.has(repo)) found.set(repo, { name: repo, source: name });
    } catch (err) {
      // A source can be unavailable (no app token locally, rate limit). The others still count.
      warn(`discovery source "${name}" skipped: ${sanitizeError(err)}`);
    }
  }
  return [...found.values()];
}

interface RepoMeta {
  full_name: string;
  private: boolean;
  archived: boolean;
  default_branch: string;
}

const decode = (c: { content?: string } | null) => (c?.content ? Buffer.from(c.content, 'base64').toString('utf8') : null);

/** Version, stack and CI workflow name of a consumer, read from its own files. All of it is optional. */
export async function readConsumerDetails(gh: Gh, repo: string, config: MonitorConfig) {
  const lock = decode(await gh.get<{ content?: string }>(`/repos/${repo}/contents/.github/aw/actions-lock.json`).catch(() => null));
  let version: string | null = null;
  if (lock) {
    try {
      const entries = (JSON.parse(lock) as { entries?: Record<string, { version?: string }> }).entries ?? {};
      const key = Object.keys(entries).find((k) => k.includes('renovate-repair/skills/'));
      version = key ? (entries[key]!.version ?? key.split('@')[1] ?? null) : null;
    } catch {
      version = null;
    }
  }
  const thin = decode(await gh.get<{ content?: string }>(`/repos/${repo}/contents/${config.lockFile.replace(/\.lock\.yml$/, '.md')}`).catch(() => null));
  const stack = thin?.match(/^\s*stack:\s*["']?([\w, -]+?)["']?\s*(?:#.*)?$/m)?.[1]?.trim() ?? null;
  const ci = thin?.match(/workflow_run:\s*\n\s*workflows:\s*\[\s*["']([^"']+)["']/)?.[1] ?? null;
  return { version, stack, ci };
}

export interface DiscoveryResult {
  repositories: RepositoryRecord[];
  stats: DiscoveryStats;
  /** Public repositories that are configured but not approved. For the console only, never written to a data file. */
  unapprovedNames: string[];
}

export async function discoverRepositories(gh: Gh, config: MonitorConfig, opts: { sources?: string[]; previous?: RepositoryRecord[]; warn?: (m: string) => void } = {}): Promise<DiscoveryResult> {
  const warn = opts.warn ?? (() => {});
  const sources = opts.sources ?? config.sources;
  const approved = new Set(config.approved);
  const excluded = new Set(config.exclude);
  const candidates = (await findCandidates(gh, config, sources, warn)).filter((c) => !excluded.has(c.name));
  const previous = new Map((opts.previous ?? []).map((r) => [r.name, r]));

  const stats: DiscoveryStats = { sources, candidates: candidates.length, configured: 0, notConfigured: 0, private: 0, archived: 0, unapproved: 0, approvedMissing: [] };
  const unapprovedNames: string[] = [];
  const repositories: RepositoryRecord[] = [];
  const seenApproved = new Set<string>();

  for (const c of candidates) {
    let meta: RepoMeta | null;
    try {
      meta = await gh.get<RepoMeta>(`/repos/${c.name}`);
    } catch (err) {
      warn(`could not read a candidate repository: ${sanitizeError(err)}`);
      continue;
    }
    if (!meta) continue;
    if (meta.archived) stats.archived++;

    // "Installed" is not "configured": only the lock file shows that the workflow really exists.
    const lock = await gh.get(`/repos/${c.name}/contents/${config.lockFile}`, { ref: meta.default_branch }).catch(() => null);
    if (!lock) {
      stats.notConfigured++;
      continue;
    }
    stats.configured++;
    if (meta.private) {
      stats.private++; // counted, never listed or stored
      continue;
    }
    if (!isPublishable({ name: meta.full_name, private: meta.private }, approved)) {
      unapprovedNames.push(meta.full_name);
      continue;
    }

    seenApproved.add(meta.full_name);
    const details = await readConsumerDetails(gh, meta.full_name, config).catch(() => ({ version: null, stack: null, ci: null }));
    const prev = previous.get(meta.full_name);
    repositories.push({
      name: meta.full_name,
      version: details.version ?? prev?.version ?? null,
      stack: details.stack ?? prev?.stack ?? null,
      ciWorkflow: config.overrides[meta.full_name]?.ciWorkflow ?? details.ci ?? config.defaultCiWorkflow,
      firstRunAt: prev?.firstRunAt ?? null,
      lastCollectedAt: prev?.lastCollectedAt ?? null,
      status: prev?.status ?? 'pending',
      note: prev?.note ?? null,
    });
  }

  stats.approvedMissing = config.approved.filter((n) => !seenApproved.has(n));
  stats.unapproved = unapprovedNames.length;
  unapprovedNames.sort();
  repositories.sort((a, b) => a.name.localeCompare(b.name));
  return { repositories, stats, unapprovedNames };
}

// --- command line ---------------------------------------------------------------------------

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = loadConfig();
  const dataDir = typeof args['data-dir'] === 'string' ? args['data-dir'] : DATA_DIR;
  const sources = typeof args.sources === 'string' ? args.sources.split(',') : undefined;
  const file = `${dataDir.replace(/\/$/, '')}/repositories.json`;
  const previous = readJson<{ repositories: RepositoryRecord[] }>(file, { repositories: [] }).repositories;

  const { repositories, stats, unapprovedNames } = await discoverRepositories(createGh(), config, { sources, previous, warn: (m) => console.warn(`warning: ${m}`) });
  writeJson(file, { repositories, discovery: stats });

  console.log(`Discovery via ${stats.sources.join(', ')}: ${stats.candidates} candidates, ${stats.configured} with renovate-repair, ${stats.notConfigured} installed but not configured.`);
  console.log(`Published: ${repositories.length} approved public repositories. Private (not stored): ${stats.private}. Archived: ${stats.archived}.`);
  if (unapprovedNames.length) console.log(`Public but not approved in config/monitor.json: ${unapprovedNames.join(', ')}`);
  if (stats.approvedMissing.length) console.log(`Approved but not found by discovery: ${stats.approvedMissing.join(', ')}`);
  if (!repositories.length) {
    console.error('No approved repository found, refusing to continue with an empty list.');
    process.exitCode = 1;
  }
}

if (import.meta.main) await main();
