# Monitoring dashboard

A public dashboard for all repositories that run renovate-repair: how often the agent runs, what it repairs, what it cannot fix, and what it costs. It is built with Astro, collects its data with a plain script (no agent, no database, no server) and is deployed to GitHub Pages. It is an add-on: it reads GitHub, it never touches the repair workflow, the skill or a consumer repository.

Code is in [`dashboard/`](../dashboard), the workflow is [`.github/workflows/monitor.yml`](../.github/workflows/monitor.yml).

## How it works

```
GitHub App installation / code search        ->  discover-repositories.ts  ->  data/repositories.json
Actions API (all runs)  +  gh aw logs (telemetry)  ->  collect-runs.ts      ->  data/runs/<owner>__<repo>.jsonl
CI run and pull request state (refresh)      /
                                                    aggregate-metrics.ts   ->  src/data/dashboard.json
                                                    astro build            ->  dist/  ->  GitHub Pages
```

- **Pull based.** The collector runs in this repository and reads the consumers. No consumer needs a change.
- **Deterministic.** No AI is involved. Every number comes from GitHub or from gh-aw's own telemetry, and every outcome from a fixed rule.
- **History lives on a data branch.** `monitor-data` holds one JSONL file per repository, so the history survives the 90 days after which gh-aw artifacts expire. It is a normal branch, not part of `main`.
- **The site only gets the aggregated file.** `src/data/dashboard.json` is the public dataset (approved repositories, allowlisted fields, configured time window). The raw history is not part of the site.

## Data sources, with what was verified

Checked against gh-aw `v1.4.8` and the eight consumers on 2027-01-01. To re-check, run the commands in a scratch directory (`-o` keeps the downloads out of the repo).

| Fact | How to re-check |
|---|---|
| The JSON schemas are `gh aw json-schema logs`, `audit` and `logs-jsonl`. Every field the collector reads is in them. | `gh aw json-schema logs \| jq '.oneOf[0].properties.runs.items.properties \| keys'` |
| `gh aw outcomes` does **not** exist in v1.4.8 (the online docs mention it). Outcomes are derived from `safe_outputs` instead. | `gh aw outcomes 1` prints `unknown command` |
| `gh aw logs --json` cuts the report off at **10 runs** unless `-c N` is given, although more runs were downloaded. | `gh aw logs renovate-repair --repo OWNER/REPO --start-date -30d --json -o /tmp/x \| jq '.runs \| length'` with and without `-c 100` |
| Model names and the token split (`token_usage_summary.by_model`) only appear with `--json -v`. In the compact form `model` is just `agent`. | same command with `-v` |
| `turns` is not in `logs`, only in `gh aw audit --json` (`metrics.turns`). The collector stores `requests` (model API requests), the closest number in `logs`. | `gh aw audit RUN_ID --repo OWNER/REPO --json \| jq .metrics.turns` |
| `safe_outputs` is the evidence for what the agent did: `push_to_pull_request_branch` (with the commit after the push and the PR number), `submit_pull_request_review` plus `create_pull_request_review_comment` (escalation). Runs without any of them exist (no-op). | `jq '.runs[] \| {run_id, types: [.safe_outputs[]?.type]}'` on the logs output |
| `gh aw logs` only knows runs that reached the agent. **Skipped runs (green build) and cancelled runs are missing**, 62 of 77 runs in the Nuxt repo. The Actions API lists them all. | `gh api repos/OWNER/REPO/actions/workflows/renovate-repair.lock.yml/runs --jq '.workflow_runs[].conclusion' \| sort \| uniq -c` |
| The run `aic` is the **agent job only**. The threat detection job (about 20 to 40 AIC per run, see [cost-reduction.md](cost-reduction.md)) is not in the official JSON, only in the raw `token_usage.jsonl`, which the dashboard does not parse. | compare `aic` with `usage/agent_usage.json` and `usage/detection/token_usage.jsonl` in a downloaded run |
| The per-request price source in the raw log is `median_estimate` for Claude via Requesty and for Qwen. So every AIC here is an estimate, and for models without a catalog entry it can be far off (the Qwen runs show 600 to 1800 AIC, while the real price was about 0.28 USD for a run). | `jq -r .ai_credits_pricing_source usage/agent/token_usage.jsonl \| sort -u` |
| `GET /installation/repositories` needs a GitHub App installation token. With a normal `gh` login it answers `403`. | `gh api /installation/repositories` |
| Code search finds the lock file in all consumers, but is limited to 10 requests per minute and can lag behind. | `gh search code --owner OWNER --filename renovate-repair.lock.yml` |

