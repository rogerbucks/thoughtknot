#!/usr/bin/env python3
"""Fail a pull request that changes the app's source without updating SPEC.md.

  BASE_SHA=<base commit> python3 check_spec.py

Compares the branch with its merge base. A change with no behaviour impact can
opt out with "[spec: no change]" in any commit message on the branch.
"""

import os
import subprocess
import sys

APP = "apps/research-board/"
SPEC = (APP + "SPEC.md", APP + "spec/")
WATCHED = (APP + "src/",)


def git(*args):
    return subprocess.run(
        ["git", *args], check=True, capture_output=True, text=True
    ).stdout


def main():
    base = os.environ.get("BASE_SHA")
    if not base:
        print("No BASE_SHA (not a pull request): nothing to check.")
        return
    merge_base = git("merge-base", base, "HEAD").strip()
    changed = git("diff", "--name-only", merge_base, "HEAD").split()
    code = [f for f in changed if f.startswith(WATCHED)]
    if not code:
        print("No app source changed.")
        return
    if any(f.startswith(SPEC) for f in changed):
        print(f"SPEC.md updated alongside {len(code)} source file(s).")
        return
    if "[spec: no change]" in git("log", "--format=%B", f"{merge_base}..HEAD"):
        print("Source changed with [spec: no change] in a commit message.")
        return
    sys.exit(
        f"{len(code)} app source file(s) changed but SPEC.md and spec/ did not. "
        "Describe the new behaviour in SPEC.md or spec/, or add [spec: no change] to a commit message "
        "if behaviour is unchanged."
    )


if __name__ == "__main__":
    main()
