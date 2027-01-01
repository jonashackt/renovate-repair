import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { ApiRun, Telemetry } from '../../lib/classify.ts';
import { sanitizeError } from '../../lib/sanitize.ts';

const run = promisify(execFile);

export class NotFound extends Error {}

export interface AwRun extends Telemetry {
  run_id: number;
  run_attempt?: string;
}

/** Everything the scripts need from GitHub. Tests replace it with a fake. */
export interface Gh {
  /** GET a JSON endpoint. Resolves to null on 404. Arrays of pages are flattened with `pageKey`. */
  get<T = unknown>(path: string, query?: Record<string, string | number>): Promise<T | null>;
  getPages<T = unknown>(path: string, pageKey: string | null, query?: Record<string, string | number>): Promise<T[]>;
  /** Telemetry of the workflow runs between two run ids, from `gh aw logs --json -v`. */
  awLogs(repo: string, workflow: string, range: { afterRunId: number; beforeRunId: number }): Promise<{ runs: AwRun[]; rateLimitRemaining: number | null }>;
  rateLimitRemaining(): Promise<number | null>;
}

const BIG = 512 * 1024 * 1024;

function qs(query?: Record<string, string | number>) {
  return query ? '?' + new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString() : '';
}

/** Runs the `gh` CLI without a shell. Authentication comes from GH_TOKEN or the local gh login. */
export function createGh(): Gh {
  const ghApi = async (args: string[]) => {
    try {
      return (await run('gh', ['api', ...args], { maxBuffer: BIG })).stdout;
    } catch (err) {
      const e = err as { stderr?: string; message: string };
      if (/HTTP 404|Not Found/.test(e.stderr ?? e.message)) throw new NotFound(args[0]);
      throw new Error(`gh api ${args[0]?.split('?')[0]} failed: ${sanitizeError(e.stderr || e.message)}`);
    }
  };

  return {
    async get<T>(path: string, query?: Record<string, string | number>) {
      try {
        return JSON.parse(await ghApi([path + qs(query)])) as T;
      } catch (e) {
        if (e instanceof NotFound) return null;
        throw e;
      }
    },

    async getPages<T>(path: string, pageKey: string | null, query?: Record<string, string | number>) {
      const out = await ghApi(['--paginate', '--slurp', path + qs({ per_page: 100, ...query })]);
      const pages = JSON.parse(out) as unknown[];
      return pages.flatMap((p) => (pageKey ? ((p as Record<string, T[]>)[pageKey] ?? []) : (p as T[])));
    },

    async awLogs(repo, workflow, range) {
      // Raw logs go to a temporary directory that is deleted right away: nothing but the
      // JSON report is kept, and the report is reduced to an allowlist of fields later.
      const dir = await mkdtemp(join(tmpdir(), 'aw-logs-'));
      try {
        const args = ['aw', 'logs', workflow, '--repo', repo, '--after-run-id', String(range.afterRunId), '--before-run-id', String(range.beforeRunId), '-c', '500', '--json', '-v', '-o', dir];
        const { stdout } = await run('gh', args, { maxBuffer: BIG });
        const report = JSON.parse(stdout) as { runs?: AwRun[]; github_api_rate_limit?: { end?: { remaining?: number } } };
        return { runs: report.runs ?? [], rateLimitRemaining: report.github_api_rate_limit?.end?.remaining ?? null };
      } catch (err) {
        const e = err as { stderr?: string; message: string };
        throw new Error(`gh aw logs failed for ${repo}: ${sanitizeError(e.stderr || e.message)}`);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },

    async rateLimitRemaining() {
      try {
        const rl = JSON.parse(await ghApi(['rate_limit'])) as { resources?: { core?: { remaining?: number } } };
        return rl.resources?.core?.remaining ?? null;
      } catch {
        return null;
      }
    },
  };
}

export type { ApiRun };