**Not verified live:** the installation source, because it needs the App's private key, which stays with the owner. It is implemented against the documented response (`repositories[].full_name`) and covered by tests with a fake. The first `workflow_dispatch` run is the real check (see [Setup](#setup-that-needs-you)).

## Repository discovery

Two sources, combined, extendable in `discover-repositories.ts` (`SOURCES`):

| | `installation` | `search` |
|---|---|---|
| Question it answers | On which repositories is the App installed? | Which repositories contain `renovate-repair.lock.yml`? |
| Reliability | Exact and immediate, no index | The index can lag behind new consumers |
| Rate limit | Normal API budget | 10 requests per minute |
| Credentials | App installation token (the workflow) | any token, also a personal `gh` login (local development) |
| Finds unconfigured repositories | yes, that is the point | no |

**Recommendation and what is built:** `installation` is the primary source in the workflow, `search` is the fallback and what works locally. Whichever source finds a repository, it is then checked the same way: `GET /repos/{r}` (visibility, archived) and `GET /repos/{r}/contents/<lock file>`. Only the lock file proves that renovate-repair is **configured**. A repository where the App is merely **installed** is counted as "installed, not configured" and not collected.

**Publication is a separate, explicit decision.** A repository is collected and published only if it is configured, **public**, and listed by name in `approved` in [`dashboard/config/monitor.json`](../dashboard/config/monitor.json). Private repositories are counted and never listed or stored. Public ones that are not approved are reported on the console and as a count, their names are not written to any data file.

Version and stack of a consumer are read from its own `.github/aw/actions-lock.json` and thin workflow. The CI workflow that the agent waits for (`workflow_run.workflows`) is read from the thin workflow as well, because it differs per repository (`ci`, `build`, `build-publish`, `github`). `overrides` in the config wins.

## What is collected, and how an outcome is decided

Per workflow run one record (`dashboard/lib/types.ts`, schema version 1):

| Group | Fields |
|---|---|
| Identity | repository, run id, run attempt, creation time, duration |
| Kind | `agent`, `skipped`, `cancelled`, `running` |
| Outcome | `repaired`, `failed`, `escalated`, `noop`, `pending`, `running`, `unknown`, plus a fail reason (`ci_red`, `workflow_failure`, `timed_out`) |
| Evidence | fix commit, escalation flag, CI result after the push, pull request (number, title, state, merge time) |
| Usage | engine, model, input, output, cache read and cache write tokens, model requests, AI Credits |

The rules (`dashboard/lib/classify.ts`, all covered by tests):

1. Skipped and cancelled runs are workflow runs, not agent executions.
2. **A successful workflow run is not a successful repair.** A repair needs evidence that a fix was pushed **and** the CI run on that commit is green. CI red is a failed repair, CI not finished is `pending` and refreshed later.
3. A merge is a separate outcome (`pr.state = merged`). A repair can wait for a person to merge.
4. A review comment without a push is an escalation. If both exist, the push decides.
5. A run that succeeded without any output is a `noop`. Without telemetry (for example expired artifacts) it is `unknown`, because there is no evidence either way.
6. The repair attempt is counted per pull request: the first agent run on a PR is attempt 1, the next one 2.
7. **Runs are not the unit of success, pull requests are.** The agent often needs several tries on one pull request, and a failed try that a later run repaired is not a failure of the agent. Runs without a pull request link (workflow failures, no-ops) do not appear in the PR figures, only in the run figures.

Metric definitions (also under "How the metrics are defined" on the site):

