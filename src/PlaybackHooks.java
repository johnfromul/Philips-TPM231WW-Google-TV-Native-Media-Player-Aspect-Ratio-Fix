package org.philips.oled909;

import android.media.AudioFormat;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationHandler;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import android.media.MediaDataSource;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

public final class PlaybackHooks {
    private PlaybackHooks() {}

    public static MediaDataSource openUsbFile(String path) throws IOException {
        return new BufferedFile(path);
    }

    // Read the next block concurrently with Matroska parsing. Keep the previous
    // block too. Interleaved audio/video requests frequently cross a boundary
    // backwards. Serve those hits without disturbing forward prefetch.
    private static final class BufferedFile extends MediaDataSource {
        private static final int BLOCK = 1024 * 1024;
        private final RandomAccessFile file;
        private final long size;
        private final ExecutorService reader = Executors.newSingleThreadExecutor();
        private byte[] previous = new byte[BLOCK];
        private long previousStart = -1;
        private byte[] current = new byte[BLOCK];
        private byte[] next = new byte[BLOCK];
        private long start = -1;
        private long pendingStart;
        private Future<?> pending;

        BufferedFile(String path) throws IOException {
            file = new RandomAccessFile(path, "r");
            size = file.length();
        }

        private void schedule(long position) {
            pendingStart = position;
            byte[] target = next;
            pending = reader.submit(() -> {
                file.seek(position);
                file.readFully(target, 0, (int) Math.min(BLOCK, size - position));
                return null;
            });
        }

        private void load(long position) throws IOException {
            long block = position - position % BLOCK;
            if (block == start) return;
            if (pending == null || pendingStart != block) schedule(block);
            try {
                pending.get();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IOException(e);
            } catch (ExecutionException e) {
                throw new IOException(e.getCause());
            }
            byte[] old = previous;
            previous = current;
            previousStart = start;
            current = next;
            next = old;
            start = block;
            pending = null;
            if (start + BLOCK < size) schedule(start + BLOCK);
        }

        @Override
        public synchronized int readAt(long position, byte[] target, int offset, int requested) throws IOException {
            if (requested == 0) return 0;
            if (position < 0 || position >= size) return -1;
            int length = (int) Math.min(requested, size - position);
            int copied = 0;
            while (copied < length) {
                boolean behind = position - position % BLOCK == previousStart;
                if (!behind) load(position);
                int index = (int) (position - (behind ? previousStart : start));
                int count = Math.min(length - copied, BLOCK - index);
                System.arraycopy(behind ? previous : current, index, target, offset + copied, count);
                copied += count;
                position += count;
            }
            return copied;
        }

        @Override
        public long getSize() {
            return size;
        }

        @Override
        public synchronized void close() throws IOException {
            reader.shutdownNow();
            file.close();
        }
    }

    public static boolean installAudio(Object renderer, Class<?> rendererClass, Class<?> sinkInterface)
            throws ReflectiveOperationException {
        Field field = declared(rendererClass, "audioSink");
        Object sink = field.get(renderer);
        if (!sink.getClass().getName().equals("com.google.android.exoplayer2.audio.DefaultAudioSink")) return false;
        field.set(renderer, proxy(sinkInterface, new Audio(sink)));
        return true;
    }

    public static Object wrapBuffering(Object loadControl, Class<?> controlType, long startUs, long resumeUs, long readAheadUs)
            throws ReflectiveOperationException {
        return proxy(controlType, new Buffering(loadControl, controlType.getClassLoader(), startUs, resumeUs, readAheadUs));
    }

