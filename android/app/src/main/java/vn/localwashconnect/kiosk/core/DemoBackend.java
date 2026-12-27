package vn.localwashconnect.kiosk.core;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Máy chủ GIẢ chạy trong ứng dụng, chỉ dùng ở CHẾ ĐỘ THỬ (địa chỉ máy chủ = "demo").
 * Tiền "về" chỉ khi bấm nút giả lập trên màn hình có nhãn CHẾ ĐỘ THỬ; không bao giờ dùng với máy chủ thật.
 *
 * Cấu hình thử có đủ hai hình thức (Tự rửa, Rửa tự động), quy trình và công đoạn theo đúng dạng dữ liệu
 * của WashConnect (specs/04-cau-truc-du-lieu.md), và tiền mặt theo cả hai cách.
 */
public final class DemoBackend implements Backend {
    private final Map<String, JSONObject> visits = new HashMap<>();
    private java.util.concurrent.atomic.AtomicInteger ids = new java.util.concurrent.atomic.AtomicInteger(1001);
    private int lastId = 1000;
    /** Trạm thử nhiều khoang: tên khoang, và hình thức duy nhất khoang này làm được (null = cả hai). */
    public volatile String bayName = "Khu rửa 1", onlyModel = null;
    private boolean saleEnabled = true;
    /** Thời gian hiệu lực mã QR (giây). */
    public int qrSeconds = 240;
    /** Nhân mọi số giây của công đoạn với hệ số này (kiểm thử dùng số nhỏ để chạy nhanh). */
    public volatile double stageScale = 1;
    /** Giả máy chủ đời cũ: cấu hình không có workflows, washModel hay tiền mặt. */
    public volatile boolean legacyConfig = false;
    /** Giả mất mạng: mọi lời gọi đều lỗi kết nối. */
    public volatile boolean offline = false;
    /** Tiền mặt trong cấu hình thử. */
    public volatile boolean cashMethod = true, cashStaff = true, cashAcceptor = true;
    private int configRevision = 1;
    private final Map<String, JSONObject> stageOverrides = new HashMap<>();

    private JSONObject detection;
    /**
     * Có hỏi thông tin chủ xe không (off, optional, required). Máy chủ thật mặc định "required" (Washconnect 4a72bcc).
     * null = giả máy chủ đời cũ, không có trường này.
     */
    public volatile String ownerInfo = "required";
    /** Kiểm thử: máy chủ từ chối mọi thông tin chủ xe (OWNER_INVALID). */
    public volatile boolean rejectOwner = false;
    /** Xe đã đăng ký: biển số (chỉ chữ và số) -> họ tên chủ xe. Biển 51K12345 là khách quen có sẵn để thử. */
    private Map<String, String> owners = new java.util.concurrent.ConcurrentHashMap<>();
    /** Loại xe của xe đã đăng ký (camera đọc biển thì máy chủ trả kèm). */
    private Map<String, String> vehicleTypesByPlate = new java.util.concurrent.ConcurrentHashMap<>();
    { owners.put("51K12345", "NGUYEN VAN AN"); vehicleTypesByPlate.put("51K12345", "car"); }
    private final java.util.ArrayDeque<JSONObject> commands = new java.util.ArrayDeque<>();
    public boolean anprSupported = true;
    public JSONObject lastCreateBody;
    /** Mọi sự kiện máy chủ giả đã nhận, theo thứ tự (để kiểm thử đối chiếu). */
    public final List<JSONObject> received = Collections.synchronizedList(new ArrayList<>());
    /** Tiền giấy báo về mà không gắn được với lượt nào đang chờ trả. */
    public volatile int unassignedCash = 0;
    /**
     * Kiểm thử hợp đồng: khác null thì ghi lại mọi yêu cầu kiosk gửi lên, dạng {op, body} (body đúng như HttpBackend sẽ gửi).
     * Mặc định tắt để kiosk chạy thử lâu không tốn bộ nhớ.
     */
    public volatile List<JSONObject> requestLog = null;
    /**
     * Giả máy chủ chỉ biết các loại sự kiện này (null = biết hết). Như máy chủ thật: một sự kiện lạ làm cả lô bị 400.
     */
    public volatile java.util.Set<String> knownEventTypes = null;

    public DemoBackend() { }

    /** Một trạm thử nhiều khoang: các khoang chung danh sách xe đã đăng ký và chung dãy mã lượt, như cùng một máy chủ. */
    public DemoBackend(DemoBackend sameStation) {
        ids = sameStation.ids; owners = sameStation.owners; vehicleTypesByPlate = sameStation.vehicleTypesByPlate;
    }

    /** Chế độ thử của ứng dụng: khách chưa có app vẫn rửa bình thường, không bắt điền họ tên (OWNER-02). */
    public DemoBackend walkIns() { ownerInfo = "optional"; return this; }

    private void record(String op, Object body) {
        List<JSONObject> l = requestLog;
        if (l == null) return;
        try {
            Object b = body instanceof JSONObject ? new JSONObject(body.toString()) : body instanceof JSONArray ? new JSONArray(body.toString()) : body;
            l.add(new JSONObject().put("op", op).put("body", b == null ? JSONObject.NULL : b));
        } catch (JSONException ignored) { }
    }

    @Override public boolean isDemo() { return true; }

    private void net() throws ApiException { if (offline) throw ApiException.network("Giả lập mất mạng"); }

