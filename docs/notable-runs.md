# Notable runs

The runs and pull requests worth telling in a blog post, with what each one shows. Numbers come from `gh aw audit` or from the reports of the sessions that did the onboarding, marked "reported" where I did not re-check them. Details and the wrong turns are in [rollout-plan.md](rollout-plan.md), costs in [cost-reduction.md](cost-reduction.md). 1 AIC is about 1 cent.

## The headline: a full framework migration by the agent

| Pull request | What it shows | Numbers |
|---|---|---|
| [spring-boot-openapi-kong #21](https://github.com/jonashackt/spring-boot-openapi-kong/pull/21) (Spring Boot 2.7.18 to 4.2.1, merged 2026-12-23) | Two runs. The first (`50422951087`) escalated and pushed nothing: the Java pin was hard-coded in a workflow under `.github/`, which the agent may not change, so it kept two verified fixes in a comment. Then the toolchain went into `.java-version` and the tool setup into `pre-agent-steps:`. The second run (`51300930772`) pushed `4f4a3283`: Java 17 in `.java-version`, the springdoc jakarta starter, a Groovy pin, the `@LocalServerPort` import. CI went green (`51302923865`), no human wrote a line. | first run 168 AIC, 53 turns, 10.8 min. Second run 165.8 AIC, about 8 min (reported) |
| [spring-boot-buildpack #15](https://github.com/jonashackt/spring-boot-buildpack/pull/15) (Spring Boot 2.7.18 to 4, run `51310797040`, reported by the onboarding session) | The first live test right after the onboarding, the third Boot 4 migration done by the agent. Compile errors from Spring Framework 7; the agent raised `.java-version` 11 to 17 (the baseline that Boot 4 ships), the POM's `java.version`, added the new `spring-boot-starter-webflux-test` starter and `@AutoConfigureWebTestClient`, no test weakened. Commit `8cc9824`, the build after it woke the agent again through `renovate-repair[bot]` in `on.bots`, CI green (`51312650681`). Merged by hand, because a new repo gets the default `major.automerge: false`. | 164.4 AIC agent + 21.7 detection, about 11 min (reported) |
| [restexamples #39](https://github.com/jonashackt/restexamples/pull/39) (Spring Boot 2.6.3 to 4.2.1, run `51389193691`, reported by the session, merge and diff checked by me) | The whole loop, with one hand reset in the middle. Attempt 1 fixed the `@LocalServerPort` import, but CI still failed at runtime: `git.properties` was gone, because the old `pl.project13` git-commit-id plugin had an execution without a goal and relied on the Boot 2 parent. Renovate's rebase dropped the first fix, a Maven Central blip woke the agent once for nothing, and the counter stopped the next run with the real error already in the log. After the owner deleted the bot's six comments, the agent switched the POM to `io.github.git-commit-id:git-commit-id-maven-plugin` with an explicit `revision` goal (`c748d38`), CI went green and Renovate merged 46 seconds later, master and the publish job green. | 143 AIC + 22 detection, 11.7 min, 56 turns (reported). Earlier runs 88, 123, 41, 43 AIC |
| [spring-rabbitmq-messaging-microservices #26](https://github.com/jonashackt/spring-rabbitmq-messaging-microservices/pull/26) (Spring Boot 4) | The longest road to a green migration, eight tests on one pull request. The agent first could not read the CI log, then guessed artifact names, then used up both attempts on the first failing module because a red module hides all later ones. Test 8 (`50294081573`) was the first full success: a springdoc bump to 3.3.0 after the starter swap. | test 6 (`50123486275`) 152.6 AIC, test 8 133.8 AIC, whole series about 1100 AIC |

## What went wrong first (the interesting part)

| Run | Lesson |
|---|---|
| [microservice-ui-nuxt-js #75](https://github.com/jonashackt/microservice-ui-nuxt-js/pull/75) (Nuxt 4) | The agent fixed a major, then Renovate rebased and dropped the commit, so the agent ran again. Counting attempts over commits cannot work, the counter moved to the bot's comments. Two runs, about 490 AIC, all discarded by rebases. |
| Rabbit #26, tests 3 and 4 | "The agent cannot read the CI log": the GitHub MCP gateway hid the job logs (integrity filter). Fix: a step before the agent writes the error lines to a file. Test 5 (`50117040105`) proved it. |
| Rabbit #26, test 7 (`50170991997`) | Our own instructions contradicted each other ("count comments" versus "pushed fixes"), and deleting comments was never defined as a reset. |
| microservice-ui-nuxt-js, Pulumi deploy | Red for the whole history (345 runs) until a `pulumi refresh`, red again after `@pulumi/aws` 7, fixed by removing a bucket ACL the site did not need. Caused by deploys that used to run on every Renovate branch. |

## Small and cheap, for contrast

| Pull request | What it shows | Numbers |
|---|---|---|
| [microservice-ui-nuxt-js #74](https://github.com/jonashackt/microservice-ui-nuxt-js/pull/74) (happy-dom 21) | One fix: `@nuxt/test-utils` raised, lock file regenerated. | about 66 AIC + 33 detection |
| [microservice-api-spring-boot #91](https://github.com/jonashackt/microservice-api-spring-boot/pull/91) (Spring Boot 4) | `pom.xml` plus two test imports, merged by Renovate itself. | 116 AIC, 7.9 min, 56 turns |
| [microservice-api-spring-boot #109](https://github.com/jonashackt/microservice-api-spring-boot/pull/109) (rest-assured 7) | One test file, `HttpStatus` import. | 71 AIC, 8.3 min, 39 turns |
| [spring-boot-openapi-kong #59](https://github.com/jonashackt/spring-boot-openapi-kong/pull/59) (rest-assured 5 to 7, run `51304420400`, reported by the Kong session) | The same cause as #109 in a second repo: rest-assured 7 dropped Apache HttpClient 4, `org.apache.http.HttpStatus` is gone from the test classpath. The agent switched one test file to Spring's `HttpStatus` (`48d1753a`, +4/-4), no test logic touched, CI green (`51307163962`). The `verify` phase ran through `execute-deck-cli`, so the mirrored `deck` was on the sandbox `PATH` a second time. Same fix twice is a good argument for a framework handbook per library. Later the same day Renovate rebased the branch (15:12, force push) and dropped the fix, the build went red again, the agent wrote the fix a second time (`eb501d7`, 15:19), CI went green and Renovate itself merged the PR at 15:26: the rebase loop of Nuxt #75, this time with a happy ending because only one "Commit pushed" had been counted (checked by me in the PR timeline). | 84.4 AIC, about 15 min, 2.47 M input tokens (2.41 M cache read) |

## Knowing when to stop (escalations)

| Pull request | What it shows | Numbers |
|---|---|---|
| [microservice-ui-nuxt-js #110](https://github.com/jonashackt/microservice-ui-nuxt-js/pull/110) (TypeScript 7) | First escalation as an inline comment: `@pulumi/pulumi` requires `typescript < 7`, there is no compatible version. The PR stays red, correctly. | checked by the agent in the registry |
| [microservice-api-spring-boot #111](https://github.com/jonashackt/microservice-api-spring-boot/pull/111) (TypeScript 7, run `49854259962`) | The same conflict in a second repo, the cheapest escalation. Proof that the two-stack setup (`maven,npm`) works in the sandbox. | 36 AIC, 6.2 min, 15 turns |

## Findings that make good sections

- The move of `v1` reached a consumer without extra work once its recompile PR was merged: in Kong the first run after PR #60 (10:11) already used the new skill pin `5410d2e` (run `51306621588`, 25 AIC, a review comment on #42, a `setup-java@v6` bump whose `adopt` distribution is gone). The run before it (`51304420400`, the #59 repair above) still ran on `fb86d94`, merged one minute too late for the pin. Reported by the Kong session.
- A passing typecheck proves no working deploy (Pulumi on awsx 3: `tsc` green, `pulumi up` still failed twice).
- A red module hides all later modules in a Maven reactor, so build with `--fail-at-end`.
- A tool the CI installs in its own step is missing in the sandbox. Mirror it as `pre-agent-steps:` in the thin workflow, never run a script from the repo there (it would run Renovate-branch code outside the sandbox). Confirmed in Kong #21.
- The agent may edit `.java-version` and `.node-version` but never a workflow, which is why the pins moved out of `.github/`. Confirmed in Kong #21 (and #45).
