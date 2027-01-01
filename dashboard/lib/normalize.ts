import { classify, extractEvidence, kindOf, parseDuration, primaryModel } from './classify.ts';
import type { ApiRun, Telemetry } from './classify.ts';
import { sanitizeText } from './sanitize.ts';
import { SCHEMA_VERSION } from './types.ts';
import type { CiResult, PrInfo, RunRecord } from './types.ts';

const DAY = 86_400_000;

export interface BuildInput {
  repo: string;
  api: ApiRun;
  /** gh-aw telemetry of this run, null when gh-aw has none (skipped, cancelled, expired artifacts). */
  telemetry: Telemetry | null;
  now: string;
  refreshDays: number;
  ci?: CiResult | null;
  pr?: PrInfo | null;
}

const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function buildRecord(input: BuildInput): RunRecord {
  const { repo, api, telemetry, now } = input;
  const kind = kindOf(api, telemetry !== null);
  const evidence = extractEvidence(telemetry?.safe_outputs);
  const tokens = telemetry?.token_usage_summary ?? null;
  const known = telemetry !== null && telemetry.aic_coverage === 'available' && telemetry.aic !== null;

  const record: RunRecord = {
    v: SCHEMA_VERSION,
    repo,
    runId: api.id,
    attempt: api.run_attempt ?? 1,
    createdAt: new Date(api.created_at).toISOString(),
    durationSec: parseDuration(telemetry?.duration) ?? durationFromApi(api),
    kind,
    conclusion: api.conclusion ?? null,
    outcome: null,
    failReason: null,
    fixCommit: evidence.fixCommit,
    escalated: evidence.escalated,
    ci: input.ci ?? null,
    pr: input.pr ?? (evidence.prNumber ? { number: evidence.prNumber, title: null, state: 'unknown', mergedAt: null } : null),
    engine: telemetry?.engine_id ?? null,
    model: primaryModel(tokens?.by_model ?? undefined),
    inputTokens: numOrNull(tokens?.total_input_tokens),
    outputTokens: numOrNull(tokens?.total_output_tokens),
    cacheReadTokens: numOrNull(tokens?.total_cache_read_tokens),
    cacheWriteTokens: numOrNull(tokens?.total_cache_write_tokens),
    requests: numOrNull(tokens?.total_requests),
    aic: known ? telemetry!.aic : null,
    telemetry: telemetry !== null,
    collectedAt: now,
    final: false,
  };
  return reclassify(record, now, input.refreshDays);
}

function durationFromApi(api: ApiRun): number | null {
  if (!api.run_started_at || !api.updated_at) return null;
  const sec = (Date.parse(api.updated_at) - Date.parse(api.run_started_at)) / 1000;
  return Number.isFinite(sec) && sec >= 0 ? Math.round(sec) : null;
}

/** Recompute outcome and the final flag from the evidence stored on the record. */
export function reclassify(rec: RunRecord, now: string, refreshDays: number): RunRecord {
  const c = classify({
    kind: rec.kind,
    conclusion: rec.conclusion,
    evidence: { fixCommit: rec.fixCommit, prNumber: rec.pr?.number ?? null, escalated: rec.escalated },
    ci: rec.ci,
    telemetry: rec.telemetry,
  });
  const ageDays = (Date.parse(now) - Date.parse(rec.createdAt)) / DAY;
  const prOpen = rec.pr !== null && (rec.pr.state === 'open' || rec.pr.state === 'unknown');
  const watching = c.open || (prOpen && rec.kind === 'agent' && c.outcome !== 'noop');
  return { ...rec, outcome: c.outcome, failReason: c.failReason, final: !(watching && ageDays < refreshDays) };
}

export function withPr(rec: RunRecord, pr: { number: number; title?: string | null; state: PrInfo['state']; mergedAt?: string | null }): RunRecord {
  return { ...rec, pr: { number: pr.number, title: pr.title ? sanitizeText(pr.title, 140) : rec.pr?.title ?? null, state: pr.state, mergedAt: pr.mergedAt ? new Date(pr.mergedAt).toISOString() : null } };
}