    /** CHẾ ĐỘ THỬ: giả lập camera vừa đọc được một biển số ở làn này, với tên khách cho trước (null = chưa đăng ký). */
    public synchronized void simulateDetection(String plate, String customerName) {
        detect(plate, customerName, false);
    }

    /** CHẾ ĐỘ THỬ: camera đọc một biển số; khách quen hay xe lạ tra theo danh sách xe đã đăng ký của máy chủ giả. */
    public synchronized void simulateDetection(String plate, boolean needsConfirmation) {
        String owner = owners.get(plate);
        detect(plate, owner == null ? null : maskName(owner), needsConfirmation);
    }

    private void detect(String plate, String customerName, boolean needsConfirmation) {
        try {
            detection = new JSONObject().put("eventId", java.util.UUID.randomUUID().toString()).put("plateNumber", plate)
                .put("displayPlate", displayPlate(plate)).put("confidence", needsConfirmation ? 72 : 96)
                .put("capturedAt", iso(System.currentTimeMillis()))
                .put("direction", "entry").put("needsConfirmation", needsConfirmation)
                .put("vehicle", customerName == null ? JSONObject.NULL
                    : new JSONObject().put("id", 7).put("vehicleType", vehicleTypesByPlate.containsKey(plate) ? vehicleTypesByPlate.get(plate) : "car"))
                .put("customer", customerName == null ? JSONObject.NULL
                    : new JSONObject().put("id", "1").put("displayName", customerName).put("tier", "member").put("phoneMasked", "090****567"));
        } catch (JSONException ignored) { }
    }

    /** Họ tên chủ xe đã đăng ký với biển số này, hoặc null. */
    public synchronized String ownerOf(String plate) { return owners.get(plate); }
    /** Loại xe đã đăng ký với biển số này, hoặc null. */
    public synchronized String vehicleTypeOf(String plate) { return vehicleTypesByPlate.get(plate); }
    /** CHẾ ĐỘ THỬ: thêm một xe đã đăng ký (khách quen) với loại xe cho trước. */
    public synchronized void registerVehicle(String plate, String ownerName, String vehicleType) {
        owners.put(plate, ownerName);
        vehicleTypesByPlate.put(plate, vehicleType);
    }

    /** "NGUYEN VAN AN" -> "NGUYEN V. A." (giống máy chủ thật: kiosk không bao giờ thấy tên đầy đủ). */
    static String maskName(String name) {
        String[] w = name.trim().split("\\s+");
        StringBuilder b = new StringBuilder(w[0]);
        for (int i = 1; i < w.length; i++) if (!w[i].isEmpty()) b.append(' ').append(Character.toUpperCase(w[i].charAt(0))).append('.');
        return b.toString();
    }

    /** "51K12345" -> "51K-123.45", "30A9999" -> "30A-9999" (như máy chủ thật). */
    static String displayPlate(String key) {
        return key == null ? null : PlateText.display(key);
    }

    @Override public synchronized JSONObject getLatestPlate(int maxAgeSeconds) throws ApiException {
        net();
        if (!anprSupported) throw new ApiException("Not found", 404, "NOT_FOUND");
        try { record("anprLatest", new JSONObject().put("maxAgeSeconds", maxAgeSeconds)); } catch (JSONException ignored) { }
        return detection;
    }

    /** Như máy chủ thật: cùng externalEventId thì trả lại lần đọc cũ, độ chắc chắn dưới 90 thì cần khách xác nhận. */
    @Override public synchronized JSONObject postPlateEvent(JSONObject body) throws ApiException {
        net();
        if (!anprSupported) throw new ApiException("Not found", 404, "NOT_FOUND");
        record("anprEvent", body);
        String ext = body.optString("externalEventId");
        JSONObject have = plateEvents.get(ext);
        if (have != null) return J.copy(have);
        String plate = PlateText.key(body.optString("rawPlate"));
        int conf = body.optInt("confidence");
        simulateDetection(plate, conf < 90);
        J.put(detection, "confidence", conf);
        J.put(detection, "capturedAt", body.optString("capturedAt"));
        plateEvents.put(ext, J.copy(detection));
        return J.copy(detection);
    }
    private final Map<String, JSONObject> plateEvents = new HashMap<>();

    /** CHẾ ĐỘ THỬ: giả lập quản trị viên gửi lệnh từ xa. */
    public synchronized void queueCommand(String id, String type) {
        try { commands.add(new JSONObject().put("id", id).put("type", type).put("expiresAt", iso(System.currentTimeMillis() + 300_000))); }
        catch (JSONException ignored) { }
    }
    public final java.util.List<String> acks = java.util.Collections.synchronizedList(new java.util.ArrayList<>());

    private static String iso(long epochMs) { return Instant.ofEpochMilli(epochMs).toString(); }

    // ------------------------------------------------------------------
    // Cấu hình thử
    // ------------------------------------------------------------------
    private String configVersion() { return "demo-" + configRevision + (legacyConfig ? "-legacy" : ""); }

    /**
     * Loại xe trạm phục vụ, như cấu hình kiosk.vehicleTypes của máy chủ thật (mặc định chỉ ô tô). Mỗi loại xe có bảng giá riêng:
     * xe máy chỉ có tự rửa, giá thấp hơn; xe tải, xe khách giá cao hơn.
     */
    private java.util.List<String> vehicleTypes = java.util.Collections.singletonList("car");
    public synchronized void setVehicleTypes(String... types) {
        vehicleTypes = java.util.Arrays.asList(types.length == 0 ? new String[]{"car"} : types);
        configRevision++;
    }

