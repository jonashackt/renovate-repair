# GitHub Actions bumps

Status: derived from the tutorial setup, where Renovate bumped actions in `.github/workflows/`.

## What you can and cannot do

You cannot change `.github/`. gh-aw protects it so that the agent cannot alter the pipeline that judges its own fix. Do not try to work around it (no renaming, no moving files, no editing through another path).

## When an action bump is part of a red build

- Read the failing step in the log. If the failure is inside the bumped action (changed inputs, removed options, new required permissions, a Node runtime change), that is a pipeline problem. Escalate.
- If the action bump is fine and the failure comes from a dependency bump in the same pull request, fix the dependency side as usual.
- Renovate bumps are often grouped. If one grouped bump broke the build and you cannot tell which, say so in the review comment.

## What to put in the escalation comment

- The bumped action and its old and new version.
- The failing step and the exact error line.
- The input, option or permission that probably changed, with a link to the action's release notes if you read them.
