#!/bin/sh
set -eu

if [ "${NAVIDROME_ENABLED:-false}" = "true" ]; then
  ND_ADDRESS=127.0.0.1 \
  ND_PORT=4533 \
  ND_MUSICFOLDER=/app/data/library \
  ND_DATAFOLDER=/app/data/navidrome \
  ND_SCANSCHEDULE=1m \
  ND_LOGLEVEL=info \
    /usr/local/bin/navidrome &
fi

exec node server.js