    /** CHẾ ĐỘ THỬ: giả lập quản trị viên đổi tên và số giây một công đoạn trên WashConnect. */
    public synchronized void setStage(String workflowCode, int sequenceNo, String name, double seconds) {
        stageOverrides.put(workflowCode + "#" + sequenceNo, J.o("stageName", name, "targetSeconds", seconds));
        configRevision++;
    }

    /** CHẾ ĐỘ THỬ: thêm một công đoạn dùng chức năng tùy ý vào cuối một quy trình (kiểm thử CFG-04). */
    public synchronized void setStageFunction(String workflowCode, int sequenceNo, String function) {
        JSONObject o = stageOverrides.get(workflowCode + "#" + sequenceNo);
        if (o == null) { o = new JSONObject(); stageOverrides.put(workflowCode + "#" + sequenceNo, o); }
        J.put(o, "deviceFunction", function);
        configRevision++;
    }

    /** CHẾ ĐỘ THỬ: đổi một trường bất kỳ của một công đoạn (ví dụ overtimeLimitSeconds), như quản trị viên sửa cấu hình. */
    public synchronized void setStageField(String workflowCode, int sequenceNo, String field, Object value) {
        JSONObject o = stageOverrides.get(workflowCode + "#" + sequenceNo);
        if (o == null) { o = new JSONObject(); stageOverrides.put(workflowCode + "#" + sequenceNo, o); }
        J.put(o, field, value);
        configRevision++;
    }

    private JSONObject st(String wf, int seq, String code, String name, String control, String fn, double sec, double min, double warn,
                          boolean autoComplete, String by, boolean pause, String action, Double limit) throws JSONException {
        JSONObject s = new JSONObject().put("sequenceNo", seq).put("stageCode", code).put("stageName", name).put("controlType", control)
            .put("deviceFunction", fn == null ? JSONObject.NULL : fn)
            .put("targetSeconds", scaled(sec)).put("minSeconds", scaled(min)).put("warningBeforeSeconds", scaled(warn))
            .put("autoAdvance", true).put("autoComplete", autoComplete).put("confirmationBy", by).put("pauseAllowed", pause)
            .put("timeoutAction", action).put("overtimeLimitSeconds", limit == null ? JSONObject.NULL : (Object) scaled(limit));
        JSONObject o = stageOverrides.get(wf + "#" + seq);
        // Không dùng JSONObject.getNames: bản org.json có sẵn trong Android không có hàm này.
        if (o != null) for (java.util.Iterator<String> it = o.keys(); it.hasNext(); ) { String k = it.next(); s.put(k, o.get(k)); }
        return s;
    }

    /** Số giây sau khi nhân hệ số: giữ số nguyên khi chạy thật, cho phép số lẻ khi kiểm thử chạy nhanh. */
    private Object scaled(double seconds) {
        double v = seconds * stageScale;
        return stageScale == 1 ? (Object) (int) Math.round(v) : (Object) (Math.round(v * 1000) / 1000.0);
    }

    private JSONObject selfWorkflow(String code, String name, boolean isDefault, double rinse, double foam, double brush, double fin) throws JSONException {
        JSONArray stages = new JSONArray()
            .put(st(code, 1, "PRE_RINSE", "Xịt nước", "TIMER_DEVICE", "WATER", rinse, 10, 5, true, "any", true, "advance", null))
            .put(st(code, 2, "FOAM", "Xịt xà phòng", "TIMER_DEVICE", "FOAM", foam, 10, 5, true, "any", true, "advance", null))
            .put(st(code, 3, "BRUSH_WASH", "Tự lấy cọ chà rửa", "MANUAL", null, brush, 0, 10, false, "customer", false, "advance", 300.0))
            .put(st(code, 4, "FINAL_RINSE", "Xịt nước lần cuối", "TIMER_DEVICE", "WATER", fin, 10, 5, true, "any", true, "advance", null))
            .put(st(code, 5, "COMPLETION_CHECK", "Xác nhận hoàn thành", "MANUAL", null, 10, 0, 0, false, "any", false, "advance", 120.0));
        return workflow(code, name, "SELF_WASH", isDefault, stages);
    }

    private JSONObject autoWorkflow(String code, String name, boolean isDefault, double foam, double brush, double fin, boolean premium) throws JSONException {
        JSONArray stages = new JSONArray();
        int n = 1;
        stages.put(st(code, n++, "VEHICLE_POSITIONING", "Đưa xe vào vị trí", "DEVICE", null, 30, 0, 0, false, "any", false, "wait", null));
        stages.put(st(code, n++, "PRE_RINSE", "Xịt nước", "TIMER_DEVICE", "WATER", 20, 0, 0, false, "any", false, "wait", null));
        stages.put(st(code, n++, "FOAM", "Xịt xà phòng", "TIMER_DEVICE", "FOAM", foam, 0, 0, false, "any", false, "wait", null));
        stages.put(st(code, n++, "ROTATING_BRUSH", "Chổi quay", "DEVICE", "BRUSH", brush, 0, 0, false, "any", false, "wait", null));
        stages.put(st(code, n++, "FINAL_RINSE", "Xịt nước lần cuối", "TIMER_DEVICE", "WATER", fin, 0, 0, false, "any", false, "wait", null));
        if (premium) {
            stages.put(st(code, n++, "WAX", "Phủ bóng", "TIMER_DEVICE", "WAX", 20, 0, 0, false, "any", false, "wait", null));
            stages.put(st(code, n++, "DRY", "Sấy khô", "TIMER_DEVICE", "DRY", 40, 0, 0, false, "any", false, "wait", null));
        }
        stages.put(st(code, n, "MACHINE_COMPLETED", "Máy báo hoàn tất", "DEVICE", null, 10, 0, 0, false, "any", false, "wait", null));
        return workflow(code, name, "AUTOMATIC_WASH", isDefault, stages);
    }

