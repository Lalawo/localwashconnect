package vn.localwashconnect.kiosk.core;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * "Edge Agent": bộ não của kiosk.
 * - Máy trạng thái của một lượt rửa (nguồn sự thật duy nhất), ghi SQLite trước mỗi lần chuyển.
 * - Nói chuyện với máy rửa qua MachineDriver, với WashConnect qua Backend.
 * - Hàng đợi sự kiện (outbox), heartbeat, cấu hình, lệnh từ xa.
 *
 * Mọi thay đổi trạng thái chạy trên MỘT luồng ("agent"), nên không có tranh chấp dữ liệu.
 * Gọi mạng và gọi PLC chạy ở luồng phụ, kết quả được đưa trở lại luồng agent.
 *
 * Nguyên tắc tiền: chỉ máy chủ xác nhận đã trả tiền (qua webhook ngân hàng/ví). Kiosk không bao giờ
 * tự coi là đã trả.
 */
public final class Agent {
    // ----- Trạng thái phiên -----
    public static final String CREATING = "CREATING", AWAITING_PAYMENT = "AWAITING_PAYMENT", PAID = "PAID",
        POSITIONING = "POSITIONING", WASHING = "WASHING", COMPLETED = "COMPLETED", EXPIRED = "EXPIRED",
        CANCELLED = "CANCELLED", FAULTED = "FAULTED", ABANDONED = "ABANDONED", ERROR = "ERROR";

    static final String[] STEP_NAMES = {"", "Xịt nước áp lực", "Phun bọt", "Chà rửa", "Xả sạch", "Phủ wax", "Sấy khô", "Rửa gầm"};

    public interface Hooks {
        /** Lệnh từ xa restart_app. */
        void restartApp();
    }

    private final Backend backend;
    private final MachineDriver driver;
    private final Store store;
    private final KioskLog log;
    private final KioskSettings set;
    private Hooks hooks;

    private final ScheduledExecutorService loop = Executors.newSingleThreadScheduledExecutor(r -> named(r, "agent"));
    private final ExecutorService net = Executors.newFixedThreadPool(3, r -> named(r, "agent-net"));
    private final ExecutorService plc = Executors.newSingleThreadExecutor(r -> named(r, "agent-plc"));

    private static Thread named(Runnable r, String n) { Thread t = new Thread(r, n); t.setDaemon(true); return t; }

    // ----- Dữ liệu chỉ đọc/ghi trên luồng agent -----
    private JSONObject config;
    private String configVersion;
    private JSONObject pendingConfig;
    private boolean saleEnabledServer = true;
    private String saleDisabledReason;
    private long lastBackendOk = 0;
    private MachineStatus machine = MachineStatus.offline("Đang kết nối");
    private boolean machineSeen = false;
    private long machineOfflineSince = System.currentTimeMillis();
    private final long bootTime = System.currentTimeMillis();
    private boolean recovering = false;

    private String sid;                 // phiên hiện tại
    private String state;
    private JSONObject data;
    private long stateSince;

    private boolean inflightCreate, inflightPoll, inflightCancel, inflightStart, inflightIntent;
    private long nextPollAt, nextCreateAt;
    private int createFailures;
    private boolean inflightHeartbeat, inflightConfig, inflightCommands, inflightFlush;
    private String notice;
    private long noticeUntil;
    private int lastProgressStep = -1;
    private volatile JSONObject snapshot = new JSONObject();
    // ANPR
    private JSONObject detection;          // biển số camera vừa đọc (null nếu không có)
    private boolean inflightAnpr;
    private long anprRetryAt = 0;          // lùi lại khi máy chủ chưa hỗ trợ
    private String usedAnprEventId;        // sự kiện đã gắn vào một lượt, không dùng lại

    public Agent(Backend backend, MachineDriver driver, Store store, KioskSettings settings, KioskLog log) {
        this.backend = backend; this.driver = driver; this.store = store; this.set = settings; this.log = log;
    }

    public void setHooks(Hooks h) { this.hooks = h; }
    public Backend backend() { return backend; }
    public MachineDriver driver() { return driver; }
    public Store store() { return store; }

    // =====================================================================
    // Khởi động / dừng
    // =====================================================================
    public void start() {
        loop.execute(() -> {
            JSONObject saved = J.parse(store.getString("config", null));
            if (saved != null) applyConfig(saved, false);
            JSONObject open = store.openSession();
            if (open != null) {
                sid = open.optString("id");
                state = open.optString("state");
                data = open.optJSONObject("data");
                stateSince = System.currentTimeMillis();
                recovering = true;
                log.info("Khôi phục phiên dở " + sid + " ở trạng thái " + state);
                store.audit("recover", sid + " " + state);
            }
            emit("kiosk.started", null, "info", null, null,
                J.o("softwareVersion", set.softwareVersion, "driver", driver.name(), "recoveredState", state));
        });
        driver.start(st -> loop.execute(() -> onMachine(st)));
        loop.scheduleWithFixedDelay(this::safeTick, 200, set.tickMs, TimeUnit.MILLISECONDS);
        loop.scheduleWithFixedDelay(this::heartbeat, 1, set.heartbeatS, TimeUnit.SECONDS);
        loop.scheduleWithFixedDelay(() -> fetchConfig(false), 0, set.configRefreshS, TimeUnit.SECONDS);
        loop.scheduleWithFixedDelay(this::flushOutbox, 1000, set.outboxFlushMs, TimeUnit.MILLISECONDS);
        loop.scheduleWithFixedDelay(this::fetchCommands, 5, set.commandsPollS, TimeUnit.SECONDS);
        loop.scheduleWithFixedDelay(this::fetchAnpr, 1500, set.anprPollMs, TimeUnit.MILLISECONDS);
    }

