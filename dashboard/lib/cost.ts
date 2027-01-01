import type { CostBasis, ModelPrice, RunRecord } from './types.ts';

// The single place where a run is turned into money.
//
// Main figure: the price list. The tokens of a run (input, output, cache read, cache write) times
// the list price of its model. That is what the provider charges per token, but it is still not an
// invoice: discounts, rounding and anything outside the token counts are not in it.
//
// Fallback: gh-aw's own estimate, AI Credits at 1 AIC = 0.01 USD. gh-aw prices models it has no
// catalog entry for with a median of other backends, which can be far off, and it only covers the
// agent job. It is used only where the price list cannot be applied, and it is always labelled.
//
// Extension point for a Requesty adapter: read the billed cost per run from Requesty, store it as
// its own field next to `aic`, and prefer it in `priceRun`. Nothing else needs to change.

export const USD_PER_AIC = 0.01;
export const aicToUsd = (aic: number) => aic * USD_PER_AIC;

/** gh-aw's estimate of a run in USD, or null when it has no cost value. Unknown is never zero. */
export const estimatedUsd = (r: Pick<RunRecord, 'aic'>): number | null => (r.aic === null ? null : aicToUsd(r.aic));

type Tokens = Pick<RunRecord, 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>;

/**
 * Cost at list price, or null when the tokens are unknown or a token class that was used has no price
 * (for example cache writes on a model whose cache-write price is not listed).
 */
export function listPriceUsd(r: Tokens, price: ModelPrice | undefined): number | null {
  if (!price || r.inputTokens === null || r.outputTokens === null) return null;
  const cacheRead = r.cacheReadTokens ?? 0;
  const cacheWrite = r.cacheWriteTokens ?? 0;
  if (cacheWrite > 0 && price.cacheWrite === undefined) return null;
  return (r.inputTokens * price.input + r.outputTokens * price.output + cacheRead * price.cacheRead + cacheWrite * (price.cacheWrite ?? 0)) / 1e6;
}

/** Adds `usd` and `costBasis` to a run: list price where possible, otherwise the gh-aw estimate, otherwise unknown. */
export function priceRun(r: RunRecord, pricing: Record<string, ModelPrice>): RunRecord {
  const list = r.model ? listPriceUsd(r, pricing[r.model]) : null;
  if (list !== null) return { ...r, usd: list, costBasis: 'list' };
  const est = estimatedUsd(r);
  if (est !== null) return { ...r, usd: est, costBasis: 'estimate' };
  return { ...r, usd: null, costBasis: null };
}

/** The cost of a run as the dashboard counts it. Runs that were never priced count with gh-aw's estimate. */
export const costUsd = (r: RunRecord): number | null => (r.usd === undefined ? estimatedUsd(r) : r.usd);
export const costBasisOf = (r: RunRecord): CostBasis | null => (r.costBasis === undefined ? (r.aic === null ? null : 'estimate') : r.costBasis);
