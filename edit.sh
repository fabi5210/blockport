#!/bin/sh
(
  set -eu
  cd -P .
  if [ ! -f .blockport/service.json ] || [ ! -f scripts/install-service.js ]; then
    echo "Run sh start.sh from the Blockport checkout first." >&2
    exit 1
  fi
  if [ "$(id -u)" = 0 ]; then
    echo "Run as the regular account that installed Blockport." >&2
    exit 1
  fi
  umask 077
  PATH="$PWD/.blockport/node/bin:$PATH"
  export PATH
  node scripts/install-service.js --edit
)
