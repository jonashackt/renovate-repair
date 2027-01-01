# Keeping the cost of renovate-repair down

Notes written while doing it, step by step, with the numbers we measured. The plan with all steps is in [rollout-plan.md](rollout-plan.md), phase D.

Why this matters: one repo with a few Renovate PRs is cheap. With 100+ repos every red PR wakes an agent, and the budget (5000 AI credits per workflow per day, 1 AIC = 1 cent) is shared by all runs of the workflow in a repo. So we first measured, then pulled the cheapest levers first.

## What a run costs (measured)

| Run | What happened | AIC |
|---|---|---|
| #74 (happy-dom 21, Nuxt repo) | one fix | about 66 + 33 detection |
| #75 (Nuxt 4), first run | fix with a Vitest major, 14 minutes | about 364 + 36 detection |
| #75, later runs | agent starts again after a rebase | 45 to 124 each |
| #75, `report_incomplete` | agent stopped on purpose, nothing was done | about 45 |
| #91 (Spring Boot 4, Maven repo) | fix of `pom.xml` and two test imports, 7.9 minutes | about 116 |

The second number next to the target symbol in the bot's comment ("⌖ ~36 AIC") is the **threat detection job**, a fixed tax of 33 to 39 AIC on every run that produces output. We found that by comparing the comment with `detection_usage.json` from `gh aw audit`.

## Where the cost goes

`gh aw audit <run-id>` downloads a run and reports tokens, turns and tool calls. For the Nuxt 4 run (53 tool calls in 5 minutes, 55 turns, 3.17 million cache-read tokens, 123.6 AIC) the timeline looks like this:

- Calls 1 to 9: load the skill, find the pull request, read comments and diff, `git log`, `cat package.json`. Pure preparation.
- Calls 10 to 47: the actual diagnosis. Reproduce the failing test, about a dozen `npm view` lookups for compatible peer versions, edit, install, test, build.
- Calls 48 to 53: commit and push.

Every turn re-reads the whole context (about 58k tokens), so the cost is roughly turns times context size. The audit says "96 % of the turns are data gathering and could be deterministic". That is too optimistic: only the first 9 calls are. The middle part is the work we pay the agent for.

## The levers

From the gh-aw cost documentation, ordered by how little risk they carry:

1. Do not start the agent when it has nothing to do (a deterministic pre-step).
2. Cap the credits per run (`max-ai-credits`).
3. Prompt hygiene: shorter command output, no repeated commands.
4. Gather context before the agent starts.
5. A cheaper model for the agent and for the detection job.

Not an option: switching threat detection off. It reviews what the agent pushes.

## Step 1: do not start the agent when it has nothing to do (built, tested offline, parked)

**Status: parked on 2026-12-16 and removed from the workflow again.** Everything we built is recorded below, so it can be put back in a few minutes. It was never committed to `main` and never ran in a real workflow.

### Problem

Renovate rebases a conflicting branch and the agent's commits disappear, `ci` turns red again and the workflow starts again. We had made the agent count its earlier comments and answer with `noop` or one escalation. That works, but only after the agent started, loaded its skill, found the PR and read the comments: a handful of paid turns to decide to do nothing. On #75 this happened three times.

### Idea

gh-aw lets you add `steps:` to the agent job. A step that appends `{"type":"noop", ...}` to `$GH_AW_SAFE_OUTPUTS` makes the harness exit before the engine starts, so no AI credits are spent (documented in the gh-aw page `reference/cost-management.md`, "Skip the Agent When It Is Not Needed"). The decision moves from the model into a short shell script, which is also more reliable than a model counting comments.

### What we built

This step went into the frontmatter of `shared/renovate-repair.md`, right after the `checkout:` block:

