package vn.localwashconnect.kiosk.core;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** WashConnect giả nói HTTP thật ngay trong máy, để ứng dụng chạy đúng đường như ở trạm (HttpBackend). Mỗi khóa thiết bị một khoang. */
public final class FakeWashConnect {
    private final ServerSocket server;
    private final Map<String, DemoBackend> bays = new ConcurrentHashMap<>();

    public FakeWashConnect() throws IOException {
        server = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        Thread t = new Thread(() -> {
            while (!server.isClosed()) {
                try { Socket s = server.accept(); new Thread(() -> serve(s)).start(); } catch (IOException e) { return; }
            }
        });
        t.setDaemon(true);
        t.start();
    }

    public String url() { return "http://127.0.0.1:" + server.getLocalPort(); }

    public DemoBackend addBay(int no, String token) {
        DemoBackend b = new DemoBackend();
        b.bayId = no; b.bayName = "Khoang " + no;
        bays.put(token, b);
        return b;
    }

    private void serve(Socket s) {
        try (Socket c = s) {
            c.setSoTimeout(5000);
            InputStream in = new BufferedInputStream(c.getInputStream());
            String[] first = line(in).split(" ");
            String token = "", etag = null, key = "", h;
            int len = 0;
            while (!(h = line(in)).isEmpty()) {
                int i = h.indexOf(':');
                String n = h.substring(0, i).trim().toLowerCase(), v = h.substring(i + 1).trim();
                if (n.equals("authorization")) token = v.replace("Bearer ", "");
                if (n.equals("content-length")) len = Integer.parseInt(v);
                if (n.equals("if-none-match")) etag = v;
                if (n.equals("idempotency-key")) key = v;
            }
            byte[] body = new byte[len];
            for (int at = 0; at < len; ) { int n = in.read(body, at, len - at); if (n < 0) return; at += n; }
            JSONObject b = len == 0 ? new JSONObject() : new JSONObject(new String(body, StandardCharsets.UTF_8));
            int status = 200;
            JSONObject out;
            try {
                DemoBackend d = bays.get(token);
                if (d == null) throw new ApiException("Khóa thiết bị không đúng", 401, "UNAUTHORIZED");
                out = route(d, first[0] + " " + first[1].replaceFirst("^/api/device", "").replaceFirst("\\?.*", ""), b, key, etag);
                if (out == null) status = 304;
            } catch (ApiException e) { status = e.status; out = J.o("error", e.getMessage(), "code", e.code); }
            byte[] res = out == null ? new byte[0] : out.toString().getBytes(StandardCharsets.UTF_8);
            OutputStream o = c.getOutputStream();
            o.write(("HTTP/1.1 " + status + " X\r\nContent-Type: application/json\r\nContent-Length: " + res.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            o.write(res);
            o.flush();
        } catch (Exception ignored) { }
    }

    private static JSONObject route(DemoBackend d, String what, JSONObject b, String key, String etag) throws ApiException {
        String[] p = what.split("/");
        if (what.equals("GET /config")) return d.getConfig(etag);
        if (what.equals("POST /heartbeat")) return d.heartbeat(b);
        if (what.equals("POST /events")) return J.o("results", d.postEvents(b.optJSONArray("events")));
        if (what.equals("GET /commands")) return J.o("commands", new JSONArray());
        if (what.equals("GET /anpr/latest")) { JSONObject r = d.getLatestPlate(600); return J.o("detection", r == null ? JSONObject.NULL : r); }
        if (what.equals("POST /anpr/events")) return d.postPlateEvent(b);
        if (what.equals("POST /visits")) return d.createVisit(b, key);
        if (what.startsWith("GET /visits/")) return p.length == 3 ? d.getVisit(p[2]) : d.getPayment(p[2]);
        if (what.endsWith("/payment-intents")) return d.createPaymentIntent(p[2], b.optString("method"), key);
        if (what.endsWith("/cancel")) return d.cancelVisit(p[2], b.optString("reason", null), key);
        throw new ApiException("Không có " + what, 404, "NOT_FOUND");
    }

    private static String line(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int c;
        while ((c = in.read()) >= 0 && c != '\n') if (c != '\r') b.write(c);
        if (c < 0 && b.size() == 0) throw new IOException("đóng");
        return b.toString("UTF-8");
    }
}