    public void stop() {
        loop.shutdownNow();
        net.shutdownNow();
        plc.shutdownNow();
        driver.stop();
    }

    private void safeTick() {
        try { tick(); } catch (Throwable t) { log.error("Lỗi vòng lặp agent", t); }
        try { snapshot = buildSnapshot(); } catch (Throwable t) { log.error("Lỗi tạo snapshot", t); }
    }

    // =====================================================================
    // Hành động từ giao diện (gọi từ luồng bất kỳ)
    // =====================================================================

    /** Khách chọn gói + tùy chọn + phương thức trả. Trả về null nếu nhận, hoặc lý do từ chối. */
    public String select(String packageId, List<String> optionCodes, String method) {
        return select(packageId, optionCodes, method, null, null);
    }

    /** plate, phone: tùy chọn, để gắn lượt rửa và credit với đúng khách. */
    public String select(String packageId, List<String> optionCodes, String method, String plate, String phone) {
        try {
            return loop.submit(() -> doSelect(packageId, optionCodes, method, normPlate(plate), normPhone(phone))).get(3, TimeUnit.SECONDS);
        } catch (Exception e) { return "Lỗi: " + e.getMessage(); }
    }

    public void customerCancel() { loop.execute(() -> { if (AWAITING_PAYMENT.equals(state)) cancelVisit("customer_cancelled"); }); }

    public void changeMethod(String method) { loop.execute(() -> doChangeMethod(method)); }

    /** Nút "Dừng" trên màn hình: chỉ là yêu cầu dừng mềm, PLC quyết định. */
    public void customerSoftStop() {
        loop.execute(() -> {
            if (!WASHING.equals(state) && !POSITIONING.equals(state)) return;
            J.put(data, "softStopRequested", true);
            persist(state, "soft_stop_requested");
            plc.execute(() -> {
                try { driver.softStop(store.nextSeq()); }
                catch (Exception e) { log.warn("Dừng mềm thất bại: " + e.getMessage()); }
            });
        });
    }

    /** Bỏ qua màn hình kết quả, về màn hình chờ. */
    public void dismissResult() { loop.execute(() -> { if (isTerminal(state)) closeSession(); }); }

    public JSONObject snapshot() { return snapshot; }

    // ----- Chức năng nhân viên -----
    public void staffSetPaused(boolean paused) {
        loop.execute(() -> { store.putString("paused_local", paused ? "1" : "0"); store.audit("staff", paused ? "pause" : "resume"); });
    }
    public void staffReloadConfig() { loop.execute(() -> fetchConfig(true)); }
    public String staffResetFault() {
        try {
            driver.resetFault(store.nextSeq());
            store.audit("staff", "reset_fault");
            return null;
        } catch (Exception e) { return e.getMessage(); }
    }
    public String staffTestProgram(int programId) {
        try {
            String reason = loop.submit(() -> {
                if (sid != null) return "Đang có lượt rửa của khách";
                if (!machine.online || machine.state != MachineStatus.READY) return "Máy chưa sẵn sàng";
                return null;
            }).get(3, TimeUnit.SECONDS);
            if (reason != null) return reason;
            driver.startProgram(programId, 0, store.nextSeq(), 0);
            store.audit("staff", "test_program " + programId);
            return null;
        } catch (Exception e) { return e.getMessage(); }
    }
    /** CHẾ ĐỘ THỬ: giả lập máy chủ nhận được tiền (như webhook ngân hàng). */
    public boolean demoSimulatePayment() {
        if (!(backend instanceof DemoBackend)) return false;
        try {
            String vid = loop.submit(() -> AWAITING_PAYMENT.equals(state) ? visitId() : null).get(3, TimeUnit.SECONDS);
            return vid != null && ((DemoBackend) backend).simulatePayment(vid);
        } catch (Exception e) { return false; }
    }
    public List<JSONObject> recentSessions() { return store.recentSessions(30); }

    // =====================================================================
    // Máy trạng thái
    // =====================================================================
    static String normPlate(String p) {
        if (p == null) return null;
        p = p.toUpperCase().replaceAll("[^A-Z0-9]", "");
        return p.length() >= 5 && p.length() <= 10 ? p : null;
    }

    static String normPhone(String p) {
        if (p == null) return null;
        p = p.replaceAll("[^0-9]", "");
        return p.matches("0[0-9]{9}") ? p : null;
    }

    /** Khách đánh giá 1–5 sao ở màn hình rửa xong (thay khâu kiểm tra chất lượng). */
    public void rate(int stars) {
        loop.execute(() -> {
            if (!COMPLETED.equals(state) || stars < 1 || stars > 5 || data.has("stars")) return;
            J.put(data, "stars", stars);
            persist(state, "rated " + stars);
            emit("visit.rated", visitId(), stars <= 2 ? "warning" : "info", null, null, J.o("stars", stars));
        });
    }