```yaml
# Cost step 1: decide before the model starts. If the bot already escalated on this pull request, a noop in GH_AW_SAFE_OUTPUTS makes the harness exit before the engine, so no AI credits are spent. See docs/cost-reduction.md. The same check stays in the prompt as a second line of defence.
steps:
  - name: Skip the agent when it already escalated on this pull request
    # Runs on the host after the checkout of the untrusted branch. It only calls gh and jq with fixed arguments, and not inside the checkout, so nothing from the branch can be executed.
    working-directory: ${{ runner.temp }}
    env:
      GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
      REPO: ${{ github.repository }}
      BRANCH: ${{ github.event.workflow_run.head_branch }}
    run: |
      set -euo pipefail
      bot='renovate-repair[bot]'

      pr=$(gh pr list --repo "$REPO" --head "$BRANCH" --state "${PR_STATE:-open}" --json number --jq '.[0].number // empty')
      if [ -z "$pr" ]; then
        echo "No pull request found for $BRANCH, the agent decides."
        exit 0
      fi

      # A comment starting with "Commit pushed" is a repair attempt, any other comment of the bot
      # and every inline review comment is an escalation.
      issue_escalations=$(gh api "repos/$REPO/issues/$pr/comments" --paginate \
        --jq ".[] | select(.user.login==\"$bot\") | select(.body | startswith(\"Commit pushed\") | not) | .id" | wc -l)
      review_escalations=$(gh api "repos/$REPO/pulls/$pr/comments" --paginate \
        --jq ".[] | select(.user.login==\"$bot\") | .id" | wc -l)
      attempts=$(gh api "repos/$REPO/issues/$pr/comments" --paginate \
        --jq ".[] | select(.user.login==\"$bot\") | select(.body | startswith(\"Commit pushed\")) | .id" | wc -l)

      echo "PR #$pr: $attempts repair attempt(s), $((issue_escalations + review_escalations)) escalation comment(s)."

      if [ $((issue_escalations + review_escalations)) -gt 0 ]; then
        jq -nc --arg m "PR #$pr was already escalated, no new agent run" '{type:"noop",message:$m}' >> "$GH_AW_SAFE_OUTPUTS"
        echo "Skipping the agent."
      fi
```

How it works:

1. Find the open pull request of the branch from `workflow_run.head_branch` with `gh pr list`. If there is none, do nothing and let the agent decide.
2. Count the bot's comments through the REST API: a comment starting with "Commit pushed" is a repair attempt, any other comment of `renovate-repair[bot]` and every inline review comment is an escalation.
3. If there is an escalation, write the `noop` and stop.

`PR_STATE` was only there to test the script against merged pull requests (`PR_STATE=all`), in the workflow it defaults to `open`.

Decisions worth knowing:

- **`gh api` instead of the GitHub MCP tools.** The agent's tools hide comments of accounts below the integrity level, which once made the agent blind to its own comments (run `48856072457`). The REST call in a step has no such filter.
- **Only escalations skip the agent.** With 2 attempts and no escalation yet the agent still runs once, to leave the one comment that tells you the fixes did not hold. After that comment every later run is skipped.
- **`working-directory: ${{ runner.temp }}`.** gh-aw warns that custom steps run on the host after the checkout of the untrusted Renovate branch. The step only calls `gh` and `jq` with fixed arguments and never inside the checkout, so nothing from the branch is executed. The compiler still printed its general warning about this (4 warnings instead of 3).
- The same check stays in the prompt as a second line of defence.

A guard in `test/compile.sh`, after the other `check` lines, made sure the step ends up before the engine in the lock file (the compiled `agent` job put it right after "Download activation artifact", the engine step comes much later):

```bash
check 'Skip the agent when it already escalated' 'cost step 1: the pre-agent skip step'

# The skip step must come before the engine, otherwise the noop would not save anything.
skip_line=$(grep -n 'Skip the agent when it already escalated' "$lock" | head -1 | cut -d: -f1)
engine_line=$(grep -n 'name: Execute Claude Code CLI' "$lock" | head -1 | cut -d: -f1)
if [ -z "$skip_line" ] || [ -z "$engine_line" ] || [ "$skip_line" -ge "$engine_line" ]; then
  echo "FAIL: the skip step is not before the engine step (skip=$skip_line engine=$engine_line)"
  exit 1
fi
```

### Checked offline

The script ran against real pull requests of `microservice-ui-nuxt-js`, without the workflow (`BRANCH=<head branch> REPO=jonashackt/microservice-ui-nuxt-js PR_STATE=all GH_AW_SAFE_OUTPUTS=/tmp/out bash script.sh`):

| PR | State | Result |
|---|---|---|
| #75 (Nuxt 4) | 2 attempts, 1 escalation | skip, `noop` written |
| #110 (TypeScript 7) | 0 attempts, 1 escalation | skip, `noop` written |
| #74 (happy-dom 21) | 1 attempt, no escalation | agent would run |

One test stumbled on the shell: the first loop ran in zsh, which does not split `$pair` at spaces, and `gh pr view` got "75 renovate/..." as a branch name. A wrong test, not a wrong script.