    private static JSONObject workflow(String code, String name, String model, boolean isDefault, JSONArray stages) throws JSONException {
        double total = 0;
        for (int i = 0; i < stages.length(); i++) total += stages.getJSONObject(i).optDouble("targetSeconds", 0);
        return new JSONObject().put("code", code).put("name", name).put("version", 1).put("isDefault", isDefault)
            .put("washModel", model).put("totalSeconds", (int) Math.round(total)).put("stages", stages);
    }

    private JSONArray workflows() throws JSONException {
        return new JSONArray()
            .put(autoWorkflow("WF-AUTO-001", "Rửa tự động tiêu chuẩn", true, 15, 40, 20, false))
            .put(autoWorkflow("WF-AUTO-002", "Rửa tự động kỹ", false, 25, 70, 30, false))
            .put(autoWorkflow("WF-AUTO-003", "Rửa tự động cao cấp", false, 25, 70, 30, true))
            .put(selfWorkflow("WF-SELF-001", "Tự rửa tiêu chuẩn", false, 30, 20, 60, 30))
            .put(selfWorkflow("WF-SELF-002", "Tự rửa kỹ", false, 45, 30, 90, 45));
    }

    private static JSONArray autoOptions() throws JSONException {
        return new JSONArray()
            .put(new JSONObject().put("code", "UNDERBODY").put("name", "Rửa gầm").put("price", 20000).put("bit", 0))
            .put(new JSONObject().put("code", "EXTRA_DRY").put("name", "Sấy kỹ").put("price", 15000).put("bit", 1));
    }

    private static JSONObject pkg(String id, String name, int price, int dur, int prog, int order, String workflowCode, boolean options, String... steps) throws JSONException {
        JSONArray st = new JSONArray();
        for (String s : steps) st.put(s);
        JSONObject p = new JSONObject().put("id", id).put("name", name).put("price", price).put("vehicleType", "car")
            .put("durationSeconds", dur).put("programId", prog).put("steps", st).put("sortOrder", order)
            .put("options", options ? autoOptions() : new JSONArray());
        if (workflowCode != null) p.put("workflowCode", workflowCode);
        return p;
    }

    private static JSONObject typed(JSONObject p, String vehicleType) throws JSONException { return p.put("vehicleType", vehicleType); }

    /** Cấu hình trạm quản trị đặt cho thiết bị này trên WashConnect (STC-01), null nếu không đặt. */
    public synchronized void setStation(JSONObject s) { station = s; configRevision++; }
    private JSONObject station;
    public volatile int bayId = 1;
    private JSONObject deviceConfiguration() throws JSONException {
        return station == null ? new JSONObject() : new JSONObject().put("kiosk", new JSONObject().put("station", station));
    }

