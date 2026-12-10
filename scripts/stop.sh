#!/data/data/com.termux/files/usr/bin/bash
# Stops Watch Tracker.  Usage:  bash ~/WatchTracker/scripts/stop.sh
pkill -f "node server/index.js" && echo "Stopped." || echo "It was not running."
