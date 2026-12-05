package org.philips.oled909;

import android.media.AudioFormat;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationHandler;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

public final class PlaybackHooks {
    private PlaybackHooks() {}

    public static boolean installAudio(Object renderer, Class<?> rendererClass, Class<?> sinkInterface)
            throws ReflectiveOperationException {
        Field field = declared(rendererClass, "audioSink");
        Object sink = field.get(renderer);
        if (!sink.getClass().getName().equals("com.google.android.exoplayer2.audio.DefaultAudioSink")) return false;
        field.set(renderer, proxy(sinkInterface, new Audio(sink)));
        return true;
    }

    public static Object wrapBuffering(Object loadControl, Class<?> controlType, long startUs, long resumeUs)
            throws ReflectiveOperationException {
        return proxy(controlType, new Buffering(loadControl, controlType.getClassLoader(), startUs, resumeUs));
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
        private final Method allSelections;
        private final Method selectedFormat;
        private final Field mimeType;
        private boolean trueHd;

        Buffering(Object delegate, ClassLoader loader, long startUs, long resumeUs)
                throws ReflectiveOperationException {
            this.delegate = delegate;
            this.startUs = startUs;
            this.resumeUs = resumeUs;
            String exo = "com.google.android.exoplayer2.";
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
            if (trueHd && name.equals("shouldStartPlayback") && (boolean) result) {
                long target = (boolean) args[2] ? resumeUs : startUs;
                return (long) args[0] / (double) (float) args[1] >= target;
            }
            return result;
        }
    }
}