    @Override public synchronized JSONObject getConfig(String currentVersion) throws ApiException {
        net();
        try {
            if (configVersion().equals(currentVersion)) return null;
            JSONObject bank = new JSONObject().put("bankBin", "000000").put("bankName", "Ngân hàng mẫu (chế độ thử)")
                .put("accountNumber", "0000000000").put("accountName", "TRAM THU WASHCONNECT");
            JSONObject c = new JSONObject()
                .put("configVersion", configVersion()).put("serverTime", iso(System.currentTimeMillis()))
                .put("saleEnabled", saleEnabled)
                .put("device", new JSONObject().put("id", 1).put("name", "Kiosk thử").put("configuration", deviceConfiguration()))
                .put("location", new JSONObject().put("id", 1).put("name", "Trạm thử Washconnect").put("hotline", "1900 0000"));
            if (legacyConfig) {
                return c.put("bay", new JSONObject().put("id", 1).put("name", "Làn 1").put("type", "AUTOMATIC_BAY"))
                    .put("packages", new JSONArray()
                        .put(pkg("BASIC", "Cơ bản", 50000, 170, 1, 1, null, true, "Xịt nước áp lực", "Chà rửa", "Xả sạch", "Sấy khô"))
                        .put(pkg("STANDARD", "Tiêu chuẩn", 70000, 220, 2, 2, null, true, "Xịt nước áp lực", "Phun bọt", "Chà rửa", "Xả sạch", "Sấy khô"))
                        .put(pkg("PREMIUM", "Cao cấp", 90000, 270, 3, 3, null, true, "Xịt nước áp lực", "Phun bọt", "Chà rửa", "Xả sạch", "Phủ wax", "Sấy khô")))
                    .put("payment", new JSONObject()
                        .put("methods", new JSONArray().put("vietqr").put("momo").put("zalopay").put("vnpay"))
                        .put("qrExpiresSeconds", qrSeconds).put("autoConfirm", true).put("bankAccount", bank));
            }
            JSONArray methods = new JSONArray().put("vietqr").put("momo").put("zalopay").put("vnpay");
            if (cashMethod) methods.put("cash");
            if (ownerInfo != null) c.put("ownerInfo", ownerInfo);
            // Như máy chủ thật: một mục gói cho mỗi loại xe, cùng mã gói, giá theo loại xe.
            JSONArray packages = new JSONArray();
            for (String vt : vehicleTypes) {
                boolean moto = "motorcycle".equals(vt), big = "commercial".equals(vt);
                int k = big ? 2 : 1;
                packages.put(typed(pkg("SELF_BASIC", "Tự rửa cơ bản", moto ? 15000 : 30000 * k, 150, 0, 1, "WF-SELF-001", false), vt));
                packages.put(typed(pkg("SELF_PLUS", "Tự rửa kỹ", moto ? 25000 : 45000 * k, 220, 0, 2, "WF-SELF-002", false), vt));
                if (moto) continue;   // xe máy không vào máy rửa tự động
                packages.put(typed(pkg("BASIC", "Cơ bản", 50000 * k, 135, 1, 3, "WF-AUTO-001", true), vt));
                packages.put(typed(pkg("STANDARD", "Tiêu chuẩn", 70000 * k, 185, 2, 4, "WF-AUTO-002", true), vt));
                packages.put(typed(pkg("PREMIUM", "Cao cấp", 90000 * k, 245, 3, 5, "WF-AUTO-003", true), vt));
            }
            if (onlyModel != null) {
                JSONArray keep = new JSONArray();
                for (int i = 0; i < packages.length(); i++) {
                    boolean self = packages.getJSONObject(i).optString("workflowCode").startsWith("WF-SELF");
                    if (self == "SELF_WASH".equals(onlyModel)) keep.put(packages.getJSONObject(i));
                }
                packages = keep;
            }
            return c.put("washModel", "AUTOMATIC_WASH")
                .put("bay", new JSONObject().put("id", bayId).put("name", bayName).put("type", "AUTOMATIC_BAY"))
                .put("workflows", workflows())
                .put("packages", packages)
                .put("payment", new JSONObject().put("methods", methods)
                    .put("cash", new JSONObject().put("staff", cashStaff).put("acceptor", cashAcceptor))
                    .put("qrExpiresSeconds", qrSeconds).put("autoConfirm", true).put("bankAccount", bank));
        } catch (JSONException e) { throw new ApiException(e.getMessage(), 500, null); }
    }

    @Override public JSONObject heartbeat(JSONObject body) throws ApiException {
        net();
        record("heartbeat", body);
        try {
            return new JSONObject().put("serverTime", iso(System.currentTimeMillis())).put("configVersion", configVersion())
                .put("pendingCommands", 0).put("saleEnabled", saleEnabled);
        } catch (JSONException e) { throw new ApiException(e.getMessage(), 500, null); }
    }

    /** Chữ nằm trong mã QR ở chế độ thử: KHÔNG phải mã chuyển khoản, quét bằng app ngân hàng sẽ không ra lệnh trả tiền. */
    public static final String DEMO_QR_PREFIX = "CHE DO THU - KHONG PHAI MA THANH TOAN";

    private JSONObject qr(String method, String visitId, int amount, long expires, int cashReceived) throws JSONException {
        String content = "WC" + visitId;
        JSONObject p = new JSONObject().put("method", method).put("transferContent", content).put("amount", amount)
            .put("expiresAt", iso(expires)).put("cashReceived", cashReceived);
        if ("cash".equals(method)) return p.put("qrString", JSONObject.NULL);
        String qr = DEMO_QR_PREFIX + " | " + method.toUpperCase() + " | " + content + " | " + amount + " VND";
        return p.put("qrString", qr).put("bankName", "Ngân hàng mẫu (chế độ thử)")
            .put("accountNumber", "0000000000").put("accountName", "TRAM THU WASHCONNECT");
    }

    private JSONObject findWorkflow(String code) throws JSONException {
        JSONArray all = workflows();
        JSONObject def = null;
        for (int i = 0; i < all.length(); i++) {
            JSONObject w = all.getJSONObject(i);
            if (w.optString("code").equals(code)) return w;
            if (w.optBoolean("isDefault")) def = w;
        }
        return code == null ? def : null;
    }