    private static Object proxy(Class<?> type, InvocationHandler handler) {
        return Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[] { type }, handler);
    }

    private static Field declared(Class<?> type, String name) throws ReflectiveOperationException {
        Field field = type.getDeclaredField(name);
        field.setAccessible(true);
        return field;
    }

    private static Object call(Method method, Object delegate, Object[] args) throws Throwable {
        try {
            return method.invoke(delegate, args);
        } catch (InvocationTargetException exception) {
            throw exception.getCause();
        }
    }

    private static final class Audio implements InvocationHandler {
        private final Object delegate;
        private final Field inputBuffer;
        private final Field framesPerEncodedSample;
        private boolean trueHd;
        private int sampleRate;

        private Object tracker, lastPoller;
        private Field pollerField, stateField, intervalField, initField;
        private long lastInit;
        private int previous = -1;
        private boolean unavailable, shortened;

        // ExoPlayer normally waits ten seconds after a missed initial timestamp.
        // Only change the retry cadence. Keep all stock timestamp validation.
        private void observeClock() {
            if (unavailable) return;
            try {
                if (tracker == null) {
                    tracker = declared(delegate.getClass(), "audioTrackPositionTracker").get(delegate);
                    pollerField = declared(tracker.getClass(), "audioTimestampPoller");
                }
                Object poller = pollerField.get(tracker);
                if (poller == null) return;
                if (stateField == null) {
                    stateField = declared(poller.getClass(), "state");
                    intervalField = declared(poller.getClass(), "sampleIntervalUs");
                    initField = declared(poller.getClass(), "initializeSystemTimeUs");
                }
                long init = initField.getLong(poller);
                if (poller != lastPoller || init != lastInit) {
                    previous = -1;
                    shortened = false;
                    lastPoller = poller;
                    lastInit = init;
                }
                long age = System.nanoTime()/1000 - init;
                int state = stateField.getInt(poller);
                long interval = intervalField.getLong(poller);
                if (state != previous) {
                    android.util.Log.i("PhilipsSync", "state="+state+" ageUs="+age+" intervalUs="+interval);
                    previous = state;
                }
                if (state != 2 && state != 3) { shortened = false; return; }
                if (age >= 0 && age < 4000000L && interval == 10000000L) {
                    intervalField.setLong(poller, 50000L);
                    shortened = true;
                } else if (age >= 4000000L && shortened) {
                    if (interval == 50000L) intervalField.setLong(poller, 10000000L);
                    shortened = false;
                    android.util.Log.i("PhilipsSync", "normal polling restored state="+state);
                }
            } catch (ReflectiveOperationException | RuntimeException e) {
                unavailable = true;
                android.util.Log.w("PhilipsSync", "Using original timestamp polling", e);
            }
        }

        Audio(Object delegate) throws ReflectiveOperationException {
            this.delegate = delegate;
            this.inputBuffer = declared(delegate.getClass(), "inputBuffer");
            this.framesPerEncodedSample = declared(delegate.getClass(), "framesPerEncodedSample");
        }

        @Override
        public Object invoke(Object proxy, Method method, Object[] args) throws Throwable {
            String name = method.getName();
            if (name.equals("equals")) return proxy == args[0];
            if (name.equals("configure")) {
                Object result = call(method, delegate, args);
                trueHd = (int) args[0] == AudioFormat.ENCODING_DOLBY_TRUEHD;
                sampleRate = (int) args[2];
                return result;
            }
            if (trueHd && name.equals("getCurrentPositionUs")) observeClock();
            if (!trueHd || !name.equals("handleBuffer") || inputBuffer.get(delegate) != null) {
                return call(method, delegate, args);
            }
            ByteBuffer buffer = (ByteBuffer) args[0];
            if (!buffer.hasRemaining()) return call(method, delegate, args);
            int samples = countTrueHdSamples(buffer, sampleRate);
            if (samples > 0) framesPerEncodedSample.setInt(delegate, samples);
            ByteOrder original = buffer.order();
            buffer.order(ByteOrder.LITTLE_ENDIAN);
            try {
                return call(method, delegate, args);
            } finally {
                buffer.order(original);
            }
        }
    }

    static int countTrueHdSamples(ByteBuffer buffer, int rate) {
        ByteBuffer data = buffer.duplicate().order(ByteOrder.BIG_ENDIAN);
        int position = data.position();
        int limit = data.limit();
        int units = 0;
        while (limit - position >= 8) {
            int size = (data.getShort(position) & 0x0fff) * 2;
            if (size < 8 || size > limit - position) return 0;
            position += size;
            units++;
        }
        int base = rate % 48000 == 0 ? 48000 : 44100;
        int multiplier = rate / base;
        if (position != limit || rate % base != 0 ||
                (multiplier != 1 && multiplier != 2 && multiplier != 4)) return 0;
        return units * 40 * multiplier;
    }

    private static final class Buffering implements InvocationHandler {
        private final Object delegate;
        private final long startUs;
        private final long resumeUs;
        private final long readAheadUs;
        private final Object allocator;
        private final Method allocatedBytes;
        private final Method allSelections;
        private final Method selectedFormat;
        private final Field mimeType;
        private static final int USB_EXTRA_LOAD_LIMIT = 88 * 1024 * 1024;
        private boolean trueHd;

        Buffering(Object delegate, ClassLoader loader, long startUs, long resumeUs, long readAheadUs)
                throws ReflectiveOperationException {
            this.delegate = delegate;
            this.startUs = startUs;
            this.resumeUs = resumeUs;
            String exo = "com.google.android.exoplayer2.";
            this.readAheadUs = readAheadUs;
            this.allocator = readAheadUs == 0 ? null : Class.forName(exo + "LoadControl", false, loader)
                    .getMethod("getAllocator").invoke(delegate);
            this.allocatedBytes = allocator == null ? null : Class.forName(exo + "upstream.Allocator", false, loader)
                    .getMethod("getTotalBytesAllocated");
            this.allSelections = Class.forName(exo + "trackselection.TrackSelectionArray", false, loader)
                    .getMethod("getAll");
            this.selectedFormat = Class.forName(exo + "trackselection.TrackSelection", false, loader)
                    .getMethod("getSelectedFormat");
            this.mimeType = Class.forName(exo + "Format", false, loader).getField("sampleMimeType");
        }

        @Override
        public Object invoke(Object proxy, Method method, Object[] args) throws Throwable {
            String name = method.getName();
            if (name.equals("equals")) return proxy == args[0];
            if (name.equals("onTracksSelected")) {
                Object result = call(method, delegate, args);
                trueHd = false;
                Object[] trackSelections = (Object[]) call(allSelections, args[2], null);
                for (Object selection : trackSelections) {
                    if (selection != null && "audio/true-hd".equals(mimeType.get(call(selectedFormat, selection, null)))) {
                        trueHd = true;
                        break;
                    }
                }
                return result;
            }
            if (trueHd && name.equals("shouldStartBuffering")) {
                // Philips asks separately whether to leave READY. Keep playing while buffered media remains.
                return (long) args[0] <= 0;
            }
            Object result = call(method, delegate, args);
            // Keep reading through low-bitrate sections to cover later USB throughput dips.
            // Only extend stock loading below the extra memory budget.
            if (trueHd && readAheadUs > 0 && name.equals("shouldContinueLoading") && !(boolean) result
                    && (long) args[0] < readAheadUs) {
                return (int) allocatedBytes.invoke(allocator) < USB_EXTRA_LOAD_LIMIT;
            }
            if (trueHd && name.equals("shouldStartPlayback") && (boolean) result) {
                long target = (boolean) args[2] ? resumeUs : startUs;
                return (long) args[0] / (double) (float) args[1] >= target;
            }
            return result;
        }
    }
}
