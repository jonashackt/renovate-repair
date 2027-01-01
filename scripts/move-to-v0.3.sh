#!/usr/bin/env bash
# Moves an onboarded repository from the release line v0.1 to the current line v0.3 (the one step that changes the thin workflow).
#
# Usage: scripts/move-to-v0.3.sh [--keep-sonnet] <path to a clean clone of the consumer>
#
# What it changes in the consumer (it never commits or pushes, that is the job of the person or session running it):
#   - .github/workflows/renovate-repair.md: references @v0.1 -> @v0.3, removes the engine block that the import
#     now carries (id, model-catalog, env ANTHROPIC_BASE_URL) and max-ai-credits: 600 (the import sets 300 for Qwen).
#     With --keep-sonnet it keeps Sonnet instead: engine gets only "model: claude-sonnet-5", max-ai-credits 600 stays.
#   - README.md: badge key @v0.1 -> @v0.3 if there is one
#   - renovate.json: adds the preset github>jonashackt/renovate-repair//renovate/consumer to extends
#   - .github/workflows/update-renovate-repair.yml: replaced by templates/update-renovate-repair.yml
#   - recompiles the lock file (gh aw compile --approve --force-refresh-action-pins), removes old import caches
#
# It stops with an error and changes nothing when the thin workflow differs from what it expects, so a repository with
# a deviation (extra engine keys, another cap, ...) is handled by hand, see docs/onboarding.md "Move an onboarded repository".
set -euo pipefail

keep_sonnet=false
if [ "${1:-}" = "--keep-sonnet" ]; then keep_sonnet=true; shift; fi
repo=${1:?usage: move-to-v0.3.sh [--keep-sonnet] <consumer clone>}
here=$(cd "$(dirname "$0")/.." && pwd)
cd "$repo"

[ -z "$(git status --porcelain)" ] || { echo "working tree of $repo is not clean" >&2; exit 1; }
thin=.github/workflows/renovate-repair.md
[ -f "$thin" ] || { echo "no $thin" >&2; exit 1; }

KEEP_SONNET=$keep_sonnet python3 - <<'PY'
import os, re, sys, json
keep = os.environ["KEEP_SONNET"] == "true"
p = ".github/workflows/renovate-repair.md"
s = open(p).read()

ref = re.compile(r"(jonashackt/renovate-repair/(?:shared|skills)/[^@\s]+)@v0\.1(\s)")
if len(ref.findall(s)) != 2:
    sys.exit("expected exactly two renovate-repair references on @v0.1 in " + p)
s = ref.sub(r"\1@v0.3\2", s)

engine = ("engine:\n  id: claude\n  model-catalog: false\n  env:\n"
          "    ANTHROPIC_BASE_URL: https://router.eu.requesty.ai\n")
if engine not in s:
    sys.exit("the engine block differs from the standard one, move this repository by hand")
s = s.replace(engine, "engine:\n  model: claude-sonnet-5\n" if keep else "", 1)

cap = "max-ai-credits: 600\n"
if not keep:
    if cap not in s:
        sys.exit("max-ai-credits is not 600, decide by hand whether to keep it")
    s = s.replace(cap, "", 1)
open(p, "w").write(s)

if os.path.exists("README.md"):
    r = open("README.md").read()
    r2 = r.replace("dependency-upgrade-repair%40v0.1%27", "dependency-upgrade-repair%40v0.3%27")
    if r2 != r: open("README.md", "w").write(r2)

p = "renovate.json"
c = json.load(open(p))
preset = "github>jonashackt/renovate-repair//renovate/consumer"
ext = c.setdefault("extends", [])
if preset not in ext: ext.append(preset)
open(p, "w").write(json.dumps(c, indent=2) + "\n")
PY

cp -f "$here/templates/update-renovate-repair.yml" .github/workflows/update-renovate-repair.yml
gh aw compile --approve --force-refresh-action-pins

cur=$(python3 -c "import json; d=json.load(open('.github/aw/actions-lock.json'))['entries']; print(next(v['sha'] for k,v in d.items() if k.startswith('jonashackt/renovate-repair/')))")
for d in .github/aw/imports/jonashackt/renovate-repair/*/; do
  [ "$(basename "$d")" = "$cur" ] || rm -rf "$d"
done

lock=.github/workflows/renovate-repair.lock.yml
grep -q 'ANTHROPIC_BASE_URL: https://router.eu.requesty.ai' "$lock" || { echo "lock file lacks the Requesty base URL" >&2; exit 1; }
if $keep_sonnet; then
  grep -q 'ANTHROPIC_MODEL: claude-sonnet-5' "$lock" || { echo "lock file lacks the Sonnet model" >&2; exit 1; }
else
  grep -q 'ANTHROPIC_MODEL: tensorx/qwen4-35b-a3b' "$lock" || { echo "lock file lacks the Qwen model" >&2; exit 1; }
fi
echo "moved to v0.3, import ${cur:0:7}. Review git diff, then commit and push (no commit was made)."
git status --short
