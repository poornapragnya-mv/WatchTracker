#!/data/data/com.termux/files/usr/bin/bash
# Builds the Watch Tracker APK inside Termux (aapt2 + javac + d8 + apksigner).
# Needs: pkg install aapt2 apksigner d8 openjdk-21 dex2jar
# android.jar is made once from the phone's own framework + MediaStore + org.json jars (see make-sdk.sh).
set -euo pipefail
cd "$(dirname "$0")"
SDK=${SDK:-$HOME/apkbuild/sdk}
FRES=/system/framework/framework-res.apk
OUT=build
rm -rf "$OUT" && mkdir -p "$OUT/res" "$OUT/gen" "$OUT/classes" "$OUT/dex"

aapt2 compile --dir res -o "$OUT/res/res.zip"
aapt2 link -o "$OUT/unsigned.apk" -I "$FRES" --manifest AndroidManifest.xml --java "$OUT/gen" "$OUT/res/res.zip" --min-sdk-version 26 --target-sdk-version 34
javac -nowarn --release 8 -cp "$SDK/android.jar" -d "$OUT/classes" $(find src "$OUT/gen" -name '*.java')
d8 --min-api 26 --lib "$SDK/android.jar" --lib "${JAVA_HOME:-$PREFIX/lib/jvm/java-21-openjdk}" --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')
(cd "$OUT/dex" && zip -q -j ../unsigned.apk classes.dex)

KS=$HOME/apkbuild/release.keystore
if [ ! -f "$KS" ]; then
  PASS=$(head -c 18 /dev/urandom | base64 | tr -dc A-Za-z0-9)
  echo "$PASS" > "$HOME/apkbuild/keystore.pass" && chmod 600 "$HOME/apkbuild/keystore.pass"
  keytool -genkeypair -keystore "$KS" -storepass "$PASS" -keypass "$PASS" -alias wt -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Watch Tracker" >/dev/null 2>&1
fi
PASS=$(cat "$HOME/apkbuild/keystore.pass")
apksigner sign --ks "$KS" --ks-pass "pass:$PASS" --key-pass "pass:$PASS" --out "$OUT/WatchTracker.apk" "$OUT/unsigned.apk"
apksigner verify "$OUT/WatchTracker.apk" && ls -la "$OUT/WatchTracker.apk"
