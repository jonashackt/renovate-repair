import type { CiResult, FailReason, Outcome, PrState, RunKind } from './types.ts';

// The subset of gh-aw's `logs --json -v` run object that we rely on (fields are
// documented in `gh aw json-schema logs`). Everything else is ignored on purpose.
export interface SafeOutput {
  type: string;
  status?: string;
  number?: number;
  after_state?: { head_sha?: string };
}

export interface ApiRun {
  id: number;
  run_attempt: number;
  status: string | null;
  conclusion: string | null;
  created_at: string;
  run_started_at?: string | null;
  updated_at?: string | null;
}

export interface Telemetry {
  duration?: string;
  aic: number | null;
  aic_coverage: string;
  engine_id?: string;
  safe_outputs?: SafeOutput[] | null;
  token_usage_summary?: {
    total_input_tokens?: number;
    total_output_tokens?: number;
    total_cache_read_tokens?: number;
    total_cache_write_tokens?: number;
    total_requests?: number;
    by_model?: Record<string, { aic?: number; output_tokens?: number }>;
  } | null;
}

export interface Evidence {
  /** Head commit after a successful push_to_pull_request_branch, if any. */
  fixCommit: string | null;
  /** Pull request the agent acted on, from its safe outputs. */
  prNumber: number | null;
  /** The agent left a review (comment) on the pull request. */
  escalated: boolean;
}

// Safe-output types that mean "a human should look at this".
const ESCALATION_TYPES = new Set(['submit_pull_request_review', 'create_pull_request_review_comment', 'add_comment']);

export function extractEvidence(outputs: SafeOutput[] | null | undefined): Evidence {
  const ok = (outputs ?? []).filter((o) => o.status === 'success');
  const push = ok.find((o) => o.type === 'push_to_pull_request_branch' && o.after_state?.head_sha);
  const escalation = ok.find((o) => ESCALATION_TYPES.has(o.type));
  const withNumber = ok.find((o) => typeof o.number === 'number');
  return {
    fixCommit: push?.after_state?.head_sha ?? null,
    prNumber: push?.number ?? withNumber?.number ?? null,
    escalated: Boolean(escalation),
  };
}

export function kindOf(api: Pick<ApiRun, 'status' | 'conclusion'>, hasTelemetry: boolean): RunKind {
  if (api.status && api.status !== 'completed') return 'running';
  if (api.conclusion === 'skipped') return 'skipped';
  // The agent never produced telemetry for a cancelled run (a newer run took the concurrency group).
  if (api.conclusion === 'cancelled' && !hasTelemetry) return 'cancelled';
  return 'agent';
}

export interface Classification {
  outcome: Outcome | null;
  failReason: FailReason | null;
  /** The outcome can still change (CI pending, run in progress). */
  open: boolean;
}

/**
 * A successful workflow run is not a successful repair. A repair counts only with
 * evidence that the fix was pushed AND the CI run after the push is green.
 */
export function classify(input: {
  kind: RunKind;
  conclusion: string | null;
  evidence: Evidence;
  ci: CiResult | null;
  telemetry: boolean;
}): Classification {
  const { kind, conclusion, evidence, ci, telemetry } = input;
  if (kind === 'skipped' || kind === 'cancelled') return { outcome: null, failReason: null, open: false };
  if (kind === 'running') return { outcome: 'running', failReason: null, open: true };

  if (evidence.fixCommit) {
    if (ci === 'green') return { outcome: 'repaired', failReason: null, open: false };
    if (ci === 'red') return { outcome: 'failed', failReason: 'ci_red', open: false };
    return { outcome: 'pending', failReason: null, open: true };
  }
  if (evidence.escalated) return { outcome: 'escalated', failReason: null, open: false };
  if (conclusion === 'failure' || conclusion === 'timed_out') {
    return { outcome: 'failed', failReason: conclusion === 'timed_out' ? 'timed_out' : 'workflow_failure', open: false };
  }
  if (!telemetry) return { outcome: 'unknown', failReason: null, open: false };
  return { outcome: 'noop', failReason: null, open: false };
}

/** gh-aw reports durations as text such as "6.1m", "45s" or "1.2h". */
export function parseDuration(text: string | undefined | null): number | null {
  if (!text) return null;
  const m = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h)$/.exec(text.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Math.round(n * { ms: 0.001, s: 1, m: 60, h: 3600 }[m[2] as 'ms' | 's' | 'm' | 'h']);
}

/** The model that caused most of the cost, for runs that used more than one. */
export function primaryModel(by: Record<string, { aic?: number; output_tokens?: number }> | undefined): string | null {
  const entries = Object.entries(by ?? {});
  if (!entries.length) return null;
  entries.sort((a, b) => (b[1].aic ?? 0) - (a[1].aic ?? 0) || (b[1].output_tokens ?? 0) - (a[1].output_tokens ?? 0));
  return entries[0]![0];
}

export function prStateOf(pr: { state?: string; merged?: boolean; merged_at?: string | null }): PrState {
  if (pr.merged || pr.merged_at) return 'merged';
  if (pr.state === 'open') return 'open';
  if (pr.state === 'closed') return 'closed';
  return 'unknown';
}

/** Overall result of the CI workflow runs on one commit. */
export function ciResultOf(runs: { status: string | null; conclusion: string | null }[]): CiResult {
  if (!runs.length) return 'none';
  if (runs.some((r) => r.status !== 'completed')) return 'pending';
  const done = runs.filter((r) => r.conclusion !== 'cancelled' && r.conclusion !== 'skipped');
  if (!done.length) return 'unknown';
  return done.every((r) => r.conclusion === 'success' || r.conclusion === 'neutral') ? 'green' : 'red';
}