### Not checked

A real run. Open questions that only one can answer: does the harness really exit before the engine on a `noop`, is nothing charged, and is the detection job skipped as well (the docs say its guard skips analysis when there are no outputs or patches, whether a `noop` counts as output is unclear)? The plan was to recompile the Nuxt repo and re-run `ci` on #110, which already carries an escalation, and then read `gh aw audit`: no "Execute Claude Code CLI" step, 0 AIC for the agent.

### Why we parked it: tokens against human work

The skip has a price. An old escalation blocks repairs on that pull request for good, **even when Renovate later pushes a newer version** of the same dependency that the agent could repair. Renovate rebases often, so we cannot just skip on "has escalated". We save credits and in return leave more work for the human. For #110 (TypeScript 7, blocked by a peer dependency cap in Pulumi) skipping is right, a re-run would fail the same way. For a PR whose cause is gone with the next patch release it is wrong.

The root problem: we cannot tell a rebase (same update, stay quiet) from a new version (new situation, try again). Three ways out, none built:

- **A: expiry.** An escalation only blocks for N days (for example 7), checked with the comment's `created_at`. Trivial, but coarse: a new version inside the window stays blocked, after the window the agent runs again even if nothing changed and leaves a duplicate comment.
- **B: fingerprint of the Renovate change.** The script hashes what Renovate changes, best the version table in the pull request body (it stays the same on a rebase and changes with a new version), and writes the hash to a file for the agent. The agent appends it to its escalation comment as an invisible marker (`<!-- renovate-repair: fp=... -->`). Next run the script compares: same fingerprint means rebase, skip. A different one means a new version, the agent runs normally. Precise, but about 40 more lines, a prompt change and the agent has to copy the hex string verbatim. Not checked on real pull requests yet. Comments without a marker would need the fallback A.
- **C: no skip.** Always run the agent, with all the cost.

Our order of preference was B with A as fallback, built only after the real run of step 1 proves the basic mechanism, so that two unverified mechanisms are not stacked.

### To bring it back

1. Paste the YAML step above into the frontmatter of `shared/renovate-repair.md` after `checkout:`, and the guard into `test/compile.sh`.
2. `test/compile.sh`, commit, push, release (new tag, move the `v0.x` alias).
3. Recompile the consumer (`gh aw compile --approve`, new cache folder, pull request), re-run `ci` on a pull request that already carries an escalation, check with `gh aw audit`.
4. Then decide between A and B for the limit above.

## Step 5: a cheaper model as the default (tested 2027-01-01 in spring-boot-rest-clientcertificates-docker-compose)

Model `tensorx/qwen4-35b-a3b` on Requesty, per million tokens input / output / cache read: 0.060 / 0.360 / 0.0030 USD, Sonnet `vertex/claude-sonnet-5-5@eu` 2.20 / 11.00 / 0.110 USD (30 to 37 times per token).

| Run | Price block | Result | Calls | AIC |
|---|---|---|---|---|
| 53144166168 | yes, key `anthropic` | `max_cache_misses_exceeded` after 7 calls (6 without cache hit, limit 5) | 7 | 1.11 |
| 53160411983 | yes, `max-turn-cache-misses: 20` | Spring Boot 4 migration pushed (13 files), CI then red on a Dockerfile still on Java 8 | 271 | 81.78 |
| earlier run, no price block | no (median estimate) | counted with the median estimate of gh-aw | - | 598.66 |

`ai_credits_pricing_source: operator` and `fallback_pricing_used: false` on all 271 calls of the second run. The median estimate was about 7 times too high for this model. Detection stays on Sonnet (25.67 AIC in the same run). Not yet measured: the same pull request with Sonnet. The per-token factor (30 to 37) is not the factor per run, because detection stays on Sonnet and is a fixed cost of about 25 AIC.

What was needed besides the price: `max-turn-cache-misses: 20` (the router reuses the cache keys of the Qwen models only now and then, 5 misses in a row kill a run) and a lower cap (`max-ai-credits: 300`, a money limit now). All of it sits in `shared/renovate-repair.md`, a consumer only overrides it (`engine.model`, `max-ai-credits`).

## Next steps

See the checklist in [rollout-plan.md](rollout-plan.md), phase D. Steps 2 to 5 are untouched. Each step gets its own section here when it is done, including what did not work.
