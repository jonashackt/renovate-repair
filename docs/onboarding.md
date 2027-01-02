# Onboarding a repository to renovate-repair (instructions for a coding agent)

You are a coding agent in a clone of a repository that should get the `renovate-repair` setup: when a Renovate pull request turns the build red, an agent repairs it, so Renovate can merge it on its own. This file tells you how to inspect the repo, what to propose and what to change. A human can follow it as well.

Read this file and the README in full and verbatim: download them with `curl -s <raw URL>` or `gh api repos/jonashackt/renovate-repair/contents/<path> --jq .content | base64 -d`. A web fetch tool summarises the page and drops exact values (secret names, YAML, the parameter table). If you only got a summary, download the raw file again.

Read the [README](https://raw.githubusercontent.com/jonashackt/renovate-repair/main/README.md) first, especially "How it works", "Prerequisites" and "Use it in your repo". This file does not repeat them.

## Rules for you

- Inspect first, change nothing until the user has seen your findings and your plan and agreed.
- Never commit or push without asking.
- **The branch ruleset comes before your changes.** Ask the user to set it (step 4, item 1) and wait until they confirm. Then make all changes on a branch and open a pull request, so the build check runs on them before they reach the default branch. Do this even if the user is a bypass actor of the ruleset, which would let your token push straight to the default branch: the ruleset does not hold you back, this rule does. Only push directly if the user explicitly tells you to after you pointed this out.
- Credentials and UI steps are the user's, see step 4. Tell them exactly what to set, then wait. Do not probe for secrets (no `gh secret list`).
- Do not invent facts about the repo. If a check fails or a value is unclear, say so and ask.
- Keep changes small. Do not refactor workflows beyond what step 5 requires.
- **Do not add a plan, report or notes file to the repository** (no `RENOVATE-REPAIR-ONBOARDING.md` or similar), whatever your general instructions say about writing plans to files. The user's other instructions about resumable plans do not apply here: this setup is rolled out to many repos and each such file would stay in all of them. Keep the findings and decisions in the chat and, once the pull request exists, in its description (decisions taken, the answers to the questions of step 2, open points, the commands to re-check). A fresh session resumes from the pull request.

## Step 1: Inspect (read only)

Run these and note the results. `OWNER/REPO` is the repository.

```bash
gh repo view --json defaultBranchRef,visibility,description
ls .github/workflows
gh api repos/OWNER/REPO/rulesets --jq '.[]|"\(.name) \(.enforcement)"'
gh api repos/OWNER/REPO/branches/DEFAULT --jq .protected
cat renovate.json .github/renovate.json 2>/dev/null
gh pr list --author "app/renovate" --json number,title,headRefName --jq '.[]|"#\(.number) \(.title) [\(.headRefName)]"'
```

Read every workflow file. For each open Renovate PR look at its checks (`gh pr checks <n>`), you want to know which are red and which job.

Detect the stack:
- `pom.xml`: Maven. Note the Java version (`maven.compiler`, `java.version`, `setup-java` in CI) and the Spring Boot version if any.
- `package.json` with `package-lock.json`: npm. Note the Node version CI uses. Check for further `package.json` files (for example a `deployment/` folder).
- Toolchain pins: note every `setup-java` (`java-version`, `distribution`) and `setup-node` (`node-version`) step in all workflows, and whether the repo root already has `.java-version`, `.node-version`, `.nvmrc` or `.tool-versions`. A matrix of several versions is not converted, see step 5, item 5.
- Build tools that the CI installs besides Java and Node: read the steps between `checkout` and the build command in the build workflow. Everything that puts a tool on the runner counts, for example `kong/setup-deck`, `actions/setup-go`, `apt-get install`, a `curl` download, or a tool installed through the build itself (an npm package in `build_cmd` is fine, the agent runs that command too). Note each one, the agent's sandbox does not have it unless the thin workflow installs it, see step 3.
- Both: a polyglot repo. Say how the two are tied together: separate projects next to each other (for example a Maven root and a Pulumi project in `deployment/`) or one driving the other (Maven calling npm through a plugin). `stack: maven,npm` is being piloted, see the row in the table of step 3. Tell the user it is untested.

## Step 2: Report findings

Give the user a short table with these checks and your result for each:

| Check | What passes |
|---|---|
| Build workflow | One workflow whose job only installs, tests and builds. Note its exact `name:` and the job name. |
| No deployment or secrets on `renovate/**` | No job pushes images, deploys or uses cloud secrets on branch pushes. A publish job that runs on every push is a violation. |
| Protected default branch | A ruleset or protection requires a pull request and the build check. |
| Renovate config | `automerge: true`, `automergeType: "pr"`, `gitIgnoredAuthors` for the bot, `rebaseWhen: "conflicted"`. |
| Toolchain versions | Java and Node versions come from a file in the repo root (`.java-version`, `.node-version`), the workflows only point to it. A version hard-coded in a workflow is a defect for this setup: the repair agent may not change workflow files, so it could not follow a framework major that needs a newer Java or Node. |
| Red Renovate PRs | List them with the failing job. They are the test cases for step 6. |

Then list what the user has to do first (step 4) and what you propose to change (step 5).

**Decision for the owner: how hands-off should this repository be?** The point of this setup is that Renovate and the agent do the work and the owner hardly has to do anything. Two settings decide how far that goes: whether major updates merge on a green build (the `major` rule in `renovate.json`) and whether the agent may attempt bounded migrations for majors (the `migrations` parameter, 116 to 365 AIC per run, Spring Boot 4 and Nuxt 4 were done that way). They belong together, so ask them as **one question with these profiles, wait for the letter, and never pick one yourself** (not even the one you recommend, and not "the default"):

| Profile | `renovate.json` | `migrations` | What it means |
|---|---|---|---|
| **A. Hands-off** (what the owner's own repos run) | no `major` rule: every update type merges on a green build | `majors` | The agent repairs and migrates, Renovate merges. The owner does nothing. The tests are the only gate, a migration written by the agent merges without a human reading it. |
| **B. Merge, no migrations** | no `major` rule | `never` | Majors merge on a green build. The agent still repairs small mechanical breaks (an import, a version property) and escalates rewrites. |
| **C. Careful** | `"major": { "automerge": false }` | `never` | The agent repairs, the owner merges every major with one click. |

State your recommendation with the reason and what you saw: how many tests there are, whether they start the application, whether the build also checks the deployment code. **Recommend A when the tests start the application and cover the main paths, otherwise C**, and say which. Whatever the user picks, write it down in the report. Combinations outside the table are possible (for example majors by hand with `migrations: majors`, where a human reviews the migration), ask if the user wants one.

The profile can be changed later: the `major` rule is a line in `renovate.json`, and `migrations` is a `with:` value of the thin workflow that is substituted at compile time, so changing it needs `gh aw compile --approve` and a pull request with the new lock file. Re-ask the question whenever you are asked to change one of the two, because the other one changes the meaning (`migrations: majors` together with merging majors means an agent-written migration merges unreviewed).

**Optional extras. Put this list into your report and ask for a yes or no on every line, do not decide for the user and do not drop a line silently:**

1. The `renovate-repair` badge for the README (snippet in the README of `renovate-repair`, section "Show that your repo uses it").
2. Only if the repo has a TypeScript infrastructure folder (for example Pulumi in `deployment/`): the typecheck step and the looser `renovate.json` rule from step 5, item 7. Say whether the typecheck passes on the default branch today.

Stop and wait for agreement, the profile letter, the answers to the extras and the user's confirmation that step 4 is done.

## Step 3: Decide the parameters

| Stack | `stack` | `build_cmd` | `network.allowed` | `tools.bash` | `protected_excludes` |
|---|---|---|---|---|---|
| npm | `npm` | what CI runs, for example `npm install && npm run test && npm run build` | `node` | `npm:*`, `node:*` | `/package.json`, `/package-lock.json` |
| Maven | `maven` | what CI runs, for example `mvn package --batch-mode --no-transfer-progress` | `java` | `mvn:*` | `/pom.xml` |
| Maven + npm, separate projects (pilot, untested) | `maven,npm` | both parts in one chain, for example `mvn package --batch-mode --no-transfer-progress && npm --prefix deployment install && npm --prefix deployment run typecheck`, with `"typecheck": "tsc --noEmit"` as a script in `deployment/package.json` | `java`, `node` | `mvn:*`, `npm:*`, `node:*` | `/pom.xml`, `/deployment/package.json`, `/deployment/package-lock.json` |

Use the command CI really runs. Other values:
- `app_description`: one short phrase **without version numbers**, for example "a Spring Boot Maven multi-module application (RabbitMQ microservices)". Versions you read today are what Renovate changes tomorrow, a stale number in the prompt misleads the agent. It reads the real versions from `pom.xml` or `package.json`.
- `workflow_run.workflows`: the exact `name:` of the build workflow. It is matched literally.
- `migrations`: `majors` for profile A, `never` for B and C (see the table in step 2). Write it into the `with:` block explicitly, also when it is `never`, so the choice is visible in the file.
- The branch protection check is the build job's name (for example `build-and-test` or `ci`).
- `timeout-minutes: 15` in the thin workflow is the hard limit for the agent. Raise it only with a reason, repairs that need more usually should be escalated instead. Keep the line in every thin workflow.
- **Model and cost cap come from the import, do not write them into the thin workflow.** The shared file sets the model (Qwen 4 35B-A3B), its price block, `max-ai-credits: 300`, `max-turn-cache-misses: 20` and the detection model. Only when the user says that a repository needs more capability (a complicated migration, a failed Qwen run), add an `engine:` block with only `model: claude-sonnet-5` (never `id:`, `model-catalog` or `env`, the import carries them and a second `engine.id` fails the compile) and `max-ai-credits: 600` next to `timeout-minutes`, both together: Sonnet runs cost 116 to 285 AIC and would hit the lower cap. Never copy a price block, a cache setting or an engine block into a consumer. A thin workflow of the line v0.1 has such an engine block: moving it to `@v0.3` needs the block removed in the same change (lines `id: claude`, `model-catalog: false` and `env: ANTHROPIC_BASE_URL`, keep `model:` only if you want another model).
- Maven driving npm (`frontend-maven-plugin`) ran once (`spring-boot-vuejs` #287, a chromedriver bump that needed a newer Node): the Node version is pinned in the `pom.xml` of the frontend module, so list that pom and the frontend's `package.json` and `package-lock.json` in `protected_excludes`. Without the unlock the agent can only escalate on such a pin.
- Maven has been tested once (a Spring Boot major in one repo). Note which parts of `skills/dependency-upgrade-repair/references/maven.md` turn out wrong.
- Use the values of the table verbatim. If you cannot read the table, say so instead of guessing.
- **Mirror the tool setup of the CI as `pre-agent-steps:` in the thin workflow.** The agent reproduces the build in a sandbox that sees the runner's binaries (host `PATH` is restored inside it, per the gh-aw sandbox docs) but only what is on the runner when the agent starts. A tool that CI installs in its own step (`kong/setup-deck`, `actions/setup-go`, ...) is missing there, and a `mvn verify` that calls it dies in the sandbox. For every tool noted in step 1 add a step to `pre-agent-steps:` in the thin workflow (the steps of the shared file stay, gh-aw prepends them), with the same action and version as the CI, and add the tool to `tools.bash` (for example `deck:*`) and the ecosystem of its downloads to `network.allowed` if the agent needs the network for it. Rules: only `uses:` of a third-party action pinned like the CI pins it, or a fixed command in the workflow file. **Never a script or a local action from the repo** (`./.github/actions/...`, `./scripts/...`): the step runs on the host, outside the sandbox, and the checkout is the Renovate branch, so that would run code of the pull request unsandboxed. Do not copy steps that need secrets or deploy. List the mirrored tools in your report, and tell the user that a tool added to the CI later has to be added here too (nothing checks it). Without the mirror the agent escalates with the missing tool as the reason, see `references/maven.md`.
- Check whether the tests need Docker (Testcontainers, `docker-compose`, services started by the test). Docker is not a prerequisite for onboarding: the tests run on the CI runner, which has Docker, and the agent learns from that run (its push starts CI again, a red result wakes it a second time). The agent's own sandbox probably has no Docker, so it cannot reproduce such tests and can only prove that the code compiles. Tell the user. Look for files outside the build tool that carry a Java or Node version (Dockerfiles, `docker-compose`, buildpack settings): a major update that raises the baseline breaks them while the build files look fine (seen in `spring-boot-rest-clientcertificates-docker-compose`: `FROM openjdk:8-jdk-alpine` after the move to Java 17). Name them in your report. Do not change `build_cmd` to skip the tests, the agent never weakens tests.

## Step 4: What the user does first

Print this list and wait for the user to confirm every item. You must not do these yourself, and you start with step 5 only after the confirmation. Reason: once the thin workflow is on the default branch, it runs after every build. Without the secrets and the app installation the first red Renovate PR makes it fail and gh-aw opens a failure issue before anything was repaired, and without the ruleset your own changes reach the default branch unchecked.

1. **Branch ruleset** on the default branch (Settings > Rules > Rulesets): require a pull request with 0 approvals, require the build check by its job name, block force pushes, the owner as bypass. Full description in the README, "Protect the main branch".
2. **Secrets** in the repo:
   ```bash
   gh secret set GHAPP_PRIVATE_KEY -R OWNER/REPO < ~/.config/renovate-repair/private-key.pem
   gh secret set ANTHROPIC_API_KEY -R OWNER/REPO
   ```
3. **Install the GitHub App `renovate-repair`** on the repo: Settings > Applications > Installed GitHub Apps > Configure > Repository access. The App needs the permission `Workflows: Read and write` for the update workflow of step 5, item 6 (it is set once on the App, each installation then has to accept it, an organisation-wide installation accepts it once). Without it the update workflow fails at the step "Create the App token" or at the push. The repair agent itself never gets this permission: its token is minted with an explicit list of five permissions.

## Step 5: Changes in the repo (on a branch, as a pull request)

1. **Separate publish and deploy from branches.** On `renovate/**` nothing may be published or deployed. The smallest change is an `if: github.ref == 'refs/heads/<default>'` on the publish or deploy job and keeping the workflow name. The alternative is a new build-only `ci` workflow and restricting the other workflows with `on: push: branches: [<default>]`. Say which you chose and why. Manual workflows (`workflow_dispatch`) need no change.
2. **`renovate.json`.** Aim for:
   ```json
   {
     "extends": ["config:recommended"],
     "automerge": true,
     "automergeType": "pr",
     "rebaseWhen": "conflicted",
     "gitIgnoredAuthors": ["367013718+renovate-repair[bot]@users.noreply.github.com"],
     "major": { "automerge": false }
   }
   ```
   Add a `packageRules` entry with `"matchFileNames": [".github/workflows/*.lock.yml"]` and `"enabled": false`: the lock file of the workflow is generated, a recompile resets what Renovate changes in it, and without the rule every release of `github/gh-aw-actions` becomes a pull request that merges unseen (a ping-pong with `gh aw compile`).
   The `major` rule follows the profile the user chose in step 2: profile C keeps (or adds) `"major": { "automerge": false }`, profiles A and B have no such rule. Without a letter, change nothing and ask again, never decide it for the user. With the rule majors are reviewed and merged by a human, the agent repairs them as far as it can. Keep other settings the user has. Add a `packageRules` entry with `"matchFileNames": ["deployment/**"]`, `"matchManagers": ["npm"]` and `"automerge": false` for infrastructure code that the build does not really test (for example Pulumi), and mention it to the user. `gitIgnoredAuthors` is not optional: without it Renovate marks the agent's fix as a manual edit and stops merging.
3. **Thin workflow** `.github/workflows/renovate-repair.md`. Copy the YAML from the README, "Use it in your repo", item 5, and set the values from step 3. Keep the concurrency key and the `if:` exactly as they are in the README, and keep both bots in `on.bots` (`renovate[bot]` and `renovate-repair[bot]`): without the second one a build that follows the agent's own push does not wake the agent again.
4. **Compile.** Needs the gh-aw extension (`gh extension install github/gh-aw`):
   ```bash
   gh aw compile --approve
   ```
   It creates `renovate-repair.lock.yml`, `.github/aw/` and `.gitattributes`. Commit the lock file, `.gitattributes`, `.github/aw/actions-lock.json` and `.github/aw/imports/`, but never `.github/aw/logs/`: `gh aw audit` and `gh aw logs` download there by default (one run is about 250 files and 8 MB). Add `**/.github/aw/logs/` to the repo's `.gitignore` (the `**/` matters: started from a subfolder such as `deployment/`, `gh aw audit` creates `.github/aw/logs/` relative to the current directory, and a pattern without it only matches in the repo root) and stage files by name, not with `git add .github/aw`. Warnings about `engine.cooldown` and `privileged-checkout` are known and accepted. If `.github/aw/imports/jonashackt/renovate-repair/` has an older commit folder, delete it. The references in the thin workflow use the moving alias of the release line (`@v0.3`), not a fixed tag, the update workflow of item 6 relies on that.
5. **Version files for the toolchain.** If a workflow pins a Java or Node version and the repo has no version file yet, create it yourself, do not ask. Same behaviour as today, only the place of the number changes:
   - Write `.node-version` (or keep an existing `.nvmrc`) and `.java-version` into the repo root, with the version that the workflow pins today. Do not upgrade anything in this pull request: a repo that pins Node 14 gets `14` (an old pin is a separate decision for the user, tell them).
   - Switch every `setup-node` step to `node-version-file: .node-version` and every `setup-java` step to `java-version-file: .java-version`, and remove the hard-coded `node-version` and `java-version`. `distribution` stays in the workflow. Do it in **all** workflows of the repo that set the tool up, deploy workflows included, so there is one source.
   - Write a plain version into the file (`17`, `21`, `17.0.7`). If the workflow has the extended notation that Renovate writes, such as `25.0.5+100000002.0.LTS`, use the major (`25`) and say so. The pull request's own CI run is the proof that the setup step still resolves the version, if it does not, fall back to the major.
   - Check that the action can read the file and that the version exists. `java-version-file` is not in old majors: `actions/setup-java@v2` has no such input (found in `spring-boot-buildpack`, the Kong repo on `@v3` works, `@v6` works), so a repo on an old action needs the action bump in the same pull request, which also removes red Renovate PRs for that action. **`distribution: adopt` has to go.** It is removed in `actions/setup-java@v6`, and Renovate opens the v6 bump for every repo on an older major. The agent cannot repair that pull request (it is a workflow file), so it stays red until a human changes the distribution. Switch `adopt` to `temurin` (the same builds, the successor of AdoptOpenJDK) in every `setup-java` step while you touch these lines anyway, if the pinned version exists for `temurin`, and tell the user. Found in `spring-boot-openapi-kong` (PR #42, still on `adopt` because the version files were rolled out without this rule) and `spring-boot-buildpack` (PR #25). The version must exist for the distribution: `temurin` has no 15 (it offers 8, 11, 16+, `adopt` is gone in `setup-java@v6`). If the pinned version does not exist, pick the nearest real one (here the POM's `java.version`), say so to the user, and let the pull request's own CI run prove it.
   - Do not convert a matrix of several versions or a step without a version (it floats with the runner image on purpose). Name them in your report.
   - Tell the user two consequences: for `.node-version` Renovate keeps bumping the file (its `nodenv` manager), for `.java-version` it has no manager, so the JDK patch bumps of Renovate stop and the Java version changes only when the repair agent or a person changes the file, which is what a framework major requires anyway.
   - Why: the repair agent can change `.node-version` and `.java-version` (they are not protected) but never a file under `.github/`. With a pin in the workflow it can only escalate when a Spring Boot major needs a newer Java.
6. **The weekly update workflow.** Copy the file unchanged (it does not depend on the default branch, it uses `$GITHUB_REF_NAME`):
   ```bash
   curl -s https://raw.githubusercontent.com/jonashackt/renovate-repair/main/templates/update-renovate-repair.yml -o .github/workflows/update-renovate-repair.yml
   ```
   It works in two modes. Mondays and by hand (`workflow_dispatch`) it resolves the moving alias in the thin workflow (`@v0.3`) again, moves the skill pin and the import cache, removes older cache folders and opens a pull request as `renovate-repair[bot]` if something changed and merges it when `ci` is green (it waits for the checks itself, a red `ci` leaves the pull request open). This is how a patch release such as `v0.3.1` reaches the repository, Renovate only moves it to a new line. On a Renovate pull request that moves the reference to a new line (step 7) it recompiles the lock file and pushes that commit to the Renovate branch, so Renovate can merge it. It uses the secret `GHAPP_PRIVATE_KEY` that step 4 already sets, and the App token it mints has only `contents`, `pull-requests` and `workflows` for this one repository. The pull-request mode runs only for pull requests of `renovate[bot]` from a branch of this repository. Why the App token and not `GITHUB_TOKEN`: that token may not write under `.github/workflows/`, and what it pushes or opens starts no `ci` run. Say in the report that nothing checks tools the CI adds later. After the merge the user starts it once (`gh workflow run update-renovate-repair -R OWNER/REPO`): "Nothing to update." with all steps green means the token chain works.
7. **Let Renovate roll out new release lines.** Add the preset to the `extends` of `renovate.json`: `"github>jonashackt/renovate-repair//renovate/consumer"`. It bumps `@vX.Y` to the next line in the thin workflow and the badge key in the README as one pull request and merges it when `ci` is green. The lock file stays valid because the update workflow (step 6) recompiles it on that branch. Only a minor line is merged this way (a thin workflow of the previous line still compiles, see the README); a new major line needs a person. If the preset is missing, the repository stays on its line and nothing breaks.
7. Optional, for repos with a TypeScript infrastructure folder (for example Pulumi): a `tsc --noEmit` step inside that folder, with `typescript` as a devDependency **in that folder** and a script `"typecheck": "tsc --noEmit"` in its `package.json`. Call the script (`npm --prefix <folder> run typecheck`), not `tsc` directly: `npm --prefix <folder> exec tsc -- --noEmit` runs `tsc` in the repo root, finds no `tsconfig.json` and exits with 1 (found in the pilot) (do not rely on a TypeScript from another project, it can disappear with an update). Two traps in Pulumi folders found in the pilot: the lock file may carry a `typescript` 3.8.3 as an optional transitive dependency of Pulumi, which is what `tsc` then runs and which fails on current `@types/node`, so the explicit dependency is required. And `@pulumi/pulumi` caps its `typescript` peer (`< 7` in December 2026): use `typescript@5`, a newer major makes `npm install` fail with `ERESOLVE` (the agent then correctly escalates). Where the step lives depends on what you want:
   - The agent should repair these pull requests too: put the step into the build workflow the agent listens to, and give the thin workflow the second stack (`stack: maven,npm`, see the table in step 3). Pilot, untested.
   - **Run the typecheck on the default branch first, before it becomes a required check.** An infrastructure project that nobody type-checked can already be broken (an old API after an automerged major bump), and a red required check blocks every pull request of the repo, also the unrelated ones. If it is red, fix the code first (separate commit or pull request) or leave the folder out of the setup. A green typecheck proves the types, not that the deployment works: have the user run the real preview (`pulumi preview`) before merging a fix.
   - Only a gate, the agent stays out: put the step into its own workflow and make its job a required check in the ruleset. A red result then does not wake the agent, which could not fix it anyway if it has no toolchain for that folder.
   Then loosen the `deployment/**` rule from item 2 above by update type: keep `"automerge": false` only for majors (`"matchUpdateTypes": ["major"]`) when the deployment is manual (`workflow_dispatch`), because a bad update then only shows at the next deploy that the user starts. Keep the whole folder manual when every push to the default branch deploys.

Implement the optional extras the user accepted in step 2. When the pull request is ready, the user merges it. After the merge the setup is live.

## Step 6: Verify

Pick a red Renovate PR from step 1. The user ticks its rebase checkbox, Renovate rebases, the build runs. **Always rebase first:** a Renovate branch that was created before the onboarding still holds the old workflow files (a hard-coded `setup-java` pin, `adopt`), the agent may not change them and escalates on that blocker even though the default branch is already fixed (found in `spring-reactive-redis-messaging` PR #18, where a run on the old branch cost about 250 AIC and ended in an escalation). The warning holds when the cause of the failure sits in the old workflow. When it sits in files the agent may edit, it repairs anyway: in `spring-boot-vuejs` #287 the branch still had the old `build.yml` with its Java matrix and the agent fixed the Node pin in `frontend/pom.xml`. Open red Renovate PRs of the repo should be rebased once after the onboarding is merged: only builds that turn red after the onboarding wake the agent, an old red result wakes nothing. The Dependency Dashboard has a box for one pull request and one `rebase all open PRs at once`, the box "run again on this repository" does not rebase. Every rebased red PR is one agent run (roughly 10 to 80 AIC with Qwen), so ask the user before you rebase more than a few. Note that a rebase drops commits the agent pushed before it. **Rebase through the checkbox of the Renovate pull request, never with your own `git rebase` and force push (and never add a commit of your own to a `renovate/**` branch):** Renovate treats every commit by somebody else on its branch as a manual edit, marks the pull request as edited and stops merging it, and `gitIgnoredAuthors` only covers the bot's address, not the owner's. Found in `spring-boot-rest-clientcertificates-docker-compose` PR #30, where a force push by the owner left `mergeStateStatus: BLOCKED` and no automerge. If it happened anyway, the way out is a new Renovate run that rewrites the branch itself (the checkbox, or close and let Renovate open a fresh pull request), not anything the agent can do. Expected:
- Build red, the `renovate-repair` workflow wakes up, one agent run of 5 to 15 minutes.
- Either a fix commit by `renovate-repair[bot]` and a comment "Commit pushed", or an inline review comment on the manifest line explaining why it escalated. Framework majors and GitHub Actions bumps should escalate.
- `gh aw audit <run-id> -o /tmp/audit` shows what the agent did. Always pass `-o` with a path outside the repo, the default output folder is inside it. A run that ends in `report_incomplete` opens an issue, read its reason.

Do not trigger agent runs yourself without telling the user, each costs money (roughly 40 to 360 AIC).

## What to report back

Findings table, the changes you made (as a branch or pull request, including which version files you created and which workflow steps you switched), the user's open steps and, after the test, what happened. Name every optional extra from step 2 with its outcome: offered and accepted, offered and declined, or not applicable. Name the profile of step 2 with the user's letter and the two values it set (the `major` rule, `migrations`). Name the update workflow (step 5, item 6): copied, and whether the user confirmed the App permission `Workflows` and started it once with the result. A missing line is a defect of the onboarding. If the Maven reference or this file was wrong or missing something, say what, so it can be fixed in [`jonashackt/renovate-repair`](https://github.com/jonashackt/renovate-repair).

## Moving an already onboarded repository to a newer line

Only the step from `v0.1` to the current line `v0.3` needs you. Inside a line (`v0.3.x`) the weekly update workflow moves the pins, and a later minor line (`v0.4`, ...) is rolled out by Renovate with the preset from step 7 (the update workflow recompiles the lock file on the Renovate branch). A repository that is already on `v0.2` needs nothing, Renovate moves it. A new repository is onboarded on `v0.3` directly and needs none of this.

The step from `v0.1` to `v0.3` changes the thin workflow: the engine block and `max-ai-credits: 600` move into the import (Qwen is the default, cap 300), the references, the badge key and `renovate.json` change, and the update workflow is replaced by a new one. A script does all of it and stops with an error when the repository differs from the standard:

1. **Ask the user one thing, and only if the repository is in profile C (careful):** keep Sonnet for it (`--keep-sonnet`) or switch to Qwen like the others. Without an answer use Qwen. Anything else you do not need to ask.
2. Work in a clean clone of the default branch and get the script with its template:
   ```bash
   git clone --depth 1 https://github.com/jonashackt/renovate-repair.git /tmp/renovate-repair
   /tmp/renovate-repair/scripts/move-to-v0.3.sh .            # or: move-to-v0.3.sh --keep-sonnet .
   ```
   It needs the gh CLI with the gh-aw extension (`gh extension install github/gh-aw`). It changes files and compiles, it never commits or pushes.
3. **If it stops with an error, do not work around it.** The message names the deviation (another engine block, a cap other than 600, references not on `@v0.1`). Report it to the user and ask. The files it expects are the ones of a standard onboarding, see step 5.
4. Read `git diff` and check it against this list, nothing else should change: in `.github/workflows/renovate-repair.md` both references on `@v0.3`, the `engine:` block and `max-ai-credits: 600` gone (with `--keep-sonnet`: `engine:` with only `model: claude-sonnet-5` and the cap kept), everything else as it was (`pre-agent-steps`, `tools`, `network`, `with:` stay, this is the part you read carefully in a repository like `spring-boot-openapi-kong`); the badge key in `README.md` on `%40v0.3%27`; the preset `github>jonashackt/renovate-repair//renovate/consumer` in `extends` of `renovate.json`; the new `update-renovate-repair.yml`; the lock file and `.github/aw/` recompiled with one import cache folder left.
5. **Commit and push only after the user says so**, to the default branch if it is not protected, otherwise as a pull request. One commit, message for example "Move to renovate-repair v0.3".
6. Verify and report numbers, not conclusions:
   - `gh workflow run update-renovate-repair -R OWNER/REPO`, then the run: "Nothing to update." with all steps green.
   - the `ci` run after your push is green.
   - after the next Renovate run the repository has no issue "Action Required: Fix Renovate Configuration" (a broken preset stops every Renovate pull request of the repository).
   - in the lock file: `ANTHROPIC_MODEL` (Qwen `tensorx/qwen4-35b-a3b` for the agent, `claude-sonnet-5` for the detection), `GH_AW_MAX_AI_CREDITS` (`300`, or `600` with `--keep-sonnet`), `maxCacheMisses` 20.
