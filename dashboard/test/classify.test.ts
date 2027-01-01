import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ciResultOf, classify, extractEvidence, kindOf, parseDuration, primaryModel, prStateOf } from '../lib/classify.ts';
import type { Evidence } from '../lib/classify.ts';
import { fixture, RUN_ESCALATED, RUN_NOOP, RUN_PUSH } from './helpers.ts';

const none: Evidence = { fixCommit: null, prNumber: null, escalated: false };
const pushed: Evidence = { fixCommit: 'b'.repeat(40), prNumber: 5, escalated: false };

test('evidence: a successful push is the proof of a fix and carries the PR number', () => {
  const e = extractEvidence(fixture(RUN_PUSH).safe_outputs);
  assert.match(e.fixCommit ?? '', /^[0-9a-f]{40}$/);
  assert.equal(e.prNumber, 105);
  assert.equal(e.escalated, false);
});

test('evidence: review comments mean escalation, no fix', () => {
  const e = extractEvidence(fixture(RUN_ESCALATED).safe_outputs);
  assert.equal(e.escalated, true);
  assert.equal(e.fixCommit, null);
});

test('evidence: outputs that did not succeed are ignored', () => {
  const e = extractEvidence([{ type: 'push_to_pull_request_branch', status: 'failed', number: 1, after_state: { head_sha: 'c'.repeat(40) } }]);
  assert.deepEqual(e, { fixCommit: null, prNumber: null, escalated: false });
  assert.deepEqual(extractEvidence(null), { fixCommit: null, prNumber: null, escalated: false });
  assert.equal(extractEvidence(fixture(RUN_NOOP).safe_outputs).fixCommit, null);
});

test('a successful workflow run is not a successful repair', () => {
  // conclusion success, but nothing was pushed
  assert.equal(classify({ kind: 'agent', conclusion: 'success', evidence: none, ci: null, telemetry: true }).outcome, 'noop');
  assert.equal(classify({ kind: 'agent', conclusion: 'success', evidence: { ...none, escalated: true }, ci: null, telemetry: true }).outcome, 'escalated');
  // pushed, but CI is not green (yet)
  assert.equal(classify({ kind: 'agent', conclusion: 'success', evidence: pushed, ci: null, telemetry: true }).outcome, 'pending');
  assert.equal(classify({ kind: 'agent', conclusion: 'success', evidence: pushed, ci: 'none', telemetry: true }).outcome, 'pending');
  assert.equal(classify({ kind: 'agent', conclusion: 'success', evidence: pushed, ci: 'pending', telemetry: true }).open, true);
});

test('a repair needs the push AND a green CI run afterwards', () => {
  const ok = classify({ kind: 'agent', conclusion: 'success', evidence: pushed, ci: 'green', telemetry: true });
  assert.deepEqual(ok, { outcome: 'repaired', failReason: null, open: false });
  const red = classify({ kind: 'agent', conclusion: 'success', evidence: pushed, ci: 'red', telemetry: true });
  assert.deepEqual(red, { outcome: 'failed', failReason: 'ci_red', open: false });
});

test('a push wins over an additional review comment', () => {
  const both: Evidence = { ...pushed, escalated: true };
  assert.equal(classify({ kind: 'agent', conclusion: 'success', evidence: both, ci: 'green', telemetry: true }).outcome, 'repaired');
});

test('failed workflow runs are failed repairs with a reason', () => {
  assert.deepEqual(classify({ kind: 'agent', conclusion: 'failure', evidence: none, ci: null, telemetry: true }), { outcome: 'failed', failReason: 'workflow_failure', open: false });
  assert.equal(classify({ kind: 'agent', conclusion: 'timed_out', evidence: none, ci: null, telemetry: true }).failReason, 'timed_out');
});

test('no telemetry means no evidence: success without it is unknown, not a no-op', () => {
  assert.equal(classify({ kind: 'agent', conclusion: 'success', evidence: none, ci: null, telemetry: false }).outcome, 'unknown');
});

test('skipped, cancelled and running runs', () => {
  assert.equal(classify({ kind: 'skipped', conclusion: 'skipped', evidence: none, ci: null, telemetry: false }).outcome, null);
  assert.equal(classify({ kind: 'cancelled', conclusion: 'cancelled', evidence: none, ci: null, telemetry: false }).outcome, null);
  assert.deepEqual(classify({ kind: 'running', conclusion: null, evidence: none, ci: null, telemetry: false }), { outcome: 'running', failReason: null, open: true });
});

test('kindOf separates skipped and cancelled runs from agent executions', () => {
  assert.equal(kindOf({ status: 'completed', conclusion: 'skipped' }, false), 'skipped');
  assert.equal(kindOf({ status: 'completed', conclusion: 'cancelled' }, false), 'cancelled');
  assert.equal(kindOf({ status: 'completed', conclusion: 'cancelled' }, true), 'agent');
  assert.equal(kindOf({ status: 'in_progress', conclusion: null }, false), 'running');
  assert.equal(kindOf({ status: 'completed', conclusion: 'success' }, true), 'agent');
});

test('parseDuration reads gh-aw duration text', () => {
  assert.equal(parseDuration('6.1m'), 366);
  assert.equal(parseDuration('45s'), 45);
  assert.equal(parseDuration('1.2h'), 4320);
  assert.equal(parseDuration('later'), null);
  assert.equal(parseDuration(undefined), null);
});

test('primaryModel picks the model that caused the cost', () => {
  assert.equal(primaryModel({ a: { aic: 5 }, b: { aic: 50 } }), 'b');
  assert.equal(primaryModel({}), null);
  assert.equal(primaryModel(undefined), null);
});

test('CI result over the runs of one commit', () => {
  assert.equal(ciResultOf([]), 'none');
  assert.equal(ciResultOf([{ status: 'completed', conclusion: 'success' }]), 'green');
  assert.equal(ciResultOf([{ status: 'completed', conclusion: 'success' }, { status: 'completed', conclusion: 'failure' }]), 'red');
  assert.equal(ciResultOf([{ status: 'in_progress', conclusion: null }, { status: 'completed', conclusion: 'success' }]), 'pending');
  assert.equal(ciResultOf([{ status: 'completed', conclusion: 'cancelled' }]), 'unknown');
  assert.equal(ciResultOf([{ status: 'completed', conclusion: 'success' }, { status: 'completed', conclusion: 'cancelled' }]), 'green');
});

test('pull request state: merged is its own outcome', () => {
  assert.equal(prStateOf({ state: 'closed', merged: true }), 'merged');
  assert.equal(prStateOf({ state: 'closed', merged_at: '2026-12-01T00:00:00Z' }), 'merged');
  assert.equal(prStateOf({ state: 'closed' }), 'closed');
  assert.equal(prStateOf({ state: 'open' }), 'open');
  assert.equal(prStateOf({}), 'unknown');
});
