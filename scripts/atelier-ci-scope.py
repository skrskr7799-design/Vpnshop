"""Conservative path guard for explicitly reviewed Atelier icon-only pushes.
This is an allowlist, not proof of semantic equivalence. Never mark a behavior,
security, dependency, configuration or infrastructure change [atelier-fast].
"""
import re
import subprocess
import sys

before, head = sys.argv[1:]
paths = subprocess.check_output(
    ["git", "diff", "--name-only", "--no-renames", "-z", before, head]
).decode("utf-8").split("\0")
paths = [p for p in paths if p]
# No API/shared protocol sources, CSS/assets, manifests, lockfiles, workflows,
# test runner/guards or build configuration can enter the fast lane.
allowed = re.compile(
    r"(?:apps/(?:web|admin)/src/(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_.-]+\.tsx"
    r"|apps/admin/src/(?:command-presentation|status-presentation)\.ts"
    r"|packages/ui/src/(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_.-]+\.tsx"
    r"|packages/ui/src/(?:mobile-command-deck-core|status/core|status/registry/[A-Za-z0-9_-]+)\.ts"
    r"|docs/design/atelier/(?:[A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]+\.(?:md|json)"
    r"|docs/design/RF_LIVE_REFINEMENT\.md)"
)
# A review marker must accompany this guard. Any actual behavior change
# requires the full path, even in one of these presentation files.
print("fast=" + ("true" if paths and all(allowed.fullmatch(p) for p in paths) else "false"))
