#!/usr/bin/env bash
# Build the static demo and publish it to the gh-pages branch of origin.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 pages/build.py
REMOTE=$(git remote get-url origin)
cd site
rm -rf .git
git init -q -b gh-pages
git add -A
git -c user.name="$(git -C .. config user.name)" -c user.email="$(git -C .. config user.email)" commit -qm "Deploy demo"
env -u GH_TOKEN -u GITHUB_TOKEN git -c credential.helper= -c 'credential.helper=!gh auth git-credential' \
  push -qf "$REMOTE" gh-pages
rm -rf .git
echo "pushed to gh-pages"
