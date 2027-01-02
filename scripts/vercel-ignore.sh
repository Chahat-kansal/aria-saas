#!/usr/bin/env bash
# Vercel asks this before every build: exit 1 = build, exit 0 = skip. Each build costs about US$0.25 to 0.28 (Jan 2027).
#  - a branch: only when its last commit message contains [preview]
#  - main: unless every file changed since the last version that WENT LIVE is a note, a test or a GitHub setting.
# VERCEL_GIT_PREVIOUS_SHA is the last successful deployment (vercel.com/docs/environment-variables/system-environment-variables), so a push of
# several commits is judged whole. Vercel clones only the newest 10 commits: anything this cannot work out is a build, never a skip.
if [ "$VERCEL_GIT_COMMIT_REF" != main ]; then case "$VERCEL_GIT_COMMIT_MESSAGE" in *"[preview]"*) exit 1;; esac; exit 0; fi
[ -n "$VERCEL_GIT_PREVIOUS_SHA" ] || exit 1
git cat-file -e "$VERCEL_GIT_PREVIOUS_SHA^{commit}" 2>/dev/null || git fetch --quiet --depth=100 origin "$VERCEL_GIT_PREVIOUS_SHA" 2>/dev/null || exit 1
changed=$(git diff --name-only "$VERCEL_GIT_PREVIOUS_SHA" HEAD 2>/dev/null) || exit 1
[ -n "$changed" ] || exit 1
if printf '%s\n' "$changed" | grep -qvE '^(docs/|\.claude/|\.github/|e2e/|tests/|CLAUDE\.md$)'; then exit 1; fi
echo "Only notes, tests or GitHub settings changed: nothing to build."; exit 0
