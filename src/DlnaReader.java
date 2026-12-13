package org.philips.oled909;

import java.io.IOException;
import java.lang.reflect.*;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.*;

/** Adapt the existing Philips DMP connection to the bundled ExoPlayer reader.
 * The Philips wrapper owns and closes the connection. Exo closes its cursor
 * on every index seek, so closing the connection here would break playback. */
public final class DlnaReader {
    private static final int BLOCK = 65536;
    private final Object input;
    private final Method read, size;

    private DlnaReader(Object input) throws ReflectiveOperationException {
        this.input = input;
        read = input.getClass().getMethod("readAt", long.class, byte[].class, int.class);
        size = input.getClass().getMethod("getSize");
    }

    public static Object factory(Object input, Class<?> factory) throws ReflectiveOperationException {
        DlnaReader source = new DlnaReader(input);
        // Bound the wait on slow NAS devices. Unknown layouts use the stock path.
        FutureTask<Boolean> probe = new FutureTask<>(source::eligible);
        Thread worker = new Thread(probe, "Philips-MKV-header");
        worker.setDaemon(true);
        worker.start();
        try {
            if (!probe.get(1500, TimeUnit.MILLISECONDS)) return null;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return null;
        } catch (ExecutionException | TimeoutException e) {
            return null;
        }
        return wrap(factory, (proxy, method, args) -> {
            if (method.getName().equals("createDataSource"))
                return wrap(method.getReturnType(), source.new Cursor());
            return identity(proxy, method, args);
        });
    }

