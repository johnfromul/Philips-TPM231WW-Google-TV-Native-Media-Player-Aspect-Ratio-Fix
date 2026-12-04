#!/bin/sh
set -eu
source_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
injector=${1:?Path to official frida-inject-16.7.19-android-arm required}
output="$source_dir/Philips-OLED909-Aspect-Fix-1.0.0-Magisk.zip"
sdk=${ANDROID_SDK_ROOT:-${ANDROID_HOME:-"$HOME/Library/Android/sdk"}}
tools="$sdk/build-tools/34.0.0"
android_jar="$sdk/platforms/android-34/android.jar"

actual_sha=$(shasum -a 256 "$injector")
expected_sha=e865f8746cee97761af50a31528315baf14cc047eedd35242f30a744b91d25ea
[ "${actual_sha%% *}" = "$expected_sha" ] || { echo "Unexpected Frida binary" >&2; exit 1; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT HUP INT TERM
mkdir -p "$work/classes" "$work/dex" "$work/zip/bin"
javac --release 8 -classpath "$android_jar" -d "$work/classes" "$source_dir"/src/*.java
jar cf "$work/classes.jar" -C "$work/classes" .
"$tools/d8" --min-api 34 --lib "$android_jar" --output "$work/dex" "$work/classes.jar"
python3 - "$work/dex/classes.dex" "$source_dir/src/inject.js" "$work/zip/inject.js" <<'PY'
from base64 import b64encode
from pathlib import Path
import sys

dex, source, output = map(Path, sys.argv[1:])
encoded = b64encode(dex.read_bytes()).decode("ascii")
output.write_text(f"const dexBase64 = '{encoded}';\n" + source.read_text())
PY

cp "$source_dir"/magisk/* "$work/zip/"
cp -R "$source_dir/third-party" "$work/zip/"
cp "$injector" "$work/zip/bin/frida-inject"
chmod 755 "$work/zip/bin/frida-inject" "$work/zip/service.sh"
(cd "$work/zip" && zip -q -X -r "$work/module.zip" .)
mv -f "$work/module.zip" "$output"
printf '%s\n' "$output"