    @Override public synchronized JSONObject createVisit(JSONObject body, String key) throws ApiException {
        net();
        try {
            for (JSONObject v : visits.values()) if (key.equals(v.optString("_key"))) return v;
            lastCreateBody = body;
            record("createVisit", body);
            if (!saleEnabled) throw new ApiException("Trạm đang tạm ngưng bán", 409, "SALES_DISABLED");
            // Như máy chủ thật: gói tìm theo mã và loại xe (mặc định loại đầu tiên), giá phải khớp.
            String vt = body.has("vehicleType") ? body.getString("vehicleType") : vehicleTypes.get(0);
            JSONObject sold = null;
            JSONArray all = legacyConfig ? null : getConfigQuiet().optJSONArray("packages");
            for (int i = 0; all != null && i < all.length(); i++) {
                JSONObject p = all.getJSONObject(i);
                if (p.optString("id").equals(body.optString("packageId")) && vt.equals(p.optString("vehicleType"))) { sold = p; break; }
            }
            if (!legacyConfig && sold == null) throw new ApiException("Gói hoặc tùy chọn không còn bán tại máy này.", 422, "PACKAGE_UNAVAILABLE");
            if (sold != null) {
                int total = sold.getInt("price");
                JSONArray oc = body.optJSONArray("optionCodes"), so = sold.optJSONArray("options");
                for (int i = 0; oc != null && i < oc.length(); i++)
                    for (int j = 0; so != null && j < so.length(); j++) if (so.getJSONObject(j).optString("code").equals(oc.optString(i))) total += so.getJSONObject(j).getInt("price");
                if (total != body.getInt("expectedAmount")) throw new ApiException("Giá đã thay đổi: tổng mới là " + total, 422, "PRICE_MISMATCH");
            }
            // Biển số của lượt: biển camera đọc nếu khách giữ nguyên, nếu không thì biển khách nhập.
            String anprId = J.str(body, "anprEventId");
            String plate = J.str(body, "plateNumber");
            if (anprId != null && detection != null && anprId.equals(detection.optString("eventId")) && !"anpr_corrected".equals(body.optString("plateSource")))
                plate = detection.optString("plateNumber");
            plate = plate == null ? null : plate.toUpperCase().replaceAll("[^A-Z0-9]", "");
            // Thông tin chủ xe (OWNER-01..03): kiểm tra như máy chủ thật, đăng ký xe khi biển chưa có chủ.
            JSONObject owner = body.optJSONObject("owner");
            if (owner != null) {
                if (rejectOwner) throw new ApiException("Máy chủ không nhận thông tin chủ xe", 422, "OWNER_INVALID");
                String name = J.str(owner, "name"), phone = J.str(owner, "phone");
                if (name == null || !name.matches("[A-Z ]{2,60}") || phone == null || !phone.matches("0[0-9]{9}") || !owner.optBoolean("consent"))
                    throw new ApiException("Thông tin chủ xe không hợp lệ", 422, "OWNER_INVALID");
            }
            if (plate != null && plate.length() < 2) plate = null;
            boolean known = plate != null && owners.containsKey(plate);
            // Như máy chủ thật (19c5fea): mọi lượt có biển số chưa đăng ký, kể cả biển khách nhập tay. Lượt không có biển thì không sao.
            if ("required".equals(ownerInfo) && plate != null && !known && owner == null)
                throw new ApiException("Biển số chưa đăng ký: cần nhập tên và số điện thoại chủ xe", 422, "OWNER_REQUIRED");
            if (owner != null && plate != null && !known && !"off".equals(ownerInfo)) {
                owners.put(plate, owner.getString("name"));
                vehicleTypesByPlate.put(plate, vt);
            }
            if (body.has("anprEventId")) detection = null; // biển số đã gắn với lượt
            String id = Integer.toString(lastId = ids.getAndIncrement());
            int amount = body.getInt("expectedAmount");
            long expires = System.currentTimeMillis() + qrSeconds * 1000L;
            JSONObject v = new JSONObject().put("_key", key).put("id", id).put("code", "WC" + id).put("status", "waiting")
                .put("washMode", "automatic").put("packageId", body.optString("packageId"))
                .put("order", new JSONObject().put("id", id).put("amount", amount).put("paymentStatus", "unpaid"))
                .put("payment", qr("vietqr", id, amount, expires, 0)).put("createdAt", iso(System.currentTimeMillis()))
                .put("serverTime", iso(System.currentTimeMillis())).put("_expires", expires).put("_cash", 0);
            if (!legacyConfig) {
                String code = J.str(body, "workflowCode");
                if (code == null) {
                    JSONArray pk = getConfigQuiet().optJSONArray("packages");
                    for (int i = 0; pk != null && i < pk.length(); i++)
                        if (pk.getJSONObject(i).optString("id").equals(body.optString("packageId"))) code = J.str(pk.getJSONObject(i), "workflowCode");
                }
                JSONObject w = findWorkflow(code);
                if (w == null) throw new ApiException("Quy trình không có tại khoang này", 422, "WORKFLOW_UNAVAILABLE");
                JSONArray steps = new JSONArray();
                JSONArray stages = w.getJSONArray("stages");
                for (int i = 0; i < stages.length(); i++) {
                    JSONObject s = new JSONObject(stages.getJSONObject(i).toString());
                    steps.put(s.put("status", "pending").put("elapsedSeconds", 0).put("remainingSeconds", s.opt("targetSeconds"))
                        .put("phase", JSONObject.NULL).put("startedAt", JSONObject.NULL).put("completedAt", JSONObject.NULL)
                        .put("completionSource", JSONObject.NULL).put("canComplete", false).put("canPause", false));
                }
                boolean self = "SELF_WASH".equals(w.optString("washModel"));
                v.put("washMode", self ? "self" : "automatic").put("washModel", w.optString("washModel"))
                    .put("workflow", new JSONObject().put("code", w.optString("code")).put("name", w.optString("name")).put("version", w.optInt("version")))
                    .put("currentStep", JSONObject.NULL).put("steps", steps);
            }
            visits.put(id, v);
            return v;
        } catch (JSONException e) { throw new ApiException(e.getMessage(), 422, "INVALID"); }
    }

    private JSONObject getConfigQuiet() {
        boolean was = offline;
        try { offline = false; JSONObject c = getConfig(null); return c == null ? new JSONObject() : c; }
        catch (ApiException e) { return new JSONObject(); }
        finally { offline = was; }
    }

    private JSONObject find(String id) throws ApiException {
        JSONObject v = visits.get(id);
        if (v == null) throw new ApiException("Không tìm thấy lượt", 404, "NOT_FOUND");
        return v;
    }

