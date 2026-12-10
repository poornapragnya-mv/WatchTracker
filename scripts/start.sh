#!/data/data/com.termux/files/usr/bin/bash
# Starts Watch Tracker in the background on the Android server phone and keeps the CPU awake.
# Usage:  bash ~/WatchTracker/scripts/start.sh
cd "$(dirname "$0")/.." || exit 1
termux-wake-lock 2>/dev/null
if pgrep -f "node server/index.js" >/dev/null; then
  echo "Watch Tracker is already running."
  exit 0
fi
mkdir -p data
nohup node server/index.js >> data/server.log 2>&1 &
sleep 2
tail -n 8 data/server.log
echo
echo "Running in the background. Log: $(pwd)/data/server.log"
