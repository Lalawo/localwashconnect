package vn.localwashconnect.kiosk.core;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * Cổng nhận biển số ngay trên màn hình: camera trong mạng nội bộ của trạm gửi thẳng tới đây (CAM-01).
 * Máy chủ HTTP tối giản: mỗi kết nối một yêu cầu, giới hạn dung lượng và thời gian để một thiết bị hỏng không làm treo kiosk.
 */
public final class PlateServer {
    public interface Handler { void onMessage(String fromIp, String path, String query, byte[] body); }

    static final int MAX_BODY = 8 * 1024 * 1024, MAX_LINE = 16 * 1024, MAX_HEADERS = 100, READ_TIMEOUT_MS = 8000;
    static final long MAX_REQUEST_MS = 20_000;

    private final int port;
    private final Handler handler;
    private final KioskLog log;
    private final ThreadPoolExecutor pool = new ThreadPoolExecutor(3, 3, 30, TimeUnit.SECONDS, new ArrayBlockingQueue<>(16),
        r -> { Thread t = new Thread(r, "camera-http"); t.setDaemon(true); return t; }, new ThreadPoolExecutor.AbortPolicy());
    private volatile ServerSocket server;
    private volatile String error;

    public PlateServer(int port, Handler handler, KioskLog log) { this.port = port; this.handler = handler; this.log = log; }

    /** Cổng đang nghe, 0 nếu không mở được. */
    public int port() { ServerSocket s = server; return s == null ? 0 : s.getLocalPort(); }
    public String error() { return error; }

    public void start() {
        try {
            ServerSocket s = new ServerSocket();
            s.setReuseAddress(true);
            s.bind(new InetSocketAddress(port), 16);
            server = s;
        } catch (IOException e) {
            error = "Không mở được cổng " + port + " để nhận biển số: " + e.getMessage();
            log.warn(error);
            return;
        }
        Thread t = new Thread(this::acceptLoop, "camera-accept");
        t.setDaemon(true);
        t.start();
    }

    public void stop() {
        ServerSocket s = server;
        server = null;
        if (s != null) try { s.close(); } catch (IOException ignored) { }
        pool.shutdownNow();
    }

    private void acceptLoop() {
        ServerSocket s = server;
        while (s != null && !s.isClosed()) {
            Socket c = null;
            try {
                c = s.accept();
                final Socket fc = c;
                pool.execute(() -> serve(fc));
            } catch (java.util.concurrent.RejectedExecutionException e) {
                close(c);
            } catch (IOException e) {
                if (s.isClosed()) return;
                try { Thread.sleep(200); } catch (InterruptedException i) { return; }
            }
        }
    }

    private static void close(Socket c) { if (c != null) try { c.close(); } catch (IOException ignored) { } }

    private static final class TooLarge extends IOException { TooLarge() { super("quá lớn"); } }

    private void serve(Socket c) {
        try {
            c.setSoTimeout(READ_TIMEOUT_MS);
            long deadline = System.nanoTime() + MAX_REQUEST_MS * 1_000_000L;
            InputStream in = new BufferedInputStream(c.getInputStream(), 16384);
            OutputStream out = c.getOutputStream();
            String[] req = line(in).split(" ");
            if (req.length < 2) return;
            long length = 0;
            boolean chunked = false, expect = false;
            for (int i = 0; ; i++) {
                String h = line(in);
                if (h.isEmpty()) break;
                if (i >= MAX_HEADERS) throw new TooLarge();
                int colon = h.indexOf(':');
                if (colon < 0) continue;
                String k = h.substring(0, colon).trim().toLowerCase(java.util.Locale.ROOT), v = h.substring(colon + 1).trim();
                if (k.equals("content-length")) length = Long.parseLong(v);
                else if (k.equals("transfer-encoding")) chunked = v.toLowerCase(java.util.Locale.ROOT).contains("chunked");
                else if (k.equals("expect")) expect = v.toLowerCase(java.util.Locale.ROOT).contains("100-continue");
            }
            if (length < 0 || length > MAX_BODY) { reply(out, 413, "text/plain", "too large"); return; }
            if (expect) { out.write("HTTP/1.1 100 Continue\r\n\r\n".getBytes(StandardCharsets.US_ASCII)); out.flush(); }
            byte[] body = chunked ? chunks(in, deadline) : read(in, (int) length, deadline);
            String target = req[1];
            int q = target.indexOf('?');
            String path = q < 0 ? target : target.substring(0, q), query = q < 0 ? "" : target.substring(q + 1);
            try { handler.onMessage(c.getInetAddress().getHostAddress(), path, query, body); }
            catch (RuntimeException e) { log.error("Lỗi đọc bản tin camera", e); }
            // Dahua gửi lại mãi nếu không nhận được đúng câu này. Các hãng khác chỉ cần mã 200.
            if (path.startsWith("/NotificationInfo")) reply(out, 200, "application/json", "{\"Result\": true}");
            else reply(out, 200, "text/plain", "OK");
        } catch (TooLarge e) {
            try { reply(c.getOutputStream(), 413, "text/plain", "too large"); } catch (IOException ignored) { }
        } catch (IOException | NumberFormatException e) {
            log.warn("Kết nối camera bị ngắt: " + e.getMessage());
        } finally {
            close(c);
        }
    }

    private static void reply(OutputStream out, int code, String type, String text) throws IOException {
        byte[] b = text.getBytes(StandardCharsets.UTF_8);
        out.write(("HTTP/1.1 " + code + (code == 200 ? " OK" : " Payload Too Large") + "\r\nContent-Type: " + type + "\r\nContent-Length: " + b.length
            + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.write(b);
        out.flush();
    }

    private static String line(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int ch;
        while ((ch = in.read()) >= 0 && ch != '\n') { if (ch != '\r') b.write(ch); if (b.size() > MAX_LINE) throw new TooLarge(); }
        if (ch < 0 && b.size() == 0) throw new IOException("camera đóng kết nối");
        return b.toString("ISO-8859-1");
    }

    private static byte[] read(InputStream in, int n, long deadline) throws IOException {
        byte[] b = new byte[n];
        int at = 0;
        while (at < n) {
            int r = in.read(b, at, n - at);
            if (r < 0) throw new IOException("bản tin bị cắt ngang");
            at += r;
            if (System.nanoTime() - deadline > 0) throw new IOException("gửi quá chậm");
        }
        return b;
    }

    private static byte[] chunks(InputStream in, long deadline) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        while (true) {
            long n = Long.parseLong(line(in).split(";")[0].trim(), 16);
            if (n < 0 || b.size() + n > MAX_BODY) throw new TooLarge();
            if (n == 0) return b.toByteArray();
            b.write(read(in, (int) n, deadline));
            line(in);
        }
    }
}
