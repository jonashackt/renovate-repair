# renovate-repair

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

Guardrails:
- The agent never merges. It only pushes to PRs authored by `app/renovate` (`required-author`).
- It never deletes, disables or weakens tests. At most 2 repair attempts per PR, counted over commits not made by `renovate[bot]`.
- If the cause is unclear, after 2 attempts, or when the fix would touch `.github/`, it leaves a review comment with the failing command or error instead of guessing.
- gh-aw protects dependency files, `.github/` and `.claude/` by default. Each repo only unlocks what fixes need (for example `pom.xml` or `package.json`).
- It doesn't attempt migrations: framework majors that need a rewrite get an escalation comment.

## Prerequisites

The setup only works safely if the repo meets this condition. Fix it first, then follow the checklist below.

- **No infrastructure deployments (and no secrets) in the CI workflow that runs on `renovate/**`.** The agent wakes on the build's result and reproduces it locally with `build_cmd`. A deploy step can't be reproduced, a missing cloud credential looks like broken code, and every push to a Renovate branch (including the agent's fix commits) would roll out unreviewed dependency updates. Split the pipeline: a `ci` workflow that only installs, tests and builds, and the deploy workflows restricted to `main` (`on: push: branches: [main]`).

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
5. **A thin workflow** in the repo. `on:`, `permissions:`, `timeout-minutes`, `engine:` and `skills:` can't be imported. The ecosystem for the build (`network.allowed`) and the commands it needs (`tools.bash`) are listed here too, they are merged with the shared ones, so they stay here. The `engine` block is the Requesty setup from the tutorial; with a plain Anthropic key drop `env` and `model-catalog`:
   ```yaml
   ---
   name: renovate-repair
   description: Repair red Renovate pull requests
   on:
     bots: ["renovate[bot]"]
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
   engine:
     id: claude
     model-catalog: false
     env:
       ANTHROPIC_BASE_URL: https://router.eu.requesty.ai
   network:
     allowed:
       - node
   tools:
     bash:
       - "npm:*"
       - "node:*"
   skills:
     - jonashackt/renovate-repair/skills/dependency-upgrade-repair@v1
   imports:
     - uses: jonashackt/renovate-repair/shared/renovate-repair.md@v1
       with:
         stack: npm
         build_cmd: npm install && npm run test && npm run build
         app_description: a Nuxt 3 application
         protected_excludes: ["/package.json", "/package-lock.json"]
   ---

   # Renovate repair

   Repair the failing Renovate pull request as described in the imported instructions.
   ```
   The body is required (the compiler rejects a workflow without markdown content), the real prompt comes from the import. Then `gh aw compile --approve`. gh-aw asks for the approval because the workflow uses new secrets.
6. **Branch protection** on `main`, requiring the `ci` check, so Renovate only merges green PRs. See [below](#protect-the-main-branch).

### Protect the main branch

Without protection Renovate could merge a PR whose build is red, or the agent's fix could be pushed past a failing check. Create a __New branch ruleset__ under __Rules > Rulesets__ in the repository settings:

- Choose yourself as a bypass and set the target branch to the `default` branch (which is `main`).
- Check `Require a pull request before merging` with 0 required approvals, so Renovate doesn't block itself. Also check `Block force pushes`.
- Check `Require status checks to pass` and add the `ci` check, the workflow job the agent is woken by.

![](docs/github-protected-main-branch.png)

That's it, your `main` branch should be protected.

Renovate's `automergeType` matters here. With `"branch"` Renovate pushes straight to `main` without a PR, which a rule requiring pull requests blocks (not tested, usual GitHub logic). Switch it to `"pr"` in `renovate.json` then.

## What's in this repo

| Path | Purpose |
|---|---|
| `shared/renovate-repair.md` | the shared, parameterised workflow part: tools, safe outputs, checkout, prompt. The consumer adds its build's `network.allowed` and `tools.bash` entries itself, gh-aw merges them with the fixed ones |
| `skills/dependency-upgrade-repair/` | the skill: generic procedure plus per-stack references for npm, GitHub Actions and Maven (untested) |
| `docs/rollout-plan.md` | decisions, verified facts, tasks and open points |

## Tests

`test/compile.sh` compiles the fixture `test/consumer-npm/` against the shared file and the skill in this checkout and greps the lock file for the parts that must survive (allowlists, `required-author`, App token, parameters). The `ci` workflow runs it on every push. It only covers local imports. Whether `@v1` resolves remotely is only checked in a real consumer.

## Why a separate repo and not a copy per repo

`workflow_run` only fires in the repository that owns the build, so every repo needs its own small workflow file. Everything else is imported from here at a pinned tag, so an improvement to the prompt reaches all repos with a version bump instead of a hundred merges.
