#!/usr/bin/env bash
# Kept for sessions that started before the rename: use move-to-v0.3.sh. Delete this file once nothing calls it.
exec "$(dirname "$0")/move-to-v0.3.sh" "$@"