    private String doSelect(String packageId, List<String> optionCodes, String method, String plate, String phone) {
        String block = salesBlockReason();
        if (block != null) return block;
        JSONObject pkg = findPackage(packageId);
        if (pkg == null) return "Gói không tồn tại";
        if (method == null || method.isEmpty()) method = "vietqr";
        if (!methods().contains(method)) return "Phương thức thanh toán chưa bật";
        int amount = pkg.optInt("price");
        int mask = 0;
        JSONArray chosen = new JSONArray();
        JSONArray opts = pkg.optJSONArray("options");
        if (optionCodes != null && opts != null) {
            for (int i = 0; i < opts.length(); i++) {
                JSONObject o = opts.optJSONObject(i);
                if (optionCodes.contains(o.optString("code"))) {
                    amount += o.optInt("price");
                    mask |= 1 << o.optInt("bit");
                    chosen.put(o.optString("code"));
                }
            }
        }
        sid = UUID.randomUUID().toString();
        data = J.o("packageId", pkg.optString("id"), "packageName", pkg.optString("name"),
            "programId", pkg.optInt("programId", 1), "optionsMask", mask, "optionCodes", chosen,
            "durationS", pkg.optInt("durationSeconds", 300), "steps", pkg.optJSONArray("steps"),
            "amount", amount, "method", method, "createdAt", Instant.now().toString());
        JSONObject det = currentDetection();
        if (plate != null) {
            J.put(data, "plateNumber", plate);
            if (det == null) J.put(data, "plateSource", "manual");
            else {
                J.put(data, "anprEventId", J.str(det, "eventId"));
                J.put(data, "plateSource", plate.equals(normPlate(J.str(det, "plateNumber"))) ? "anpr" : "anpr_corrected");
            }
        }
        if (det != null) { usedAnprEventId = J.str(det, "eventId"); detection = null; }
        if (phone != null) J.put(data, "customerPhone", phone);
        state = CREATING;
        stateSince = System.currentTimeMillis();
        createFailures = 0;
        nextCreateAt = 0;
        store.saveSession(sid, state, data, false, "created");
        store.audit("session", sid + " chọn " + pkg.optString("id") + " " + amount + "đ " + method);
        tick();
        return null;
    }

    private void setState(String to, String note) {
        String from = state;
        state = to;
        stateSince = System.currentTimeMillis();
        persist(to, note);
        log.info("Phiên " + sid + ": " + from + " -> " + to + (note != null ? " (" + note + ")" : ""));
    }

    private void persist(String st, String note) {
        if (sid != null) store.saveSession(sid, st, data, false, note);
    }

    private void closeSession() {
        if (sid == null) return;
        store.saveSession(sid, state, data, true, "closed");
        sid = null; state = null; data = null;
        lastProgressStep = -1;
        if (pendingConfig != null) { applyConfig(pendingConfig, true); pendingConfig = null; }
    }

    private static boolean isTerminal(String s) {
        return COMPLETED.equals(s) || EXPIRED.equals(s) || CANCELLED.equals(s) || FAULTED.equals(s)
            || ABANDONED.equals(s) || ERROR.equals(s);
    }

    private int resultScreenS(String s) {
        if (COMPLETED.equals(s)) return set.doneScreenS;
        if (FAULTED.equals(s) || ABANDONED.equals(s)) return set.failScreenS;
        return set.expiredScreenS;
    }

    private void tick() {
        long now = System.currentTimeMillis();
        if (sid == null) return;

        if (recovering) {
            if (!machineSeen && now - bootTime < set.recoveryWaitS * 1000L) return;
            recovering = false;
            recover();
            if (sid == null) return;
        }

        switch (state) {
            case CREATING:
                if (!inflightCreate && now >= nextCreateAt) createVisit();
                break;
            case AWAITING_PAYMENT: {
                long exp = parseTime(J.str(payment(), "expiresAt"));
                if (exp > 0 && now > exp + 3000) { if (!inflightCancel) cancelVisit("payment_timeout"); }
                else if (!inflightPoll && now >= nextPollAt) pollPayment();
                break;
            }
            case PAID:
                if (inflightStart) break;
                if (machine.online && machine.state == MachineStatus.READY) startMachine();
                else if (now - stateSince > set.paidMachineWaitS * 1000L) fault("machine_unavailable", "Máy không sẵn sàng sau khi khách đã trả tiền");
                break;
            case POSITIONING:
                syncWithMachine();
                if (POSITIONING.equals(state) && now - stateSince > set.positioningTimeoutS * 1000L) abandon("positioning_timeout");
                break;
            case WASHING:
                syncWithMachine();
                if (WASHING.equals(state) && !machine.online && now - machineOfflineSince > set.washingOfflineFaultS * 1000L)
                    fault("plc_offline", "Mất kết nối máy rửa khi đang rửa");
                break;
            default:
                if (isTerminal(state) && now - stateSince > resultScreenS(state) * 1000L) closeSession();
        }
        retryPendingCancels();
    }

    /** Sau khi mất điện/khởi động lại: đối chiếu phiên dở với trạng thái thật của máy. */
    private void recover() {
        switch (state) {
            case PAID:
                if (data.has("seq") && machine.online && machine.ackSeq == data.optInt("seq")) {
                    setState(POSITIONING, "recovered: PLC đã nhận lệnh trước khi mất điện");
                    syncWithMachine();
                }
                break; // chưa gửi lệnh: luồng PAID bình thường sẽ gửi
            case POSITIONING:
            case WASHING:
                J.put(data, "recovered", true);
                syncWithMachine();
                break;
            default:
                break;
        }
    }

    private void syncWithMachine() {
        if (!machine.online) return;
        long sinceStart = System.currentTimeMillis() - stateSince;
        int st = machine.state;
        if (st == MachineStatus.FAULT || st == MachineStatus.ESTOP) {
            fault(st == MachineStatus.ESTOP ? "estop" : "machine_error", "Máy báo lỗi " + machine.errorCode);
            return;
        }
        if (POSITIONING.equals(state)) {
            if (st == MachineStatus.WASHING) toWashing();
            else if (st == MachineStatus.DONE) { toWashing(); complete(); }
            else if (st == MachineStatus.READY && (sinceStart > 5000 || data.optBoolean("recovered"))) {
                if (counterAdvanced()) { toWashing(); complete(); }
                else abandon(data.optBoolean("softStopRequested") ? "customer_stopped" : "plc_returned_ready");
            }
        } else if (WASHING.equals(state)) {
            if (st == MachineStatus.DONE) complete();
            else if (st == MachineStatus.READY && (sinceStart > 5000 || data.optBoolean("recovered"))) complete();
            else if (st == MachineStatus.WASHING && machine.step != lastProgressStep) {
                lastProgressStep = machine.step;
                emit("wash.progress", visitId(), "info", null, null,
                    J.o("step", machine.step, "remainingSeconds", machine.remainingS));
            }
        }
    }

