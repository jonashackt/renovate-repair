import { SCHEMA_VERSION } from './types.ts';
import type { CiResult, Dataset, FailReason, Outcome, PrState, RunKind, RunRecord } from './types.ts';

// Credentials that must never reach a public file, even by accident inside free text.
const SECRET_PATTERNS = [/gh[pousr]_[A-Za-z0-9]{20,}/g, /github_pat_[A-Za-z0-9_]{20,}/g, /\bsk-[A-Za-z0-9_-]{16,}/g, /Bearer\s+[A-Za-z0-9._-]{16,}/gi, /-----BEGIN [A-Z ]*PRIVATE KEY-----/g];
const REPO_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function redactSecrets(text: string): string {
  return SECRET_PATTERNS.reduce((t, re) => t.replace(re, '[redacted]'), text);
}

/** One line of plain text: no control characters, no secrets, capped length. */
export function sanitizeText(text: string, max = 160): string {
  const clean = redactSecrets(text).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
}

/** Short, single-line message that is safe to show on the site or in logs. */
export function sanitizeError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return sanitizeText(raw.split('\n')[0] ?? '', 160);
}

export const isRepoName = (name: unknown): name is string => typeof name === 'string' && REPO_NAME.test(name);

export interface RepoVisibility {
  name: string;
  private: boolean;
}

/**
 * Public data needs two things: the repository is public, and the owner approved
 * its name explicitly in the config. Private repositories are never publishable.
 */
export function isPublishable(repo: RepoVisibility, approved: ReadonlySet<string>): boolean {
  return repo.private === false && approved.has(repo.name);
}

const KINDS: RunKind[] = ['agent', 'skipped', 'cancelled', 'running'];
const OUTCOMES: Outcome[] = ['repaired', 'failed', 'escalated', 'noop', 'pending', 'running', 'unknown'];
const FAIL_REASONS: FailReason[] = ['ci_red', 'workflow_failure', 'timed_out'];
const CI: CiResult[] = ['green', 'red', 'pending', 'none', 'unknown'];
const PR_STATES: PrState[] = ['open', 'closed', 'merged', 'unknown'];

const oneOf = <T extends string>(v: unknown, allowed: T[]): T | null => (allowed.includes(v as T) ? (v as T) : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const str = (v: unknown, max = 200): string | null => (typeof v === 'string' && v ? sanitizeText(v, max) : null);
const iso = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

/**
 * Rebuilds a record from an allowlist of fields. Unknown keys (raw logs, prompts, tool
 * output, actors, file paths) are dropped, enum values are validated. Returns null when the
 * record is not usable.
 */
export function sanitizeRecord(input: unknown): RunRecord | null {
  if (!input || typeof input !== 'object') return null;
  const r = input as Record<string, unknown>;
  const repo = r.repo;
  const kind = oneOf(r.kind, KINDS);
  const createdAt = iso(r.createdAt);
  const collectedAt = iso(r.collectedAt);
  if (!isRepoName(repo) || !kind || !createdAt || !collectedAt || !Number.isInteger(r.runId)) return null;

  const pr = r.pr && typeof r.pr === 'object' ? (r.pr as Record<string, unknown>) : null;
  const prNumber = pr && Number.isInteger(pr.number) ? (pr.number as number) : null;

  return {
    v: SCHEMA_VERSION,
    repo,
    runId: r.runId as number,
    attempt: Number.isInteger(r.attempt) && (r.attempt as number) > 0 ? (r.attempt as number) : 1,
    createdAt,
    durationSec: num(r.durationSec),
    kind,
    conclusion: str(r.conclusion, 40),
    outcome: oneOf(r.outcome, OUTCOMES),
    failReason: oneOf(r.failReason, FAIL_REASONS),
    fixCommit: typeof r.fixCommit === 'string' && /^[0-9a-f]{7,40}$/.test(r.fixCommit) ? r.fixCommit : null,
    escalated: r.escalated === true,
    ci: oneOf(r.ci, CI),
    pr: prNumber === null ? null : { number: prNumber, title: pr!.title ? str(pr!.title, 140) : null, state: oneOf(pr!.state, PR_STATES) ?? 'unknown', mergedAt: iso(pr!.mergedAt) },
    engine: str(r.engine, 40),
    model: str(r.model, 100),
    inputTokens: num(r.inputTokens),
    outputTokens: num(r.outputTokens),
    cacheReadTokens: num(r.cacheReadTokens),
    cacheWriteTokens: num(r.cacheWriteTokens),
    requests: num(r.requests),
    aic: num(r.aic),
    telemetry: r.telemetry === true,
    collectedAt,
    final: r.final === true,
  };
}

/** Last gate before anything is written to the site: throws instead of publishing unapproved data. */
export function assertPublicDataset(ds: Dataset, approved: ReadonlySet<string>): void {
  for (const repo of ds.repositories) {
    if (!approved.has(repo.name)) throw new Error(`repository ${repo.name} is not approved for publication`);
  }
  for (const run of ds.runs) {
    if (!approved.has(run.repo)) throw new Error(`run ${run.runId} belongs to ${run.repo}, which is not approved for publication`);
  }
  const text = JSON.stringify(ds);
  for (const re of SECRET_PATTERNS) {
    re.lastIndex = 0;
    if (re.test(text)) throw new Error('dataset contains something that looks like a credential');
  }
}
