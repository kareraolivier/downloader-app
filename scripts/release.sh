#!/usr/bin/env bash
# Prepares a release: bumps the version everywhere, checks the changelog, runs
# the tests, then commits and tags. Pushing stays a deliberate manual step.
#
#   npm run release -- 0.2.0
#
# Versioning (https://semver.org): PATCH for fixes, MINOR for features,
# MAJOR for changes that break saved settings or data.
#
# Pushing the tag (git push origin vX.Y.Z) starts .github/workflows/release.yml,
# which builds every installer into a draft GitHub release.
set -euo pipefail

cd "$(dirname "$0")/.."

fail() {
  echo "release: $*" >&2
  exit 1
}

VERSION="${1:-}"
VERSION="${VERSION#v}"
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] ||
  fail "usage: npm run release -- <x.y.z>   (got '${1:-}')"
TAG="v$VERSION"

[[ -z "$(git status --porcelain)" ]] ||
  fail "commit or stash your changes first; a release must be exactly what is committed"
git rev-parse -q --verify "refs/tags/$TAG" >/dev/null && fail "tag $TAG already exists"

CURRENT="$(node -p 'require("./package.json").version')"
[[ "$VERSION" != "$CURRENT" ]] || fail "package.json is already at $VERSION"

# The changelog section becomes the GitHub release notes, so it must exist.
grep -Eq "^## \[$(printf '%s' "$VERSION" | sed 's/\./\\./g')\]" CHANGELOG.md ||
  fail "add a '## [$VERSION] - $(date +%F)' section to CHANGELOG.md, commit it, then rerun"

echo "Releasing $CURRENT -> $VERSION"

# package.json (+ lockfile); tauri.conf.json reads its version from here.
npm version "$VERSION" --no-git-tag-version >/dev/null

# The Rust crate keeps its own version for Cargo.
perl -0pi -e "s/^(\[package\][^\[]*?\nversion = )\"[^\"]+\"/\${1}\"$VERSION\"/m" src-tauri/Cargo.toml
grep -q "^version = \"$VERSION\"" src-tauri/Cargo.toml || fail "could not update src-tauri/Cargo.toml"
(cd src-tauri && cargo update -p videovault --offline --quiet)

echo "Running checks…"
npm run typecheck --silent
npm test --silent
(cd src-tauri && cargo test --quiet)

git add package.json package-lock.json src-tauri/Cargo.toml src-tauri/Cargo.lock
git commit -q -m "Release $TAG"
git tag -a "$TAG" -m "VideoVault $VERSION"

cat <<EOF

Release $TAG is committed and tagged locally. To publish it:

  git push && git push origin $TAG

GitHub Actions then builds the Windows, macOS and Linux installers into a draft
release: https://github.com/kareraolivier/downloader-app/releases
Check the files there, then press "Publish release".
EOF
