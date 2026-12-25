#!/bin/sh
# Builds the prototype: proto/build.sh <agentbox repo> <out>
set -e
cd "$(dirname "$0")/.."
"$1/apps/cloud-web/prototype/build.sh" /tmp/proto-saas
[ -n "$SKIP_APP" ] || { npm run web:export; node scripts/web-base.mjs dist-web ''; }
node proto/assemble.mjs dist-web /tmp/proto-saas/saas.js "$2"
