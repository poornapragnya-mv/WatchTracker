#!/data/data/com.termux/files/usr/bin/bash
# Build the APK and publish it to the home server, so installed apps get an "update available"
# notification. Run on the server phone:  bash ~/WatchTracker/android/publish.sh
set -euo pipefail
cd "$(dirname "$0")"
bash build.sh
CODE=$(grep -o 'android:versionCode="[0-9]*"' AndroidManifest.xml | grep -o '[0-9]*')
NAME=$(grep -o 'android:versionName="[^"]*"' AndroidManifest.xml | sed 's/.*="//; s/"//')
mkdir -p ../data/app
cp build/WatchTracker.apk ../data/app/WatchTracker.apk.tmp && mv ../data/app/WatchTracker.apk.tmp ../data/app/WatchTracker.apk
printf '{"versionCode":%s,"versionName":"%s","published":"%s"}\n' "$CODE" "$NAME" "$(date -u +%FT%TZ)" > ../data/app/version.json
rm -f ../public/WatchTracker.apk
echo "Published v$NAME ($CODE)"
