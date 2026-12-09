package org.philips.oled909;

import android.media.MediaDataSource;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Random;

public final class UsbCacheTest {
    public static void main(String[] args) throws Exception {
        final int block = 1024 * 1024;
        Random random = new Random(209);
        byte[] file = new byte[6 * block + 173];
        random.nextBytes(file);
        Path path = Files.createTempFile("usb-cache-", ".mkv");
        try {
            Files.write(path, file);
            try (MediaDataSource source = PlaybackHooks.openUsbFile(path.toString())) {
                if (source.getSize() != file.length) throw new AssertionError();
                byte[] out = new byte[2 * block + 37];
                // A backward boundary hit must leave the next read scheduled.
                source.readAt(block - 71, out, 0, 120);
                java.lang.reflect.Field pending = source.getClass().getDeclaredField("pending");
                pending.setAccessible(true);
                Object prediction = pending.get(source);
                source.readAt(block - 71, out, 0, 120);
                if (prediction == null || prediction != pending.get(source))
                    throw new AssertionError("backward hit disturbed prefetch");
                for (int i = 0; i < 400; i++) {
                    int pos = i < 200 ? (i % 2 == 0 ? block - 71 : block + 17)
                            : random.nextInt(file.length + 500);
                    int len = i < 200 ? 120 : random.nextInt(out.length - 7);
                    int n = source.readAt(pos, out, 7, len);
                    int expected = Math.min(len, file.length - pos);
                    if (n != (expected < 0 ? -1 : expected)) throw new AssertionError("length");
                    if (n > 0 && !Arrays.equals(Arrays.copyOfRange(file, pos, pos+n),
                            Arrays.copyOfRange(out, 7, 7+n))) throw new AssertionError("bytes at "+pos);
                }
                if (source.readAt(file.length, out, 0, 1) != -1 ||
                        source.readAt(file.length, out, 0, 0) != 0) throw new AssertionError("EOF");
            }
        } finally {
            Files.deleteIfExists(path);
        }
        System.out.println("USB cache boundary, random seek, partial final block and EOF checks passed");
    }
}
