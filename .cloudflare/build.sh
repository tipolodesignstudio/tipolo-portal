#!/bin/sh
# Cloudflare Pages build for portal.tipolo.ca.
#
# Same result as .github/workflows/pages.yml: the new app at the root and the
# previous portal, unchanged, at /legacy/. Two differences for Cloudflare:
#   - no 404.html copy: with no 404.html, Pages serves index.html for unknown
#     paths (single-page-app mode) with a 200, so /projects etc. load the app.
#   - no CNAME / .nojekyll, which only GitHub Pages reads.
#
# Cloudflare Pages settings: build command "sh .cloudflare/build.sh",
# output directory "_site", env var NODE_VERSION=24. See .cloudflare/README.md.
set -eu

(cd app && npm ci && npm run build)

rm -rf _site
mkdir -p _site/legacy

# the new app at the root
cp -R app/dist/. _site/

# the previous portal at /legacy/ (its paths are all relative)
tar -cf - \
  --exclude=./.git \
  --exclude=./.github \
  --exclude=./.cloudflare \
  --exclude=./.claude \
  --exclude=./_site \
  --exclude=./app \
  --exclude=./docs \
  --exclude=./CNAME \
  --exclude=./.gitignore \
  --exclude=./CLAUDE.md \
  --exclude='.DS_Store' \
  --exclude='_local-*' \
  . | tar -xf - -C _site/legacy

# anyone who bookmarked the short-lived /beta/
mkdir -p _site/beta
printf '<meta http-equiv="refresh" content="0; url=/">' > _site/beta/index.html

test -f _site/index.html
test -f _site/legacy/index.html
test -f _site/legacy/js/app.js
test ! -e _site/404.html
test ! -e _site/legacy/.github
