<div align="center">

<img src="docs/renovate-repair-claude-logo.png" alt="renovate-repair logo" width="150">

# renovate-repair

[![ci](https://github.com/jonashackt/renovate-repair/actions/workflows/ci.yml/badge.svg)](https://github.com/jonashackt/renovate-repair/actions/workflows/ci.yml)
[![version](https://img.shields.io/github/v/tag/jonashackt/renovate-repair?label=version&color=rgb(36%2C%2041%2C%2047))](https://github.com/jonashackt/renovate-repair/tags)
[![gh-aw](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjonashackt%2Frenovate-repair%2Fmain%2F.github%2Faw%2Factions-lock.json&query=%24.entries.*.version&label=gh-aw&color=rgb(9%2C%20105%2C%20218))](https://github.github.com/gh-aw/)
![engine](https://img.shields.io/badge/engine-Claude-rgb(217%2C%20119%2C%2087))
![Java / Maven](https://img.shields.io/badge/Java%20%2F%20Maven-supported-rgb(83%2C%20130%2C%20161)?logo=apachemaven&logoColor=white)
![Spring Boot](https://img.shields.io/badge/Spring%20Boot-supported-rgb(109%2C%20179%2C%2063)?logo=springboot&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js%20%2F%20npm-supported-rgb(51%2C%20153%2C%2051)?logo=nodedotjs&logoColor=white)
[![License](https://img.shields.io/github/license/jonashackt/renovate-repair?color=rgb(9%2C%20105%2C%20218))](LICENSE)
[![dashboard](https://img.shields.io/badge/dashboard-live-rgb(9%2C%20105%2C%20218))](https://jonashackt.github.io/renovate-repair/)

</div>

Let an agent fix the Renovate pull requests that break your build, so Renovate can merge them on its own.

Built on [GitHub Agentic Workflows](https://github.github.com/gh-aw/) (gh-aw). The setup was developed and explained in one repository in [github-agentic-workflows](https://github.com/jonashackt/github-agentic-workflows), which stays the "how it works in a single repo" tutorial. This repo is for using the same thing across many repositories and other languages.

## How it works

```
Renovate opens a PR on renovate/**  →  the repo's CI workflow turns red
  →  workflow_run wakes a small workflow in that repo (it imports shared/renovate-repair.md)
  →  activation checks the actor (on.bots) and that the build failed
  →  agent (Claude): checks out the red branch, reproduces the build, makes the smallest fix
  →  threat detection reviews the output, then safe_outputs pushes as renovate-repair[bot] (GitHub App token)
  →  the push starts CI again  →  green  →  Renovate ignores the bot as author and automerges
```

**Only builds that turn red after the onboarding wake the agent.** The agent starts when a CI run *finishes red* on a `renovate/**` branch. Renovate pull requests that were already open and red when you onboarded keep their old CI result and get no new run, so nothing happens to them until their branch moves (with `rebaseWhen: conflicted` Renovate only touches a branch on a conflict). Rebase those once: tick the rebase box of a single pull request, or `Click on this checkbox to rebase all open PRs at once` in the Dependency Dashboard issue. Each rebased red pull request starts one agent run, so do a few at a time. "Check this box to trigger a request for Renovate to run again on this repository" is something else: it only starts a Renovate run early and does not rebase your open pull requests. Pull requests that Renovate opens after the onboarding need none of this.

Guardrails:
- The agent never merges. It only pushes to PRs authored by `app/renovate` (`required-author`).
- It never deletes, disables or weakens tests. At most 2 repair attempts per PR, counted over the bot's own earlier comments. Commits don't work for this: when the branch conflicts, Renovate rebases it and the agent's fix commits disappear, which sent the agent into a loop of paid runs. An earlier escalation comment makes later runs a no-op.
- If the cause is unclear, after 2 attempts, or when the fix would touch `.github/`, it leaves a review comment with the failing command or error instead of guessing.
- gh-aw protects dependency files, `.github/` and `.claude/` by default. Each repo only unlocks what fixes need (for example `pom.xml` or `package.json`).
- With `migrations: never` (the default) it doesn't attempt migrations: framework majors that need a rewrite get an escalation comment, small mechanical breaks are still fixed. With `migrations: majors` it attempts bounded migrations for major updates, see [the profiles](#how-hands-off-should-it-be-three-profiles).

## Prerequisites

The setup only works safely if the repo meets this condition. Fix it first, then follow the checklist below.

- **No infrastructure deployments (and no secrets) in the CI workflow that runs on `renovate/**`.** The agent wakes on the build's result and reproduces it locally with `build_cmd`. A deploy step can't be reproduced, a missing cloud credential looks like broken code, and every push to a Renovate branch (including the agent's fix commits) would roll out unreviewed dependency updates. That is not only theory: in one repo the deploys of many Renovate branches, each with a different provider version, left the Pulumi state in a mixed state, and the deploy never went green again until a `pulumi refresh` (details in the plan). Split the pipeline: a `ci` workflow that only installs, tests and builds, and the deploy workflows restricted to `main` (`on: push: branches: [main]`).

## Onboard a repo with an agent

Open Claude Code (or another coding agent) in a clone of the repo and paste:

```
Download https://raw.githubusercontent.com/jonashackt/renovate-repair/main/docs/onboarding.md with curl and follow it to onboard this repository to renovate-repair.
```

Say `curl` on purpose: a web fetch tool summarises the page and loses the exact secret names, YAML and the parameter table. The agent inspects the repo, reports what is missing, proposes the changes and waits. Credentials and settings that need the web UI stay with you. The manual checklist below is what it follows.

## Use it in your repo

What a repo needs (details are worked out in the plan):

1. **A CI workflow that only builds and tests**: no deployment and no secrets, so a red run always means "the code is broken". The agent is woken by this workflow's name. Keep the Java and Node versions out of the workflows: put them into `.java-version` and `.node-version` in the repo root and let the workflows read them (`java-version-file`, `node-version-file`). The agent must not change workflow files, but it may change these two files when a major needs a newer Java or Node.
2. **The `renovate-repair` GitHub App** installed on the repo. The agent pushes its fix with this App's token, so the commit comes from `renovate-repair[bot]` and, unlike a push with the default `GITHUB_TOKEN`, starts the CI workflow again.
* Creating the App is a one-time job, see [docs/github-app.md](docs/github-app.md) (permissions, private key handling, installation).
* For every repository you want the renovate-repair workflow to run on, add the repo to the GitHub App's installation `(Settings > Applications > Installed GitHub Apps > Configure > Repository access)`, the repo's own settings can't do this.
3. **Two secrets in each repo.** There is no organization on a personal account, so there are no account-wide secrets:
   ```bash
   gh secret set GHAPP_PRIVATE_KEY -R <owner>/<repo> < ~/.config/renovate-repair/private-key.pem
   gh secret set ANTHROPIC_API_KEY -R <owner>/<repo>
   ```
   `GHAPP_PRIVATE_KEY` is the App's private key. The path is where [docs/github-app.md](docs/github-app.md#4-store-the-private-key) tells you to keep the `.pem` file once, so this line is all you repeat per repo. `ANTHROPIC_API_KEY` is a Requesty key (EU router) in my setup, see the tutorial for why it is not a plain Anthropic key.
4. **Renovate config, and above all `gitIgnoredAuthors`.** This is the setting people forget: without it the whole loop stalls. Renovate treats every commit by someone else on its branch as a manual edit, marks the PR as edited and stops touching and merging it. The agent's fix commit is exactly that, so the bot's address has to be ignored:
   ```json
   {
     "gitIgnoredAuthors": ["367013718+renovate-repair[bot]@users.noreply.github.com"],
     "rebaseWhen": "conflicted"
   }
   ```
   The number in front of the `+` is the **user ID of the bot account**, not the App ID. For the `renovate-repair` App it is `367013718` (check with `gh api 'users/renovate-repair[bot]' --jq .id`), so this line is the same in every repo that uses my App. If you create your own App, use its bot's ID. `rebaseWhen: "conflicted"` keeps Renovate from rebasing just because the branch is behind `main`. It does not protect the fix from a real conflict: when the branch conflicts (typically `package-lock.json` after other PRs were merged), Renovate still rebases and the agent's commit is gone. That is why the agent counts its own comments instead of commits, see the guardrails above.

   **Keep Renovate away from the generated lock file.** Renovate sees the `uses:` lines in `.github/workflows/renovate-repair.lock.yml` and opens a pull request for every new release of `github/gh-aw-actions` and of the other actions in it. Each `gh aw compile` writes the version of the installed compiler back, and Renovate bumps it again: a ping-pong that merges unseen changes into a file that nothing tests. Leave the file to the compiler:

   ```json
   "packageRules": [
     {
       "description": "Generated by gh aw compile, a recompile resets what Renovate changes",
       "matchFileNames": [".github/workflows/*.lock.yml"],
       "enabled": false
     }
   ]
   ```

   The lock file then changes only when someone runs `gh aw upgrade` (or `gh aw compile --approve --force-refresh-action-pins`), also for security updates of the actions.
5. **A thin workflow** in the repo. `on:`, `if:`, `permissions:`, `concurrency:`, `timeout-minutes` and `skills:` can't be imported (gh-aw rejects imported permissions and silently drops the others). The ecosystem for the build (`network.allowed`) and the commands it needs (`tools.bash`) are listed here too, they are merged with the shared ones, so they stay here. There is no `engine:` block: the import brings Claude Code against the Requesty router, and a thin workflow with its own `engine.id` fails to compile (`multiple engine fields found`). With a plain Anthropic key instead of Requesty this setup does not fit, override `ANTHROPIC_BASE_URL` and the model in the thin workflow:
   ```yaml
   ---
   name: renovate-repair
   description: Repair red Renovate pull requests
   on:
     bots: ["renovate[bot]", "renovate-repair[bot]"]
     workflow_run:
       workflows: ["ci"]
       types: [completed]
       branches: ["renovate/**"]
   if: ${{ github.event.workflow_run.conclusion == 'failure' }}
   concurrency:
     group: "gh-aw-${{ github.workflow }}-${{ github.event.workflow_run.head_branch || github.run_id }}-${{ github.event.workflow_run.conclusion }}"
     cancel-in-progress: true
   permissions:
     contents: read
     issues: read
     pull-requests: read
     actions: read
   timeout-minutes: 15
   network:
     allowed:
       - node
   tools:
     bash:
       - "npm:*"
       - "node:*"
   skills:
     - jonashackt/renovate-repair/skills/dependency-upgrade-repair@v0.3
   imports:
     - uses: jonashackt/renovate-repair/shared/renovate-repair.md@v0.3
       with:
         stack: npm
         migrations: never   # or majors, see "How hands-off should it be" below
         build_cmd: npm install && npm run test && npm run build
         app_description: a Nuxt application
         protected_excludes: ["/package.json", "/package-lock.json"]
   ---

   # Renovate repair

   Repair the failing Renovate pull request as described in the imported instructions.
   ```
   The agent model is not set here: the import brings a cheap default (Qwen 4 35B-A3B through Requesty, with its price, a cost cap of 300 AIC and the detection pinned to Sonnet). If a repository needs more capability, add two lines to the thin workflow, they win over the import: `max-ai-credits: 600` next to `timeout-minutes`, and an `engine:` block with only `model: claude-sonnet-5` (never `id:`). Details and numbers in [docs/cost-reduction.md](docs/cost-reduction.md).
   If the CI installs a tool in its own step (for example `kong/setup-deck` or `actions/setup-go`), mirror that step as `pre-agent-steps:` in this file, add the tool to `tools.bash` and let the agent see it: the sandbox only has what is on the runner when the agent starts. Use pinned third-party actions or fixed commands, never a script from the repo (the step runs unsandboxed on the Renovate branch). Details in [docs/onboarding.md](docs/onboarding.md).

   `renovate-repair[bot]` belongs into `bots` as well: the build that follows the agent's own push is started by the bot, and without it in the list the workflow does not wake the agent again, so a second repair attempt can never happen (the attempt counter stops loops). The body is required (the compiler rejects a workflow without markdown content), the real prompt comes from the import. Then `gh aw compile --approve`. gh-aw asks for the approval because the workflow uses new secrets. Commit the lock file, `.gitattributes` and `.github/aw/actions-lock.json` plus `.github/aw/imports/`, and add `**/.github/aw/logs/` to the repo's `.gitignore`: `gh aw audit` and `gh aw logs` download there by default, relative to the current directory.
6. **Branch protection** on `main`, requiring the `ci` check, so Renovate only merges green PRs. See [below](#protect-the-main-branch).

### Protect the main branch

Without protection Renovate could merge a PR whose build is red, or the agent's fix could be pushed past a failing check. Create a __New branch ruleset__ under __Rules > Rulesets__ in the repository settings:

- Choose yourself as a bypass and set the target branch to the `default` branch (which is `main`).
- Check `Require a pull request before merging` with 0 required approvals, so Renovate doesn't block itself. Also check `Block force pushes`.
- Check `Require status checks to pass` and add the `ci` check, the workflow job the agent is woken by.

![](docs/github-protected-main-branch.png)

That's it, your `main` branch should be protected.

Renovate's `automergeType` matters here. With `"branch"` Renovate pushes straight to `main` without a PR, which a rule requiring pull requests blocks (not tested, usual GitHub logic). Switch it to `"pr"` in `renovate.json` then.

### How hands-off should it be? Three profiles

The point of the agent is that you don't have to fix each Renovate PR. Two settings decide how far that goes: whether major updates merge on their own (the `major` rule in `renovate.json`) and whether the agent may attempt bounded migrations for majors (`migrations` in the thin workflow). They change each other's meaning, so pick one profile:

| Profile | `renovate.json` | `migrations` | What it means |
|---|---|---|---|
| **A. Hands-off** | no `major` rule | `majors` | The agent repairs and migrates, Renovate merges. You do nothing. The tests are the only gate, a migration written by the agent merges without a human reading it. |
| **B. Merge, no migrations** | no `major` rule | `never` | Majors merge on a green build. The agent still repairs small mechanical breaks and escalates rewrites. |
| **C. Careful** | `"major": { "automerge": false }` | `never` | The agent repairs, you merge every major with one click. |

All three start from the same base, `config:recommended` plus `automerge` for everything the CI can test:

```json
{
  "automerge": true,
  "automergeType": "pr"
}
```

Profile C adds `"major": { "automerge": false }`. A framework major merged without anybody looking is a lot to hand over to a bot, especially in a project that other people use. Take A only if your tests start the application and cover the main paths. The [onboarding guide](docs/onboarding.md) asks for the profile and never picks one for you. Changing `migrations` later needs a recompile (`gh aw compile --approve`), the value is substituted at compile time.

The gate is only as good as `ci`. Take automerge away from everything `ci` can't really test, for example infrastructure code that is only exercised by a deployment on `main`, with a `packageRules` entry:

```json
"packageRules": [
  {
    "description": "Only a typecheck covers these, so merge by hand",
    "matchFileNames": ["deployment/**"],
    "matchManagers": ["npm"],
    "automerge": false
  }
]
```

Package rules override the top-level setting.

### Show that your repo uses it

A badge for the README of a repo that runs `renovate-repair`. Replace `<owner>/<repo>` and the branch (`main`) with yours:

```markdown
[![renovate-repair](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2F<owner>%2F<repo>%2Fmain%2F.github%2Faw%2Factions-lock.json&query=%24.entries%5B%27jonashackt%2Frenovate-repair%2Fskills%2Fdependency-upgrade-repair%40v0.3%27%5D.version&label=renovate-repair&color=rgb(9%2C%20105%2C%20218))](https://github.com/jonashackt/renovate-repair)
```

It reads the pinned skill from `.github/aw/actions-lock.json`, so it only shows something when the repo really has the skill, and it shows the tag (`v0.3`). The key in the query contains the tag: a repo that moves to a newer line has to change it, otherwise the badge says "no result" (shields cannot filter by the repository field, a wildcard would also show the gh-aw version).

## What it costs

With the default model (Qwen 4 35B-A3B) the agent part of a run cost 4.78 to 81.78 AI credits in the runs we measured (1 AIC is 1 cent): a one-line test fix 4.78, an escalation 11.24, a Testcontainers 2 migration 8.65 plus 17.83 over two attempts, a Spring Boot 4 migration 81.78. The threat detection on Sonnet adds 17 to 30 AIC per run that pushes (three calls, about 50k cache-write tokens each), counted with the list price. With Sonnet as the agent a run cost 45 to 365 AIC before. How we measured it and bring it down step by step is written up in [docs/cost-reduction.md](docs/cost-reduction.md). So far:

| Step | What | Status |
|---|---|---|
| 1 | A pre-step skips the agent when it already escalated on the pull request | built and tested offline, parked (it would also skip repairs of newer versions), see the doc |
| 2 | Cap the credits per run | planned |
| 3 | Prompt hygiene: shorter command output | planned |
| 4 | Gather context before the agent starts | planned |
| 5 | Try a cheaper model for agent and detection | agent: done, Qwen is the default since v0.2. Detection stays on Sonnet (Qwen not tried) |

## Key and limit: rotate one key, or raise the limit

`ANTHROPIC_API_KEY` is set per repo (no account-wide secrets on a personal account), so the usual problem is rotating the key: every repo has to get the new value.

- **The key's budget is used up, not the key broken.** The run then fails right at the first API call with `API Error: 412 This API key, user, group or organization has reached its budget limit. An admin can raise the limit in the Requesty dashboard`, and gh-aw opens an issue `[aw] renovate-repair: had a request rejected`. Raise the limit in the dashboard, the key stays valid, and the next run works in every repo.
- **Rotate the key (new secret) across all consumers at once:**

  ```bash
  # List the repos that run renovate-repair (finds them by the workflow file)
  gh search code --owner <owner> --filename renovate-repair.lock.yml --json repository \
    --jq '.[].repository.nameWithOwner'

  # Set the new key in all of them; gh prompts for the value
  for repo in $(gh search code --owner <owner> --filename renovate-repair.lock.yml --json repository \
    --jq '.[].repository.nameWithOwner'); do
    gh secret set ANTHROPIC_API_KEY -R "$repo"
  done
  ```

  The search finds new consumers automatically. It needs no extra tooling and no extra rights.

`GHAPP_PRIVATE_KEY` does not change when the key changes: it is the App's key. Only `ANTHROPIC_API_KEY` is per repo.

## What's in this repo

| Path | Purpose |
|---|---|
| `shared/renovate-repair.md` | the shared, parameterised workflow part: tools, safe outputs, checkout, prompt. The consumer adds its build's `network.allowed` and `tools.bash` entries itself, gh-aw merges them with the fixed ones |
| `skills/dependency-upgrade-repair/` | the skill: generic procedure plus per-stack references for npm, GitHub Actions and Maven |
| `docs/github-app.md` | how to register the `renovate-repair` GitHub App, handle its private key and use it for many repos |
| `docs/cost-reduction.md` | what a run costs, where the cost goes and the steps taken to bring it down, with the measured numbers |
| `docs/rollout-plan.md` | decisions, verified facts, tasks and open points |
| `dashboard/` | the monitoring dashboard: collector scripts, data model, Astro site |
| `.github/workflows/monitor.yml` | collects the run history of all repositories and builds the dashboard (manual, schedule still off) |
| `docs/monitoring.md` | how the dashboard collects its data, the metric definitions, security and setup |

## Tests

`test/compile.sh` compiles the fixture `test/consumer-npm/` against the shared file and the skill in this checkout and greps the lock file for the parts that must survive (allowlists, `required-author`, App token, parameters). The `ci` workflow runs it on every push. It only covers local imports; `@v0.1` resolution is verified in the consumers (compile and runtime). The dashboard has its own tests (`cd dashboard && npm test`), see [docs/monitoring.md](docs/monitoring.md).

## Keeping a repo up to date

A repo runs the version that was last compiled, not the tag's current content. The references point at the moving alias of a release line (`@v0.3`), the fixed tags (`v0.3.0`, ...) are the [releases](https://github.com/jonashackt/renovate-repair/releases). When a new release moves the alias, a consumer only sees it after `gh aw compile --approve --force-refresh-action-pins` (without the flag the pin of the remote skill in `.github/aw/actions-lock.json` stays on the old commit): it updates the lock file and the import cache `.github/aw/imports/jonashackt/renovate-repair/<commit-sha>/`, and the old cache folder has to be deleted.

A weekly workflow does this in each consumer: copy [`templates/update-renovate-repair.yml`](templates/update-renovate-repair.yml), it opens a pull request with the new pins and merges it itself when `ci` is green (a red `ci` leaves it open). That is how a patch release of the line (`v0.3.1`) reaches a repository: Renovate only moves the repository to a new line. It needs the `renovate-repair` App with the `Workflows: Read and write` permission, because `GITHUB_TOKEN` may not write under `.github/workflows/` and its pull requests start no `ci` run. New release lines reach a repo through Renovate: add `"github>jonashackt/renovate-repair//renovate/consumer"` to `extends` in its `renovate.json`. The preset bumps the references in the thin workflow and the badge key, the same workflow recompiles the lock file on the Renovate branch (mode 2, on a pull request of `renovate[bot]`) and Renovate merges a minor line when `ci` is green. A new major line is never merged without a person. **Release lines:** a minor line (`v0.2`, `v0.3`, ...) must keep every thin workflow of the previous release compiling: new inputs are optional with a default, nothing moves between the thin workflow and the import. `test/compile.sh` compiles a frozen thin workflow (`test/consumer-prev`) against the current `shared/` and fails otherwise. A change that needs the thin workflow to change is not a minor: it needs a new line and a one-time edit in every consumer. `v0.2.2` did that once, while `v0.2` had a single consumer (the `engine` block moved into the import).

## What to expect

- A run costs roughly 5 to 80 AIC for the agent with Qwen (see "What it costs") plus the detection, and takes 5 to 20 minutes. Fixes that need a major framework bump are on the expensive end.
- A fix the agent can't make ends as an inline review comment on the manifest line, for example when a package has no compatible release yet. The PR stays red and waits for you.
- If a run reports `report_incomplete`, gh-aw opens an issue `[aw] renovate-repair: reported incomplete result`. That is a signal, not noise: the agent stopped on purpose instead of guessing.

## See what the repair agent actually did

You don't have to dig through raw JSON logs to understand what the agent did or why it couldn't fix a Renovate PR.

Open the `renovate-repair` workflow run in the GitHub Actions UI of your repository, go to the **Summary** page and expand the **Unified session** section. The interesting parts are:

- **Session overview**: model, execution time, turns, token usage, costs and tool statistics.
- **Conversation**: the actual agent messages, shell commands, MCP tool calls and their results, in a human-readable, CLI-style format.
- **Full timeline**: detailed execution events, including network access, MCP gateway filtering, model usage, threat detection and safe outputs.

![](docs/gh-aw-agent-summary-unified-session-conversation.png)

This is especially helpful when the agent escalates a PR instead of pushing a fix. You can follow how it investigated the failing build, what it tried and why it decided that human intervention was needed. See this [example run](https://github.com/jonashackt/microservice-api-spring-boot/actions/runs/49854259962), where the agent identified an incompatible TypeScript peer dependency in Pulumi and left a review comment instead of forcing an unsafe dependency resolution.

The Unified session view is provided by gh-aw itself, so no additional workflow configuration is needed when using a version that supports it.

### Inspect a run locally

If you prefer the terminal, `gh aw audit` gives you a structured report (turns, tokens, tool calls, safe outputs):

```bash
gh aw audit <run-id> -o /tmp/audit
```

Pass `-o` with a path outside the repo: by default the download goes to `.github/aw/logs/` in the current directory.

You can also download the human-readable agent session as Markdown:

```bash
gh aw sessions download <run-id> --format markdown -o session.md
```

Or the machine-readable unified session for further analysis:

```bash
gh aw sessions download <run-id> -o session.jsonl
```

Outside the repository add `--repo <owner>/<repo>`. The `sessions` command is currently experimental, see the [gh-aw CLI documentation](https://github.github.com/gh-aw/setup/cli/) for details.

## Monitor all repositories

A dashboard shows, across every repository that runs renovate-repair, how often the agent ran, what it repaired, where it escalated, and what it costs. It reads GitHub and the gh-aw telemetry with a plain collector (no agent, no database) and builds a static Astro site for GitHub Pages. A repair only counts when the fix was pushed **and** the CI run after it is green, a merge is tracked separately, and a missing cost is shown as unknown, not as zero. Costs are token counts at the Requesty list price of each model, with gh-aw's own estimate shown next to it.

```bash
cd dashboard && npm ci && npm run data && npm run dev
```

Publishing is a separate decision: repositories are only shown if they are public and listed in `dashboard/config/monitor.json`, and the workflow `monitor.yml` publishes to GitHub Pages after every collection. It runs every 6 hours. Architecture, metric definitions, security and the setup steps are in [docs/monitoring.md](docs/monitoring.md).

## Why a separate repo and not a copy per repo

`workflow_run` only fires in the repository that owns the build, so every repo needs its own small workflow file. Everything else is imported from here at a pinned tag, so the prompt, the guardrails and the skill live in one place and are fixed once, instead of being maintained in a hundred copies. Each repo still picks up a new version by recompiling, see above.
