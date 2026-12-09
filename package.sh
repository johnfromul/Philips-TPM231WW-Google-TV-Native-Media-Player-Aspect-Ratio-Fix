#!/bin/sh
set -eu
source_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
injector=${1:?Path to the extracted official frida-inject-17.30.2-android-arm required}
version=$(sed -n 's/^version=//p' "$source_dir/magisk/module.prop")
output="$source_dir/Philips-OLED909-Aspect-MKV-Fix-$version-Magisk.zip"
sdk=${ANDROID_SDK_ROOT:-${ANDROID_HOME:-"$HOME/Library/Android/sdk"}}
tools="$sdk/build-tools/34.0.0"
android_jar="$sdk/platforms/android-34/android.jar"
esbuild=${ESBUILD:-"$source_dir/node_modules/.bin/esbuild"}
NODE_PATH="$source_dir/node_modules${NODE_PATH:+:$NODE_PATH}"
export NODE_PATH

actual_sha=$(shasum -a 256 "$injector")
expected_sha=7b26a46fa67b45c0358f5ac2eaf68ad16ac24df40a357d4fe41975f43e52d3d6
[ "${actual_sha%% *}" = "$expected_sha" ] || { echo "Unexpected Frida binary" >&2; exit 1; }
[ -x "$esbuild" ] || { echo "Run npm ci to install the build dependencies" >&2; exit 1; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT HUP INT TERM
mkdir -p "$work/classes" "$work/dex" "$work/zip/bin"
cp "$source_dir/src/removable-volume.mjs" "$work/"
javac --release 8 -classpath "$android_jar" -d "$work/classes" "$source_dir"/src/*.java
jar cf "$work/classes.jar" -C "$work/classes" .
"$tools/d8" --min-api 34 --lib "$android_jar" --output "$work/dex" "$work/classes.jar"
python3 - "$work/dex/classes.dex" "$source_dir/src" "$work" <<'PY'
from base64 import b64encode
from pathlib import Path
import sys

dex, source_dir, work_dir = map(Path, sys.argv[1:])
encoded = b64encode(dex.read_bytes()).decode("ascii")
(work_dir / "aspect.mjs").write_text("import Java from 'frida-java-bridge';\n"
    + f"const dexBase64 = '{encoded}';\n" + (source_dir / "inject.js").read_text())
(work_dir / "truehd.mjs").write_text(f"const playbackDexBase64 = '{encoded}';\n"
    + (source_dir / "truehd.mjs").read_text())
PY

"$esbuild" "$work/aspect.mjs" --bundle --platform=browser --format=iife --target=es2020 \
    --outfile="$work/zip/inject.js"
"$esbuild" "$work/truehd.mjs" --bundle --platform=browser --format=iife --target=es2020 \
    --outfile="$work/zip/truehd.js"
node --check "$work/zip/inject.js"
node --check "$work/zip/truehd.js"

cp "$source_dir"/magisk/* "$work/zip/"
cp -R "$source_dir/third-party" "$work/zip/"
for dependency in buffer base64-js ieee754; do
    notice=$(node -p 'require.resolve(process.argv[1] + "/LICENSE")' "$dependency")
    cp "$notice" "$work/zip/third-party/$dependency-LICENSE"
done
cp "$injector" "$work/zip/bin/frida-inject"
chmod 755 "$work/zip/bin/frida-inject" "$work/zip/service.sh"
(cd "$work/zip" && zip -q -X -r "$work/module.zip" .)
mv -f "$work/module.zip" "$output"
printf '%s\n' "$output"
