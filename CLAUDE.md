# renovate-repair

Shared building blocks for a Renovate-repair agent built on GitHub Agentic Workflows (gh-aw): when the CI build of a `renovate/**` branch fails, a Claude agent reproduces the failure and pushes the smallest fix as `renovate-repair[bot]`, and Renovate merges the PR. This repo holds the reusable parts (shared import file, generic skill, onboarding docs). Other repos consume them through a thin workflow.

## Start here

Read `docs/rollout-plan.md` first. It has the decisions, verified facts (with commands to re-check them), the task list per phase and known pitfalls. The first consumer is `jonashackt/microservice-ui-nuxt-js`. Check the current state before acting (`git log`, `gh pr list -R jonashackt/microservice-ui-nuxt-js`), the plan can be stale.

## Working rules (from the owner)

- Chat in German. Everything written to files (README, comments, skills, workflows) in English.
- Never commit or push without asking first. Once confirmed, pushing straight to `main` is fine.
- `jonashackt/github-agentic-workflows` (local: `/home/jonashackt/dev/github-agentic-workflows`) stays unchanged. It is the one-repo tutorial and only serves as a template here. Do not edit it from this repo's sessions.
- Don't hand-edit `*.lock.yml`. Change the `.md` and run `gh aw compile`. New secrets in frontmatter need `gh aw compile --approve`.
- Prefer verifying against logs or docs over assuming. Say clearly what is unverified.

## gh-aw facts that bit us

- `workflow_run` only fires in the repo that owns the triggering workflow, so every consumer needs its own small workflow file.
- `skills:` cannot be imported from a shared file, the consumer lists it itself (remote form `owner/repo/path@ref`).
- Pushes with `GITHUB_TOKEN` start no workflow runs. The GitHub App token (`renovate-repair`, client id is public: `Iv23li50gy9aPrpDllkM`, secret `APP_PRIVATE_KEY` per repo) does. The App needs `Contents`, `Pull requests`, `Issues` (write) and `Actions`, `Checks` (read).
- A skipped reviewer run (green build) still takes the concurrency group and cancels the running agent run. Keep the triggering run's `conclusion` in the concurrency key.
- Personal accounts have no account-wide Actions secrets, so `ANTHROPIC_API_KEY` and `APP_PRIVATE_KEY` are set per repo.
