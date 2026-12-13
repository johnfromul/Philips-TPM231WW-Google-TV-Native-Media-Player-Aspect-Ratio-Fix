package org.philips.oled909;

import java.io.*;
import java.util.Arrays;
import static java.nio.charset.StandardCharsets.US_ASCII;

public class DlnaReaderTest {
    interface Factory { Reader createDataSource(); }
    interface Reader {
        long open(Spec s) throws IOException;
        int read(byte[] b,int off,int len) throws IOException;
        String getUri();
        void close();
    }
    public static class Spec {
        public long position, length;
        public String uri = "test";
        Spec(long p,long n) { position=p; length=n; }
    }
    public static class Source {
        byte[] data = new byte[150003];
        public long getSize() { return data.length; }
        public int readAt(long p,byte[] b,int n) {
            assert p != data.length-1;
            n=Math.min(n,32768);
            System.arraycopy(data,(int)p,b,0,n);
            return n;
        }
    }
    static byte[] join(byte[]... parts) {
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        for(byte[] b:parts) out.write(b,0,b.length);
        return out.toByteArray();
    }
    static byte[] bytes(int... nums) {
        byte[] b=new byte[nums.length];
        for(int i=0;i<b.length;i++) b[i]=(byte)nums[i];
        return b;
    }
    static byte[] elem(int id,byte[] b) {
        assert b.length<127;
        return join(id>255?bytes(id>>8,id):bytes(id),bytes(128+b.length),b);
    }
    static byte[] track(String codec,byte[] extra) {
        return elem(0xae,join(elem(0x86,codec.getBytes(US_ASCII)),extra));
    }
    static byte[] mkv(int profile,String second) {
        byte[] dv=elem(0x41e4,join(elem(0x41e7,"dvvC".getBytes(US_ASCII)),elem(0x41ed,bytes(1,0,profile<<1,53,16))));
        byte[] empty=new byte[0];
        byte[] tracks=join(track("V_MPEGH/ISO/HEVC",dv),track("A_TRUEHD",empty),track(second,empty),
            track("S_HDMV/PGS",elem(0x6d80,bytes(0x62,0x40,0x83,0x50,0x34,0x80))));
        return join(bytes(0x18,0x53,0x80,0x67,0xff,0x16,0x54,0xae,0x6b,128+tracks.length),tracks);
    }
    public static void main(String[] args) throws Exception {
        byte[] h=mkv(8,"A_TRUEHD");
        for(int i=0;i<h.length;i++) assert !new DlnaReader.Header(h).supported(i);
        assert !new DlnaReader.Header(mkv(5,"A_TRUEHD")).supported(h.length);
        for (String codec : new String[]{"A_AC3", "A_EAC3"}) {
            byte[] mixed = mkv(8, codec);
            assert new DlnaReader.Header(mixed).supported(mixed.length);
            assert !new DlnaReader.Header(mixed).supported(mixed.length - 1);
        }
        byte[] other = mkv(8, "A_AAC");
        assert !new DlnaReader.Header(other).supported(other.length);
        Source s=new Source();
        assert DlnaReader.factory(s,Factory.class)==null;
        for(int i=0;i<s.data.length;i++) s.data[i]=(byte)(i*19);
        System.arraycopy(h,0,s.data,0,h.length);
        Reader r=((Factory)DlnaReader.factory(s,Factory.class)).createDataSource();
        for(Spec spec:new Spec[]{new Spec(0,-1),new Spec(150002,-1),new Spec(101,65537),new Spec(150003,1)}) {
            int n=(int)Math.min(s.data.length-spec.position,spec.length<0?Long.MAX_VALUE:spec.length);
            assert r.open(spec)==n && r.getUri().equals("test");
            byte[] b=new byte[n+2];
            int p=0,k;
            while((k=r.read(b,p+1,Math.min(991,n+1-p)))!=-1) {assert k>0; p+=k;}
            assert p==n && r.read(b,0,0)==0;
            assert Arrays.equals(Arrays.copyOfRange(b,1,n+1),Arrays.copyOfRange(s.data,(int)spec.position,(int)spec.position+n));
            r.close();
            assert r.getUri()==null;
        }
        System.out.println("DLNA header, fallback, short reads, seek, reopen and EOF passed");
    }
}
