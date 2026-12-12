#!/data/data/com.termux/files/usr/bin/bash
# Makes ~/apkbuild/sdk/android.jar from this phone's own system jars (no SDK download needed):
# framework.jar + MediaStore (mainline module) + org.json, converted with dex2jar and bumped
# to class version 52 so javac accepts them.
set -euo pipefail
SDK=${SDK:-$HOME/apkbuild/sdk}
mkdir -p "$SDK" && cd "$SDK"
d2j-dex2jar -f -o fw.jar /system/framework/framework.jar >/dev/null
d2j-dex2jar -f -o media.jar /apex/com.android.mediaprovider/javalib/framework-mediaprovider.jar >/dev/null
d2j-dex2jar -f -o art.jar /apex/com.android.art/javalib/core-libart.jar >/dev/null
python3 - <<'PY'
import zipfile
out = zipfile.ZipFile("android.jar", "w", zipfile.ZIP_DEFLATED)
seen = set()
for src, keep in (("fw.jar", None), ("media.jar", None), ("art.jar", "org/json/")):
    z = zipfile.ZipFile(src)
    for n in z.namelist():
        if not n.endswith(".class") or n in seen or (keep and not n.startswith(keep)):
            continue
        seen.add(n)
        b = bytearray(z.read(n))
        if b[:4] == b"\xca\xfe\xba\xbe" and (b[6] << 8 | b[7]) < 52:
            b[6], b[7] = 0, 52
        out.writestr(n, bytes(b))
out.close()
print(len(seen), "classes in android.jar")
PY
