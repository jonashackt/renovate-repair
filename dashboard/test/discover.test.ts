import assert from 'node:assert/strict';
import { test } from 'node:test';
import { discoverRepositories, readConsumerDetails } from '../scripts/discover-repositories.ts';
import type { Gh } from '../scripts/lib/gh.ts';
import { config, fakeGh } from './helpers.ts';

const b64 = (s: string) => ({ content: Buffer.from(s).toString('base64') });

const ACTIONS_LOCK = JSON.stringify({ entries: { 'github/gh-aw-actions/setup@v1.4.8': { version: 'v1.4.8' }, 'jonashackt/renovate-repair/skills/dependency-upgrade-repair@v0.1': { version: 'v0.1' } } });
const THIN = `---
on:
  workflow_run:
    workflows: ["build"]
imports:
  - uses: jonashackt/renovate-repair/shared/renovate-repair.md@v0.1
    with:
      stack: maven,npm   # java and node
---`;

const cfg = { ...config, approved: ['acme/public-ok', 'acme/gone'], searchOwners: ['acme'] };

function world(repos: Record<string, { private?: boolean; archived?: boolean; configured?: boolean }>) {
  return fakeGh({
    pages: (path) => {
      if (path === '/installation/repositories') return Object.keys(repos).map((full_name) => ({ full_name }));
      if (path === '/search/code') return Object.keys(repos).filter((n) => repos[n]!.configured !== false).map((n) => ({ repository: { full_name: n } }));
      return [];
    },
    get: (path) => {
      const m = /^\/repos\/([^/]+\/[^/]+)(\/contents\/(.+))?$/.exec(path);
      if (!m) return undefined;
      const r = repos[m[1]!];
      if (!r) return undefined;
      if (!m[2]) return { full_name: m[1], private: r.private ?? false, archived: r.archived ?? false, default_branch: 'main' };
      if (m[3] === '.github/workflows/renovate-repair.lock.yml') return r.configured === false ? undefined : { content: '' };
      if (m[3] === '.github/aw/actions-lock.json') return b64(ACTIONS_LOCK);
      if (m[3] === '.github/workflows/renovate-repair.md') return b64(THIN);
      return undefined;
    },
  });
}

test('installed is not configured: only repositories with the lock file count', async () => {
  const { gh } = world({ 'acme/public-ok': {}, 'acme/installed-only': { configured: false } });
  const res = await discoverRepositories(gh, cfg, { sources: ['installation'] });
  assert.equal(res.stats.candidates, 2);
  assert.equal(res.stats.configured, 1);
  assert.equal(res.stats.notConfigured, 1);
  assert.deepEqual(res.repositories.map((r) => r.name), ['acme/public-ok']);
});

test('private repositories are counted but never listed or stored', async () => {
  const { gh } = world({ 'acme/public-ok': {}, 'acme/gone': { private: true } });
  const res = await discoverRepositories(gh, { ...cfg, approved: ['acme/public-ok', 'acme/gone'] }, { sources: ['installation'] });
  assert.equal(res.stats.private, 1);
  assert.deepEqual(res.repositories.map((r) => r.name), ['acme/public-ok'], 'approved but private stays out');
  assert.ok(!JSON.stringify(res.stats).includes('acme/gone') || res.stats.approvedMissing.includes('acme/gone'));
  assert.ok(!JSON.stringify(res.repositories).includes('acme/gone'));
});

test('public but unapproved repositories are only counted in the stored stats', async () => {
  const { gh } = world({ 'acme/public-ok': {}, 'acme/new-one': {} });
  const res = await discoverRepositories(gh, cfg, { sources: ['installation'] });
  assert.equal(res.stats.unapproved, 1);
  assert.deepEqual(res.unapprovedNames, ['acme/new-one'], 'the name is only returned for the console');
  assert.ok(!JSON.stringify(res.stats).includes('acme/new-one'));
  assert.ok(!JSON.stringify(res.repositories).includes('acme/new-one'));
});

test('approved repositories that discovery does not find are reported', async () => {
  const { gh } = world({ 'acme/public-ok': {} });
  const res = await discoverRepositories(gh, cfg, { sources: ['installation'] });
  assert.deepEqual(res.stats.approvedMissing, ['acme/gone']);
});

test('sources are combined, and a source that is unavailable is skipped with a warning', async () => {
  const w = world({ 'acme/public-ok': {} });
  // the installation source fails (no app token), the search source still answers
  const gh: Gh = { ...w.gh, getPages: (async (path: string, key: string | null, q?: Record<string, string | number>) => {
    if (path === '/installation/repositories') throw new Error('HTTP 403 needs an installation token');
    return w.gh.getPages(path, key, q);
  }) as Gh['getPages'] };
  const warnings: string[] = [];
  const res = await discoverRepositories(gh, cfg, { sources: ['installation', 'search'], warn: (m) => warnings.push(m) });
  assert.equal(res.repositories.length, 1);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!, /installation.*skipped/);
});

test('an unknown source name is a warning, not a crash', async () => {
  const { gh } = world({ 'acme/public-ok': {} });
  const warnings: string[] = [];
  const res = await discoverRepositories(gh, cfg, { sources: ['carrier-pigeon', 'installation'], warn: (m) => warnings.push(m) });
  assert.equal(res.repositories.length, 1);
  assert.match(warnings[0]!, /unknown discovery source/);
});

test('excluded repositories are dropped before anything is read', async () => {
  const { gh, calls } = world({ 'acme/public-ok': {} });
  const res = await discoverRepositories(gh, { ...cfg, exclude: ['acme/public-ok'] }, { sources: ['installation'] });
  assert.equal(res.repositories.length, 0);
  assert.ok(!calls.some((c) => c.includes('/repos/acme/public-ok')));
});

test('version, stack and CI workflow are read from the consumer files', async () => {
  const { gh } = world({ 'acme/public-ok': {} });
  assert.deepEqual(await readConsumerDetails(gh, 'acme/public-ok', cfg), { version: 'v0.1', stack: 'maven,npm', ci: 'build' });
  const res = await discoverRepositories(gh, cfg, { sources: ['installation'] });
  assert.equal(res.repositories[0]!.ciWorkflow, 'build');
  assert.equal(res.repositories[0]!.version, 'v0.1');
});

test('a per-repository CI override wins, and missing consumer files fall back to the default', async () => {
  const { gh } = world({ 'acme/public-ok': {} });
  const res = await discoverRepositories(gh, { ...cfg, overrides: { 'acme/public-ok': { ciWorkflow: 'pipeline' } } }, { sources: ['installation'] });
  assert.equal(res.repositories[0]!.ciWorkflow, 'pipeline');
  const bare = fakeGh({ get: () => undefined });
  assert.deepEqual(await readConsumerDetails(bare.gh, 'acme/x', cfg), { version: null, stack: null, ci: null });
});

test('earlier collection state survives a new discovery', async () => {
  const { gh } = world({ 'acme/public-ok': {} });
  const previous = [{ name: 'acme/public-ok', version: 'v0.0', stack: null, ciWorkflow: 'ci', firstRunAt: '2026-12-01T00:00:00.000Z', lastCollectedAt: '2026-12-31T00:00:00.000Z', status: 'ok' as const, note: null }];
  const res = await discoverRepositories(gh, cfg, { sources: ['installation'], previous });
  assert.equal(res.repositories[0]!.firstRunAt, '2026-12-01T00:00:00.000Z');
  assert.equal(res.repositories[0]!.version, 'v0.1', 'fresh details replace the old ones');
});