| Metric | Definition |
|---|---|
| Agent runs | runs where the agent started (kind `agent` or still `running`) |
| Pull request repaired | A pull request that an agent run names is **repaired** if any of its runs repaired it, however many tries it took. `open` if a run is still pending or running, `escalated` if the agent only escalated, `failed` if nothing worked. |
| PR repair rate | repaired PRs / (repaired + escalated + failed PRs). An escalation is a deliberate stop and not a failure, but a person had to finish the job, so it is not counted as repaired. This is the main rate and the ring of each repository. |
| Run success rate | repaired / (repaired + failed + escalated) over agent runs. Every retry on one pull request counts, so it looks much worse (34 % against 79 % on the first real data). Shown as the second number. |
| Cost | the tokens of a run times the Requesty **list price** of its model (`modelPricing` in the config). Where that is not possible, gh-aw's estimate. Not an invoice. |
| Cost coverage | share of finished agent runs that carry a cost (list price or estimate). A missing cost is unknown, **never zero**. |
| Cost per successful repair | all known spend, including failed and escalated runs, divided by repairs |
| Input tokens | everything sent to the model, **including cache reads and writes**. With prompt caching the plain input field is tiny. |

### Cost: list price first, gh-aw estimate as the fallback

The main figure is **list price times tokens**: `input`, `output`, `cacheRead` and `cacheWrite` tokens of a run, each times the price per million tokens of its model from `modelPricing` in [`dashboard/config/monitor.json`](../dashboard/config/monitor.json). It is checked against reality: the Qwen run `53122086458` comes out at 0.278 USD, which is the roughly 0.28 USD the run really cost (see [notable-runs.md](notable-runs.md)), while gh-aw's estimate for it is 14.11 USD.

- Only the price list is in the config, the stored history has no prices. Prices are applied when the public dataset is built, so changing a price corrects old runs as well (`npm run aggregate`).
- A run falls back to gh-aw's estimate (shown with `~` in the table, counted in "estimated") when its model has no price entry, its token counts are unknown, or it used a token class without a price.
- **Cache-write price of Claude is assumed** to be 1.25 times the input price (2.75 USD per million), because Requesty does not list one. Change it in the config when the real number is known. Qwen has no cache-write price, it never wrote to the cache.
- The site shows gh-aw's estimate next to the list price (hero card, per model, tooltip of each run), so the difference stays visible.
- The threat detection job is in neither figure: the list price needs its tokens, and gh-aw's per-run numbers leave it out.

The single place where a run becomes money is `dashboard/lib/cost.ts`.

## Persistence, refresh and failure handling

- **Incremental.** Each collection asks the Actions API for runs since the newest known run minus two days (first time: 90 days, `--backfill-days N` for a deeper backfill).
- **Idempotent and deduplicated** by `(repository, run id, run attempt)`. Running the collector twice changes nothing (checked on real data: 202 records, no difference).
- **Telemetry only when needed.** `gh aw logs` is called for runs that are new or lack telemetry, in one call per repository. A second run without new runs makes no gh-aw call at all.
- **Pending outcomes are refreshed.** CI result and pull request state of records that can still change are read again for 30 days (`refreshDays`). Then the record is final.
- **Missing artifacts.** The run stays in the history with unknown cost, and a later collection never overwrites known cost, tokens or evidence with "unknown".
- **Partial failures.** Every repository is collected on its own. A failing `gh aw logs`, CI lookup or pull request lookup marks the repository `partial` with a short, sanitized note, the others continue. Only if every repository fails the run exits with an error. Notes show up as workflow annotations and on the site.
- **Rate limits.** Before each repository the remaining core API budget is read. Below `rateLimitReserve` (300) the remaining repositories are skipped and marked `partial`.
- **Broken lines.** A history line that does not parse or fails the sanitizer is dropped with a warning, it never stops the run.

## Security

- The collector needs **read access only**. In the workflow it uses a narrowed installation token of the renovate-repair App: `actions: read`, `contents: read`, `pull-requests: read` (`create-github-app-token` with `permission-*`). Those permissions are a subset of what the App already has (see [github-app.md](github-app.md)).
- The App private key lives in a secret of this repository (`GHAPP_PRIVATE_KEY`) and is only used by the token step. Nothing credential-like is ever part of a browser-side script or a generated file. `assertPublicDataset` fails the build if a token pattern shows up in the dataset.
- **The site is public, and so is the data branch.** That is why the collector filters **before** it writes: only approved public repositories get a history file. Every record is rebuilt from an allowlist of fields (`sanitizeRecord`), text is stripped of control characters and credential patterns. Not stored, not published: agent conversations, prompts, tool output, raw logs, actors, file paths, review text. Pull request titles are kept (public), capped and sanitized.
- The workflow separates the roles: `collect` reads with the App token and has `contents: read`, `persist` is the only job with `contents: write` and holds no App token, `deploy` only has Pages permissions.
- **Private repositories in the future:** do not add them to `approved`. They would need a separate, private data store and a private site, because a data file in this repository is public, whether the UI hides it or not.

