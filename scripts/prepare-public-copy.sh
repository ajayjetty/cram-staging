#!/usr/bin/env bash
# A FRESH COPY FOR PUBLISHING, WITH ONE COMMIT AND NO OLD HISTORY. It pushes nothing and creates no repository.
#
#   bash scripts/prepare-public-copy.sh <new empty folder>
#
# It copies the files of the current commit, minus the private working files listed below, into the folder; makes one commit
# by a neutral author; and scans that commit for secrets and personal data. Publishing is a separate step the owner takes.
set -euo pipefail
dest="${1:?give a new, empty folder}"
if [ -e "$dest" ] && [ -n "$(ls -A "$dest" 2>/dev/null)" ]; then echo "prepare-public-copy: $dest is not empty"; exit 1; fi
here="$(git rev-parse --show-toplevel)"
if [ -n "$(git -C "$here" status --porcelain)" ]; then echo "prepare-public-copy: commit or set aside your changes first"; exit 1; fi
from="$(git -C "$here" rev-parse --short HEAD)"

# Working notes of this build that are not for the public repository.
private=(STATUS.md)

mkdir -p "$dest"
git -C "$here" archive HEAD | tar -x -C "$dest"
for f in "${private[@]}"; do rm -f "$dest/$f"; done
cd "$dest"
git init -q -b main
git add -A
GIT_AUTHOR_NAME="OpenJetty" GIT_AUTHOR_EMAIL="hello@openjetty.ai" GIT_COMMITTER_NAME="OpenJetty" GIT_COMMITTER_EMAIL="hello@openjetty.ai" \
  git commit -q -m "Cram 0.1.0"
echo "prepare-public-copy: one commit from $from in $dest ($(git ls-files | wc -l | tr -d ' ') files; left out: ${private[*]})"
node "$here/scripts/scan-secrets.mjs"
echo "prepare-public-copy: ready. Nothing was pushed. Before publishing, check that no link points at a left-out file."