    private boolean counterAdvanced() {
        int start = data.optInt("counterAtStart", -1);
        return start >= 0 && machine.washCounter >= 0 && machine.washCounter != start;
    }

    private void toWashing() {
        J.put(data, "startedAt", Instant.now().toString());
        setState(WASHING, null);
        emit("wash.started", visitId(), "info", null, null,
            J.o("sessionSeq", data.optInt("seq"), "programId", data.optInt("programId"), "optionsMask", data.optInt("optionsMask"),
                "localSessionId", sid));
    }

    private void complete() {
        J.put(data, "completedAt", Instant.now().toString());
        setState(COMPLETED, null);
        emit("wash.completed", visitId(), "info", null, null,
            J.o("sessionSeq", data.optInt("seq"), "counters", J.o("washes", machine.washCounter),
                "recovered", data.optBoolean("recovered")));
        store.audit("session", sid + " rửa xong");
    }

    private void fault(String reason, String message) {
        J.put(data, "failReason", reason);
        J.put(data, "errorCode", machine.errorCode);
        setState(FAULTED, reason);
        emit("wash.faulted", visitId(), "error", machine.errorCode > 0 ? Integer.toString(machine.errorCode) : null, message,
            J.o("reason", reason, "sessionSeq", data.optInt("seq"), "localSessionId", sid));
        store.audit("money", sid + " lỗi sau khi đã trả tiền (" + reason + "), máy chủ sẽ ghi credit cho khách");
    }

    private void abandon(String reason) {
        J.put(data, "failReason", reason);
        if (machine.online && machine.state == MachineStatus.WAITING_POSITION) {
            plc.execute(() -> { try { driver.softStop(store.nextSeq()); } catch (Exception e) { log.warn("Dừng mềm: " + e.getMessage()); } });
        }
        setState(ABANDONED, reason);
        emit("wash.abandoned", visitId(), "warning", null, "Khách đã trả tiền nhưng không vào vị trí",
            J.o("reason", reason, "localSessionId", sid));
        store.audit("money", sid + " khách không vào rửa (" + reason + "), máy chủ sẽ ghi credit");
    }

    // ----- Gọi máy chủ: tạo lượt -----
    private void createVisit() {
        inflightCreate = true;
        final String key = sid;
        final String idemKey = data.optString("createKey", sid);
        final JSONObject body = J.o("packageId", data.optString("packageId"), "optionCodes", data.optJSONArray("optionCodes"),
            "expectedAmount", data.optInt("amount"), "configVersion", configVersion, "localSessionId", sid);
        if (data.has("plateNumber")) J.put(body, "plateNumber", data.optString("plateNumber"));
        if (data.has("customerPhone")) J.put(body, "customerPhone", data.optString("customerPhone"));
        if (data.has("plateSource")) J.put(body, "plateSource", data.optString("plateSource"));
        if (data.has("anprEventId")) J.put(body, "anprEventId", data.optString("anprEventId"));
        final String method = data.optString("method", "vietqr");
        net.execute(() -> {
            JSONObject visit = null, intent = null;
            ApiException err = null;
            try {
                visit = backend.createVisit(body, idemKey);
                if (!"vietqr".equals(method)) intent = backend.createPaymentIntent(String.valueOf(visit.opt("id")), method, key + "-" + method);
            } catch (ApiException e) { err = e; }
            final JSONObject v = visit, in = intent;
            final ApiException fe = err;
            loop.execute(() -> {
                inflightCreate = false;
                if (!key.equals(sid) || !CREATING.equals(state)) return;
                if (v != null) {
                    backendOk();
                    J.put(data, "visitId", String.valueOf(v.opt("id")));
                    J.put(data, "visitCode", v.optString("code", null));
                    J.put(data, "payment", in != null ? in : v.optJSONObject("payment"));
                    if (fe != null) {
                        // Tạo lượt được nhưng ví lỗi: quay về VietQR để khách vẫn trả được
                        J.put(data, "method", "vietqr");
                        showNotice("Ví này đang lỗi, mời quét mã chuyển khoản ngân hàng");
                    }
                    nextPollAt = System.currentTimeMillis() + set.paymentPollMs;
                    setState(AWAITING_PAYMENT, "visit " + J.str(data, "visitId"));
                    return;
                }
                if (fe.isNetwork()) {
                    createFailures++;
                    if (createFailures >= 3) { J.put(data, "failReason", "backend_offline"); setState(ERROR, fe.getMessage()); }
                    else nextCreateAt = System.currentTimeMillis() + 2000;
                    return;
                }
                if (("ANPR_ALREADY_USED".equals(fe.code) || "ANPR_NOT_FOUND".equals(fe.code)) && data.has("anprEventId")) {
                    // Biển số camera không còn dùng được: tạo lại lượt như nhập tay, không làm phiền khách
                    data.remove("anprEventId");
                    if (data.has("plateNumber")) J.put(data, "plateSource", "manual"); else data.remove("plateSource");
                    J.put(data, "createKey", sid + "-noanpr");
                    persist(state, "retry_without_anpr");
                    nextCreateAt = 0;
                    return;
                }
                J.put(data, "failReason", fe.code != null ? fe.code : ("HTTP_" + fe.status));
                J.put(data, "failMessage", fe.getMessage());
                if (fe.status == 422) fetchConfig(true); // giá đổi: tải lại cấu hình
                setState(ERROR, fe.getMessage());
            });
        });
    }

