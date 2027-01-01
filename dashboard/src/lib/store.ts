import { filterRuns, isAgent, summarize } from '../../lib/aggregate.ts';
import type { Summary } from '../../lib/aggregate.ts';
import type { Dataset, Filter, RunRecord } from '../../lib/types.ts';

export interface View {
  ds: Dataset;
  now: number;
  filter: Filter;
  runs: RunRecord[]; // all workflow runs in range, newest first
  agent: RunRecord[]; // agent executions only
  summary: Summary;
}

// Holds the time range and the repository selection, wires the shared filter markup
// ([data-range], [data-repo], [data-repo-all]) and calls render() on every change.
export function mountDashboard(ds: Dataset, render: (v: View) => void, initialDays = 30) {
  const all = ds.repositories.map((r) => r.name);
  const now = Date.parse(ds.now);
  const filter: Filter = { days: initialDays, repos: new Set(all) };

  const update = () => {
    document.querySelectorAll<HTMLElement>('[data-range]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.range === 'all' ? null : Number(b.dataset.range)) === filter.days)));
    document.querySelectorAll<HTMLElement>('[data-repo]').forEach((b) => b.setAttribute('aria-pressed', String(filter.repos.has(b.dataset.repo!))));
    document.querySelectorAll<HTMLElement>('[data-repo-all]').forEach((b) => b.setAttribute('aria-pressed', String(filter.repos.size === all.length)));
    const runs = filterRuns(ds.runs, filter, now);
    render({ ds, now, filter, runs, agent: runs.filter(isAgent), summary: summarize(runs, filter.repos.size) });
  };

  document.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-range],[data-repo],[data-repo-all]');
    if (!t) return;
    if (t.dataset.range) filter.days = t.dataset.range === 'all' ? null : Number(t.dataset.range);
    else if (t.dataset.repo) {
      const name = t.dataset.repo;
      if (filter.repos.size === all.length) filter.repos = new Set([name]);
      else if (filter.repos.has(name)) {
        if (filter.repos.size > 1) filter.repos.delete(name);
      } else filter.repos.add(name);
    } else filter.repos = new Set(all);
    update();
  });

  update();
  return { update };
}
