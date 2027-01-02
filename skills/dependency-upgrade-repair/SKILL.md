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

- Reproduce with the command CI uses. Run each part of it on its own. When a part cannot run in the sandbox (tests that need Docker or services), do not guess from the part that does run: read the log of the failed CI run in `/tmp/gh-aw/agent/ci-failure.log` and work from the real error. When a command fails because a tool is not installed (`command not found`, `Cannot run program`), that is a gap in the sandbox, not in the code: do not guess a fix, name the missing tool and escalate, see the stack reference.
- **Maven: `Could not create local repository at /home/runner/.m2/repository` means build with `-Dmaven.repo.local=/tmp/gh-aw/agent/m2repo`**, as an option on a plain `mvn` command, for example `mvn package --batch-mode --no-transfer-progress -Dmaven.repo.local=/tmp/gh-aw/agent/m2repo`. Do not prefix it with `mkdir`, `MAVEN_OPTS=` or `cd`, do not chain it and do not look into `~/.m2` first: every part of a compound command is checked on its own and one denied part rejects the whole command, `mkdir` and `ls` are denied. A denied command is not a rule that only the CI command may run: any `mvn` command is allowed, it was the form that was rejected. Read the stack reference first, it has more on this (`references/maven.md`).
- If the update needs a newer Java or Node than CI uses (a framework major raising its baseline), change `.java-version` or `.node-version` in the repo root: the workflows read them. If the version is hard-coded in a workflow you cannot change it, see "A blocker you may not touch" below.
- **A new Java or Node baseline must reach every place that names the old one, not only the build files.** Search the whole repository for it with your file search tools (`git grep` is not allowed) before you push, for the old version and for words like `openjdk`, `temurin`, `FROM`, `java-version`, `node:`: Dockerfiles (`FROM openjdk:8-jdk-alpine` names a Java 8 image that no longer resolves and could not run a jar built for Java 17 anyway), `docker-compose` files, buildpack or Jib settings, `.tool-versions`. Tests that start containers (Testcontainers, docker-compose) build those images from the repository: when such a test fails after a baseline bump, look at the base image first, it is more likely than a broken Docker (the log of the failed run names the image, for example `openjdk:8-jdk-alpine: not found`). The sandbox cannot run those containers, so this search is the only check you have: name the files you changed in your comment and say that only CI can prove the containers start. A file you may not change goes into the comment, see "A blocker you may not touch" below.
- Make the smallest change that fixes the failure (renamed API, moved package, changed option). Never delete, skip or weaken tests to get a green build.
- Migrations follow the migration policy named in your instructions, see the section "Migrations" below. Without a policy, or for patch and minor updates, do not attempt them.
- Make at most 2 repair attempts per pull request. Each failed attempt costs a CI run and hides the real cause behind more commits. Count your own earlier comments on the pull request, not commits: Renovate rebases its branch and drops your commits, but the comments stay.

## Migrations

Your instructions state the migration policy of this repository: `never` or `majors`.

- **`never`, and always for patch and minor updates:** do not attempt migrations. A framework major that needs a rewrite (new config format, removed APIs across many files) is an escalation, not a fix. These updates can be merged without a human looking at them.
- **`majors`, for a major update only:** the owner allows bounded migrations for major updates, so you may attempt one. Do not assume a human reads it before it merges: in many repositories a major merges on a green build. Be more careful, not less: push only what is as safe as the build shows, and say in the commit message and the comment what you changed and what only CI can prove.
  1. Read the migration guide of the new major before you change anything.
  2. Try the cheap steps first and rebuild after each one. When a framework major renames or splits its starters, find the replacement starter before you add single libraries: a library alone usually brings no auto configuration. Look in this order: (a) the migration guide and the release notes of the new major, search them for the old artifact or package name; (b) the dependency management of the new framework version (for Maven the BOM of the new version, listing every managed artifact, search it for a keyword such as `rabbit`); (c) only then try names. Never write "no replacement exists" because two guessed names were not found: say which places you searched and what each returned. Then: an explicit dependency that the new starter no longer pulls in, renamed packages or imports, renamed properties, removed APIs with a documented replacement, changed starter coordinates. Run the build again before you decide that it is a rewrite.
  3. Two things that make a migration longer than it looks. First, a framework major usually breaks third-party libraries that plug into it (an API documentation library, a database migration tool, a client library). They are not in the framework's dependency management: look at the release notes or the compatibility table of that library and at its versions on the package registry for a release line that supports the new major, and bump it in the same pull request. Second, in a multi-module build a failing module makes the later modules `SKIPPED`, not green: after your fix the next module can show a new, unrelated failure. Say so in your comment, and if the build tool allows it build with fail-at-end (for Maven `--fail-at-end`, as a command line option) to see all failing modules before you decide that you are done.
  4. Stay inside the limits. Count the edits that need thought, at most about 10 of them. A mechanical rename that is the same everywhere (a package or import replaced in many files) does not count, however many files it touches. Also: 2 repair attempts, counted as your instructions say (the `Commit pushed` comments of the bot, not the commits in the git history), about 20 minutes and the credit budget of the run. A new configuration format, an architecture change or a rewrite of a whole layer is out of bounds.
  5. Push only a fix that is as green as the sandbox can show. Rebuild after each step. If the tests need something the sandbox does not have (Docker, Testcontainers, a database), prove that everything compiles with `mvn test-compile` or the equivalent as a command line option, never by changing the build files. A compile does not prove that the application starts: a missing auto configuration shows up only in the tests. Read the text of a failing test before you blame Docker: a missing Docker says `Could not find a valid Docker environment`, `NoSuchBeanDefinitionException` and similar are real failures of your change. Say in your comment which part only CI can prove. If you cannot get it to compile, escalate with a concrete plan: what you changed and tried, which errors remain, which steps of the migration guide are still open.

     **A blocker you may not touch does not stop a verified fix.** If your build is green in the sandbox and the only thing left that keeps CI red is a file you are not allowed to change (a workflow under `.github/`, for example an old Java version pinned in `setup-java`), push the fixes you verified and say in your comment exactly what a person has to change and where. Do not keep verified work in the comment only: the person then has one change to make instead of all of them. Check first that the blocker is real (the pinned version, the log of the failed run) and name it, never guess.
  6. Say that this was a migration and which steps you took, so the reviewer can follow it: in the `message` of the push (it becomes the commit message) and in one review comment on the bumped line. This is the one case where a push and a comment belong together.

## GitHub Actions bumps

You cannot change `.github/`: gh-aw protects it so that the agent cannot alter the pipeline that judges its own fix. If an action bump breaks the build, do not try to work around it. Escalate instead.

## Escalating

Escalate when the cause is unclear after reading the log and the release notes, after 2 attempts, when the fix would touch `.github/`, or when the update is a migration that the policy does not allow. Do not guess. Leave a review comment on the most relevant diff line (usually the bumped line in the manifest) with the exact failing command or error and what you already tried. A human reads this instead of the full log, so make it specific enough to act on.

**Post the comment with the safe-output tool, not through the shell.** The tools `create_pull_request_review_comment` and `push_to_pull_request_branch` are available as tools of their own (`mcp__safeoutputs__...`), call them directly. Do not run `safeoutputs create_pull_request_review_comment '...'` in Bash: a long command with many backticks in it was denied twice in `spring-boot-vuejs` (run `53238771916`), the escalation comment was lost and the run ended as `report_incomplete`. If you must use the shell form, keep the body short and free of backticks and heredocs.

## Scope

- You never merge. Renovate merges every green update itself.
- Fix the build for major bumps too, but check the upstream release notes first.
- Only change what the failing update requires.