    private void doChangeMethod(String method) {
        if (!AWAITING_PAYMENT.equals(state) || inflightIntent) return;
        if (method.equals(data.optString("method"))) return;
        if (!methods().contains(method)) return;
        inflightIntent = true;
        final String key = sid, vid = visitId();
        net.execute(() -> {
            JSONObject p = null; ApiException err = null;
            try { p = backend.createPaymentIntent(vid, method, UUID.randomUUID().toString()); }
            catch (ApiException e) { err = e; }
            final JSONObject fp = p; final ApiException fe = err;
            loop.execute(() -> {
                inflightIntent = false;
                if (!key.equals(sid) || !AWAITING_PAYMENT.equals(state)) return;
                if (fp != null) {
                    backendOk();
                    J.put(fp, "method", fp.optString("method", method));
                    J.put(data, "payment", fp);
                    J.put(data, "method", method);
                    persist(state, "method " + method);
                } else {
                    showNotice(fe.isNetwork() ? "Mất kết nối, mời thử lại" : "Phương thức này đang lỗi, mời chọn cách khác");
                }
            });
        });
    }

    // ----- Gọi máy chủ: hỏi trạng thái tiền -----
    private void pollPayment() {
        inflightPoll = true;
        final String key = sid, vid = visitId();
        net.execute(() -> {
            JSONObject r = null; ApiException err = null;
            try { r = backend.getPayment(vid); } catch (ApiException e) { err = e; }
            final JSONObject fr = r; final ApiException fe = err;
            loop.execute(() -> {
                inflightPoll = false;
                nextPollAt = System.currentTimeMillis() + set.paymentPollMs;
                if (fr == null) { if (fe != null && !fe.isNetwork()) log.warn("Hỏi tiền lỗi: " + fe.getMessage()); return; }
                backendOk();
                if (!key.equals(sid)) return;
                onPaymentStatus(fr);
            });
        });
    }

    private void onPaymentStatus(JSONObject r) {
        if (!AWAITING_PAYMENT.equals(state) && !EXPIRED.equals(state) && !CANCELLED.equals(state)) return;
        String ps = r.optString("paymentStatus");
        String vs = r.optString("visitStatus");
        if ("paid".equals(ps) && AWAITING_PAYMENT.equals(state)) {
            J.put(data, "paidAmount", r.optInt("paidAmount"));
            J.put(data, "paidMethod", J.str(r, "paidMethod"));
            J.put(data, "paidAt", J.str(r, "paidAt"));
            setState(PAID, "máy chủ xác nhận đã trả " + r.optInt("paidAmount") + "đ");
            store.audit("money", sid + " đã trả " + r.optInt("paidAmount") + "đ qua " + J.str(r, "paidMethod") + " visit " + visitId());
            tick();
        } else if (("cancelled".equals(vs) || "credited".equals(ps) || "refunded".equals(ps)) && AWAITING_PAYMENT.equals(state)) {
            setState(EXPIRED, "máy chủ đã hủy lượt");
        }
    }

    // ----- Hủy lượt chưa trả tiền -----
    private void cancelVisit(String reason) {
        inflightCancel = true;
        final String key = sid, vid = visitId();
        final String idem = sid + "-cancel";
        net.execute(() -> {
            ApiException err = null;
            try { backend.cancelVisit(vid, reason, idem); } catch (ApiException e) { err = e; }
            final ApiException fe = err;
            loop.execute(() -> {
                inflightCancel = false;
                if (!key.equals(sid) || !AWAITING_PAYMENT.equals(state)) return;
                if (fe != null && fe.status == 409) {
                    // Khách đã trả đúng lúc hủy: tiếp tục rửa
                    log.info("Hủy bị từ chối vì đã trả tiền, tiếp tục luồng rửa");
                    pollPayment();
                    return;
                }
                if (fe != null && fe.isNetwork()) addPendingCancel(vid, reason, idem);
                else if (fe == null) backendOk();
                J.put(data, "cancelReason", reason);
                setState("payment_timeout".equals(reason) ? EXPIRED : CANCELLED, reason);
            });
        });
    }

    private void addPendingCancel(String vid, String reason, String idem) {
        JSONArray a = pendingCancels();
        a.put(J.o("visitId", vid, "reason", reason, "key", idem));
        store.putString("pending_cancels", a.toString());
    }

    private JSONArray pendingCancels() {
        try { return new JSONArray(store.getString("pending_cancels", "[]")); } catch (Exception e) { return new JSONArray(); }
    }

    private long lastCancelRetry = 0;
    private void retryPendingCancels() {
        long now = System.currentTimeMillis();
        if (now - lastCancelRetry < 15000) return;
        lastCancelRetry = now;
        JSONArray a = pendingCancels();
        if (a.length() == 0) return;
        net.execute(() -> {
            JSONArray left = new JSONArray();
            for (int i = 0; i < a.length(); i++) {
                JSONObject c = a.optJSONObject(i);
                try { backend.cancelVisit(c.optString("visitId"), c.optString("reason"), c.optString("key")); }
                catch (ApiException e) { if (e.isNetwork()) left.put(c); }
            }
            loop.execute(() -> store.putString("pending_cancels", left.toString()));
        });
    }

