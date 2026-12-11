# renovate-repair

Let an agent fix the Renovate pull requests that break your build, so Renovate can merge them on its own.

> **Status: planning.** The shared workflow file and the skill are not published yet, see [docs/rollout-plan.md](docs/rollout-plan.md) for the plan and progress. The snippet below is a sketch of the intended usage and will change when `v1` is tagged.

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

Guardrails:
- The agent never merges. It only pushes to PRs authored by `app/renovate` (`required-author`).
- It never deletes, disables or weakens tests. At most 2 repair attempts per PR, counted over commits not made by `renovate[bot]`.
- If the cause is unclear, after 2 attempts, or when the fix would touch `.github/`, it leaves a review comment with the failing command or error instead of guessing.
- gh-aw protects dependency files, `.github/` and `.claude/` by default. Each repo only unlocks what fixes need (for example `pom.xml` or `package.json`).
- It doesn't attempt migrations: framework majors that need a rewrite get an escalation comment.

## Use it in your repo

What a repo needs (details are worked out in the plan):

1. **A CI workflow that only builds and tests**: no deployment and no secrets, so a red run always means "the code is broken". The agent is woken by this workflow's name.
2. **The `renovate-repair` GitHub App** installed on the repo, and its private key as the secret `APP_PRIVATE_KEY`. Setup is described in the [tutorial README](https://github.com/jonashackt/github-agentic-workflows#the-renovate-repair-github-app).
3. **`ANTHROPIC_API_KEY`** as a secret. In my setup this is a Requesty key (EU router), also explained in the tutorial.
4. **Renovate config**: ignore the bot as author, otherwise Renovate marks the PR as edited and doesn't merge it.
   ```json
   "gitIgnoredAuthors": ["<app-id>+renovate-repair[bot]@users.noreply.github.com"],
   "rebaseWhen": "conflicted"
   ```
   Read `<app-id>` off any commit of the bot. `rebaseWhen` keeps Renovate from rebasing away the agent's fix.
5. **A thin workflow** in the repo (sketch, not tested yet). `on:` and `permissions:` can't be imported, so they stay here:
   ```yaml
   on:
     bots: ["renovate[bot]"]
     workflow_run:
       workflows: ["ci"]
       types: [completed]
       branches: ["renovate/**"]
   if: ${{ github.event.workflow_run.conclusion == 'failure' }}
   permissions:
     contents: read
     issues: read
     pull-requests: read
     actions: read
   skills:
     - jonashackt/renovate-repair/skills/dependency-upgrade-repair@v1
   imports:
     - uses: jonashackt/renovate-repair/shared/renovate-repair.md@v1
       with:
         stack: npm
         build_cmd: npm install && npm run test && npm run build
   ```
   Then `gh aw compile --approve`. gh-aw asks for the approval because the workflow uses new secrets.
6. **Branch protection** requiring the CI check. If Renovate uses `automergeType: "branch"` (direct push), a rule that requires pull requests blocks it, switch it to `"pr"` then.

## What's in this repo

| Path | Purpose |
|---|---|
| `shared/renovate-repair.md` | the shared, parameterised workflow part: engine, tools, safe outputs, prompt (planned) |
| `skills/dependency-upgrade-repair/` | the skill: generic procedure plus per-stack references for Maven, npm and GitHub Actions (planned) |
| `docs/rollout-plan.md` | decisions, verified facts, tasks and open points |

## Why a separate repo and not a copy per repo

`workflow_run` only fires in the repository that owns the build, so every repo needs its own small workflow file. Everything else is imported from here at a pinned tag, so an improvement to the prompt reaches all repos with a version bump instead of a hundred merges.