    private static Object wrap(Class<?> type, InvocationHandler handler) {
        return Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[]{type}, handler);
    }

    private static Object identity(Object proxy, Method m, Object[] args) {
        switch (m.getName()) {
            case "equals": return proxy == args[0];
            case "hashCode": return System.identityHashCode(proxy);
            case "toString": return "Philips DLNA MKV";
            default: throw new UnsupportedOperationException(m.getName());
        }
    }

    private boolean eligible() throws ReflectiveOperationException {
        long length = (long) size.invoke(input);
        if (length <= 0) return false;
        byte[] header = new byte[(int)Math.min(BLOCK, length)];
        int n = (int) read.invoke(input, 0L, header, header.length);
        return n > 0 && new Header(header).supported(n);
    }

    // Inspect only the EBML Tracks element. Never search arbitrary payload
    // bytes for codec names or fetch the cues just to choose a reader.
    static final class Header {
        final byte[] bytes;
        int pos;
        Header(byte[] bytes) { this.bytes = bytes; }

        long vint(boolean id, int end) {
            if (pos >= end) throw new IllegalArgumentException();
            int first = bytes[pos++] & 255;
            int extra = Integer.numberOfLeadingZeros(first) - 24;
            if (extra > (id ? 3 : 7) || extra > end-pos) throw new IllegalArgumentException();
            long value = id ? first : first & (127 >> extra);
            while (extra-- > 0) value = (value << 8) | (bytes[pos++] & 255);
            return value;
        }

        boolean supported(int end) {
            try {
                boolean segment = false;
                while (pos < end) {
                    long id = vint(true,end), length = vint(false,end);
                    if (id == 0x18538067 && !segment) {
                        segment = true;
                        end = (int)Math.min(end, pos+length);
                        continue;
                    }
                    if (length > end-pos) return false;
                    if (segment && id == 0x1654ae6b) return tracks(pos+(int)length);
                    pos += (int)length;
                }
            } catch (IllegalArgumentException malformed) { return false; }
            return false;
        }

        boolean hdrBase(int end) {
            boolean type = false, profile = false;
            while (pos < end) {
                long id = vint(true,end), n = vint(false,end);
                if (n > end-pos) return false;
                if (id == 0x41e7 && n == 4) {
                    String tag = new String(bytes,pos,4,StandardCharsets.US_ASCII);
                    type = tag.equals("dvvC") || tag.equals("dvcC");
                }
                if (id == 0x41ed && n >= 5)
                    profile = ((bytes[pos+2]&255)>>1)==8 && ((bytes[pos+4]&255)>>4)==1;
                pos += (int)n;
            }
            return type && profile;
        }

        boolean tracks(int end) {
            int video = 0, trueHd = 0;
            boolean hasDolbyDigital = false;
            while (pos < end) {
                long id = vint(true,end), length = vint(false,end);
                if (length > end-pos) return false;
                int next = pos+(int)length;
                if (id == 0xae) {
                    String codec = "";
                    boolean mapping = false, compressed = false;
                    while (pos < next) {
                        long field = vint(true,next), n = vint(false,next);
                        if (n > next-pos) return false;
                        if (field == 0x41e4) {
                            if (!hdrBase(pos+(int)n)) return false;
                            mapping = true;
                            continue;
                        }
                        if (field == 0x6d80) {
                            // Single default zlib ContentCompression, no encryption.
                            byte[] zlib = {0x62,0x40,(byte)0x83,0x50,0x34,(byte)0x80};
                            if (n != zlib.length) return false;
                            for (int i=0;i<n;i++) if (bytes[pos+i]!=zlib[i]) return false;
                            compressed = true;
                        }
                        if (field == 0x86) codec = new String(bytes,pos,(int)n,StandardCharsets.US_ASCII);
                        pos += (int)n;
                    }
                    if (mapping && !codec.equals("V_MPEGH/ISO/HEVC")) return false;
                    if (compressed && !codec.equals("S_HDMV/PGS")) return false;
                    switch (codec) {
                        case "V_MPEGH/ISO/HEVC": case "V_MPEG4/ISO/AVC": video++; break;
                        case "A_TRUEHD": trueHd++; break;
                        case "A_AC3": case "A_EAC3": hasDolbyDigital = true; break;
                        case "A_AAC": case "A_DTS":
                        case "S_TEXT/UTF8": case "S_TEXT/ASS": case "S_HDMV/PGS": break;
                        default: return false;
                    }
                }
                pos = next;
            }
            return video == 1 && (trueHd >= 2 || (trueHd == 1 && hasDolbyDigital));
        }
    }

    private final class Cursor implements InvocationHandler {
        final byte[] block = new byte[BLOCK];
        long position, end, length, start = -1;
        int valid;
        Object uri;

        public Object invoke(Object proxy, Method method, Object[] args) throws Throwable {
            try {
                switch (method.getName()) {
                    case "open":
                        Object spec = args[0];
                        Class<?> type = spec.getClass();
                        position = type.getField("position").getLong(spec);
                        long requested = type.getField("length").getLong(spec);
                        uri = type.getField("uri").get(spec);
                        length = (long)size.invoke(input);
                        if (position < 0 || position > length) throw new IOException("Invalid DLNA offset");
                        end = requested < 0 ? length : position + Math.min(requested,length-position);
                        return end-position;
                    case "read": return copy((byte[])args[0], (int)args[1], (int)args[2]);
                    case "getUri": return uri;
                    case "getResponseHeaders": return Collections.emptyMap();
                    case "addTransferListener": return null; // Philips already monitors network transfers.
                    case "close": uri = null; return null;
                    default: return identity(proxy,method,args);
                }
            } catch (ReflectiveOperationException e) {
                throw new IOException("Philips DLNA data source", e);
            }
        }

        int copy(byte[] dst, int offset, int count) throws ReflectiveOperationException, IOException {
            if (count == 0) return 0;
            if (position >= end) return -1;
            if (position < start || position >= start+valid) {
                // Philips reserves a read starting at the final byte for duration
                // metadata. Fetch that byte together with its predecessor.
                start = position == length-1 ? Math.max(0,position-1) : position;
                valid = 0;
                int n = (int)read.invoke(input,start,block,(int)Math.min(BLOCK,length-start));
                if (n <= position-start || n > BLOCK) throw new IOException("Short DLNA read at " + position);
                valid = n;
            }
            int index = (int)(position-start);
            int n = (int)Math.min(end-position,Math.min(count,valid-index));
            System.arraycopy(block,index,dst,offset,n);
            position += n;
            return n;
        }
    }
}
