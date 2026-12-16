# Making renovate-repair usable for other repos

As of 2026-12-16. Status: **Phases A and B are done, the setup runs end to end in the Nuxt repo (repair, escalation as an inline comment, automerge). `v1` points to `52df441`. Open: whether the attempt counter holds across a real rebase, a drift check for lock files, and phase C.** The shared parts live in this repo (`jonashackt/renovate-repair`, public, branch `main`). First consumer is `jonashackt/microservice-ui-nuxt-js`. `github-agentic-workflows` stays unchanged as the single-repo example. `spring-boot-vuejs` deliberately comes last.

This document was copied from the tutorial repo on 2026-12-11 and is authoritative here from now on. A copy in the tutorial (`docs/renovate-repair-rollout-plan.md`), if it exists, is outdated. The templates (`skill-pr-reviewer.md`, `maven-dependency-upgrade-review`) stay in the tutorial repo at `/home/jonashackt/dev/github-agentic-workflows`.

## How to resume here

1. Read this document. The user confirmed the decisions on location and name, all other rows of the table are assumptions of the assistant and should be checked briefly when in doubt.
2. Check the current state, do not trust this document: `git log --oneline -10` in both repos, `gh repo view jonashackt/renovate-repair`, `gh pr list -R jonashackt/microservice-ui-nuxt-js`.
3. Phases A and B are done. Continue with the open points below, phase B2 and phase C. The commands to re-check the facts are next to the facts.
4. The user chats in German, everything written to files is English. He wants changes committed only after confirmation. This repo is pushed straight to `main`, consumer repos with a protected `main` get a pull request.

## Goal

The setup in `github-agentic-workflows` runs end to end: red `build-publish` on `renovate/**` → `skill-pr-reviewer` wakes a Claude agent → fix commit by `renovate-repair[bot]` → green build → Renovate merges. It is coupled to Java/Maven and carries repo constants, though. Goal: generalise it once, then only a small file, two secrets and an app installation per repo. The user has 100+ public repos and wants to "set it up once and leave it alone".

## Architecture

Flow and guardrails are described in the [README](../README.md), section "How it works". It is the only source, do not duplicate it here.

Split for the implementation: anything about `on:` or `permissions:` stays in the consumer's thin workflow (not importable). Everything else (engine, tools, safe outputs, prompt) lives in `shared/renovate-repair.md`. The skill comes straight from this repo via `skills:`.

## Decisions

| Topic | Decision | Why | Status |
|---|---|---|---|
| Architecture | Thin workflow per repo + shared, parameterised import file + remote skill | `workflow_run` only fires in the repo that owns the build, a central agent is impossible. A full copy via `gh aw add` would create 100 copies that drift. | Assumption |
| Location | Own repo `jonashackt/renovate-repair`, tags `v1`, `v2` | Clean versioning, `github-agentic-workflows` stays the tutorial. Fits the name of the app and the bot (`renovate-repair[bot]`). | **confirmed 2026-12-11** |
| Repo visibility | Public | Remote imports and remote skills then resolve without a token (confirmed in practice, see results of phase B). The content is not secret. | Assumption, confirmed in practice |
| App client ID | Hard-coded in the shared file (`Iv23li50gy9aPrpDllkM`) | Public and the same for all repos. The user did not want a variable per repo. | Assumption |
| Skill | One generic skill with per-stack references | Several skills per ecosystem break in polyglot repos (Maven drives npm). | Assumption |
| Order | Nuxt repo first (Node only), `spring-boot-vuejs` last | User: Maven + npm is a "complexity hammer". | **confirmed** |
| First consumer | `microservice-ui-nuxt-js` (Node only) | Smallest case without Java. The real regression test can run there too, there are red Renovate PRs. | **confirmed 2026-12-11** |
| Tutorial repo | `github-agentic-workflows` stays **unchanged** as "how do I do this in a single repo" (workflow, skill and lock file stay as they are) | Shows the solution without abstraction. The Maven setup only serves as a template for the new repo. | **confirmed 2026-12-11** |
| Evals | Do not carry over into the shared file | The judge only supports Copilot or OpenAI, not Claude or Requesty. They were removed in the tutorial. | **confirmed 2026-12-10** |
| Lock files and Renovate | Renovate may bump `.lock.yml` (`node-version`, `gh-aw-actions`), no exception via `packageRules` | Whoever sets up once and leaves it does not recompile, so there is no ping-pong. The price: a mixed state of the lock file, an untested Node major is possible. | **confirmed 2026-12-10** |
| `privileged-checkout` warning | Accepted, checkout stays on the branch name (`workflow_run.head_branch`) | Trigger only for branches `renovate/**` and the bot `renovate[bot]`. Pinning `head_sha` was dropped as too costly. | **confirmed 2026-12-09** |
| App secret name | `GHAPP_PRIVATE_KEY` instead of `APP_PRIVATE_KEY` | Risk of confusion with other app keys. `GITHUB_` is forbidden as a secret prefix. | **confirmed 2026-12-11** |
| Automerge | On in general, majors included. Exception via `packageRules` for code `ci` cannot test (`deployment/**`) | The bot should take care of it, there is no time for manual merges across many repos. The gates are `ci` and the agent. | **confirmed 2026-12-11** |
| Attempt counter | Over earlier comments of `renovate-repair[bot]` on the PR, not over commits. An earlier escalation means `noop` | Renovate rebases on conflicts (for example `package-lock.json`) and drops the agent's commits. The comments stay. | **confirmed 2026-12-11**, effect untested |
| Mode "review other PRs" (`pull_request: ready_for_review`) | Left out | Has nothing to do with repairing red Renovate PRs, costs an extra trigger per consumer and lengthens the prompt. | Left out, never confirmed explicitly |

**Rejected by the user**: a detailed plan for `spring-boot-vuejs` now.

## Verified facts

### Java/Maven coupling in the original setup (as of commit `85361e1`)

- `.github/skills/maven-dependency-upgrade-review/SKILL.md`: name, `description` (trigger `pom.xml`, `mvn package`, "Spring Boot / Maven (Java 21)"), line 12 (`application.properties`, `WebSecurityConfiguration`), line 17 (repro command), line 27 (`pom.xml`). Structure: Checks, Fixing a broken build, GitHub Actions bumps, Escalating, Scope.
- `.github/workflows/skill-pr-reviewer.md`: `workflow_run.workflows: ["build-publish"]`, `branches: ["renovate/**"]`, network entry `java`, `skills:` with a path, bash `mvn:*` (plus `git log:*`, `git diff:*`), `protected-files.exclude: /pom.xml`, prompt text "Spring Boot 3.5 / Java 21 Maven" and `mvn package`.
- `.github/workflows/build-publish.yml`: name `build-publish`, job `build-and-test` is the required check.
- Already language independent: trigger and `if:` structure, concurrency key (branch + `conclusion`), `engine` with Requesty and `model-catalog: false`, `checkout` of the failing branch with `fetch-depth: 0`, `tools.github` (`min-integrity: approved`, `trusted-users: renovate[bot]`), `safe-outputs` (`target: "*"`, `required-author: app/renovate`, `github-token-for-extra-empty-commit: none`, `github-app`), prompt procedure (find the PR, patch/minor/major, reproduce, smallest change, never weaken tests, at most 2 attempts counted over non-Renovate commits, escalation via review comment, `noop`, never merge), `renovate.json` (`gitIgnoredAuthors` with `367013718+renovate-repair[bot]@users.noreply.github.com`, `rebaseWhen: conflicted`).
- Per-repo values today: app client ID, secrets `GHAPP_PRIVATE_KEY` and `ANTHROPIC_API_KEY`, bot address in `renovate.json`, build workflow name, required check name, build command, ecosystem allowlists.