## Local development

```bash
cd dashboard
npm ci
npm test            # classification, aggregation, dedup, sanitizing, collector, discovery
npm run check       # astro check (types of site, scripts and tests)

npm run data        # discover + collect + aggregate against real GitHub with your gh login
npm run dev         # http://127.0.0.1:4321
```

- Needs Node 22.23 or newer (the scripts are TypeScript run by Node directly, no build step), the `gh` CLI with a login, and `gh extension install github/gh-aw --pin v1.4.8` for the collection.
- With a personal login the `installation` source reports `403` and is skipped, the `search` source does the work.
- The single steps: `npm run discover`, `npm run collect -- --backfill-days 30 --repo OWNER/REPO`, `npm run aggregate`. `--data-dir` and `--out` point them somewhere else.
- `dashboard/data/` (history) and `dashboard/src/data/` (public dataset) are generated and git-ignored. Without a dataset the site builds and shows an empty state.
- Do not edit generated data by hand.

## Setup that needs you

Nothing is enabled yet. In this order:

1. **Review** [`dashboard/config/monitor.json`](../dashboard/config/monitor.json): the `approved` list is the public release of those repository names, `modelPricing` is the price list the costs come from (and is published with the data), and `modelNotes` is free text shown next to a model.
2. **Secret:** `gh secret set GHAPP_PRIVATE_KEY -R jonashackt/renovate-repair < ~/.config/renovate-repair/private-key.pem`. The App must be installed on the repositories to monitor (it is already, for the repair).
3. **First run:** `gh workflow run monitor.yml -R jonashackt/renovate-repair -f deploy=false` (a dry run). Check the step summary, the `monitor-data` branch and the `monitor-data` artifact. This is also the first live test of the `installation` source: if it is skipped with a warning, the `search` source still finds the repositories.
4. **Pages:** Settings, Pages, Source: GitHub Actions. From then on every collection is published, a manual run can be turned into a dry run by unchecking `deploy`.
5. **Schedule:** `monitor.yml` runs every 6 hours (`17 */6 * * *`) and publishes each time. To pause it, comment the `schedule:` block out. GitHub also pauses scheduled workflows of a public repository after 60 days without repository activity, a manual run or a commit wakes them up again.

Renovate keeps the `gh-aw` pin in `monitor.yml` and `ci.yml` in sync (regex manager in `renovate.json`).

## Known limitations

- **Costs are list prices, not an invoice.** A model without a price entry, a run with unknown tokens, or a token class without a price falls back to gh-aw's estimate (agent job only, priced with a median for models it does not know). The cache-write price of Claude is an assumption. The threat detection job is not included. The real bill can only come from a provider adapter (below).
- **Turns** are not available without one `gh aw audit` per run, so the dashboard shows model requests instead.
- **Runs without a pull request link** (no-op, workflow failures) carry no PR number, because the logs only know the PR from a safe output.
- **CI result** is the runs of the workflow named in the consumer's thin workflow (`workflow_run.workflows`) on the commit the agent pushed. A repository whose relevant check is not a workflow needs an `overrides` entry or is shown as `pending`.
- **`pending`** stays open if the CI run never shows up. After 30 days it stays `pending` and counts neither as repaired nor as failed.
- A re-run of a workflow run creates a new attempt number, and a re-run of the CI after the record is final is not noticed.
- The installation source is untested against the live API (see above).
- The site is one static page. Everything is computed in the browser from the published dataset (about 120 KB for eight repositories and 90 days).

## Future extensions

- **Requesty cost adapter.** Read the billed cost per run from Requesty in a separate collector script, store it next to `aic` (for example `billedUsd`), and prefer it in `priceRun` in `lib/cost.ts`. That would replace the list price and the cache-write assumption with real numbers and would also cover the threat detection job. Not built, the price list is the stage before it.
- **Turns and tool calls** through `gh aw audit` for finished agent runs, behind a flag because it downloads more.
- **More discovery sources** (a static list, an organization search) by adding an entry to `SOURCES`.
- **Private repositories** in a separate private dataset and site.
- **Alerts** on a falling success rate or a repository with a failed collection.
