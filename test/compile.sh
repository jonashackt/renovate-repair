#!/usr/bin/env bash
# Compile check for the shared workflow part and the skill.
#
# What it does:
#   1. Copies shared/ and skills/ from this checkout into test/consumer-npm/.
#      gh aw rejects imports that resolve outside the compile directory, so the
#      fixture cannot point at ../../shared directly. The copies are git-ignored.
#   2. Compiles test/consumer-npm/renovate-repair.md with gh aw. That file is a
#      thin consumer workflow importing the shared file with example parameters.
#   3. Greps the generated lock file for the parts that must survive the import:
#      tool allowlists, network entries, required-author, the GitHub App token and
#      the substituted parameters. A compile that succeeds but silently drops one
#      of these is the failure this script is meant to catch.
#
# What it does not cover: remote resolution (owner/repo/path@v0.1). The fixture uses
# local imports, so check @v0.1 in a real consumer after tagging.
#
# Usage (needs the gh CLI with the gh-aw extension: gh extension install github/gh-aw):
#   test/compile.sh
# Exit code 0 means the compile and all checks passed. CI runs it in .github/workflows/ci.yml.
set -euo pipefail
cd "$(dirname "$0")/.."

dir=test/consumer-npm
lock="$dir/renovate-repair.lock.yml"

# Start clean so a stale copy or lock file can't hide a problem.
rm -rf "$dir/shared" "$dir/skills" "$dir"/*.lock.yml
cp -r shared skills "$dir/"

# --approve: the workflow uses secrets that are new to this directory and gh aw
# refuses to compile without approval. Fine here, nothing runs from this lock file.
gh aw compile --dir "$dir" --approve

# check <grep pattern> <where it comes from>
# The pattern is a basic regex. The safe-outputs config is embedded in the lock
# file as an escaped JSON string, which is why some patterns contain \\" .
check() {
  grep -q -- "$1" "$lock" || { echo "missing in lock file: $1  ($2)" >&2; exit 1; }
}

check 'Bash(npm:\*)'                'tools.bash of the thin workflow, merged with the shared file'
check 'Bash(node:\*)'               'tools.bash of the thin workflow, merged with the shared file'
check 'Bash(git log:\*)'            'tools.bash in shared/renovate-repair.md'
check 'Bash(git diff:\*)'           'tools.bash in shared/renovate-repair.md'
check 'registry.npmjs.org'          'network.allowed of the thin workflow (node), merged with the shared file'
check 'router.eu.requesty.ai'       'network.allowed in shared/renovate-repair.md'
check 'required_author\\":\\"app/renovate' \
                                    'push-to-pull-request-branch in safe-outputs'
check 'protected_files_path_exclude\\":\[\\"package.json\\",\\"package-lock.json\\"\]' \
                                    'protected_excludes parameter'
check 'client-id: Iv23li50gy9aPrpDllkM' 'github-app in safe-outputs'
check 'GHAPP_PRIVATE_KEY'             'github-app in safe-outputs'
check 'a Nuxt application'          'app_description parameter, substituted into the prompt'
check 'dependency-upgrade-repair'   'skills entry of the thin workflow'
check 'Write the log of the failed CI run to a file for the agent' \
                                    'pre-agent-steps in shared/renovate-repair.md (the agent cannot read job logs through the GitHub tools)'
check '/tmp/gh-aw/agent/ci-failure.log' \
                                    'the prompt step that points the agent to the log file'
check 'migration policy of this repository is `majors`' \
                                    'migrations parameter of the thin workflow, substituted into the prompt'
check 'timeout-minutes: 30'         'timeout-minutes of the thin workflow, kept in the agent job'
check 'ANTHROPIC_MODEL: tensorx/qwen4-35b-a3b' 'engine.model default in shared/renovate-repair.md'
check '"cost":{"cache_read":"0.000000003","input":"0.00000006","output":"0.00000036"}' \
                                    'models.providers price block in shared/renovate-repair.md'
check 'GH_AW_MAX_AI_CREDITS: "300"' 'max-ai-credits default in shared/renovate-repair.md'
check 'maxCacheMisses\\":20'        'max-turn-cache-misses in shared/renovate-repair.md'
check 'ANTHROPIC_MODEL: claude-sonnet-5' 'threat-detection.model in shared/renovate-repair.md'

# A consumer must be able to override the model and the cap with its own lines.
rm -f "$dir"/override.md "$dir"/override.lock.yml
sed -e 's/^  model-catalog: false/  model-catalog: false\n  model: claude-sonnet-5/' \
    -e 's/^timeout-minutes: 30/timeout-minutes: 30\nmax-ai-credits: 600/' \
    "$dir/renovate-repair.md" > "$dir/override.md"
gh aw compile --dir "$dir" --approve
lock="$dir/override.lock.yml"
check 'GH_AW_MAX_AI_CREDITS: "600"' 'max-ai-credits of the thin workflow wins over the import'
if grep -q 'ANTHROPIC_MODEL: tensorx/qwen4-35b-a3b' "$lock"; then
  echo "engine.model of the thin workflow did not override the import" >&2; exit 1
fi
rm -f "$dir"/override.md "$dir"/override.lock.yml

echo "compile check ok"