    // ----- Ra lệnh cho máy -----
    private void startMachine() {
        inflightStart = true;
        final int seq = store.nextSeq();
        J.put(data, "seq", seq);
        J.put(data, "counterAtStart", machine.washCounter);
        persist(PAID, "gửi lệnh chạy seq " + seq);   // ghi trước khi gửi
        store.audit("plc", "START program=" + data.optInt("programId") + " options=" + data.optInt("optionsMask") + " seq=" + seq);
        final String key = sid;
        final int prog = data.optInt("programId", 1), mask = data.optInt("optionsMask"), dur = data.optInt("durationS", 300);
        plc.execute(() -> {
            Exception err = null;
            try { driver.startProgram(prog, mask, seq, dur); } catch (Exception e) { err = e; }
            final Exception fe = err;
            loop.execute(() -> {
                inflightStart = false;
                if (!key.equals(sid) || !PAID.equals(state)) return;
                MachineStatus m = driver.status();
                if (fe == null || (m.online && m.ackSeq == seq)) {
                    machine = m;
                    setState(POSITIONING, "PLC đã nhận lệnh");
                } else {
                    J.put(data, "failMessage", fe.getMessage());
                    fault("start_failed", fe.getMessage());
                }
            });
        });
    }

    // ----- Trạng thái máy thay đổi -----
    private void onMachine(MachineStatus st) {
        MachineStatus prev = machine;
        machine = st;
        machineSeen = true;
        if (prev.online && !st.online) {
            machineOfflineSince = System.currentTimeMillis();
            emit("plc.offline", visitIdOrNull(), "error", null, st.offlineReason, null);
        } else if (!prev.online && st.online && machineSeenOnline) {
            emit("plc.online", visitIdOrNull(), "info", null, null, null);
        }
        if (st.online) machineSeenOnline = true;
        if (st.online && st.state != prev.state) {
            if (st.state == MachineStatus.FAULT)
                emit("machine.error", visitIdOrNull(), "error", Integer.toString(st.errorCode), "Máy báo lỗi", null);
            else if (st.state == MachineStatus.ESTOP)
                emit("machine.estop", visitIdOrNull(), "critical", Integer.toString(st.errorCode), "Dừng khẩn cấp", null);
            else if ((prev.state == MachineStatus.FAULT || prev.state == MachineStatus.ESTOP) && st.state == MachineStatus.READY)
                emit("machine.recovered", null, "info", null, null, null);
        }
        if (sid != null && !recovering && (POSITIONING.equals(state) || WASHING.equals(state))) syncWithMachine();
    }
    private boolean machineSeenOnline = false;

    // =====================================================================
    // Bán hàng có đang mở?
    // =====================================================================
    /** null = đang mở bán; ngược lại là mã lý do (UI dịch sang lời nhắn). */
    private String salesBlockReason() {
        if (sid != null) return "session_active";
        if (config == null) return "no_config";
        if ("1".equals(store.getString("paused_local", "0")) || "1".equals(store.getString("paused_remote", "0"))) return "paused";
        if (!saleEnabledServer) return "sale_disabled";
        if (!machine.online) return "plc_offline";
        switch (machine.state) {
            case MachineStatus.READY: break;
            case MachineStatus.FAULT: return "machine_fault";
            case MachineStatus.ESTOP: return "estop";
            case MachineStatus.MAINTENANCE: return "maintenance";
            default: return "machine_busy";
        }
        if (System.currentTimeMillis() - lastBackendOk > set.backendOfflineS * 1000L) return "backend_offline";
        if (methods().isEmpty()) return "no_payment_method";
        return null;
    }

    private void backendOk() { lastBackendOk = System.currentTimeMillis(); }

    // =====================================================================
    // Đồng bộ với máy chủ
    // =====================================================================
    private void heartbeat() {
        if (inflightHeartbeat) return;
        inflightHeartbeat = true;
        String status;
        if (machine.online && (machine.state == MachineStatus.FAULT || machine.state == MachineStatus.ESTOP)) status = "error";
        else if (machine.online && machine.state == MachineStatus.MAINTENANCE) status = "maintenance";
        else if (sid != null || (machine.online && machine.state != MachineStatus.READY)) status = "busy";
        else status = "online";
        final JSONObject body = J.o("status", status, "machineState", machine.heartbeatState(), "currentVisitId", visitIdOrNull(),
            "softwareVersion", set.softwareVersion, "uptimeSeconds", (System.currentTimeMillis() - bootTime) / 1000,
            "outboxPending", store.outboxCount(), "sentAt", Instant.now().toString(),
            "metrics", J.o("driver", driver.name(), "plcError", machine.errorCode, "salesBlock", salesBlockReason()));
        net.execute(() -> {
            JSONObject r = null;
            try { r = backend.heartbeat(body); } catch (ApiException e) { log.warn("Heartbeat: " + e.getMessage()); }
            final JSONObject fr = r;
            loop.execute(() -> {
                inflightHeartbeat = false;
                if (fr == null) return;
                backendOk();
                if (fr.has("saleEnabled")) saleEnabledServer = fr.optBoolean("saleEnabled", true);
                String v = J.str(fr, "configVersion");
                if (v != null && !v.equals(configVersion)) fetchConfig(false);
                if (fr.optInt("pendingCommands") > 0) fetchCommands();
            });
        });
    }

    private void fetchConfig(boolean force) {
        if (inflightConfig) return;
        inflightConfig = true;
        final String ver = force ? null : configVersion;
        net.execute(() -> {
            JSONObject c = null; boolean ok = false;
            try { c = backend.getConfig(ver); ok = true; } catch (ApiException e) { log.warn("Tải cấu hình: " + e.getMessage()); }
            final JSONObject fc = c; final boolean fok = ok;
            loop.execute(() -> {
                inflightConfig = false;
                if (!fok) return;
                backendOk();
                if (fc == null) return; // 304 không đổi
                if (sid != null) pendingConfig = fc; // không đổi giá giữa phiên
                else applyConfig(fc, true);
            });
        });
    }

