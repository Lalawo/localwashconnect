package vn.localwashconnect.kiosk.core;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/** Gọi API WashConnect qua HTTPS, xác thực bằng khóa thiết bị (Bearer wcd_...). */
public final class HttpBackend implements Backend {
    private final String base;
    private final String token;
    private final String userAgent;
    private final int timeoutMs;

    public HttpBackend(String url, String deviceToken, String softwareVersion, int timeoutMs) {
        String b = url.trim().replaceAll("/+$", "");
        if (!b.endsWith("/api")) b += "/api";
        this.base = b;
        this.token = deviceToken == null ? "" : deviceToken.trim();
        this.userAgent = "localwashconnect-android/" + softwareVersion;
        this.timeoutMs = timeoutMs;
    }

    @Override public boolean isDemo() { return false; }

    private static String enc(String s) {
        try { return URLEncoder.encode(s, "UTF-8"); } catch (Exception e) { return s; }
    }

    private static final class Resp { int status; String body; String etag; }

    private Resp call(String method, String path, Object body, String idemKey, String ifNoneMatch) throws ApiException {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(base + path).openConnection();
            c.setRequestMethod(method);
            c.setConnectTimeout(timeoutMs);
            c.setReadTimeout(timeoutMs);
            c.setRequestProperty("Authorization", "Bearer " + token);
            c.setRequestProperty("Accept", "application/json");
            c.setRequestProperty("User-Agent", userAgent);
            if (idemKey != null) c.setRequestProperty("Idempotency-Key", idemKey);
            if (ifNoneMatch != null) c.setRequestProperty("If-None-Match", ifNoneMatch);
            if (body != null) {
                byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                c.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream os = c.getOutputStream()) { os.write(bytes); }
            }
            Resp r = new Resp();
            r.status = c.getResponseCode();
            r.etag = c.getHeaderField("ETag");
            InputStream is = r.status >= 400 ? c.getErrorStream() : (r.status == 304 ? null : c.getInputStream());
            r.body = is == null ? "" : readAll(is);
            if (r.status >= 400) throw toError(r);
            return r;
        } catch (ApiException e) {
            throw e;
        } catch (IOException e) {
            throw ApiException.network("Không kết nối được máy chủ: " + e.getMessage());
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String readAll(InputStream is) throws IOException {
        try (InputStream in = is) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
            return bo.toString("UTF-8");
        }
    }

    /** Hỗ trợ cả hai dạng lỗi: {error:{code,message}} và {error:"...", code:"..."}. */
    static ApiException toError(Resp r) {
        String msg = "Máy chủ trả lỗi " + r.status, code = null;
        try {
            JSONObject o = new JSONObject(r.body);
            Object e = o.opt("error");
            if (e instanceof JSONObject) {
                msg = ((JSONObject) e).optString("message", msg);
                code = ((JSONObject) e).optString("code", null);
            } else if (e instanceof String) {
                msg = (String) e;
                code = o.optString("code", null);
            }
        } catch (Exception ignored) { }
        return new ApiException(msg, r.status, code);
    }

    private static JSONObject obj(Resp r) throws ApiException {
        try { return r.body == null || r.body.isEmpty() ? new JSONObject() : new JSONObject(r.body); }
        catch (Exception e) { throw new ApiException("Phản hồi không phải JSON", r.status, "BAD_JSON"); }
    }

    @Override public JSONObject getConfig(String currentVersion) throws ApiException {
        Resp r = call("GET", "/device/config", null, null, currentVersion);
        return r.status == 304 ? null : obj(r);
    }
    @Override public JSONObject getLatestPlate(int maxAgeSeconds) throws ApiException {
        JSONObject r = obj(call("GET", "/device/anpr/latest?maxAgeSeconds=" + maxAgeSeconds, null, null, null));
        return r.isNull("detection") ? null : r.optJSONObject("detection");
    }
    @Override public JSONObject postPlateEvent(JSONObject body) throws ApiException {
        return obj(call("POST", "/device/anpr/events", body, null, null));
    }
    @Override public JSONObject heartbeat(JSONObject body) throws ApiException {
        return obj(call("POST", "/device/heartbeat", body, null, null));
    }
    @Override public JSONObject createVisit(JSONObject body, String key) throws ApiException {
        return obj(call("POST", "/device/visits", body, key, null));
    }
    @Override public JSONObject getVisit(String id) throws ApiException {
        return obj(call("GET", "/device/visits/" + enc(id), null, null, null));
    }
    @Override public JSONObject createPaymentIntent(String id, String method, String key) throws ApiException {
        return obj(call("POST", "/device/visits/" + enc(id) + "/payment-intents", intentBody(method), key, null));
    }
    @Override public JSONObject getPayment(String id) throws ApiException {
        return obj(call("GET", "/device/visits/" + enc(id) + "/payment", null, null, null));
    }
    @Override public JSONObject cancelVisit(String id, String reason, String key) throws ApiException {
        return obj(call("POST", "/device/visits/" + enc(id) + "/cancel", cancelBody(reason), key, null));
    }
    @Override public JSONArray postEvents(JSONArray events) throws ApiException {
        JSONObject r = obj(call("POST", "/device/events", eventsBody(events), null, null));
        JSONArray res = r.optJSONArray("results");
        return res == null ? new JSONArray() : res;
    }
    @Override public JSONArray listCommands() throws ApiException {
        JSONObject r = obj(call("GET", "/device/commands", null, null, null));
        JSONArray a = r.optJSONArray("commands");
        return a == null ? new JSONArray() : a;
    }
    @Override public void ackCommand(String id, String status, String message) throws ApiException {
        call("POST", "/device/commands/" + enc(id) + "/ack", ackBody(status, message), null, null);
    }

    // Thân yêu cầu dựng ở một chỗ, máy chủ giả dùng lại để kiểm thử hợp đồng thấy đúng cái sẽ gửi đi (ContractTest).
    static JSONObject intentBody(String method) { return J.o("method", method); }
    static JSONObject cancelBody(String reason) { return reason == null ? new JSONObject() : J.o("reason", reason); }
    static JSONObject eventsBody(JSONArray events) { return J.o("events", events); }
    static JSONObject ackBody(String status, String message) {
        JSONObject b = J.o("status", status);
        if (message != null) J.put(b, "message", message.length() > 500 ? message.substring(0, 500) : message);
        return b;
    }
}
