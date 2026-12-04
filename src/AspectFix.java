package local.tv.philips.aspect;

import android.app.Activity;
import android.app.Application;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import java.lang.ref.WeakReference;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.concurrent.Callable;
import java.util.concurrent.Future;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class AspectFix {
    private static final String TAG = "PhilipsAspectFix";
    private static final String PLAYER = "org.droidtv.contentexplorer";
    private static final String VIDEO_MANAGER = "com.mediatek.tv.oneworld.tvapi.video.TvVideoManager";
    // MediaTek accepts the trailing comma in the stock request. Preserve its wire format.
    private static final Pattern SCREEN_REQUEST = Pattern.compile(
            "^\\{\\s*\"version\":\"2\\.0\",\\s*\"0_0\":\\{\"screen_mode\":\\[\\s*\\{\\s*"
            + "\"enable_dot_by_dot\":0,\\s*\"enable_non_linear\":([01]),\\s*"
            + "\"src_region\":\"0\\.0,0\\.0,1\\.0,1\\.0\",\\s*\"out_region\":\"([0-9.,Ee+\\-]+)\",");

    private AspectFix() {}

    public static String install(Application application) throws ReflectiveOperationException {
        if (!PLAYER.equals(application.getPackageName()) || !PLAYER.equals(Application.getProcessName())) {
            return "wrong process";
        }

        ClassLoader loader = application.getClassLoader();
        Class<?> executorType = loader.loadClass("com.mediatek.tv.oneworld.basic.TVAsyncExecutor");
        Field workerField = field(executorType, "mExecutor");
        Object executor = executorType.getMethod("getInstance").invoke(null);
        synchronized (executor) {
            Object worker = workerField.get(executor);
            if (AspectExecutor.class.getName().equals(worker.getClass().getName())) {
                return "ready";
            }
            if (worker.getClass() != ThreadPoolExecutor.class) {
                return "unexpected executor";
            }

            ScreenRequest request = new ScreenRequest(application, loader);
            workerField.set(executor, new AspectExecutor((ThreadPoolExecutor) worker, request));
            request.main.post(() -> request.refreshActiveVideo(null));
            Log.i(TAG, "Installed in " + PLAYER);
            return "ready";
        }
    }

    private static Field field(Class<?> type, String name) throws NoSuchFieldException {
        Field result = type.getDeclaredField(name);
        result.setAccessible(true);
        return result;
    }

    // Screen requests use execute(). Keep the original pool for scheduling all work.
    private static final class AspectExecutor extends ThreadPoolExecutor {
        private final ThreadPoolExecutor worker;
        private final ScreenRequest screen;

        AspectExecutor(ThreadPoolExecutor worker, ScreenRequest screen) {
            super(0, 1, 1, TimeUnit.SECONDS, new LinkedBlockingQueue<>());
            this.worker = worker;
            this.screen = screen;
        }

        @Override
        public void execute(Runnable command) {
            if (command.getClass() == screen.requestType) {
                command = screen.correct(command);
            }
            worker.execute(command);
        }

        @Override
        public Future<?> submit(Runnable task) {
            return worker.submit(task);
        }

        @Override
        public <T> Future<T> submit(Callable<T> task) {
            return worker.submit(task);
        }

        @Override
        public String toString() {
            return worker.toString();
        }
    }

    private static final class ScreenRequest {
        private final Context context;
        private final Class<?> requestType;
        private final Constructor<?> newRequest;
        private final Field params;
        private final Field manager;
        private final Field streamId;
        private final Method getSetting;
        private final Method getPlayer;
        private final Method getLocation;
        private final Method refreshScreen;
        private final Field activeStreamId;
        private final Field videoWidth;
        private final Field videoHeight;
        private final Field screenWidth;
        private final Field screenHeight;
        private final Handler main = new Handler(Looper.getMainLooper());
        // If a file is skipped while its metadata is being read, keep only the newest queued read.
        private final ThreadPoolExecutor metadataWorker = new ThreadPoolExecutor(
                0, 1, 15, TimeUnit.SECONDS, new LinkedBlockingQueue<>(1),
                work -> new Thread(work, "PhilipsAspectMetadata"), new ThreadPoolExecutor.DiscardOldestPolicy());
        private volatile AspectProbe probe;

        ScreenRequest(Context context, ClassLoader loader) throws ReflectiveOperationException {
            this.context = context;
            Class<?> managerType = loader.loadClass(VIDEO_MANAGER);
            requestType = loader.loadClass(VIDEO_MANAGER + "$setMMScreen$1");
            newRequest = requestType.getDeclaredConstructor(managerType, int.class, String.class);
            newRequest.setAccessible(true);
            params = field(requestType, "$params");
            manager = field(requestType, "this$0");
            streamId = field(requestType, "$streamUniqueId");
            getSetting = managerType.getMethod("getString", Context.class, String.class);

            Class<?> playerType = loader.loadClass(PLAYER + ".player.videoplayer.VideoPlayerActivity");
            getPlayer = playerType.getMethod("getVpActObj");
            getLocation = playerType.getMethod("getCurrentFileUrl");
            refreshScreen = playerType.getDeclaredMethod("changeScreenModeBySurface");
            refreshScreen.setAccessible(true);
            activeStreamId = field(playerType, "mStreamID");
            videoWidth = field(playerType, "videoWidth");
            videoHeight = field(playerType, "videoHeight");
            Class<?> constants = loader.loadClass(PLAYER + ".player.PlayerConstants");
            screenWidth = field(constants, "SCREEN_WIDTH");
            screenHeight = field(constants, "SCREEN_HEIGHT");
        }

        Runnable correct(Runnable original) {
            try {
                Activity player = (Activity) getPlayer.invoke(null);
                int id = streamId.getInt(original);
                if (player == null || player.isFinishing() || player.isDestroyed()
                        || id < 0 || id != activeStreamId.getInt(player)) {
                    return original;
                }

                Object videoManager = manager.get(original);
                String mode = (String) getSetting.invoke(videoManager, context, "pictrue_format");
                if (!("Wide".equals(mode) || "Unscaled".equals(mode) || "Auto".equals(mode))
                        || "Advanced".equals(getSetting.invoke(videoManager, context, "pictrue_format_mode"))) {
                    return original;
                }

                int width = videoWidth.getInt(player);
                int height = videoHeight.getInt(player);
                if (width <= 0 || height <= 0) {
                    return original;
                }
                String body = (String) params.get(original);
                Matcher match = SCREEN_REQUEST.matcher(body);
                if (!match.find()) {
                    return original;
                }
                double displayAspect = displayAspect(player, id, width, height);
                String region = Geometry.fitRegion(displayAspect, screenWidth.getInt(null), screenHeight.getInt(null));
                if (region == null) {
                    return original;
                }
                String previousRegion = match.group(2);
                if (region.equals(previousRegion) && "0".equals(match.group(1))) {
                    return original;
                }
                String correctedBody = body.substring(0, match.start(1)) + "0"
                        + body.substring(match.end(1), match.start(2)) + region + body.substring(match.end(2));
                Runnable corrected = (Runnable) newRequest.newInstance(videoManager, id, correctedBody);
                Log.i(TAG, "stream=" + id + " mode=" + mode + " video=" + width + "x" + height
                        + " dar=" + displayAspect + " out_region=" + previousRegion + " -> " + region);
                return corrected;
            } catch (ReflectiveOperationException | RuntimeException exception) {
                Log.w(TAG, "Using the original screen request", exception);
                return original;
            }
        }

        private synchronized double displayAspect(Activity player, int id, int width, int height)
                throws ReflectiveOperationException {
            double decoderAspect = (double) width / height;
            String location = (String) getLocation.invoke(player);
            if (location == null || location.isEmpty()) {
                return decoderAspect;
            }
            if (probe != null && probe.matches(player, location, id, width, height)) {
                double measured = probe.displayAspect;
                return Double.isFinite(measured) ? measured : decoderAspect;
            }
            AspectProbe next = new AspectProbe(player, location, id, width, height);
            probe = next;
            metadataWorker.execute(() -> readMetadata(next, decoderAspect));
            return decoderAspect;
        }

        private void readMetadata(AspectProbe current, double decoderAspect) {
            if (probe != current) {
                return;
            }
            double measured = VideoMetadata.readDisplayAspect(context, current.location, current.width, current.height);
            if (Double.isFinite(measured) && measured > 0 && Math.abs(measured - decoderAspect) > 1e-9) {
                current.displayAspect = measured;
                main.post(() -> refreshActiveVideo(current));
            }
        }

        void refreshActiveVideo(AspectProbe expected) {
            try {
                Activity player = (Activity) getPlayer.invoke(null);
                if (player == null || player.isFinishing() || player.isDestroyed()) {
                    return;
                }
                int id = activeStreamId.getInt(player);
                int width = videoWidth.getInt(player);
                int height = videoHeight.getInt(player);
                if (id >= 0 && width > 0 && height > 0 && (expected == null || (probe == expected
                        && expected.matches(player, (String) getLocation.invoke(player), id, width, height)))) {
                    refreshScreen.invoke(player);
                }
            } catch (ReflectiveOperationException | RuntimeException exception) {
                Log.w(TAG, "Could not refresh the current video", exception);
            }
        }
    }

    private static final class AspectProbe {
        private final WeakReference<Activity> player;
        private final String location;
        private final int streamId;
        private final int width;
        private final int height;
        private volatile double displayAspect = Double.NaN;

        AspectProbe(Activity player, String location, int streamId, int width, int height) {
            this.player = new WeakReference<>(player);
            this.location = location;
            this.streamId = streamId;
            this.width = width;
            this.height = height;
        }

        boolean matches(Activity player, String location, int id, int width, int height) {
            return this.player.get() == player && this.location.equals(location) && streamId == id
                    && this.width == width && this.height == height;
        }
    }
}
