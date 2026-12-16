# Maven

Status: **tested once.** Derived from the single-repo tutorial `jonashackt/github-agentic-workflows`, where the Spring Boot / Maven (Java 21) variant ran end to end. In `microservice-api-spring-boot` the agent repaired a Spring Boot 4 major (pom.xml and test imports), the build turned green and Renovate merged it. One repo and one run so far, correct this file when a run shows something wrong. In `microservice-api-spring-boot` the combination `maven,npm` (Maven root plus a Pulumi project in `deployment/`) ran in the sandbox: `mvn package` and `npm` commands in `deployment/` both worked. Maven driving npm (as in `spring-boot-vuejs`) is still untested.

## Reproduce

- `mvn package --batch-mode --no-transfer-progress`, or whatever command CI runs. Run it on its own, not chained.

## Typical causes

- A Spring Boot minor bump may rename or remove properties: check `src/main/resources/application.properties` (or `application.yml`) against the release notes, and security configuration classes such as `WebSecurityConfiguration`.
- A managed dependency changed its API: fix the call site, the compiler error names it.
- A version property was bumped in only one place (for example `rest-assured.version` used by several artifacts). Look for properties that appear more than once.
- Patch and minor bumps of managed dependencies are normally safe. For majors read the upstream release notes first.

## Escalate rather than fix

- Spring Boot major bumps that need a migration (Java baseline change, javax to jakarta, removed auto configuration).
- Build failures that come from plugins changed in `.github/workflows/`.

## Multi-module and Maven plus npm

When Maven drives a frontend build (for example with `frontend-maven-plugin`), a red Maven build may be an npm failure. Read the log to see which side failed, then also read `references/npm.md`.