    public synchronized String lastVisitId() { return Integer.toString(lastId); }

    @Override public synchronized JSONObject getVisit(String id) throws ApiException {
        net();
        JSONObject v = find(id);
        J.put(v, "serverTime", iso(System.currentTimeMillis()));
        return J.copy(v);
    }

    @Override public synchronized JSONObject createPaymentIntent(String id, String method, String key) throws ApiException {
        net();
        record("paymentIntent", HttpBackend.intentBody(method));
        JSONObject v = find(id);
        try {
            boolean cash = "cash".equals(method);
            if (cash && (legacyConfig || !cashMethod || !(cashStaff || cashAcceptor)))
                throw new ApiException("Trạm chưa bật tiền mặt", 422, "METHOD_NOT_AVAILABLE");
            if (!cash && v.optInt("_cash") > 0) throw new ApiException("Máy đã nhận tiền giấy", 409, "CASH_IN_PROGRESS");
            JSONObject p = qr(method, id, v.getJSONObject("order").getInt("amount"), v.getLong("_expires"), v.optInt("_cash"));
            v.put("payment", p);
            return p;
        } catch (JSONException e) { throw new ApiException(e.getMessage(), 500, null); }
    }

    @Override public synchronized JSONObject getPayment(String id) throws ApiException {
        net();
        JSONObject v = find(id);
        try {
            JSONObject o = v.getJSONObject("order");
            return new JSONObject().put("visitId", id).put("visitStatus", v.getString("status"))
                .put("paymentStatus", o.getString("paymentStatus")).put("paidAmount", o.optInt("paidAmount", 0))
                .put("paidMethod", o.has("paidMethod") ? o.get("paidMethod") : JSONObject.NULL)
                .put("confirmedBy", o.has("confirmedBy") ? o.get("confirmedBy") : JSONObject.NULL)
                .put("cashReceived", v.optInt("_cash")).put("expiresAt", iso(v.getLong("_expires")));
        } catch (JSONException e) { throw new ApiException(e.getMessage(), 500, null); }
    }

    @Override public synchronized JSONObject cancelVisit(String id, String reason, String key) throws ApiException {
        net();
        record("cancelVisit", HttpBackend.cancelBody(reason));
        JSONObject v = find(id);
        try {
            if ("paid".equals(v.getJSONObject("order").getString("paymentStatus")))
                throw new ApiException("Lượt đã trả tiền", 409, "ALREADY_PAID");
            v.put("status", "cancelled");
            // Đã có tiền giấy: máy chủ thật ghi credit "underpayment" đúng số tiền đã nhận.
            if (v.optInt("_cash") > 0) v.put("_credit", v.optInt("_cash"));
            return v;
        } catch (JSONException e) { throw new ApiException(e.getMessage(), 500, null); }
    }

    /** CHẾ ĐỘ THỬ: giả lập tiền về. Chuyển khoản/ví: như webhook của cổng tiền. Tiền mặt: như nhân viên bấm "Đã thu". */
    public synchronized boolean simulatePayment(String id) {
        JSONObject v = visits.get(id);
        if (v == null) return false;
        try {
            if (!"waiting".equals(v.getString("status"))) return false;
            String method = v.getJSONObject("payment").optString("method", "vietqr");
            if ("cash".equals(method) && !cashStaff) return false;
            markPaid(v, method, "cash".equals(method) ? "staff" : "webhook");
            return true;
        } catch (JSONException e) { return false; }
    }

    private static void markPaid(JSONObject v, String method, String by) throws JSONException {
        JSONObject o = v.getJSONObject("order");
        o.put("paymentStatus", "paid").put("paidAmount", o.getInt("amount")).put("paidMethod", method).put("confirmedBy", by);
    }

    /** CHẾ ĐỘ THỬ: giả lập nhân viên xác nhận (hoặc bỏ qua) một công đoạn trên màn hình giám sát của WashConnect. */
    public synchronized boolean staffCompleteStep(String visitId, int sequenceNo, boolean skip) {
        JSONObject s = step(visits.get(visitId), sequenceNo);
        if (s == null) return false;
        J.put(s, "status", skip ? "skipped" : "completed");
        J.put(s, "completionSource", "staff");
        J.put(s, "completedAt", iso(System.currentTimeMillis()));
        return true;
    }

    /** CHẾ ĐỘ THỬ: giả lập nhân viên gia hạn một công đoạn (targetSeconds mới đã gồm phần gia hạn). */
    public synchronized boolean staffExtendStep(String visitId, int sequenceNo, double newTargetSeconds) {
        JSONObject s = step(visits.get(visitId), sequenceNo);
        if (s == null) return false;
        J.put(s, "targetSeconds", newTargetSeconds);
        return true;
    }

    private static JSONObject step(JSONObject visit, int seq) {
        JSONArray steps = visit == null ? null : visit.optJSONArray("steps");
        for (int i = 0; steps != null && i < steps.length(); i++)
            if (steps.optJSONObject(i).optInt("sequenceNo") == seq) return steps.optJSONObject(i);
        return null;
    }

    public synchronized JSONObject visit(String id) { JSONObject v = visits.get(id); return v == null ? null : J.copy(v); }

