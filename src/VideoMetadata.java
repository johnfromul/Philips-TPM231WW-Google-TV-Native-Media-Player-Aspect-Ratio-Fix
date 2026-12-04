package local.tv.philips.aspect;

import android.content.Context;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;

import java.io.IOException;

final class VideoMetadata {
    private VideoMetadata() {}

    static double readDisplayAspect(Context context, String location, int width, int height) {
        try {
            return read(context, location, width, height);
        } catch (IOException | RuntimeException exception) {
            return Double.NaN;
        }
    }

    private static double read(Context context, String location, int width, int height) throws IOException {
        Uri uri = Uri.parse(location);
        String scheme = uri.getScheme();
        MediaExtractor extractor = new MediaExtractor();
        try {
            if (location.startsWith("/") || "http".equals(scheme) || "https".equals(scheme)) {
                extractor.setDataSource(location);
            } else if ("file".equals(scheme) || "content".equals(scheme)) {
                extractor.setDataSource(context, uri, null);
            } else {
                return Double.NaN;
            }
            double aspect = Double.NaN;
            int trackCount = extractor.getTrackCount();
            for (int index = 0; index < trackCount; index++) {
                MediaFormat format = extractor.getTrackFormat(index);
                String mime = format.getString(MediaFormat.KEY_MIME);
                if (mime == null || !mime.startsWith("video/")) {
                    continue;
                }
                double candidate = matchingAspect(format, width, height);
                if (Double.isNaN(candidate)) {
                    continue;
                }
                if (!Double.isNaN(aspect) && aspect != candidate) {
                    // The player has not identified which of these same-size video tracks it selected.
                    return Double.NaN;
                }
                aspect = candidate;
            }
            return aspect;
        } finally {
            extractor.release();
        }
    }

    private static double matchingAspect(MediaFormat format, int width, int height) {
        int codedWidth = format.getInteger(MediaFormat.KEY_WIDTH, 0);
        int codedHeight = format.getInteger(MediaFormat.KEY_HEIGHT, 0);
        int visibleWidth = cropSize(format, "crop-left", "crop-right", codedWidth);
        int visibleHeight = cropSize(format, "crop-top", "crop-bottom", codedHeight);
        if (visibleWidth <= 0 || visibleHeight <= 0) {
            return Double.NaN;
        }

        int rotation = format.getInteger(MediaFormat.KEY_ROTATION, 0);
        boolean rotated = rotation % 180 != 0;
        boolean matchesCoded = (width == codedWidth && height == codedHeight)
                || (width == visibleWidth && height == visibleHeight);
        boolean matchesRotated = rotated && ((width == codedHeight && height == codedWidth)
                || (width == visibleHeight && height == visibleWidth));
        if (!matchesCoded && !matchesRotated) {
            // The decoder may already have reported display dimensions.
            return Double.NaN;
        }

        int sarWidth = format.getInteger(MediaFormat.KEY_PIXEL_ASPECT_RATIO_WIDTH, 0);
        int sarHeight = format.getInteger(MediaFormat.KEY_PIXEL_ASPECT_RATIO_HEIGHT, 0);
        int displayWidth = format.getInteger("display-width", 0);
        int displayHeight = format.getInteger("display-height", 0);
        double aspect = (double) visibleWidth / visibleHeight;
        if (sarWidth > 0 && sarHeight > 0) {
            aspect = ((double) visibleWidth * sarWidth) / ((double) visibleHeight * sarHeight);
        } else if (displayWidth > 0 && displayHeight > 0) {
            aspect = (double) displayWidth / displayHeight;
        }
        return rotated ? 1.0 / aspect : aspect;
    }

    private static int cropSize(MediaFormat format, String beginKey, String endKey, int size) {
        int begin = format.getInteger(beginKey, 0);
        int end = format.getInteger(endKey, size - 1);
        return begin >= 0 && end >= begin && end < size ? end - begin + 1 : size;
    }
}
