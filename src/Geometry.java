package local.tv.philips.aspect;

final class Geometry {
    private Geometry() {}

    static String fitRegion(double videoAspect, int screenWidth, int screenHeight) {
        if (!Double.isFinite(videoAspect) || videoAspect <= 0 || screenWidth <= 0 || screenHeight <= 0) {
            return null;
        }

        double panelAspect = (double) screenWidth / screenHeight;
        double left = 0.0;
        double top = 0.0;
        if (videoAspect > panelAspect) {
            top = (1.0 - panelAspect / videoAspect) / 2.0;
        } else if (videoAspect < panelAspect) {
            left = (1.0 - videoAspect / panelAspect) / 2.0;
        }
        return left + "," + top + "," + (1.0 - left) + "," + (1.0 - top);
    }
}
