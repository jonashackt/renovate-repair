# renovate-repair

Shared building blocks for a Renovate-repair agent built on GitHub Agentic Workflows (gh-aw): when the CI build of a `renovate/**` branch fails, a Claude agent reproduces the failure and pushes the smallest fix as `renovate-repair[bot]`, and Renovate merges the PR. This repo holds the reusable parts (shared import file, generic skill, onboarding docs). Other repos consume them through a thin workflow.

## Start here

Read `README.md` for the architecture (flow and guardrails) and `docs/rollout-plan.md` for the decisions, verified facts (with commands to re-check them), the task list per phase and known pitfalls. The first consumer is `jonashackt/microservice-ui-nuxt-js`. Check the current state before acting (`git log`, `gh pr list -R jonashackt/microservice-ui-nuxt-js`), the plan can be stale. The README's usage snippet shows the real references (`@v0.1`), change it together with the consumers when the release line changes.

## Working rules

Language, commit and push habits are in the owner's global `~/.claude/CLAUDE.md` (chat in German, files in English, commit only after asking). Specific to this repo:

- The owner's decision: `jonashackt/github-agentic-workflows` (local: `/home/jonashackt/dev/github-agentic-workflows`) stays unchanged. It is the one-repo tutorial and only serves as a template here. Do not edit it from this repo's sessions.
- Technical rule: don't hand-edit `*.lock.yml`. Change the `.md` and run `gh aw compile`. New secrets in frontmatter need `gh aw compile --approve`.
- Working habit, not a requirement from the owner: verify against logs or docs instead of assuming, and say clearly what is unverified.

## gh-aw facts that bit us

- `workflow_run` only fires in the repo that owns the triggering workflow, so every consumer needs its own small workflow file.
- `skills:` cannot be imported from a shared file, the consumer lists it itself (remote form `owner/repo/path@ref`).
- Pushes with `GITHUB_TOKEN` start no workflow runs. The GitHub App token (`renovate-repair`, client id is public: `Iv23li50gy9aPrpDllkM`, secret `GHAPP_PRIVATE_KEY` per repo) does. The App needs `Contents`, `Pull requests`, `Issues` (write) and `Actions`, `Checks` (read).
- A skipped reviewer run (green build) still takes the concurrency group and cancels the running agent run. Keep the triggering run's `conclusion` in the concurrency key.
- Personal accounts have no account-wide Actions secrets, so `ANTHROPIC_API_KEY` and `GHAPP_PRIVATE_KEY` are set per repo.

## Monitoring dashboard

`dashboard/` is an independent add-on (Astro site plus collector scripts, see `docs/monitoring.md`). It only reads GitHub: do not couple it to `shared/`, the skill or the repair workflow, and keep `.github/workflows/monitor.yml` separate from `ci.yml`.

- Work in `dashboard/`: `npm test`, `npm run check`, `npm run data` (real GitHub, needs `gh` and the gh-aw extension), `npm run dev`. Pure logic lives in `dashboard/lib/` and is unit tested, the scripts take a `Gh` object so tests use a fake.
- `approved` in `dashboard/config/monitor.json` is the owner's public release of repository names. Never add a repository to it on your own, and never write names of private or unapproved repositories into a data file or a log. Data files are public (data branch, Pages).
- Generated data (`dashboard/data/`, `dashboard/src/data/`) is git-ignored, do not hand-edit it. `monitor.yml` publishes to Pages after every collection. It runs every 6 hours (`schedule:`), do not change the schedule or switch the deployment off without asking.
- gh-aw facts that bit us: `gh aw logs --json` cuts off at 10 runs without `-c` and needs `-v` for model and tokens, it has no skipped or cancelled runs (use the Actions API), `gh aw outcomes` does not exist in v1.4.8, and every AIC is an estimate of the agent job only (no threat detection, median price for unknown models). That is why the main cost figure is tokens times the Requesty list price (`modelPricing` in the config, applied when the dataset is built), with the AIC estimate as a labelled fallback.

