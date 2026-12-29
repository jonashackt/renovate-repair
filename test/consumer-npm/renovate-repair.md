---
name: renovate-repair
description: Test consumer, compiled in CI to check that the shared file still builds
on:
  bots: ["renovate[bot]", "renovate-repair[bot]"]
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
timeout-minutes: 30
max-ai-credits: 600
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
  - skills/dependency-upgrade-repair
imports:
  - uses: shared/renovate-repair.md
    with:
      stack: npm
      migrations: majors
      build_cmd: npm install && npm run test && npm run build
      app_description: a Nuxt application
      protected_excludes: ["/package.json", "/package-lock.json"]
---

# Renovate repair

Repair the failing Renovate pull request as described in the imported instructions.