    @Override public JSONArray postEvents(JSONArray events) throws ApiException {
        net();
        record("events", HttpBackend.eventsBody(events));
        java.util.Set<String> known = knownEventTypes;
        for (int i = 0; known != null && i < events.length(); i++)
            if (!known.contains(events.optJSONObject(i).optString("type")))
                throw new ApiException("events." + i + ".type: Invalid enum value", 400, "INVALID_BODY");
        JSONArray r = new JSONArray();
        for (int i = 0; i < events.length(); i++) {
            JSONObject e = events.optJSONObject(i);
            try {
                String error = apply(e);
                received.add(J.copy(e));
                r.put(new JSONObject().put("eventId", e.optString("eventId")).put("status", error == null ? "accepted" : "rejected")
                    .put("error", error == null ? JSONObject.NULL : error));
            } catch (JSONException ignored) { }
        }
        return r;
    }

    /** Ghi nhận một sự kiện vào lượt, theo cùng quy ước với máy chủ thật. Trả mã từ chối hoặc null. */
    private synchronized String apply(JSONObject e) throws JSONException {
        String type = e.optString("type");
        JSONObject v = visits.get(e.optString("visitId"));
        JSONObject d = e.optJSONObject("data");
        if (d == null) d = new JSONObject();
        if ("cash.inserted".equals(type)) {
            int amount = d.optInt("amount");
            if (v == null) { unassignedCash += amount; return null; }
            if (!"waiting".equals(v.getString("status")) || "paid".equals(v.getJSONObject("order").getString("paymentStatus"))) {
                v.put("_lateCash", v.optInt("_lateCash") + amount); // máy chủ thật ghi credit late_payment
                return null;
            }
            if (!cashAcceptor) return "METHOD_NOT_AVAILABLE";
            int total = v.optInt("_cash") + amount, need = v.getJSONObject("order").getInt("amount");
            v.put("_cash", total);
            v.put("payment", qr("cash", v.getString("id"), need, v.getLong("_expires"), total));
            if (total >= need) {
                markPaid(v, "cash", "cash_acceptor");
                if (total > need) v.put("_overpayment", total - need);
            }
            return null;
        }
        if (Agent.EXIT_EVENT.equals(type)) {
            // Như máy chủ thật (Washconnect 26cd09b): giờ xe ra chỉ dời về sau, không bao giờ sớm hơn.
            if (!e.has("visitId") || e.isNull("visitId")) return "VISIT_REQUIRED";
            if (v == null) return "VISIT_NOT_FOUND";
            if (!"exited".equals(v.optString("status"))) return "VISIT_NOT_FINISHED";
            String at = e.optString("occurredAt");
            if (!v.has("exitedAt") || at.compareTo(v.optString("exitedAt")) > 0) v.put("exitedAt", at);
            v.put("_machineExits", v.optInt("_machineExits") + 1);
            return null;
        }
        if (v == null) return null;
        if ("wash.started".equals(type)) v.put("status", "washing");
        if (type.matches("wash\\.(completed|faulted|abandoned)")) {
            v.put("status", "exited");
            if (!v.has("exitedAt")) v.put("exitedAt", e.optString("occurredAt"));
            JSONArray steps = v.optJSONArray("steps");
            for (int i = 0; "wash.completed".equals(type) && steps != null && i < steps.length(); i++) {
                JSONObject s = steps.getJSONObject(i);
                if (!s.optString("status").matches("completed|skipped|timed_out|failed")) s.put("status", "completed").put("completionSource", "device");
            }
        }
        if (type.startsWith("stage.")) {
            int seq = d.optInt("sequenceNo");
            JSONObject s = step(v, seq);
            if (s == null) return "STEP_NOT_FOUND";
            boolean done = s.optString("status").matches("completed|skipped|timed_out|failed");
            if ("stage.started".equals(type)) {
                v.put("status", "washing");
                if (done || "running".equals(s.optString("status"))) return null;
                JSONArray steps = v.getJSONArray("steps");
                for (int i = 0; i < steps.length(); i++) {
                    JSONObject p = steps.getJSONObject(i);
                    if (p.optInt("sequenceNo") >= seq) continue;
                    if (p.optString("status").matches("running|paused")) p.put("status", "completed").put("completionSource", d.optString("source"));
                    else if ("pending".equals(p.optString("status"))) p.put("status", "skipped").put("completionSource", d.optString("source"));
                }
                s.put("status", "running").put("startedAt", e.optString("occurredAt"));
                v.put("currentStep", seq);
            } else if ("stage.completed".equals(type)) {
                if (done) return null;
                if ("DEVICE".equals(s.optString("controlType")) && "customer".equals(d.optString("source"))) return "SOURCE_NOT_ALLOWED";
                s.put("status", "completed").put("completedAt", e.optString("occurredAt")).put("completionSource", d.optString("source"));
            } else if ("stage.paused".equals(type)) {
                if (!"running".equals(s.optString("status"))) return done ? "STEP_NOT_RUNNING" : null;
                s.put("status", "paused");
            } else if ("stage.resumed".equals(type)) {
                if ("paused".equals(s.optString("status"))) s.put("status", "running");
            }
        }
        return null;
    }

    @Override public synchronized JSONArray listCommands() throws ApiException {
        net();
        JSONArray a = new JSONArray();
        while (!commands.isEmpty()) a.put(commands.poll());
        return a;
    }
    @Override public void ackCommand(String id, String status, String message) {
        record("ackCommand", HttpBackend.ackBody(status, message));
        acks.add(id + ":" + status);
    }
}
