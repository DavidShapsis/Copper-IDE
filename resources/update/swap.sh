#!/bin/bash
# Opens Copper again after it has closed. On a Mac, it replaces the app first. If that fails, the old version stays.
# Files and connections that the old version had open. 255 is this script itself.
for fd in /dev/fd/*; do
  fd=${fd##*/}
  if [ "$fd" -gt 2 ] && [ "$fd" != 255 ]; then eval "exec $fd>&-" 2>/dev/null; fi
done
i=0
while kill -0 "$COPPER_PID" 2>/dev/null && [ $i -lt 300 ]; do sleep 0.2; i=$((i + 1)); done
sleep 1
if [ -z "$COPPER_NEW" ]; then
  # shellcheck disable=SC2086 # each flag is its own word
  exec /usr/bin/copper-ide $COPPER_FLAGS
fi
pkill -f "^$COPPER_APP/" 2>/dev/null
OLD="$COPPER_NEW.old"
rm -rf "$OLD"
if ! { mv "$COPPER_APP" "$OLD" && mv "$COPPER_NEW" "$COPPER_APP"; } 2> "$COPPER_UPDATES/failed.txt"; then
  [ -d "$COPPER_APP" ] || mv "$OLD" "$COPPER_APP"
else
  rm -f "$COPPER_UPDATES/failed.txt"
fi
rm -rf "$OLD" "$COPPER_NEW"
# shellcheck disable=SC2086 # each flag is its own word
open -n "$COPPER_APP" --args $COPPER_FLAGS