    private void applyConfig(JSONObject c, boolean announce) {
        config = c;
        configVersion = J.str(c, "configVersion");
        saleEnabledServer = c.optBoolean("saleEnabled", true);
        saleDisabledReason = J.str(c, "saleDisabledReason");
        store.putString("config", c.toString());
        if (announce) {
            emit("kiosk.config_applied", null, "info", null, null, J.o("configVersion", configVersion));
            log.info("Áp dụng cấu hình " + configVersion);
        }
    }

    private void flushOutbox() {
        if (inflightFlush) return;
        final List<JSONObject> evs = store.pendingEvents(50);
        if (evs.isEmpty()) return;
        inflightFlush = true;
        net.execute(() -> {
            JSONArray arr = new JSONArray();
            for (JSONObject e : evs) arr.put(e);
            JSONArray res = null;
            try { res = backend.postEvents(arr); } catch (ApiException e) {
                if (!e.isNetwork()) log.warn("Gửi sự kiện bị từ chối: " + e.getMessage());
            }
            final JSONArray fr = res;
            loop.execute(() -> {
                inflightFlush = false;
                if (fr == null) return;
                backendOk();
                for (int i = 0; i < fr.length(); i++) {
                    JSONObject r = fr.optJSONObject(i);
                    String st = r.optString("status");
                    if ("rejected".equals(st)) store.audit("event_rejected", r.optString("eventId") + " " + r.optString("error"));
                    if ("accepted".equals(st) || "duplicate".equals(st) || "rejected".equals(st)) store.removeEvent(r.optString("eventId"));
                }
            });
        });
    }

    // ----- ANPR: hỏi biển số camera vừa đọc, chỉ khi kiosk đang rảnh và mở bán -----
    private void fetchAnpr() {
        long now = System.currentTimeMillis();
        if (inflightAnpr || sid != null || config == null || now < anprRetryAt) return;
        inflightAnpr = true;
        net.execute(() -> {
            JSONObject d = null; ApiException err = null;
            try { d = backend.getLatestPlate(set.anprMaxAgeS); } catch (ApiException e) { err = e; }
            final JSONObject fd = d; final ApiException fe = err;
            loop.execute(() -> {
                inflightAnpr = false;
                if (fe != null) {
                    detection = null;
                    // Máy chủ chưa hỗ trợ ANPR: thử lại sau 10 phút, khách vẫn nhập tay được
                    if (!fe.isNetwork() && (fe.status == 404 || fe.status == 501)) anprRetryAt = System.currentTimeMillis() + 600_000;
                    return;
                }
                backendOk();
                if (sid != null) return;
                String id = fd == null ? null : J.str(fd, "eventId");
                detection = (fd == null || normPlate(J.str(fd, "plateNumber")) == null || (id != null && id.equals(usedAnprEventId))) ? null : fd;
            });
        });
    }

    /** Biển số còn hiệu lực (chưa quá hạn), hoặc null. */
    private JSONObject currentDetection() {
        if (detection == null) return null;
        long at = parseTime(J.str(detection, "capturedAt"));
        if (at > 0 && System.currentTimeMillis() - at > set.anprMaxAgeS * 1000L) { detection = null; return null; }
        return detection;
    }

    private void fetchCommands() {
        if (inflightCommands) return;
        inflightCommands = true;
        net.execute(() -> {
            JSONArray cmds = null;
            try { cmds = backend.listCommands(); } catch (ApiException e) { log.warn("Lấy lệnh: " + e.getMessage()); }
            final JSONArray fc = cmds;
            loop.execute(() -> {
                inflightCommands = false;
                if (fc == null) return;
                backendOk();
                for (int i = 0; i < fc.length(); i++) handleCommand(fc.optJSONObject(i));
            });
        });
    }

    private void handleCommand(JSONObject cmd) {
        final String id = String.valueOf(cmd.opt("id"));
        String done = store.getString("handled_commands", "");
        if (done.contains("|" + id + "|")) return;
        String nextDone = "|" + id + "|" + done;
        store.putString("handled_commands", nextDone.length() > 2000 ? nextDone.substring(0, 2000) : nextDone);
        final String type = cmd.optString("type");
        store.audit("command", id + " " + type);
        long exp = parseTime(J.str(cmd, "expiresAt"));
        if (exp > 0 && System.currentTimeMillis() > exp) { ack(id, "rejected", "Lệnh đã hết hạn"); return; }
        JSONObject payload = cmd.optJSONObject("payload");
        switch (type) {
            case "pause_sales":
                store.putString("paused_remote", "1"); ack(id, "verified", "Đã tạm ngưng bán"); break;
            case "resume_sales":
                store.putString("paused_remote", "0"); store.putString("paused_local", "0"); ack(id, "verified", "Đã mở bán"); break;
            case "reload_config":
                fetchConfig(true); ack(id, "verified", null); break;
            case "restart_app":
                ack(id, "verified", "Đang khởi động lại");
                if (sid == null && hooks != null) loop.schedule(() -> hooks.restartApp(), 2, TimeUnit.SECONDS);
                break;
            case "reset_error":
                ack(id, "acknowledged", null);
                plc.execute(() -> {
                    try { driver.resetFault(store.nextSeq()); ack(id, "verified", null); }
                    catch (Exception e) { ack(id, "failed", e.getMessage()); }
                });
                break;
            case "test_program": {
                if (sid != null || !machine.online || machine.state != MachineStatus.READY) { ack(id, "rejected", "Máy đang bận hoặc chưa sẵn sàng"); break; }
                int prog = payload == null ? 1 : payload.optInt("programId", 1);
                ack(id, "acknowledged", null);
                plc.execute(() -> {
                    try { driver.startProgram(prog, 0, store.nextSeq(), 0); ack(id, "verified", "Đã chạy thử chương trình " + prog); }
                    catch (Exception e) { ack(id, "failed", e.getMessage()); }
                });
                break;
            }
            default:
                ack(id, "rejected", "Kiosk chưa hỗ trợ lệnh " + type);
        }
    }

