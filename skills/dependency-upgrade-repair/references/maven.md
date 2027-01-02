# Maven

Status: **tested several times.** Derived from the single-repo tutorial `jonashackt/github-agentic-workflows`, where the Spring Boot / Maven (Java 21) variant ran end to end. Since then the agent repaired Spring Boot 4 majors in four repos (`microservice-api-spring-boot`, `spring-rabbitmq-messaging-microservices`, `spring-boot-openapi-kong`, `spring-boot-buildpack`: `pom.xml`, test code, starters, and `.java-version` when the baseline moved to 17) and a rest-assured 7 bump twice, builds turned green. Correct this file when a run shows something wrong. In `microservice-api-spring-boot` the combination `maven,npm` (Maven root plus a Pulumi project in `deployment/`) ran in the sandbox: `mvn package` and `npm` commands in `deployment/` both worked. Maven driving npm ran once in `spring-boot-vuejs` (PR #287, chromedriver 119): `frontend-maven-plugin` installs its own Node, the pin `nodeVersion` v15.8.0 in `frontend/pom.xml` could not run the new chromedriver (`Cannot find module 'node:fs'`), the agent raised it to v16.20.2 in that pom and the build turned green. That worked because `/frontend/pom.xml` was in `protected_excludes`: the Node pin of such a build is in a pom, not in `.node-version`, so the pom of the frontend module has to be unlocked for the agent.

## Reproduce

- `mvn package --batch-mode --no-transfer-progress`, or whatever command CI runs. Run it on its own, not chained.
- **`Could not create local repository at /home/runner/.m2/repository`:** the Maven home of the runner is not writable in the sandbox. Build with `-Dmaven.repo.local=/tmp/gh-aw/agent/m2repo` as a command line option. A folder inside the checkout also works (seen in `restexamples`) but leaves an untracked directory in the workspace, so prefer `/tmp`. Do not look into `~/.m2` or `settings.xml` first: `ls` and `mkdir` are denied by the sandbox (also as single commands), in one run that cost ten tool calls, four of them denied. If Maven does not create the folder itself (not tried), write any file into it with the Write tool. `cd <dir> && mvn ...` works.

- **A tool that CI installs is missing in the sandbox** (`deck: command not found`, a plugin that executes a binary, `Cannot run program "..."` in the `verify` phase): the repo's CI sets it up in its own step and the thin workflow does not mirror it in `pre-agent-steps:`. Do not try to install it yourself (downloads and `curl` are not allowed) and do not guess a fix from the part of the build that still runs. Escalate with the missing tool as the reason and say which CI step installs it, so the owner can mirror that step in the thin workflow. Only push what you could verify without it, and say that the rest could not be built here. Found in `spring-boot-openapi-kong`, where `exec-maven-plugin` calls `deck` in `verify`.

## Typical causes

- A Spring Boot minor bump may rename or remove properties: check `src/main/resources/application.properties` (or `application.yml`) against the release notes, and security configuration classes such as `WebSecurityConfiguration`.
- A managed dependency changed its API: fix the call site, the compiler error names it.
- A version property was bumped in only one place (for example `rest-assured.version` used by several artifacts). Look for properties that appear more than once.
- Patch and minor bumps of managed dependencies are normally safe. For majors read the upstream release notes first.

## Java version

A Spring Boot major raises the Java baseline (Boot 4 needs Java 17, found in a run on a repo whose CI pinned Java 15). Change `.java-version` in the repo root if the workflow reads it (`java-version-file`), and the Java property in the POM. If the version is hard-coded in `setup-java` you cannot change it: push what you verified and name the workflow file and line. Maven itself is not pinned, the runner image brings it, there is no wrapper in these repos.

## Finding a renamed or split artifact

A new Spring Boot major renames and splits starters. Do not guess names, list the managed artifacts of the new version and search by keyword:

- The Boot BOM `spring-boot-dependencies-<version>.pom` lists every managed artifact. Resolve it (`mvn help:effective-pom -Doutput=/tmp/effective-pom.xml` in the module, or fetch it with `mvn dependency:get`) and search it, for example `grep -i rabbit /tmp/effective-pom.xml`. On a Spring Boot 4.2.1 BOM the keyword `rabbit` finds `spring-boot-starter-rabbitmq`, `spring-boot-rabbitmq`, `spring-boot-starter-amqp-rabbitmq` and the matching `-test` starters, while `spring-boot-starter-rabbit` does not exist (checked on Maven Central, 2026-12-17).
- The migration guide of the new major has a section on renamed starters. Search it for the old name.
- `spring-boot-starter-amqp` in Boot 4 is the AMQP 1.0 starter. Classic RabbitMQ (`RabbitTemplate`, `@RabbitListener`) needs a RabbitMQ starter, and the auto configuration comes with the starter, not with `spring-rabbit` alone. Pick the starter named in the guide.

## Escalate rather than fix

- Policy `never`: Spring Boot major bumps that need a rewrite (javax to jakarta across many files, removed auto configuration, a new configuration format). A mechanical break (an import, the `java.version`, a renamed plugin) is still a fix. Policy `majors`: attempt the migration within the limits of the "Migrations" section of `SKILL.md` and escalate with a concrete plan only when they are exceeded.
- Build failures that come from plugins changed in `.github/workflows/`.

## Multi-module and Maven plus npm

When Maven drives a frontend build (for example with `frontend-maven-plugin`), a red Maven build may be an npm failure. Read the log to see which side failed, then also read `references/npm.md`.