### gh-aw: sharing across several repos (source: repo `github/gh-aw`, `docs/src/content/docs/`)

Read them with `gh api repos/github/gh-aw/contents/<path> --jq .content | base64 -d`.

- `reference/imports.md`: remote imports `owner/repo/path@ref` (tag, branch or SHA, cache by SHA). Shared files have no `on:`. Importable are among others `tools`, `network` (unioned), `safe-outputs`, `github-app`, `checkout`, `env`, `steps`, markdown body. Parameterisation via `import-schema` in the shared file and `uses:`/`with:` in the caller, substitution with `${{ github.aw.import-inputs.key }}` (types among others string, array). Limits: a file at most once per graph, only one agent file, **`skills:` is not importable**, `on:`/`if:`/concurrency stay in the main workflow, lock files stay per repo.
- `reference/frontmatter.md` ("Frontmatter Skills"): `skills:` accepts remote `owner/repo/path@ref`; refs are pinned to SHAs at compile time.
- `guides/sharing-workflows.md`, `setup/working-with-workflows.mdx`: `gh aw add owner/repo/path@ref`, `source:` in the frontmatter, `gh aw update` with a 3-way merge, 7 days cooldown, org rollout with `--org/--repos --create-pull-request`.
- `patterns/central-repo-ops.md`, `reference/cross-repository.md`: a central worker only for schedule/dispatch with `target-repo`. No way for `workflow_run` across repos.
- `reference/templating.md`: `vars.*` and `secrets.*` are forbidden in the body. Per-repo values go through `env: X: ${{ vars.X || 'default' }}` in the frontmatter and `${{ env.X }}` in the body. `workflow_run.workflows` has to be treated as a literal.
- Not in the docs: whether `gh aw update` works for personal accounts, how many levels of remote imports are allowed, how to check lock file drift across many repos.

### Target repo `jonashackt/microservice-ui-nuxt-js` (checked on 2026-12-10, before the changes of phase B)

Re-check: `gh repo view jonashackt/microservice-ui-nuxt-js`, `gh api repos/jonashackt/microservice-ui-nuxt-js/contents/.github/workflows`, `gh pr list -R jonashackt/microservice-ui-nuxt-js`.