    private void ack(String id, String status, String message) {
        net.execute(() -> {
            try { backend.ackCommand(id, status, message); }
            catch (ApiException e) { log.warn("Báo lệnh " + id + ": " + e.getMessage()); }
        });
    }

    // ----- Sự kiện vào outbox -----
    private void emit(String type, String visitId, String severity, String errorCode, String message, JSONObject d) {
        String id = UUID.randomUUID().toString();
        JSONObject e = J.o("eventId", id, "type", type, "occurredAt", Instant.now().toString(), "severity", severity);
        if (visitId != null) J.put(e, "visitId", visitId);
        if (errorCode != null) J.put(e, "errorCode", errorCode);
        if (message != null) J.put(e, "message", message);
        if (d != null) J.put(e, "data", d);
        store.enqueueEvent(id, e);
    }

    // =====================================================================
    // Tiện ích
    // =====================================================================
    private String visitId() { return data == null ? null : J.str(data, "visitId"); }
    private String visitIdOrNull() { return sid == null ? null : visitId(); }
    private JSONObject payment() { JSONObject p = data == null ? null : data.optJSONObject("payment"); return p == null ? new JSONObject() : p; }

    private JSONObject findPackage(String id) {
        JSONArray a = config == null ? null : config.optJSONArray("packages");
        if (a == null) return null;
        for (int i = 0; i < a.length(); i++) if (id.equals(String.valueOf(a.optJSONObject(i).opt("id")))) return a.optJSONObject(i);
        return null;
    }

    private List<String> methods() {
        List<String> l = new ArrayList<>();
        JSONObject p = config == null ? null : config.optJSONObject("payment");
        JSONArray m = p == null ? null : p.optJSONArray("methods");
        if (m == null) { if (config != null) l.add("vietqr"); return l; }
        for (int i = 0; i < m.length(); i++) l.add(m.optString(i));
        return l;
    }

    private void showNotice(String text) { notice = text; noticeUntil = System.currentTimeMillis() + 6000; }

    static long parseTime(String iso) {
        if (iso == null) return 0;
        try { return Instant.parse(iso).toEpochMilli(); } catch (Exception e) { return 0; }
    }

    // =====================================================================
    // Ảnh chụp trạng thái cho giao diện
    // =====================================================================
    private JSONObject buildSnapshot() {
        long now = System.currentTimeMillis();
        String block = salesBlockReason();
        JSONObject loc = config == null ? null : config.optJSONObject("location");
        JSONObject bay = config == null ? null : config.optJSONObject("bay");
        JSONObject snap = J.o(
            "now", now,
            "demo", backend.isDemo(),
            "version", set.softwareVersion,
            "salesOpen", block == null,
            "blockReason", sid != null ? null : block,
            "saleDisabledReason", saleDisabledReason,
            "stationName", loc == null ? "" : loc.optString("name"),
            "hotline", loc == null ? "" : loc.optString("hotline"),
            "bayName", bay == null ? "" : bay.optString("name"),
            "packages", config == null ? new JSONArray() : config.optJSONArray("packages"),
            "methods", new JSONArray(methods()),
            "machine", machine.toJson(),
            "backendOnline", now - lastBackendOk < set.backendOfflineS * 1000L,
            "outbox", store.outboxCount(),
            "notice", now < noticeUntil ? notice : null);
        JSONObject det = sid == null ? currentDetection() : null;
        if (det != null) {
            JSONObject cust = det.optJSONObject("customer");
            J.put(snap, "detected", J.o("plateNumber", normPlate(J.str(det, "plateNumber")),
                "displayPlate", det.optString("displayPlate", det.optString("plateNumber")),
                "needsConfirmation", det.optBoolean("needsConfirmation"),
                "customerName", cust == null ? null : J.str(cust, "displayName")));
        }
        if (sid != null) {
            JSONObject s = J.o("id", sid, "state", recovering ? "RECOVERING" : state,
                "packageName", data.optString("packageName"), "amount", data.optInt("amount"),
                "method", data.optString("method"), "visitCode", J.str(data, "visitCode"),
                "steps", data.optJSONArray("steps"), "failReason", J.str(data, "failReason"),
                "failMessage", J.str(data, "failMessage"), "errorCode", data.optInt("errorCode"),
                "stateAgeS", (now - stateSince) / 1000,
                "stars", data.optInt("stars", 0), "plateNumber", J.str(data, "plateNumber"), "hasContact", data.has("customerPhone") || data.has("plateNumber"));
            JSONObject p = payment();
            if (p.length() > 0) {
                long exp = parseTime(J.str(p, "expiresAt"));
                J.put(s, "payment", p);
                J.put(s, "expiresInS", exp > 0 ? Math.max(0, (exp - now) / 1000) : -1);
            }
            if (POSITIONING.equals(state)) {
                J.put(s, "position", machine.position);
                J.put(s, "positioningLeftS", Math.max(0, set.positioningTimeoutS - (now - stateSince) / 1000));
            }
            if (WASHING.equals(state)) {
                J.put(s, "step", machine.step);
                J.put(s, "stepName", machine.step > 0 && machine.step < STEP_NAMES.length ? STEP_NAMES[machine.step] : "");
                J.put(s, "remainingS", machine.remainingS);
            }
            if (isTerminal(state)) J.put(s, "resultLeftS", Math.max(0, resultScreenS(state) - (now - stateSince) / 1000));
            J.put(snap, "session", s);
        }
        return snap;
    }
}
