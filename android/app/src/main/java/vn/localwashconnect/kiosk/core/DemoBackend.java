package vn.localwashconnect.kiosk.core;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;

/**
 * Máy chủ GIẢ chạy trong ứng dụng, chỉ dùng ở CHẾ ĐỘ THỬ (địa chỉ máy chủ = "demo").
 * Tiền "về" chỉ khi bấm nút giả lập trên màn hình có nhãn CHẾ ĐỘ THỬ; không bao giờ dùng với máy chủ thật.
 */
public final class DemoBackend implements Backend {
    private final Map<String, JSONObject> visits = new HashMap<>();
    private int nextId = 1001;
    private boolean saleEnabled = true;
    /** Thời gian hiệu lực mã QR (giây). */
    public int qrSeconds = 240;

    private JSONObject detection;
    private final java.util.ArrayDeque<JSONObject> commands = new java.util.ArrayDeque<>();
    public boolean anprSupported = true;
    public JSONObject lastCreateBody;

    @Override public boolean isDemo() { return true; }

    /** CHẾ ĐỘ THỬ: giả lập camera vừa đọc được một biển số ở làn này. */
    public synchronized void simulateDetection(String plate, String customerName) {
        try {
            detection = new JSONObject().put("eventId", java.util.UUID.randomUUID().toString()).put("plateNumber", plate)
                .put("displayPlate", plate).put("confidence", 96).put("capturedAt", iso(System.currentTimeMillis()))
                .put("direction", "entry").put("needsConfirmation", false);
            if (customerName != null) detection.put("customer", new JSONObject().put("id", 1).put("displayName", customerName).put("tier", "member"));
        } catch (JSONException ignored) { }
    }

    @Override public synchronized JSONObject getLatestPlate(int maxAgeSeconds) throws ApiException {
        if (!anprSupported) throw new ApiException("Not found", 404, "NOT_FOUND");
        return detection;
    }

    /** CHẾ ĐỘ THỬ: giả lập quản trị viên gửi lệnh từ xa. */
    public synchronized void queueCommand(String id, String type) {
        try { commands.add(new JSONObject().put("id", id).put("type", type).put("expiresAt", iso(System.currentTimeMillis() + 300_000))); }
        catch (JSONException ignored) { }
    }
    public final java.util.List<String> acks = java.util.Collections.synchronizedList(new java.util.ArrayList<>());

    private static String iso(long epochMs) { return Instant.ofEpochMilli(epochMs).toString(); }

    private static JSONObject pkg(String id, String name, int price, int dur, int prog, String... steps) throws JSONException {
        JSONArray st = new JSONArray();
        for (String s : steps) st.put(s);
        JSONArray opts = new JSONArray()
            .put(new JSONObject().put("code", "UNDERBODY").put("name", "Rửa gầm").put("price", 20000).put("bit", 0))
            .put(new JSONObject().put("code", "EXTRA_DRY").put("name", "Sấy kỹ").put("price", 15000).put("bit", 1));
        return new JSONObject().put("id", id).put("name", name).put("price", price).put("vehicleType", "car")
            .put("durationSeconds", dur).put("programId", prog).put("steps", st).put("options", opts);
    }

    @Override public synchronized JSONObject getConfig(String currentVersion) throws ApiException {
        try {
            if ("demo-1".equals(currentVersion)) return null;
            JSONArray packages = new JSONArray()
                .put(pkg("BASIC", "Cơ bản", 50000, 170, 1, "Xịt nước áp lực", "Chà rửa", "Xả sạch", "Sấy khô"))
                .put(pkg("STANDARD", "Tiêu chuẩn", 70000, 220, 2, "Xịt nước áp lực", "Phun bọt", "Chà rửa", "Xả sạch", "Sấy khô"))
                .put(pkg("PREMIUM", "Cao cấp", 90000, 270, 3, "Xịt nước áp lực", "Phun bọt", "Chà rửa", "Xả sạch", "Phủ wax", "Sấy khô"))
                .put(pkg("PREMIUM_WAX", "Cao cấp + phủ wax", 120000, 330, 4, "Xịt nước áp lực", "Phun bọt", "Chà rửa kỹ", "Xả sạch", "Phủ wax bóng", "Sấy khô"));
            return new JSONObject()
                .put("configVersion", "demo-1").put("serverTime", iso(System.currentTimeMillis()))
                .put("saleEnabled", saleEnabled)
                .put("device", new JSONObject().put("id", 1).put("name", "Kiosk thử"))
                .put("bay", new JSONObject().put("id", 1).put("name", "Làn 1").put("type", "AUTOMATIC_BAY"))
                .put("location", new JSONObject().put("id", 1).put("name", "Trạm thử Washconnect").put("hotline", "1900 0000"))
                .put("packages", packages)
                .put("payment", new JSONObject()
                    .put("methods", new JSONArray().put("vietqr").put("momo").put("zalopay").put("vnpay"))
                    .put("qrExpiresSeconds", qrSeconds).put("autoConfirm", true)
                    .put("bankAccount", new JSONObject().put("bankBin", "000000").put("bankName", "Ngân hàng mẫu (chế độ thử)")
                        .put("accountNumber", "0000000000").put("accountName", "TRAM THU WASHCONNECT")));
        } catch (JSONException e) { throw new ApiException(e.getMessage(), 500, null); }
    }

    @Override public JSONObject heartbeat(JSONObject body) throws ApiException {
        try {
            return new JSONObject().put("serverTime", iso(System.currentTimeMillis())).put("configVersion", "demo-1")
                .put("pendingCommands", 0).put("saleEnabled", saleEnabled);
        } catch (JSONException e) { throw new ApiException(e.getMessage(), 500, null); }
    }