- Default branch `main`, public, active. Nuxt 3.17.7, Vue 3.5.17, `npm` with `package-lock.json`, tests `vitest run` (one spec `test/Logo.nuxt.spec.ts`), Node 22 in CI. Separate `deployment/` (Pulumi, TypeScript, own `package.json` and lock file). No `.nvmrc`.
- **There was no pure CI workflow.** Two workflows, both `on: [push]` (all branches): `server-side-rendering-nodejs-container-paketo` (npm install, test, build, `pack build ... --publish` to GHCR as `:latest`) and `static-site-pulumi-aws-s3-deploy` (test, `nuxt generate`, `pulumi up -y` against AWS, needs AWS and Pulumi secrets). Both also deployed from `renovate/**` branches.
- Renovate: `config:base`, `automerge: true`, `automergeType: branch`, majors without automerge.
- 10 open Renovate PRs at the time (#74 happy-dom 21, #75 nuxt 4, #77 pulumi, #78 awsx 3, #79 vue, #80 buildpacks action, #81 nuxt 3.21.11, #82 @types/node, #83 playwright-core, #84 @pulumi/aws). On #84, #81, #80 only the Pulumi workflow failed, the Paketo workflow was green. On #83, #82, #79, #78, #77, #75, #74 both failed. The causes were **not checked in the logs**.
- Conclusion (unchecked at the time): the red deploy check probably also held up Renovate's branch automerge, independent of the agent.

### Target repo `jonashackt/spring-boot-vuejs` (last)

Default branch `master`. Maven multi-module (frontend + backend), Spring Boot 2.7.18, `java.version` 1.8. `frontend-maven-plugin` installs Node 15.8.0 and calls npm (Vue CLI 4.5, webpack 4, node-sass 8, very old Jest/ESLint, Nightwatch with chromedriver). Single workflow `build.yml` (`name: build`, `on: [push]`, 6-way Java matrix plus `coverage` with codecov). About 33 open PRs (13 Renovate, 2 Dependabot, about 12 Snyk), many red, probably because of the base. Not repairable minimally: Vue CLI → Vite, ESLint 6 → 9, Jest 30, Spring Boot 2.7 → 3 (collides with the Java 8/11 matrix).

## Plan

### Phase A: build the shared parts (only in the repo `renovate-repair`)

`github-agentic-workflows` is **not touched** in the process. The files there (`.github/workflows/skill-pr-reviewer.md`, `.github/skills/maven-dependency-upgrade-review/`) are only the template.

- [x] Create `shared/renovate-repair.md` (without `on:` and `permissions:`, both stay in the consumer): engine (`claude` with `ANTHROPIC_BASE_URL: https://router.eu.requesty.ai`, `model-catalog: false`), `tools.github` (`toolsets: [repos, issues, pull_requests]`, `min-integrity: approved`, `trusted-users: [renovate[bot]]`), `checkout` (`ref: ${{ github.event.workflow_run.head_branch }}`, `fetch-depth: 0`), `safe-outputs` (`github-app` with client ID and `GHAPP_PRIVATE_KEY`, `push-to-pull-request-branch` with `target: "*"`, `required-author: app/renovate`, `github-token-for-extra-empty-commit: none`, `protected-files: request-review` with the exception from `protected_excludes`, `create-pull-request-review-comment`), bash base (`git log:*`, `git diff:*`), network base (`defaults` plus `router.eu.requesty.ai`), prompt procedure (template: the prompt of `skill-pr-reviewer.md`, including "pass pull_request_number", run every command on its own). Parameters via `import-schema`: `build_cmd`, `stack`, `app_description`, `protected_excludes` (array). Check whether `timeout-minutes` is importable, otherwise it stays in the consumer.
  - Result: engine (`claude`, Requesty, `model-catalog`), `permissions:`, `timeout-minutes`, `on:`, `skills:` are according to the imports docs **not importable** (of `engine` only `engine.mcp`) and stay in the thin workflow. Array parameters can only be substituted as a **whole list** (`bash: ${{ ...bash_tools }}`), not as an entry in a list with fixed entries. **Superseded (2026-12-11):** a first draft used `shared/renovate-repair-base.md` as a nested import for this. That is gone: the imports docs say `tools.bash` and `network.allowed` are merged between import and main workflow (lists are concatenated or unioned). The parameters `bash_tools` and `network_ecosystems` are dropped, fixed entries live in the shared file, the consumer adds `tools.bash` and `network.allowed` for its build itself. Only `protected_excludes` stays a parameter (`safe-outputs` is not merged, the main workflow would override the whole type). The docs list `bash:` without `allowed:` as a list, the lock file contains the expected entries.
  - Checked in the test consumer (local imports, now `test/consumer-npm/`): compiles without errors, the lock file contains `Bash(npm:*)`, `Bash(node:*)`, `Bash(git log:*)`, `registry.npmjs.org`, `protected_files_path_exclude`, `required_author: app/renovate`, `github-app`, the prompt with the substituted values and the skill. Warnings: `engine.cooldown` and `privileged-checkout` twice (known, accepted). The thin workflow needs a markdown body, otherwise `no markdown content found`.
- [x] Create the skill: `skills/dependency-upgrade-repair/SKILL.md` (generic procedure, derived from `maven-dependency-upgrade-review`) plus `references/npm.md` and `references/github-actions.md`. Write `references/maven.md` from the template too, but mark it **untested** until a Maven repo is onboarded. The agent only reads the references named by `stack`, file detection (`pom.xml`, `package.json`) as a fallback.
- [x] README of the repo: what it does, the architecture from the section above (flow and guardrails, keep it short), onboarding checklist per repo (phase B), pointer to the tutorial `github-agentic-workflows` for details on the Requesty engine, GitHub App and branch protection (described there in detail, do not duplicate). Set topics (`github-agentic-workflows`, `gh-aw`, `renovate`, `dependency-updates`).
  - Result: README and snippet are updated. Topics set on 2026-12-11 (`github-agentic-workflows`, `gh-aw`, `renovate`, `dependency-updates`).
- [x] Test consumer `test/consumer-npm/` plus `test/compile.sh` and `.github/workflows/ci.yml` (compiles on every push, checks the lock file with grep). Green locally. Not covered: remote resolution (`@v1`). `ci.yml` installs `gh-aw` unpinned, pin the install if the version drifts.
- [x] Tag `v1` set (commit `d90547b`), CI green. A throwaway test on 2026-12-11 (not kept in the repo, too costly) confirmed: remote import and remote skill from the public repo resolve without a token, the skill is pinned to a SHA. Not checked at the time: runtime in the consumer (done later, see results of phase B).

### Phase B: onboard `microservice-ui-nuxt-js`

First in the target repo, without the agent:
- [x] New workflow `ci.yml` (`name: ci`): `npm install`, `npm run test`, `npm run build`, without secrets and without deploy.
- [x] Restrict both deploy workflows to `branches: [main]`.
- [x] Branch protection: required check `ci` (ruleset requiring a pull request, so `automergeType` is `"pr"`). The repo had used `automergeType: "branch"`: Renovate pushed straight to `main`, which a ruleset "Require a pull request before merging" blocks (usual GitHub logic, not tested separately).

Then:
- [x] Thin workflow `.github/workflows/renovate-repair.md` in the target repo, template is `skill-pr-reviewer.md` from the tutorial. Contains only what cannot be imported: `on:` with **`bots: ["renovate[bot]"]`** (without it the role check fails, `renovate[bot]` has permission `none` in the repo, and the agent job is skipped), `workflow_run.workflows: ["ci"]` and `branches: ["renovate/**"]`, `if:` (only on `failure`), `concurrency` (key from branch + `conclusion`), **`permissions:`** (`contents`, `issues`, `pull-requests`, `actions` each `read`, according to the docs permissions from imports are only checked, not adopted), `skills: - jonashackt/renovate-repair/skills/dependency-upgrade-repair@v1` and `imports: - uses: jonashackt/renovate-repair/shared/renovate-repair.md@v1` with `stack: npm`, `build_cmd: npm install && npm run test && npm run build`, `protected_excludes: [/package.json, /package-lock.json]`. Additionally in the thin workflow itself `network.allowed: [node]` and `tools.bash: [npm:*, node:*]` (merged with the fixed entries of the shared file, they are not parameters). Runnable template: `test/consumer-npm/renovate-repair.md` in this repo. Then `gh aw compile --approve` (new secrets trigger the security prompt otherwise).
- [x] Set secrets: `gh secret set ANTHROPIC_API_KEY -R jonashackt/microservice-ui-nuxt-js` (this is a **Requesty key**, see the tutorial README, section on `ANTHROPIC_AUTH_TOKEN` versus `ANTHROPIC_API_KEY`) and `GHAPP_PRIVATE_KEY` (the key is only available when the app is created, generate a new key if necessary).
- [x] Extend the app `renovate-repair` to the repo (only possible manually in the UI).
- [x] `renovate.json` in the target repo: `gitIgnoredAuthors`, `rebaseWhen: "conflicted"`, `config:base` → `config:recommended`.
- [x] Record the expected agent scope (practice differs, see results): it should not touch majors like Nuxt 3 → 4 and `@pulumi/awsx` 3, never workflows. The agent then escalates via a review comment.

### Results of phase B (2026-12-11 to 2026-12-13)

- **PR #74 (happy-dom 21):** `ci` red, the agent raised `@nuxt/test-utils` to 3.23.0 and regenerated the lock file, `ci` green. About 66 AIC.
- **PR #75 (Nuxt 4):** the agent did not escalate but raised `nuxt` 4, `@nuxt/test-utils` 4.5.0 and `vitest` 5, `ci` green. About 364 AIC, agent job 14:15 minutes at a 15 minute timeout, whole run about 17 minutes. That is more than the guardrail "no migrations" suggests.
- **Loop:** #75 was `CONFLICTING`, Renovate rebased the branch and the fix commit was gone. `ci` turned red again and a second agent run started (cancelled by hand). Cause: the counter counted commits. Fixed by the counter over comments, not yet tested against a real rebase. Without a limit the only brake is the daily AIC cap (5000).
- **Deploy workflows only on `main`:** Renovate then merged Pulumi updates (#84) on a green `ci` alone. Countermeasure in the Nuxt repo: `tsc --noEmit` in `deployment/` in `ci` (catches type breaks, not AWS runtime errors) and `packageRules` with `automerge: false` for `deployment/**`. The first version of the typecheck used the root project's TypeScript, which vanished with the Nuxt 4 / Vitest 4 update, so `deployment/` now has its own `typescript` devDependency.
- **Independent of the agent:** the Pulumi deploy on `main` is red (`PutBucketAcl ... MissingSecurityHeader` at `aws.s3.BucketAclV2`, probably on the AWS side, not verified). Renovate also reports `Artifact update failure` (`EALLOWREMOTE` during the lock file update) on #74 and #75.
- **Second run on #75 after the rebase (with the comment counter):** the agent read the comments, reproduced the build and patched `node_modules/vitest` to print an error. After about 10 minutes it ended without a push, a comment or `noop` (`success`, no trace in the PR). The counter was only partly tested (no loop, but no visible decision either). Countermeasure: the prompt demands exactly one outcome, a time limit of about 8 minutes before escalating, and forbids changes under `node_modules/`.
- **Third run on #75 (after #92):** after about 5 minutes the agent wrote a clean escalation (`@nuxt/test-utils` 3.23.0 does not support Nuxt 4, `package.json:19`). It never reached the PR: `Target is "triggering" but not running in pull request context, skipping review comment creation`. `create-pull-request-review-comment` needed `target: "*"` like the push, because `workflow_run` has no triggering PR. Fixed in the shared file. The second run (16:28) probably ended without a trace for the same reason, not verified. Since the comment was missing, the counter (escalation = `noop`) cannot have worked in these runs either.
- **Fourth run on #75 (`48856072457`):** the agent reported `report_incomplete` (gh-aw opened issue #99, `conclusion` job red, about 45 AIC): 2 of 3 PR comments were "hidden by integrity policy". Those were the own comments of `renovate-repair[bot]`. Cause: `tools.github.min-integrity: approved` hides them, because only `renovate[bot]` was in `trusted-users`. The comment counter could not work reliably because of that. Fixed with `renovate-repair[bot]` in `trusted-users`. A run before it (`48835749757`) had gone through, with two `integrity_filter` hits in the audit. Effect untested.
- **First escalation in a PR (#110, TypeScript 7, 2026-12-13):** the agent ran, checked the registry itself and wrote an inline comment on `deployment/package.json:6`: `@pulumi/pulumi@3.280.0` requires `typescript < 7`, there is no compatible version. The PR stayed red. That proves `target: "*"` for comments.
- **#75 (Nuxt 4) outcome:** Renovate merged it by itself on 2026-12-13, after `ci` turned green following neighbouring updates. The agent's fixes (two runs, about 490 AIC together) were discarded by rebases. The counter over comments never took effect, because the comments were hidden until the `trusted-users` fix. A test across a real later rebase is still missing.
- **Recompiling:** so far this only happens by hand (locally, via a PR in the consumer). A new `v1` only reaches a repo after `gh aw compile --approve`. There is no drift check.
- **Remote resolution:** `@v1` for import and skill resolve in the consumer (compile ok, runtime ok).
- `rebaseWhen: "conflicted"` only prevents rebases because of "behind", not on real conflicts.

### Phase B2: onboard `microservice-api-spring-boot` (second repo, stack `maven`)

Order of the further repos (user, 2026-12-16): first `jonashackt/microservice-api-spring-boot` (the basis of the tutorial `github-agentic-workflows`, the workflow was developed from it), then, at his choice, `jonashackt/spring-boot-openapi-kong` and `jonashackt/spring-rabbitmq-messaging-microservices`. `spring-boot-vuejs` comes last (phase C).

Finding of 2026-12-16 (re-check: `gh api repos/jonashackt/microservice-api-spring-boot/contents/.github/workflows`, `gh pr list -R jonashackt/microservice-api-spring-boot`, `gh api repos/jonashackt/microservice-api-spring-boot/rulesets`):
- Default branch `main`, public. Workflows: `build-publish.yml` (`on: [push]`, jobs `build-and-test` with JDK 21 and `mvn package --batch-mode --no-transfer-progress`, then `publish-to-gh-container-registry` with Paketo `pack build ... --publish` to `ghcr.io/...:latest`), `deploy-manual.yml` and `undeploy-manual.yml` (only `workflow_dispatch`, Pulumi against AWS Fargate). Plus `deployment/` (Pulumi, Node 24) and `pom.xml`.
- **Violation of the prerequisite:** the publish job runs on every push, so also on `renovate/**`. It was `pass` on seven open Renovate PRs, so every Renovate branch overwrites `:latest` today.
- `main` is **not protected** (no rulesets, `protected: false`).
- `renovate.json`: `config:base`, `automergeType: "branch"`, `major.automerge: false` (old state, like the Nuxt repo before).
- 10 open Renovate PRs (#103, #102, #101, #99, #98, #97, #96, #95, #91, #82). Red at `build-and-test`: **#95** (`actions/checkout` v7, a GitHub Actions change, has to be escalated), **#91** (Spring Boot 4, a migration, probably escalate) and **#103** (`java-jdk` 21.0.13+100000002, cause open). The others are green.

Decision open (recommendation first): how is the publish job separated from the branches? (a) `if: github.ref == 'refs/heads/main'` on the publish job, workflow `build-publish` and check `build-and-test` stay, as in the tutorial (smallest change). (b) A new `ci` workflow as in the Nuxt repo, publish only on `main` (more uniform, bigger change).

Tasks (variant a, the user does credentials and UI himself):
- [ ] Restrict the publish job to `main`.
- [ ] Ruleset for `main`: required check `build-and-test`, pull request required (UI).
- [ ] `renovate.json`: `config:recommended`, `automerge: true`, `automergeType: "pr"`, `rebaseWhen: "conflicted"`, `gitIgnoredAuthors` (`367013718+renovate-repair[bot]@users.noreply.github.com`), remove the `major` rule, `packageRules` with `matchFileNames: ["deployment/**"]` and `automerge: false`.
- [ ] Optional: `tsc --noEmit` for `deployment/` as in the Nuxt repo (needs `typescript` as devDependency in `deployment/`).
- [ ] Thin workflow `.github/workflows/renovate-repair.md`: `workflow_run.workflows: ["build-publish"]`, `stack: maven`, `build_cmd: mvn package --batch-mode --no-transfer-progress`, `app_description` according to `pom.xml` (check the Spring Boot version), `network.allowed: [java]`, `tools.bash: ["mvn:*"]`, `protected_excludes: ["/pom.xml"]`. Then `gh aw compile --approve`.
- [ ] Set the secrets `GHAPP_PRIVATE_KEY` and `ANTHROPIC_API_KEY`, extend the app `renovate-repair` to the repo (user).
- [ ] Test on the red PRs #95, #91, #103. Expected: #95 and #91 escalation as an inline comment, #103 fix or escalation.
- [x] Correct `skills/dependency-upgrade-repair/references/maven.md` after the first real runs and remove or refine the word "untested". Done 2026-12-16 after the first successful run, the file now says "tested once".
- [ ] Add `.github/aw/logs/` to the `.gitignore` of `microservice-api-spring-boot` (one downloaded audit run, 8.1 MB, is untracked there) and of every further consumer. Pitfall written down in the known pitfalls and in `docs/onboarding.md`.

Result of the first Maven run (2026-12-16, reported by the onboarding session of `microservice-api-spring-boot`, not re-checked by me): ruleset, secrets and app were in place, `build-and-test` on `renovate/major-spring-boot` (#91, Spring Boot 4) turned red and `renovate-repair` started on its own. The agent pushed one fix as `renovate-repair[bot]` (`12d0449`) after 7.9 minutes and 56 turns, about 116 AIC (3.17 million tokens), and commented "Commit pushed". The fix changed `pom.xml` (+6 lines) and two imports in `UserRepositoryTest.java` (`@DataJpaTest`, `TestEntityManager`), no test was removed or weakened. `build-and-test` went green, the publish job was skipped and Renovate merged the PR itself at 10:01. That confirms the chain bot commit, `gitIgnoredAuthors`, ruleset and automerge. A Spring Boot major was repaired, which the guardrail "no migrations" would not have predicted (same as Nuxt 4). Observations from the audit: the agent used `mvn dependency:unpack` and `jar tf` to find the new Spring Boot 4 packages (`jar` is not on the bash allowlist, check whether it was denied), `safeoutputs` is reported as `degraded` although the push went through (also seen in the Nuxt audit, unexplained), and again about 96 % of the turns are data gathering (see the cost option below).

### Phase B3: multi-stack pilot (`maven,npm`) in `microservice-api-spring-boot`

Idea of the user (2026-12-16): the Pulumi project in `deployment/` of `microservice-api-spring-boot` is a small, low-stakes place to try `stack: maven,npm`, which `spring-boot-vuejs` needs later. Today the Pulumi updates stay untouched because `deployment/**` is excluded from automerge and the Maven build does not check them (a lot of pull requests, #82 `@pulumi/aws` 7 among them).

What it tests: the parameters of a two-stack repo (both reference files read, unioned `network.allowed` and `tools.bash`, `protected_excludes` for both projects, a `build_cmd` with two parts). What it does **not** test: "Maven drives npm" as in `spring-boot-vuejs`, where `frontend-maven-plugin` installs its own Node 15.8. Here the two projects sit side by side. Say so in the write-up, do not oversell it.

Configuration (untested, to confirm in the run):
- Thin workflow: `stack: maven,npm`, `network.allowed: [java, node]`, `tools.bash: ["mvn:*", "npm:*", "node:*"]`, `protected_excludes: ["/pom.xml", "/deployment/package.json", "/deployment/package-lock.json"]`, `app_description` unchanged (no versions).
- `build_cmd`: `mvn package --batch-mode --no-transfer-progress && npm --prefix deployment install && npm --prefix deployment run typecheck`, with the script `"typecheck": "tsc --noEmit"` in `deployment/package.json`. The `--prefix` form avoids `cd`, which is not on the allowlist (not verified that it works for the agent). **Corrected in the pilot (2026-12-16):** the first version, `npm --prefix deployment exec tsc -- --noEmit`, runs `tsc` in the repo root, finds no `tsconfig.json`, prints the help and exits with 1. `--prefix` only selects the package, not the working directory. Two forms work: `... exec tsc -- --noEmit --project deployment`, or the `typecheck` script, which is the more robust one because the script runs inside `deployment/`.
- Typecheck step in the build workflow the agent listens to (`build-and-test`), with `typescript` as devDependency inside `deployment/`. A red typecheck then wakes the agent, on purpose: that is the experiment.
- `renovate.json`: the `deployment/**` rule only for majors (`matchUpdateTypes: ["major"]`, `automerge: false`), minor and patch merge on a green build. The deployment there is manual (`workflow_dispatch`), so a bad update only shows at the next deploy the user starts.
- Ruleset: the build check stays the required check.

Expected: PRs that fail only the typecheck wake the agent, most are migrations or peer conflicts (see #110 in the Nuxt repo) and end as an escalation comment, a few small ones may get a fix. Cost per red Pulumi PR roughly 45 to 125 AIC plus detection.

Findings while starting the pilot (2026-12-16, session in `microservice-api-spring-boot`):
- The `build_cmd` of the first table row did not work, see the correction above.
- **The Pulumi project was already broken on `main`.** With a correct call `tsc --noEmit` reports two errors in `deployment/index.ts`: `createTargetGroup` no longer exists on `ApplicationLoadBalancer` and the container definition lacks `name`. `@pulumi/awsx` is 3.13.0, the code still uses the old API. The git log shows `renovate[bot]: Update dependency @pulumi/awsx to v3.13.0` on `main`, merged by the old automerge setup while only the Maven build was checked. Nobody noticed because the deployment is manual. Adding the typecheck as a required check on that base would have turned `main` red and blocked every pull request, also the Maven bumps. Lesson, now in `docs/onboarding.md`: run the infrastructure typecheck on the default branch first. A green typecheck proves the types, not the deployment, `pulumi preview` needs the user's tokens.
- A nice real-world argument for the gate: without it a major bump of an infrastructure dependency merged silently and left the folder broken for later.
- Local state of the session: `typescript` `^5.9.3` as devDependency in `deployment/` (`tsc` 5.9.3 accepts `moduleResolution: node`), the lock file drops `ts-node` 7.0.1 and `typescript` 3.8.3 (Pulumi ships its own `ts-node`, not checked against `pulumi preview`).
- Decision of the user: the session first ports `index.ts` to the awsx 3 API until `tsc` is green, the user checks `pulumi preview`. Then the typecheck step and the rest follow.

First run in the pilot configuration (2026-12-16, reported by the session of `microservice-api-spring-boot`, not re-checked by me): the agent repaired #109 (`rest-assured` 7). Cause: rest-assured 7 no longer brings Apache HttpClient transitively, `BackendControllerTest` imported `org.apache.http.HttpStatus` only for status codes. Fix: one test file, +7/-7 lines, switched to `org.springframework.http.HttpStatus` (`.value()`), no test removed or weakened, commit by `renovate-repair[bot]` (`6fcf07f`). `build-and-test` green afterwards, the PR was still open (Renovate had not merged it yet). Cost 71 AIC, 8.3 minutes, 39 turns (the Spring Boot 4 fix was 116 AIC).
- **The two-stack configuration works in the sandbox.** The agent ran `mvn package`, `npm --prefix deployment install` and `npm --prefix deployment run typecheck` through the allowlists and the network settings. That settles: bash allowlist and network for `maven,npm`, the `build_cmd` chain with the `typecheck` script.
- **Not settled:** the path exclusion for `deployment/package.json` and `deployment/package-lock.json` (the agent never wanted to write them), and the red Pulumi pull request itself. This run was a Maven problem, `deployment/` was not involved, so it does not test the pilot's point.
- **`npm install` changes the lock file.** In the sandbox `npm install` rewrote `deployment/package-lock.json` (probably another npm version than the user's). The agent reverted it with `git checkout -- deployment/package-lock.json`, so the fix commit only contained the test file. Correct, and the protection would have blocked the file anyway. Possible addition for `references/npm.md`: revert lock file changes that the fix does not need.
- Small things: two `pull_request_read` calls were filtered by the integrity rule (what exactly is hidden is not clear, the Nuxt audit shows the same two calls for about 4.85 AIC, so "expected" is a guess), one Bash call (`ls -la ~/.m2`, `whoami`) was denied without consequence.

Tasks:
- [ ] Port `deployment/index.ts` to the awsx 3 API (`tsc` green), the user checks `pulumi preview` with his tokens. Preferably its own pull request before the gate, so a problem in the preview does not block the pilot.
- [ ] Session in `microservice-api-spring-boot` implements the configuration above (pull request, the user merges).
- [ ] Recompile and check the lock file (both stacks, allowlists, `protected_files_path_exclude`).
- [ ] Watch the first red Pulumi PR with `gh aw audit <run-id> -o /tmp/audit`: did the agent read both reference files, did `npm --prefix deployment ...` work on the allowlist, what did it cost.
- [ ] Write the result into `references/npm.md` and `references/maven.md` (what a two-stack repo needs) and into `docs/onboarding.md` (drop "pilot, untested" or correct it).
- [ ] Consider the same loosening (majors only) in the Nuxt repo, where `deployment/**` is fully manual today. There every push to `main` deploys, so decide separately.

### Option, open: onboarding guide for an agent

Goal: a fresh Claude session in a foreign repo should be able to propose and carry out what this plan worked out by hand for Nuxt and `microservice-api-spring-boot`. Assessment of the ways (recommendation: the doc as the single source, one sentence in the README as the entry point, optionally a thin skill later):
- **`docs/onboarding.md` (for agent and human), reachable via raw URL at the tag `v1`:** one source, no install, works with any agent, versioned via the tag. Recommended.
- **One sentence in the README** ("Fetch <raw URL> and onboard this repo"): entry without setup, just a prompt to paste.
- **Skill** (`/onboard-renovate-repair`, delivered as a plugin or into `~/.claude/skills`): triggers automatically, convenient for the user with many repos. Maintenance effort and an install per machine, so only as a thin pointer to the doc.
- **`AGENTS.md`/`CLAUDE.md` in the consumer:** not recommended, permanent noise for a one-off task, drifts.
- **`AGENTS.md`/`CLAUDE.md` in this repo:** only helps when working on `renovate-repair` itself, a fresh session in the consumer does not read it.

As of 2026-12-16: `docs/onboarding.md` is written, the README links to it via raw URL on the branch `main` (not the tag `v1`, the tag does not contain the file as long as it is not moved). The acceptance test below is still pending. The skill stays optional and open.

Acceptance test: a fresh session without context in `microservice-api-spring-boot` must find the four findings above (publish on every push, unprotected `main`, old `renovate.json`, red PRs #95/#91/#103) and propose the task list of phase B2, without committing and without touching credentials.

Acceptance test result (2026-12-16): passed. The fresh session found all four findings and proposed the task list of phase B2 (variant a), without committing and without asking for credentials. It also found two things the plan had not listed: without the fix every repair commit of the agent would publish an image too, and #82 (`@pulumi/aws` v7) is green although the build does not check `deployment/`, so it proposed the `packageRules` exception. It chose `stack: maven` only and left `deployment/` out to avoid the untested `maven,npm` combination. The one gap it hit: the guide did not say what to do when the default branch is not protected yet (push directly or pull request). Added to `docs/onboarding.md`.

Second test (2026-12-16, `spring-rabbitmq-messaging-microservices`, Maven multi-module, Spring Boot 2.7.18, workflow `build.yml`, no publish or deploy jobs, default branch `master`, red PRs #42 and #26): the session found the repo state correctly and asked for approval before changing anything. It only got a summary of the guide from its web fetch tool, so its parameters were vague ("Maven and JDK") instead of the values of the table, and it could not name the secrets. Fixed: the guide and the README prompt now require a raw download with `curl`. New risk found: the tests use Testcontainers (RabbitMQ), the agent sandbox probably has no Docker. Added to the guide. Open: does a Docker based build run in the agent at all? Observe on #42 and #26.

Lesson from the first real onboarding of `microservice-api-spring-boot` (2026-12-16): the guide first put the ruleset after the changes and recommended a direct push for an unprotected branch. The session followed that, pushed one commit straight to `main` and Renovate had already merged a PR before the ruleset existed. The guide now makes the ruleset a precondition and the changes a pull request. Note that a bypass entry for the owner lets an agent with the owner's credentials push anyway, the rule in the guide is what holds it back, not the ruleset. The guide now also puts the secrets and the app installation before the changes: the workflow lands on the default branch and runs after every build, so a first red Renovate PR would otherwise make it fail and open a failure issue (in `microservice-api-spring-boot` it had already run once, skipped, before anything was set up).

### Phase D: reduce the cost (step by step, written up in `docs/cost-reduction.md`)

Analysis and levers: see the open point "Reduce costs". One step at a time, each documented in `docs/cost-reduction.md` (the user blogs about this) and the README table.

- [ ] **Step 1: pre-step skips the agent after an escalation. Parked 2026-12-16, removed from the workflow, recorded completely in `docs/cost-reduction.md`** (script, decisions, offline test on #75, #110, #74, how to bring it back). Reason: it saves credits but blocks repairs of newer versions of the same dependency after an escalation, which means more human work, because Renovate rebases often. Idea in the drawer: **1b** tell a rebase from a new version, option B (fingerprint of the version table in the PR body, marker in the escalation comment) with option A (expiry in days) as fallback. Build 1b only after a real run proves step 1 (engine skipped, 0 AIC, detection skipped or not).
- [ ] **Step 2: `max-ai-credits` per run** (about 450, observed agent runs 45 to 364 AIC). Check whether it is importable, otherwise it goes into the thin workflow of every consumer.
- [ ] **Step 3: prompt hygiene**: cap command output (`| tail -40`, `grep`), no repeated commands, one lookup per package. **First concrete item, found 2026-12-16:** the first `push_to_pull_request_branch` call of every run fails with `requires repo when safe-outputs.push-to-pull-request-branch.target is '*'. Provide repo and retry.` and the second one, with `repo`, goes through. It is in `claude-debug.log` of our Nuxt audit (run `48835749757`, two push calls in the tool list) and was reported again by the Maven session. It costs one turn per run and is probably the source of the `safeoutputs: degraded` health flag in the audits. Fix: name `repo` (the full name of the repository, `${{ github.repository }}` can be substituted into the prompt), `pull_request_number` and `branch` for the push in the prompt. Needs a `v1` move and a recompile of every consumer. Possibly drop the comment counting from the prompt once step 1 covers it, check first that step 1 holds up.
- [ ] **Step 4: gather context before the agent** (`steps:` writing PR number, diff, bot comment summary and the failing build log to `/tmp/gh-aw/agent/`). Stack specific, needs the toolchain set up before the agent.
- [ ] **Step 5: cheaper model** for the agent and for the detection (`safe-outputs.threat-detection.engine`, `max-ai-credits`). A/B on the same kind of red PR, compare with `gh aw audit`. Do not disable detection.
- [ ] Re-measure with `gh aw logs --json` after the steps and write the before and after numbers into `docs/cost-reduction.md`.

### Phase C: later

`spring-boot-vuejs` (stack `maven,npm`) deliberately comes last, clarify base and backlog first. The repos from phase B2 come before it.

## Verification

1. Phase A: the tutorial repo stays unchanged, there is no before/after comparison. Instead `gh aw compile` has to run through without errors in the consumer, and the lock file has to contain the expected parts (safe outputs with `required-author: app/renovate`, `github-app`, bash allowlist from the parameters). A real test needs a **red Renovate PR** (`required-author` prevents tests with own branches), and the Nuxt repo has them.
2. Phase B: tick the rebase checkbox on a red PR (for example #83 or #82). Expected: `ci` red → reviewer run → fix by `renovate-repair[bot]` → `ci` green → Renovate merges.
3. After a change to the shared file: test `gh aw update` in the target repo.

## Open points

- [x] Do remote imports with array parameters and remote `skills:` work for a personal account (compile and runtime)? Yes, see results of phase B. Fallback: fixed profiles (`maven`, `npm`) as separate import files.
- [ ] Does `gh aw update` work for repos of a personal account?
- [ ] Is there a limit on agent runs per day in gh-aw? Otherwise every red PR wakes a run. Only the daily AIC cap is known (5000 according to the logs).
- [ ] Is it acceptable to have `package.json` and `package-lock.json` in `protected_excludes`? Lock file changes are more sensitive than `pom.xml`.
- [x] Cause of the red Nuxt PRs: Renovate failed during the lock file update (`EALLOWREMOTE`), plus peer conflicts (happy-dom 21, Nuxt 4, TypeScript 7) and the red Pulumi deploy (AWS ACL error, unresolved, independent of the agent).
- [ ] Confirmation of the remaining assumptions in the decision table (architecture, client ID in the shared file, one generic skill, public visibility).
- [x] (Yes, see results of phase B) Do remote imports and remote skills from a **public** repo resolve without a token, both at compile time and at runtime in the consumer? This was the first check after the tag `v1`.
- [ ] Are `npm:*` and `node:*` enough as bash allowlist, or does the build need `npx`? In the audit of run `48835749757` `npx` shows up: did the agent's `npx vitest run ...` calls work, or were they rejected by the allowlist?
- [x] (left out) Leave out the mode "review other PRs" (`pull_request: ready_for_review`)? Recommendation yes, see decision table.
- [x] (both stay in the thin workflow, that is how it runs) Are `permissions:` and `timeout-minutes` really not importable? The docs say so for `permissions` (only checked), I found nothing for `timeout-minutes`. Check at the first compile.
- [x] (done, `automergeType` is `"pr"`) Does Renovate create a PR as soon as the branch is red with `automergeType: "branch"`? The agent finds the PR via the branch name and needs it. Observe on the red PR #83 or #82 in the Nuxt repo.
- [ ] Does the attempt counter over comments take effect on a real rebase (for example #75)? Expected: at most 2 runs with a commit, then escalation, then `noop`.
- [ ] Should `timeout-minutes` be higher than 15 for large majors, or should the agent escalate earlier on framework majors? #75 ran 14:15 minutes and 364 AIC.
- [ ] Does the agent always end with a push, a comment or `noop` after the prompt change? Observe on a red Renovate PR.
- [ ] **Drift check for lock files:** nothing checks whether the consumer's lock file matches the current `v1`. Options: a compile check in the consumer's CI (red on a diff), a scheduled workflow that recompiles and opens a PR (needs write access), or `gh aw update` / org rollout. Acceptable by hand with one repo, clarify at the latest with the second repo.
- [ ] **Option, postponed:** readable agent transcript. The step `Execute Claude Code CLI` prints raw JSON. Today `gh aw audit <run-id>` helps (report with turns, tokens, AIC, tool calls, safe outputs) and the folder with `agent-session.jsonl`, `agent-stdio.log`, `aw-prompts/prompt.txt`. Idea A: a local script `tools/transcript.py` that turns `agent-session.jsonl` into markdown (no risk). Idea B: a post step in the shared file that appends the markdown to `$GITHUB_STEP_SUMMARY`. Open for B: is there an importable `post-steps:`, under which path is the session file in the job, and is the transcript cleaned of secrets well enough in a public repo?
- [ ] **Reduce costs (analysed 2026-12-16, nothing implemented yet).** Facts from the audit of run `48835749757` (Nuxt 4, 53 tool calls in 5 minutes, 55 turns, 3.17 million cache-read tokens, 123.6 AIC for the agent): each turn re-reads the whole context (about 58k tokens), so the cost is turns times context size. The audit's claim "96 % data gathering" is a crude heuristic: only the first 9 tool calls (load skill, find the PR, read comments, diff, `git log`, `cat package.json`) are deterministic preparation. Calls 10 to 47 are real diagnosis (reproduce, about 12 `npm view` lookups for compatible peer versions, edit, install, test, build) and calls 48 to 53 are commit and push. The `~36 AIC` next to the target symbol in the bot comment is the **detection job** (`detection_usage.json`: 38.5 AIC), a roughly constant tax of 33 to 39 AIC per run with output, on escalation-only runs it is most of the cost. Levers, from the gh-aw docs `reference/cost-management.md` (verified there, not tested here):
  1. **Skip the agent deterministically.** A `steps:` or `pre-agent-steps:` script can write a `noop` to `$GH_AW_SAFE_OUTPUTS`, then the engine never starts and no AIC are charged. Use it for the attempt counter: count the comments of `renovate-repair[bot]` through the API (no integrity filter there) and skip when there are 2 "Commit pushed" comments or an earlier escalation. That is cheaper and more reliable than letting the LLM count. Open: whether the detection job is skipped too on a `noop`.
  2. **Hard cap per run:** top-level `max-ai-credits` (AWF warns the agent before the limit). Observed agent runs: 45 to 364 AIC, a cap around 450 would only stop real runaways. Probably stays in the thin workflow like `timeout-minutes`, check whether it is importable. The default is 1000 per run and 5000 per day.
  3. **Gather context before the agent:** shared `steps:` that write PR number, diff, bot comment summary and the failing build log (run `build_cmd` with `|| true`, keep the tail) to `/tmp/gh-aw/agent/`. Saves roughly the first 9 calls and the first reproduction, estimated 15 to 25 %, because early turns are the cheapest (small context). Stack specific, needs the checkout and Node or Java setup before the agent.
  4. **Prompt hygiene:** cap command output (`| tail -40`, `grep`), never run the same command twice, one lookup per package. Free, an estimated 5 to 10 %.
  5. **Cheaper model:** the run used `vertex/claude-sonnet-5@eu` via Requesty. A smaller model is the biggest per-turn lever but has quality risk. Test as an A/B on the same kind of red PR and compare with `gh aw audit`. The same for the **detection model**: `safe-outputs.threat-detection.engine` and `max-ai-credits` (default 400) are configurable. Do not disable detection (`threat-detection: false`), it is the review of what the agent pushes.
  Suggested order: 1, 2 and 4 first (low risk), then 3, then the model experiments.
- [ ] **Option, postponed:** Renovate should update the version of `renovate-repair` in the consumer itself. Prerequisites and idea: (1) immutable tags (`v1.0.1`, `v1.1.0`, ...) instead of the moving `v1`, otherwise Renovate sees no update. (2) A regex manager (`customManagers`) in `renovate.json` that bumps the references `jonashackt/renovate-repair/...@<tag>` in the thin workflow. (3) The lock file and the import cache have to be recompiled afterwards, which Renovate cannot do itself. For that a small deterministic workflow (no agent) on `renovate/**` that runs `gh aw compile --approve` and pushes the result with the app token. The agent must never touch `.github/`. As a side effect a compile check in `ci` could detect drift. Price: one more workflow with write access per repo. Worth it from the second or third repo, by hand before. Related to the drift check above.

- [ ] **To do:** enable Renovate in this repo (`renovate.json`). Things it would keep up to date: the actions in `.github/workflows/ci.yml`, the `gh-aw` version in `.github/aw/actions-lock.json` and the unpinned `gh-aw` install in `ci.yml` (pin it first, see phase A). Then add the `renovate enabled` badge to the README (`https://img.shields.io/badge/renovate-enabled-yellow`, link `https://renovatebot.com`), left out for now because the repo has no Renovate config and the badge would be wrong. Open: it should not automerge changes to `shared/` or `skills/`, those are consumed by other repos via `v1`.
- [ ] **Badges in the README (note):** the `gh-aw` badge reads `$.entries.*.version` from `.github/aw/actions-lock.json`. That works while the file has exactly one entry, with more entries the badge shows several values (shields.io does not support filter expressions, tried `[?(@.repo==...)]`: "query not supported"). The alternative, a fixed key like `github/gh-aw-actions/setup@v1.4.8`, breaks with every gh-aw update. Idea for an engine version badge (`claude@2.1.332`): that value is only in the lock files of the consumers, not in a file of this repo, so it would have to point at a consumer.

## Expectations and known warnings

Experience from the tutorial repo (Maven), to be confirmed in further repos:
- Renovate reacts about 2 minutes after the rebase checkbox is ticked. After the agent's fix it took about 25 minutes until the automerge.
- A fix costs about 36 AIC in the tutorial, 45 to 364 AIC in the Nuxt repo. The daily cap is 5000 AIC according to the logs. If an agent run aborts, the accounting is missing and gh-aw assumes a flat 1000 AIC.

Harmless messages that are not errors:
- `Skill conflict (scope_collision)`: the same skill lives locally and is additionally installed into `.claude/skills`. With the remote skill from this repo it should disappear.
- Detection `ERR_VALIDATION ... .bundle (offline diff unavailable)`: the detection does not check the git bundle, the `.patch` file sits next to it. Whether the change is checked through it is not verified.
- Compiler warnings `engine.cooldown` and `privileged-checkout`: see the decision table.
- `Removed symbolic link before artifact upload`: info from the artifact upload.

## Known pitfalls

- A plain `gh aw compile` does not move the pin of the remote skill in `.github/aw/actions-lock.json`. The shared import is re-resolved (new commit folder under `.github/aw/imports/`), the skill stays on the commit it had when it was first resolved. Found on 2026-12-16 in `microservice-ui-nuxt-js`: it still ran the skill of the very first `v1` (`6c4c5ec`) weeks later. Use `gh aw compile --approve --force-refresh-action-pins` to update the pin. The same compile resets `gh-aw-actions/setup` to the version of the installed compiler (v1.4.8, Renovate had bumped it to v1.4.13), Renovate proposes the bump again.
- `gh aw audit` and `gh aw logs` write to `.github/aw/logs/` in the current repo by default, and gh-aw does not ignore that folder. One audited run is about 250 files and 8 MB (seen in `microservice-api-spring-boot`: run `49768615662`, untracked after an onboarding session). Add `.github/aw/logs/` to the `.gitignore` of every consumer, pass `-o /tmp/...` when auditing, and stage files by name instead of `git add .github/aw`. The Nuxt repo is covered by its `logs` pattern, `renovate-repair` has its own entry now.
- `app_description` must not contain version numbers ("Nuxt 3", "Spring Boot 3.5"): Renovate changes them and the prompt in the lock file does not follow. It is substituted into the prompt at compile time, so a stale description stays until the consumer is recompiled. Known stale ones: `microservice-ui-nuxt-js` ("a Nuxt 3 application", Nuxt 4 is merged) and `microservice-api-spring-boot` ("Spring Boot 3.5 / Java 21", Spring Boot 4 is merged). Fix by editing the thin workflow and recompiling.
- The compiler resets what Renovate changes in lock files (`node-version`, `gh-aw-actions`). After `gh aw upgrade` and `gh aw compile` that is normal. Do not work on lock files by hand.
- New secrets in the frontmatter need `gh aw compile --approve`.
- A skipped reviewer run (green build) occupies the same concurrency group and cancels the running agent run. That is why the `conclusion` of the triggering run is part of the key. Keep this key in the thin file.
- `gh pr list` only shows the newest PRs. Check older open PRs with `gh pr view <nr>`.
- Pushes with `GITHUB_TOKEN` do not start workflows. With the app token they start `build-publish`, without an empty commit.
- The app needs `Actions: read` and `Checks: read`, otherwise the `conclusion` job fails.
- The import paths (`jonashackt/renovate-repair/...@v1`) are in the workflow and lock files of all consumers. Do not rename the repo anymore.
- The tutorial repo has a concurrency key and an `if:` for the Maven case. Carry both over into the consumer's thin workflow, do not reinvent them.
- Review comments and pushes both need `target: "*"` on `workflow_run`, otherwise they are skipped silently ("Not in pull request context").
- The agent only sees comments of accounts that are `trusted-users` (or above `min-integrity`). Its own bot account has to be in the list, otherwise the attempt counter cannot read its earlier comments.
