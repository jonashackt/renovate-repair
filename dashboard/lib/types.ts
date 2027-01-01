// Normalized, public data model. Everything in here may end up on a public site,
// so only add fields that are safe to publish for an approved public repository.

export const SCHEMA_VERSION = 1;

/** What a workflow execution turned out to be. Only `agent` runs cost money and count as agent executions. */
export type RunKind = 'agent' | 'skipped' | 'cancelled' | 'running';

/**
 * Result of an agent execution, derived from evidence (see classify.ts):
 * - repaired: a fix was pushed and the following CI run is green
 * - failed: no working fix (CI still red after the push, or the run itself failed)
 * - escalated: the agent stopped on purpose and left a review comment for a human
 * - noop: the run finished without pushing or commenting
 * - pending: a fix was pushed, the CI result is not known yet
 * - running: the agent run is still in progress
 * - unknown: the run succeeded but gh-aw has no telemetry (for example expired artifacts), so there is no evidence either way
 */
export type Outcome = 'repaired' | 'failed' | 'escalated' | 'noop' | 'pending' | 'running' | 'unknown';

export type FailReason = 'ci_red' | 'workflow_failure' | 'timed_out';
export type CiResult = 'green' | 'red' | 'pending' | 'none' | 'unknown';
export type PrState = 'open' | 'closed' | 'merged' | 'unknown';

export interface PrInfo {
  number: number;
  title: string | null;
  state: PrState;
  mergedAt: string | null;
}

export interface RunRecord {
  v: typeof SCHEMA_VERSION;
  repo: string; // owner/name
  runId: number;
  attempt: number;
  createdAt: string;
  durationSec: number | null;
  kind: RunKind;
  /** Workflow conclusion as reported by the Actions API. */
  conclusion: string | null;
  outcome: Outcome | null; // null unless kind is agent or running
  failReason: FailReason | null;
  /** Evidence that a fix was applied: head commit after the push. */
  fixCommit: string | null;
  /** Evidence that the agent left a review comment for a human. */
  escalated: boolean;
  ci: CiResult | null;
  pr: PrInfo | null;
  engine: string | null;
  model: string | null; // raw model id, use modelLabel() for display
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  requests: number | null; // model API requests, the closest documented number to "turns"
  /** gh-aw AI Credits of the agent job. null means unknown, never zero. 1 AIC = 0.01 USD. */
  aic: number | null;
  /** false when gh-aw had no telemetry (for example expired artifacts). */
  telemetry: boolean;
  collectedAt: string;
  /**
   * Cost in USD and how it was determined. Not part of the stored history: it is added when the
   * public dataset is built, so a changed price list applies to old runs as well.
   * Absent means "not priced yet", null means unknown.
   */
  usd?: number | null;
  costBasis?: CostBasis | null;
  /** true once nothing is expected to change any more, so the run is not refreshed again. */
  final: boolean;
}

/** Price list of a model in USD per million tokens. A missing class means "not priced". */
export interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite?: number;
  note?: string;
}

/** How the cost of a run was determined: `list` from its token counts and the price list, `estimate` from gh-aw AI Credits. */
export type CostBasis = 'list' | 'estimate';

export interface RepositoryRecord {
  name: string;
  /** Renovate Repair release line the repository pins, for example v0.1. */
  version: string | null;
  stack: string | null;
  ciWorkflow: string;
  /** Creation time of the first collected run. */
  firstRunAt: string | null;
  lastCollectedAt: string | null;
  status: 'ok' | 'partial' | 'failed' | 'pending';
  /** Short, sanitized reason when status is not ok. */
  note: string | null;
}

export interface DiscoveryStats {
  sources: string[];
  /** Repositories seen by any source, before any filtering. */
  candidates: number;
  /** Candidates that have the renovate-repair lock file. */
  configured: number;
  /** Installed (or found) but without the lock file. */
  notConfigured: number;
  private: number;
  archived: number;
  /** Configured, public, but not on the approved list. Only the count is stored, names stay out of public files. */
  unapproved: number;
  /** Approved names that discovery did not find. */
  approvedMissing: string[];
}

export interface CollectionReport {
  generatedAt: string;
  mode: 'incremental' | 'backfill';
  repositories: { name: string; status: RepositoryRecord['status']; runs: number; refreshed: number; note: string | null }[];
  rateLimitRemaining: number | null;
}

/** The single file the site is built from. */
export interface Dataset {
  schemaVersion: typeof SCHEMA_VERSION;
  generatedAt: string | null;
  /** Reference time for relative labels and ranges ("now" of the collection). */
  now: string;
  repositories: RepositoryRecord[];
  runs: RunRecord[];
  collection: CollectionReport | null;
  discovery: DiscoveryStats | null;
  /** Owner-written caveats per model id, shown next to cost figures (for example an unreliable gh-aw price). */
  modelNotes: Record<string, string>;
  /** The price list the costs were computed with, published so the numbers can be checked. */
  modelPricing: Record<string, ModelPrice>;
}

export interface Filter {
  /** null means all time */
  days: number | null;
  repos: Set<string>;
}