    /** Chữ nằm trong mã QR ở chế độ thử: KHÔNG phải mã chuyển khoản, quét bằng app ngân hàng sẽ không ra lệnh trả tiền. */
    public static final String DEMO_QR_PREFIX = "CHE DO THU - KHONG PHAI MA THANH TOAN";

    private JSONObject qr(String method, String visitId, int amount, long expires) throws JSONException {
        String content = "WC" + visitId;
        String qr = DEMO_QR_PREFIX + " | " + method.toUpperCase() + " | " + content + " | " + amount + " VND";
        return new JSONObject().put("method", method).put("transferContent", content).put("amount", amount)
            .put("qrString", qr).put("expiresAt", iso(expires)).put("bankName", "Ngân hàng mẫu (chế độ thử)")
            .put("accountNumber", "0000000000").put("accountName", "TRAM THU WASHCONNECT");
    }

    @Override public synchronized JSONObject createVisit(JSONObject body, String key) throws ApiException {
        try {
            for (JSONObject v : visits.values()) if (key.equals(v.optString("_key"))) return v;
            lastCreateBody = body;
            if (!saleEnabled) throw new ApiException("Trạm đang tạm ngưng bán", 409, "SALES_DISABLED");
            if (body.has("anprEventId")) detection = null; // biển số đã gắn với lượt
            String id = Integer.toString(nextId++);
            int amount = body.getInt("expectedAmount");
            long expires = System.currentTimeMillis() + qrSeconds * 1000L;
            JSONObject v = new JSONObject().put("_key", key).put("id", id).put("code", "WC" + id).put("status", "waiting")
                .put("washMode", "automatic").put("packageId", body.optString("packageId"))
                .put("order", new JSONObject().put("id", id).put("amount", amount).put("paymentStatus", "unpaid"))
                .put("payment", qr("vietqr", id, amount, expires)).put("createdAt", iso(System.currentTimeMillis()))
                .put("_expires", expires);
            visits.put(id, v);
            return v;
        } catch (JSONException e) { throw new ApiException(e.getMessage(), 422, "INVALID"); }
    }

    private JSONObject find(String id) throws ApiException {
        JSONObject v = visits.get(id);
        if (v == null) throw new ApiException("Không tìm thấy lượt", 404, "NOT_FOUND");
        return v;
    }

    public synchronized String lastVisitId() { return Integer.toString(nextId - 1); }

    @Override public synchronized JSONObject getVisit(String id) throws ApiException { return find(id); }

    @Override public synchronized JSONObject createPaymentIntent(String id, String method, String key) throws ApiException {
        JSONObject v = find(id);
        try {
            JSONObject p = qr(method, id, v.getJSONObject("order").getInt("amount"), v.getLong("_expires"));
            v.put("payment", p);
            return p;
        } catch (JSONException e) { throw new ApiException(e.getMessage(), 500, null); }
    }

    @Override public synchronized JSONObject getPayment(String id) throws ApiException {
        JSONObject v = find(id);
        try {
            JSONObject o = v.getJSONObject("order");
            return new JSONObject().put("visitId", id).put("visitStatus", v.getString("status"))
                .put("paymentStatus", o.getString("paymentStatus")).put("paidAmount", o.optInt("paidAmount", 0))
                .put("paidMethod", o.optString("paidMethod", null)).put("expiresAt", iso(v.getLong("_expires")));
        } catch (JSONException e) { throw new ApiException(e.getMessage(), 500, null); }
    }

    @Override public synchronized JSONObject cancelVisit(String id, String reason, String key) throws ApiException {
        JSONObject v = find(id);
        try {
            if ("paid".equals(v.getJSONObject("order").getString("paymentStatus")))
                throw new ApiException("Lượt đã trả tiền", 409, "ALREADY_PAID");
            v.put("status", "cancelled");
            return v;
        } catch (JSONException e) { throw new ApiException(e.getMessage(), 500, null); }
    }

    /** CHẾ ĐỘ THỬ: giả lập cổng thanh toán báo tiền về (giống webhook SePay/Casso/ví gọi vào máy chủ). */
    public synchronized boolean simulatePayment(String id) {
        JSONObject v = visits.get(id);
        if (v == null) return false;
        try {
            if (!"waiting".equals(v.getString("status"))) return false;
            JSONObject o = v.getJSONObject("order");
            o.put("paymentStatus", "paid").put("paidAmount", o.getInt("amount"))
             .put("paidMethod", v.getJSONObject("payment").optString("method", "vietqr"));
            return true;
        } catch (JSONException e) { return false; }
    }

    @Override public JSONArray postEvents(JSONArray events) {
        JSONArray r = new JSONArray();
        for (int i = 0; i < events.length(); i++) {
            JSONObject e = events.optJSONObject(i);
            try {
                if ("wash.started".equals(e.optString("type"))) setStatus(e.optString("visitId"), "washing");
                if (e.optString("type").matches("wash\\.(completed|faulted|abandoned)")) setStatus(e.optString("visitId"), "exited");
                r.put(new JSONObject().put("eventId", e.optString("eventId")).put("status", "accepted"));
            } catch (JSONException ignored) { }
        }
        return r;
    }

    private synchronized void setStatus(String id, String s) throws JSONException {
        JSONObject v = visits.get(id);
        if (v != null) v.put("status", s);
    }

    @Override public synchronized JSONArray listCommands() {
        JSONArray a = new JSONArray();
        while (!commands.isEmpty()) a.put(commands.poll());
        return a;
    }
    @Override public void ackCommand(String id, String status, String message) { acks.add(id + ":" + status); }
}
