#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# Replace Android framework types only for the host JVM test.
cat > "$tmp/MediaDataSource.java" <<'JAVA'
package android.media;
public abstract class MediaDataSource implements java.io.Closeable {
    public abstract int readAt(long pos, byte[] dst, int off, int count) throws java.io.IOException;
    public abstract long getSize() throws java.io.IOException;
}
JAVA
echo 'package android.media; public class AudioFormat { public static final int ENCODING_DOLBY_TRUEHD=14; }' > "$tmp/AudioFormat.java"
cat > "$tmp/Log.java" <<'JAVA'
package android.util;
public final class Log {
    public static int i(String tag, String message) { return 0; }
    public static int w(String tag, String message, Throwable cause) { return 0; }
}
JAVA
javac --release 8 -d "$tmp" "$tmp"/*.java src/PlaybackHooks.java tests/UsbCacheTest.java
java -cp "$tmp" org.philips.oled909.UsbCacheTest
