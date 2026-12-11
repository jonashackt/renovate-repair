---
name: dependency-upgrade-repair
description: Review and repair Renovate dependency-update pull requests whose CI build is red. Use for any pull request that changes a dependency manifest or lockfile (pom.xml, package.json, package-lock.json), renovate.json or GitHub Actions versions in `.github/workflows/`, and whenever the build or tests fail after a dependency bump.
---

# Dependency upgrade repair

Stack specific details live in `references/`. Read the file for the repository's stack first (`npm.md`, `maven.md`) and `github-actions.md` when `.github/workflows/` is part of the change. If you are not told the stack, detect it from the files in the repository root: `package.json` means npm, `pom.xml` means Maven.

## Checks

- Identify what changed: a direct dependency, a transitive one through the lockfile, a framework or parent version, or an action version.
- Patch and minor bumps are normally safe. Major bumps need a look at the upstream release notes for breaking changes before you touch anything.
- Look for versions that were bumped in only one place (a property used twice, a package that must match another package's version).
- Read the actual error before you change code. The failing step names the cause more often than the diff does.

## Fixing a broken build

- Reproduce with the command CI uses. Run each part of it on its own.
- Make the smallest change that fixes the failure (renamed API, moved package, changed option). Never delete, skip or weaken tests to get a green build.
- Do not attempt migrations. A framework major that needs a rewrite (new config format, removed APIs across many files) is an escalation, not a fix.
- Make at most 2 repair attempts per pull request. Each failed attempt costs a CI run and hides the real cause behind more commits. Count your own earlier comments on the pull request, not commits: Renovate rebases its branch and drops your commits, but the comments stay.

## GitHub Actions bumps

You cannot change `.github/`: gh-aw protects it so that the agent cannot alter the pipeline that judges its own fix. If an action bump breaks the build, do not try to work around it. Escalate instead.

## Escalating

Escalate when the cause is unclear after reading the log and the release notes, after 2 attempts, when the fix would touch `.github/`, or when the update is a migration. Do not guess. Leave a review comment on the most relevant diff line (usually the bumped line in the manifest) with the exact failing command or error and what you already tried. A human reads this instead of the full log, so make it specific enough to act on.

## Scope

- You never merge. Renovate merges every green update itself.
- Fix the build for major bumps too, but check the upstream release notes first.
- Only change what the failing update requires.
