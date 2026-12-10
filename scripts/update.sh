#!/data/data/com.termux/files/usr/bin/bash
# Pulls the latest version from GitHub and restarts.  Usage:  bash ~/WatchTracker/scripts/update.sh
cd "$(dirname "$0")/.." || exit 1
bash scripts/stop.sh
git pull --ff-only || { echo "Update failed (see message above). Your data is untouched."; exit 1; }
bash scripts/start.sh
