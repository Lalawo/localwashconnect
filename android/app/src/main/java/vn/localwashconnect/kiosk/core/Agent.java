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
 * - Hai hình thức rửa: Rửa tự động (máy chạy, kiosk theo dõi) và Tự rửa (kiosk tự đếm giờ từng công đoạn
 *   và bật tắt nước, xà phòng). Quy trình, tên và số giây từng công đoạn đều lấy từ cấu hình của WashConnect.
 * - Nói chuyện với máy rửa qua MachineDriver, với WashConnect qua Backend.
 * - Hàng đợi sự kiện (outbox), heartbeat, cấu hình, lệnh từ xa.
 *
 * Mọi thay đổi trạng thái chạy trên MỘT luồng ("agent"), nên không có tranh chấp dữ liệu.
 * Gọi mạng và gọi PLC chạy ở luồng phụ, kết quả được đưa trở lại luồng agent.
 *
 * Nguyên tắc tiền: chỉ máy chủ xác nhận đã trả tiền (webhook ngân hàng/ví, nhân viên bấm "Đã thu", hoặc máy chủ
 * cộng đủ tiền giấy). Kiosk không bao giờ tự coi là đã trả, kể cả khi đã đếm đủ tiền trong máy nhận tiền.
 */
public final class Agent {
    // ----- Trạng thái phiên -----
    public static final String CREATING = "CREATING", AWAITING_PAYMENT = "AWAITING_PAYMENT", PAID = "PAID",
        POSITIONING = "POSITIONING", SELF_READY = "SELF_READY", WASHING = "WASHING", COMPLETED = "COMPLETED", EXPIRED = "EXPIRED",
        CANCELLED = "CANCELLED", FAULTED = "FAULTED", ABANDONED = "ABANDONED", ERROR = "ERROR";
    // ----- Hình thức rửa (cùng mã với WashConnect) -----
    public static final String SELF_WASH = "SELF_WASH", AUTOMATIC_WASH = "AUTOMATIC_WASH";
    /** Sự kiện báo xe của lượt vừa rửa đã ra khỏi khoang (bước 08 của quy trình vận hành, EXIT-02). */
    public static final String EXIT_EVENT = "vehicle.exited";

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

    // ----- Đồng hồ -----
    private final long wallAtStart = System.currentTimeMillis();
    private final long nanoAtStart = System.nanoTime();
    private long clockOffsetMs = 0;       // giờ máy chủ − đồng hồ đơn điệu
    private Long pendingClockOffset;      // chờ áp dụng khi hết phiên
    private boolean clockSynced = false;
    private Long savedWallOffset;         // độ lệch (giờ máy chủ − đồng hồ thiết bị) đã lưu bền

    // ----- Dữ liệu chỉ đọc/ghi trên luồng agent -----
    private JSONObject config;
    private String configVersion;
    private JSONObject pendingConfig;
    private JSONArray catalog = new JSONArray();   // các gói bán được, đã gắn hình thức và công đoạn để hiển thị
    private JSONArray vehicleTypes = new JSONArray();
    /** Loại xe theo hợp đồng API của WashConnect, theo thứ tự hiện cho khách. */
    static final String[] VEHICLE_TYPES = {"motorcycle", "car", "commercial"};
    private JSONArray models = new JSONArray();    // các hình thức rửa đang bán
    private boolean selfCapable = false;
    private boolean saleEnabledServer = true;
    private String saleDisabledReason;
    private long lastBackendOk = 0;
    private MachineStatus machine = MachineStatus.offline("Đang kết nối");
    private boolean machineSeen = false;
    private boolean machineSeenOnline = false;
    private long machineOfflineSince;
    private final long bootMono;
    private boolean recovering = false;
    /** Rửa tự động xong mà máy còn giữ HOÀN TẤT: xe của lượt này chưa ra khỏi khoang. Lưu lại để qua được khởi động lại. */
    private JSONObject exitWait;

    private String sid;                 // phiên hiện tại
    private String state;
    private JSONObject data;
    private long stateSince;

    private boolean inflightCreate, inflightPoll, inflightCancel, inflightStart, inflightIntent, inflightVisit;
    private long nextPollAt, nextCreateAt, nextVisitPollAt;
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
    private String usedAnprEventId;
    private String lastPackagePlate, lastPackageId; // gói lần trước của biển số đang chào        // sự kiện đã gắn vào một lượt, không dùng lại
    private PlateRead waitingRead;         // camera đọc được nhưng chưa gửi được lên máy chủ
    private boolean waitingEntrance, inflightRead;
    private long waitingReadAt;            // (giờ máy chủ) lúc camera đọc
    private String entranceEventId;        // lần đọc của camera lối vào chung, không phải của riêng khoang này
    private JSONObject linkedCam;          // lần đọc khách đang dùng, do giao diện nói rõ (ANPR-12)
    private boolean linkGiven, linkMoved;
    private volatile String washedPlate;   // xe vừa rửa xong, có thể còn đang chạy ra
    private volatile long washedAt;
    private long queueFrom, queueUntil;    // xe đọc được từ queueFrom (giờ máy chủ) còn được mời tới queueUntil (đồng hồ đơn điệu)
    private volatile Boolean cameraOk;     // null = không khai báo hoặc chưa biết
    // Tự rửa: chức năng thiết bị đang bật theo lệnh gần nhất đã được xác nhận
    private boolean fnKnown = false;       // sau khi khởi động chưa biết van nào đang mở: phải tắt hết trước
    private String appliedFn;
    private long appliedFnUntil;           // (giờ máy chủ) lúc bộ điều khiển sẽ tự tắt
    private boolean inflightFn;
    private int fnFailures;
    private long nextAliveAt;
    // Tiền mặt
    private int lastCashPulses = -1;
    private Boolean cashGateOpen;          // null = chưa biết (vừa khởi động)
    private boolean inflightCashGate;

    public Agent(Backend backend, MachineDriver driver, Store store, KioskSettings settings, KioskLog log) {
        this.backend = backend; this.driver = driver; this.store = store; this.set = settings; this.log = log;
        this.bootMono = mono();
        this.machineOfflineSince = bootMono;
    }

    public void setHooks(Hooks h) { this.hooks = h; }
    public Backend backend() { return backend; }
    public MachineDriver driver() { return driver; }
    public Store store() { return store; }

    // =====================================================================
    // Đồng hồ
    // =====================================================================
    /** Đồng hồ đơn điệu (ms): không nhảy khi Android chỉnh giờ. Dùng cho mọi khoảng chờ trong tiến trình. */
    private long mono() { return wallAtStart + (System.nanoTime() - nanoAtStart) / 1_000_000L; }

    /** Giờ máy chủ ước lượng (ms): dùng cho mốc lưu bền, thời điểm của sự kiện, và so với thời hạn máy chủ đưa. */
    private long srv() { return mono() + clockOffsetMs; }

    private static String iso(long epochMs) { return Instant.ofEpochMilli(epochMs).toString(); }

    /** Chỉnh đồng hồ theo serverTime trong phản hồi. Không chỉnh giữa phiên để các bộ đếm đang chạy không bị nhảy. */
    private void syncClock(String serverTime, long sentMono) {
        long st = parseTime(serverTime);
        long rtt = mono() - sentMono;
        if (st <= 0 || rtt < 0 || rtt > 5000) return;
        long serverNow = st + rtt / 2;
        // Lưu độ lệch so với đồng hồ của thiết bị: sau khi khởi động lại (kể cả lúc mất mạng) vẫn ước lượng được giờ máy chủ.
        long wallOffset = serverNow - System.currentTimeMillis();
        if (savedWallOffset == null || Math.abs(wallOffset - savedWallOffset) >= 500) {
            savedWallOffset = wallOffset;
            store.putString("clock_wall_offset", Long.toString(wallOffset));
        }
        long offset = serverNow - mono();
        if (clockSynced && Math.abs(offset - clockOffsetMs) < 500) return;
        if (sid != null && !recovering) { pendingClockOffset = offset; return; }
        clockOffsetMs = offset;
        clockSynced = true;
    }

    // =====================================================================
    // Khởi động / dừng
    // =====================================================================
    public void start() {
        post(() -> {
            try { lastCashPulses = Integer.parseInt(store.getString("cash_pulses", "-1")); } catch (Exception e) { lastCashPulses = -1; }
            // Ước lượng giờ máy chủ từ lần đồng bộ trước, dùng tạm tới khi có phản hồi đầu tiên của máy chủ.
            try {
                String saved = store.getString("clock_wall_offset", null);
                if (saved != null) { savedWallOffset = Long.parseLong(saved); clockOffsetMs = savedWallOffset; }
            } catch (Exception e) { savedWallOffset = null; }
            JSONObject saved = J.parse(store.getString("config", null));
            if (saved != null) applyConfig(saved, false);
            exitWait = J.parse(store.getString("exit_wait", null));
            JSONObject open = store.openSession();
            if (open != null) {
                sid = open.optString("id");
                state = open.optString("state");
                data = open.optJSONObject("data");
                stateSince = mono();
                recovering = true;
                log.info("Khôi phục phiên dở " + sid + " ở trạng thái " + state);
                store.audit("recover", sid + " " + state);
            }
            emit("kiosk.started", null, "info", null, null,
                J.o("softwareVersion", set.softwareVersion, "driver", driver.name(), "recoveredState", state));
        });
        driver.start(st -> post(() -> onMachine(st)));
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

    /** Đưa việc về luồng agent. Sau khi agent đã dừng thì bỏ qua (kết quả của lời gọi mạng hoặc PLC còn dở). */
    private void post(Runnable r) {
        try { loop.execute(r); } catch (java.util.concurrent.RejectedExecutionException ignored) { }
    }

    private void safeTick() {
        try { tick(); } catch (Throwable t) { log.error("Lỗi vòng lặp agent", t); }
        try { tickCash(); } catch (Throwable t) { log.error("Lỗi theo dõi máy nhận tiền", t); }
        try { ensureFunction(); } catch (Throwable t) { log.error("Lỗi điều khiển chức năng tự rửa", t); }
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
        return select(packageId, optionCodes, method, plate, phone, null);
    }

    /**
     * ownerName: họ tên chủ xe khách vừa điền khi biển số camera đọc chưa đăng ký (OWNER-01..03).
     * Có họ tên thì số điện thoại là bắt buộc và phải đúng; không có thì số điện thoại vẫn là tùy chọn như trước.
     */
    public String select(String packageId, List<String> optionCodes, String method, String plate, String phone, String ownerName) {
        return select(packageId, optionCodes, method, plate, phone, ownerName, null);
    }

    /**
     * vehicleType: loại xe khách chọn (motorcycle, car, commercial) khi trạm bán gói cho nhiều loại xe (VEH-01).
     * Cùng một mã gói có giá riêng cho từng loại xe. null: loại đầu tiên trong cấu hình, như máy chủ mặc định.
     */
    public String select(String packageId, List<String> optionCodes, String method, String plate, String phone, String ownerName, String vehicleType) {
        try {
            String vt = vehicleType == null || vehicleType.trim().isEmpty() ? null : vehicleType.trim();
            return loop.submit(() -> doSelect(packageId, optionCodes, method, normPlate(plate), phone, ownerName, vt)).get(3, TimeUnit.SECONDS);
        } catch (Exception e) { return "Lỗi: " + e.getMessage(); }
    }

    public void customerCancel() { post(() -> { if (AWAITING_PAYMENT.equals(state)) cancelVisit("customer_cancelled"); }); }

    public void changeMethod(String method) { post(() -> doChangeMethod(method)); }

    /** Nút "Dừng" trên màn hình rửa tự động: chỉ là yêu cầu dừng mềm, PLC quyết định. */
    public void customerSoftStop() {
        post(() -> {
            if (isSelf() || (!WASHING.equals(state) && !POSITIONING.equals(state))) return;
            J.put(data, "softStopRequested", true);
            persist(state, "soft_stop_requested");
            plc.execute(() -> {
                try { driver.softStop(store.nextSeq()); }
                catch (Exception e) { log.warn("Dừng mềm thất bại: " + e.getMessage()); }
            });
        });
    }

    /** Tự rửa: khách bấm BẮT ĐẦU RỬA sau khi đã trả tiền. */
    public void selfStart() { post(() -> { if (SELF_READY.equals(state)) beginSelfWash(); }); }

    /** Tự rửa: khách bấm xong công đoạn đang chạy. Trả null nếu nhận, hoặc mã từ chối (ví dụ MIN_DURATION_NOT_REACHED). */
    public String stageDone() {
        return onLoop(() -> {
            JSONObject cur = selfCurrent();
            if (cur == null) return "STEP_NOT_RUNNING";
            StageEngine.Result r = StageEngine.complete(stages(), cur.optInt("sequenceNo"), srv(), StageEngine.SRC_CUSTOMER, false);
            if (r.error != null) return r.error;
            applyEngine(r);
            return null;
        });
    }

    public String stagePause() {
        return onLoop(() -> {
            JSONObject cur = selfCurrent();
            if (cur == null) return "STEP_NOT_RUNNING";
            StageEngine.Result r = StageEngine.pause(stages(), cur.optInt("sequenceNo"), srv(), StageEngine.SRC_CUSTOMER);
            if (r.error != null) return r.error;
            applyEngine(r);
            return null;
        });
    }

    public String stageResume() {
        return onLoop(() -> {
            JSONObject cur = selfCurrent();
            if (cur == null) return "STEP_NOT_RUNNING";
            StageEngine.Result r = StageEngine.resume(stages(), cur.optInt("sequenceNo"), srv(), StageEngine.SRC_CUSTOMER);
            if (r.error != null) return r.error;
            applyEngine(r);
            return null;
        });
    }

    private String onLoop(java.util.concurrent.Callable<String> c) {
        try { return loop.submit(c).get(3, TimeUnit.SECONDS); } catch (Exception e) { return "Lỗi: " + e.getMessage(); }
    }

    /** Bỏ qua màn hình kết quả, về màn hình chờ. */
    public void dismissResult() { post(() -> { if (isTerminal(state)) closeSession(); }); }

    public JSONObject snapshot() { return snapshot; }

    /** Mô hình 2: biển số camera của khoang này vừa đọc đã được dùng cho lượt ở một khoang khác, không chào lại (STA-04). */
    public void releaseDetection(String eventId) {
        if (eventId == null || eventId.isEmpty()) return;
        post(() -> {
            if (detection == null || !eventId.equals(J.str(detection, "eventId"))) return;
            usedAnprEventId = eventId;
            detection = null;
        });
    }

    /**
     * Khách sắp mua lượt đang dùng lần đọc nào của camera (ANPR-12). Gọi ngay trước select. cam: {id, plateNumber, registered, confidence,
     * capturedAt} mà giao diện đã nhận trong trạng thái, null nếu khách tự gõ biển số. moved: lần đọc của khoang khác hoặc của lối vào.
     * Không có lời gọi này thì Agent dùng lần đọc mới nhất, có thể đã là của xe đứng sau.
     */
    public void linkDetection(JSONObject cam, boolean moved) { post(() -> { linkedCam = cam; linkGiven = true; linkMoved = moved; }); }

    /** Camera của trạm vừa đọc được một biển số cho khoang này (CAM-02). entrance: camera lối vào chung của nhiều khoang. */
    public void onPlateRead(PlateRead r, boolean entrance) {
        post(() -> {
            if (isServing(r.plate)) return;
            // Dùng giờ nhận được, không dùng giờ của camera: đồng hồ camera sai thì máy chủ sẽ coi biển số là quá cũ.
            waitingRead = r; waitingEntrance = entrance; waitingReadAt = srv();
            sendPlateRead();
        });
    }

    private void sendPlateRead() {
        final PlateRead r = waitingRead;
        if (r == null || inflightRead) return;
        if (srv() - waitingReadAt > set.anprMaxAgeS * 1000L || isServing(r.plate)) { waitingRead = null; return; }
        inflightRead = true;
        final boolean entrance = waitingEntrance;
        String ext = r.eventId == null ? r.plate + "@" + waitingReadAt : r.eventId;
        final JSONObject body = plateBody(ext, r.plate, r.confidence, iso(waitingReadAt));
        net.execute(() -> {
            JSONObject d = null; ApiException err = null;
            try { d = backend.postPlateEvent(body); } catch (ApiException e) { err = e; }
            final JSONObject fd = d; final ApiException fe = err;
            post(() -> {
                inflightRead = false;
                // Mất mạng thì giữ lại, vòng hỏi biển số sẽ gửi lại. Máy chủ từ chối thì thôi, khách gõ tay.
                if (waitingRead == r && (fe == null || !fe.isNetwork())) waitingRead = null;
                if (fe != null) { log.warn("Gửi biển số: " + fe.getMessage()); return; }
                backendOk();
                String id = J.str(fd, "eventId");
                if (entrance) entranceEventId = id;
                if (sid == null) offerDetection(fd);
                if (waitingRead != null) sendPlateRead();   // trong lúc gửi có xe khác vào
            });
        });
    }

    /** Thân yêu cầu POST /device/anpr/events. */
    static JSONObject plateBody(String externalId, String plate, int confidence, String capturedAt) {
        return J.o("externalEventId", externalId.length() > 80 ? UUID.nameUUIDFromBytes(externalId.getBytes(java.nio.charset.StandardCharsets.UTF_8)).toString() : externalId,
            "rawPlate", plate, "confidence", confidence, "capturedAt", capturedAt, "direction", "entry");
    }

    /** Biển số này là của xe đang được phục vụ, hoặc vừa rửa xong và đang chạy ra (ANPR-11). */
    public boolean isServing(String plate) {
        if (plate == null) return false;
        JSONObject s = snapshot.optJSONObject("session");
        return s != null && plate.equals(J.str(s, "plateNumber")) || plate.equals(washedPlate) && mono() - washedAt < set.washedPlateS * 1000L;
    }

    /** false: camera của khoang này không liên lạc được, giao diện mời khách gõ biển số ngay (CAM-04). */
    public void setCameraOk(Boolean ok) { cameraOk = ok; }

    private boolean wrongMachine() { int code = driver.bayCode(); return set.bayNumber > 0 && code > 0 && code != set.bayNumber; }

    // ----- Chức năng nhân viên -----
    public void staffSetPaused(boolean paused) {
        post(() -> { store.putString("paused_local", paused ? "1" : "0"); store.audit("staff", paused ? "pause" : "resume"); });
    }
    public void staffReloadConfig() { post(() -> fetchConfig(true)); }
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
            driver.startProgram(programId, 0, store.nextSeq(), 0, null);
            store.audit("staff", "test_program " + programId);
            return null;
        } catch (Exception e) { return e.getMessage(); }
    }
    /** Nhân viên kết thúc một lượt tự rửa đang kẹt (SELF-12). Trả null nếu làm được. */
    public String staffEndSession() {
        return onLoop(() -> {
            if (sid == null || !isSelf()) return "Không có lượt tự rửa nào đang chạy";
            if (SELF_READY.equals(state)) { store.audit("staff", "end_session " + sid + " (chưa bắt đầu)"); abandon("staff_ended"); return null; }
            if (!WASHING.equals(state)) return "Lượt này không ở bước rửa";
            store.audit("staff", "end_session " + sid);
            StageEngine.finishAll(stages(), srv(), StageEngine.SRC_STAFF);
            completeSelf("staff");
            return null;
        });
    }
    /** CHẾ ĐỘ THỬ: giả lập máy chủ nhận được tiền (như webhook ngân hàng, hoặc nhân viên bấm "Đã thu" với tiền mặt). */
    public boolean demoSimulatePayment() {
        if (!(backend instanceof DemoBackend)) return false;
        try {
            String vid = loop.submit(() -> AWAITING_PAYMENT.equals(state) ? visitId() : null).get(3, TimeUnit.SECONDS);
            return vid != null && ((DemoBackend) backend).simulatePayment(vid);
        } catch (Exception e) { return false; }
    }
    /**
     * CHẾ ĐỘ THỬ (ANPR-10): camera giả lập đọc một biển số. kind: known = khách quen 51K-123.45, new = xe chưa đăng ký 30A-999.99.
     * Chỉ khi máy chủ là máy chủ thử: máy chủ thật không bao giờ nhận biển số giả. Kiosk hỏi lại máy chủ ngay để khách không phải chờ.
     */
    public boolean demoSimulateDetection(String kind) {
        if (!(backend instanceof DemoBackend)) return false;
        String plate = "known".equals(kind) ? "51K12345" : "new".equals(kind) ? "30A99999" : null;
        if (plate == null) return false;
        ((DemoBackend) backend).simulateDetection(plate, false);
        post(this::fetchAnpr);
        return true;
    }
    public List<JSONObject> recentSessions() { return store.recentSessions(300); }

    // =====================================================================
    // Cấu hình: gói, quy trình, công đoạn (tất cả lấy từ WashConnect)
    // =====================================================================

    /** Quy trình của một gói: theo workflowCode, không có thì quy trình mặc định. null nếu máy chủ không gửi quy trình nào. */
    private JSONObject workflowOf(JSONObject pkg) {
        JSONArray ws = config == null ? null : config.optJSONArray("workflows");
        if (ws == null || ws.length() == 0) return null;
        String code = J.str(pkg, "workflowCode");
        JSONObject def = null;
        for (int i = 0; i < ws.length(); i++) {
            JSONObject w = ws.optJSONObject(i);
            if (w == null) continue;
            if (code != null && code.equals(w.optString("code"))) return w;
            if (def == null && w.optBoolean("isDefault")) def = w;
        }
        if (code != null) return null; // gói trỏ tới quy trình không có tại khoang
        return def != null ? def : ws.optJSONObject(0);
    }

    private boolean hasWorkflows() {
        JSONArray ws = config == null ? null : config.optJSONArray("workflows");
        return ws != null && ws.length() > 0;
    }

    /** Hình thức rửa: của quy trình, không có thì của khoang gắn kiosk. */
    private String modelOf(JSONObject wf) {
        String m = wf == null ? null : J.str(wf, "washModel");
        if (m == null && config != null) m = J.str(config, "washModel");
        if (m == null && config != null) {
            JSONObject bay = config.optJSONObject("bay");
            if (bay != null && "SELF_SERVICE_BAY".equals(bay.optString("type"))) m = SELF_WASH;
        }
        return SELF_WASH.equals(m) ? SELF_WASH : AUTOMATIC_WASH;
    }

    private static boolean bareDevice(JSONObject s) {
        return StageEngine.DEVICE.equals(s.optString("controlType")) && J.str(s, "deviceFunction") == null;
    }

    /**
     * Chia quy trình rửa tự động thành ba đoạn theo số thứ tự trong mảng: [0, pre) trước khi máy rửa (đưa xe vào vị trí),
     * [pre, post) các công đoạn máy rửa (gửi cho máy làm kế hoạch), [post, n) sau khi máy báo xong.
     */
    static int[] autoSplit(JSONArray stages) {
        int n = stages.length(), pre = 0, post = n;
        while (pre < n && bareDevice(stages.optJSONObject(pre))) pre++;
        while (post > pre && bareDevice(stages.optJSONObject(post - 1))) post--;
        return new int[]{pre, post};
    }

    /** null nếu bán được gói này với thiết bị tại trạm; ngược lại là lý do (CFG-04). */
    private String unsellableReason(JSONObject pkg) {
        JSONObject wf = workflowOf(pkg);
        String model = modelOf(wf);
        if (!hasWorkflows()) return SELF_WASH.equals(model) ? "máy chủ chưa gửi quy trình tự rửa" : null;
        if (wf == null) return "không có quy trình " + J.str(pkg, "workflowCode") + " tại khoang này";
        JSONArray st = wf.optJSONArray("stages");
        if (st == null || st.length() == 0) return "quy trình " + wf.optString("code") + " không có công đoạn";
        if (SELF_WASH.equals(model)) {
            for (int i = 0; i < st.length(); i++) {
                String fn = J.str(st.optJSONObject(i), "deviceFunction");
                if (fn != null && !fn.trim().isEmpty() && !driver.supportsFunction(fn.trim().toUpperCase()))
                    return "thiết bị tại trạm chưa khai báo chức năng " + fn;
            }
        }
        return null;
    }

    /** Dựng lại danh sách gói bán được, kèm hình thức và các công đoạn để hiển thị. Gọi mỗi khi áp dụng cấu hình. */
    private void rebuildCatalog() {
        JSONArray out = new JSONArray();
        List<String> ms = new ArrayList<>();
        JSONArray pk = config == null ? null : config.optJSONArray("packages");
        for (int i = 0; pk != null && i < pk.length(); i++) {
            JSONObject p = pk.optJSONObject(i);
            if (p == null) continue;
            String why = unsellableReason(p);
            if (why != null) { log.warn("Không bán gói " + p.optString("id") + ": " + why); continue; }
            JSONObject wf = workflowOf(p);
            String model = modelOf(wf);
            JSONObject e = J.copy(p);
            J.put(e, "washModel", model);
            if (wf != null) {
                JSONArray st = StageEngine.normalizeAll(wf.optJSONArray("stages"));
                int[] sp = SELF_WASH.equals(model) ? new int[]{0, st.length()} : autoSplit(st);
                JSONArray disp = new JSONArray();
                double total = 0;
                for (int k = sp[0]; k < sp[1]; k++) {
                    JSONObject s = st.optJSONObject(k);
                    disp.put(J.o("name", s.optString("stageName"), "seconds", (int) Math.round(s.optDouble("targetSeconds"))));
                    total += s.optDouble("targetSeconds");
                }
                J.put(e, "workflowCode", wf.optString("code"));
                J.put(e, "workflowName", wf.optString("name"));
                J.put(e, "stages", disp);
                J.put(e, "totalSeconds", (int) Math.round(total));
            }
            out.put(e);
            if (!ms.contains(model)) ms.add(model);
        }
        ms.sort((a, b) -> a.equals(b) ? 0 : SELF_WASH.equals(a) ? -1 : 1); // Tự rửa đứng trước
        // Các loại xe có gói bán được, theo thứ tự cố định (VEH-01). Máy chủ đời cũ không ghi loại xe: danh sách rỗng.
        JSONArray vts = new JSONArray();
        for (String t : VEHICLE_TYPES)
            for (int i = 0; i < out.length(); i++) if (t.equals(J.str(out.optJSONObject(i), "vehicleType"))) { vts.put(t); break; }
        vehicleTypes = vts;
        catalog = out;
        models = new JSONArray(ms);
        selfCapable = ms.contains(SELF_WASH);
    }

    /** Gói theo mã và loại xe. Cùng mã gói lặp lại cho mỗi loại xe; vt null thì lấy gói đầu tiên (loại xe đầu trong cấu hình). */
    private JSONObject catalogEntry(String id, String vt) {
        for (int i = 0; i < catalog.length(); i++) {
            JSONObject e = catalog.optJSONObject(i);
            if (id != null && id.equals(String.valueOf(e.opt("id"))) && (vt == null || vt.equals(J.str(e, "vehicleType")))) return e;
        }
        return null;
    }

    // ----- Phiên hiện tại -----
    private boolean isSelf() { return data != null && SELF_WASH.equals(data.optString("washModel")); }
    private JSONArray stages() { return data == null ? null : data.optJSONArray("stages"); }
    private boolean selfWashing() { return sid != null && WASHING.equals(state) && isSelf() && !recovering; }
    private JSONObject selfCurrent() { return selfWashing() && stages() != null ? StageEngine.current(stages()) : null; }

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

    /** Họ tên chủ xe: bỏ dấu, chữ in hoa, chỉ chữ cái và dấu cách; 2 đến 60 ký tự. Sai thì null (OWNER-03). */
    static String normName(String n) {
        if (n == null) return null;
        n = java.text.Normalizer.normalize(n, java.text.Normalizer.Form.NFD).replaceAll("\\p{M}", "")
            .replace('đ', 'd').replace('Đ', 'D').toUpperCase(java.util.Locale.ROOT)
            .replaceAll("[^A-Z ]", " ").replaceAll("\\s+", " ").trim();
        return n.replace(" ", "").length() >= 2 && n.length() <= 60 ? n : null;
    }

    /** Có hỏi thông tin chủ xe không: off, optional, required. Máy chủ không nói gì thì là off (OWNER-02). */
    String ownerInfoMode() {
        String m = config == null ? null : J.str(config, "ownerInfo");
        if (m == null) return "off";
        m = m.trim().toLowerCase(java.util.Locale.ROOT);
        return "optional".equals(m) || "required".equals(m) ? m : "off";
    }

    /** Biển số camera đọc đã đăng ký trên WashConnect chưa (máy chủ trả customer khi biển khớp một khách). */
    private static boolean registered(JSONObject det) { return det != null && det.optJSONObject("customer") != null; }

    /** Khách đánh giá 1–5 sao ở màn hình rửa xong (thay khâu kiểm tra chất lượng). */
    public void rate(int stars) {
        post(() -> {
            if (!COMPLETED.equals(state) || stars < 1 || stars > 5 || data.has("stars")) return;
            J.put(data, "stars", stars);
            persist(state, "rated " + stars);
            emit("visit.rated", visitId(), stars <= 2 ? "warning" : "info", null, null, J.o("stars", stars));
        });
    }

    private String doSelect(String packageId, List<String> optionCodes, String method, String plate, String rawPhone, String rawOwner,
                            String vehicleType) {
        final boolean given = linkGiven, moved = given && linkMoved;
        JSONObject det = given ? camDetection(linkedCam) : currentDetection();
        linkGiven = false; linkedCam = null; linkMoved = false;
        String block = salesBlockReason();
        if (block != null) return block;
        JSONObject pkg = catalogEntry(packageId, vehicleType);
        if (pkg == null) return vehicleType != null && catalogEntry(packageId, null) != null ? "Gói này không bán cho loại xe đã chọn" : "Gói không tồn tại";
        if (method == null || method.isEmpty()) method = "vietqr";
        if (!methods().contains(method)) return "Phương thức thanh toán chưa bật";
        String phone = normPhone(rawPhone);
        // Thông tin chủ xe: chỉ nhận khi máy chủ có lưu (ownerInfo khác off). Có họ tên thì phải đủ và đúng cả hai.
        String ownerMode = ownerInfoMode(), owner = null;
        if (!"off".equals(ownerMode) && rawOwner != null && !rawOwner.trim().isEmpty()) {
            owner = normName(rawOwner);
            if (owner == null) return "Họ tên chủ xe cần từ 2 đến 60 chữ cái";
            if (phone == null) return "Số điện thoại cần đủ 10 số, bắt đầu bằng số 0";
        }
        if ("required".equals(ownerMode) && owner == null && plate != null) {
            // Biển camera đọc mà máy chủ đã báo chưa đăng ký: chặn ngay. Biển khách nhập tay hoặc đã sửa thì
            // kiosk không biết, máy chủ trả OWNER_REQUIRED và giao diện mời điền rồi tạo lại lượt (OWNER-05).
            if (det != null && !registered(det) && plate.equals(normPlate(J.str(det, "plateNumber")))) return "Cần họ tên và số điện thoại chủ xe";
        }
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
        JSONObject wf = workflowOf(pkg);
        String model = pkg.optString("washModel", AUTOMATIC_WASH);
        sid = UUID.randomUUID().toString();
        data = J.o("packageId", pkg.optString("id"), "packageName", pkg.optString("name"),
            "programId", pkg.optInt("programId", 1), "optionsMask", mask, "optionCodes", chosen,
            "durationS", pkg.optInt("durationSeconds", 300), "steps", pkg.optJSONArray("steps"),
            "amount", amount, "method", method, "createdAt", iso(srv()), "washModel", model);
        // Luôn gửi loại xe của gói đã chọn để máy chủ tính đúng bảng giá (giá mỗi loại xe khác nhau).
        if (J.str(pkg, "vehicleType") != null) J.put(data, "vehicleType", J.str(pkg, "vehicleType"));
        if (wf != null) {
            // Bản chụp quy trình lấy từ cấu hình; khi máy chủ trả steps[] lúc tạo lượt thì bản của máy chủ thay thế.
            J.put(data, "workflowCode", wf.optString("code"));
            J.put(data, "workflowName", wf.optString("name"));
            J.put(data, "workflowVersion", wf.optInt("version"));
            J.put(data, "stages", StageEngine.normalizeAll(wf.optJSONArray("stages")));
            if (pkg.has("totalSeconds") && AUTOMATIC_WASH.equals(model)) J.put(data, "durationS", pkg.optInt("totalSeconds"));
        }
        if (plate != null) {
            J.put(data, "plateNumber", plate);
            if (det == null) J.put(data, "plateSource", "manual");
            else {
                // Máy chủ chỉ nhận lần đọc của chính khoang này. Lần đọc ở nơi khác thì ghi lại cho khoang này trước khi tạo lượt.
                if (moved) J.put(data, "anprRead", plateBody("chuyen-" + J.str(det, "eventId"), normPlate(J.str(det, "plateNumber")),
                    det.optInt("confidence", PlateRead.NOT_REPORTED), J.str(det, "capturedAt") == null ? iso(srv()) : J.str(det, "capturedAt")));
                else J.put(data, "anprEventId", J.str(det, "eventId"));
                J.put(data, "plateSource", plate.equals(normPlate(J.str(det, "plateNumber"))) ? "anpr" : "anpr_corrected");
            }
        }
        if (det != null) {
            usedAnprEventId = J.str(det, "eventId");
            if (detection != null && usedAnprEventId != null && usedAnprEventId.equals(J.str(detection, "eventId"))) detection = null;
        }
        if (phone != null) J.put(data, "customerPhone", phone);
        if (owner != null) { J.put(data, "ownerName", owner); J.put(data, "ownerConsent", true); }
        // Xe đã gắn với khách trên WashConnect: màn hình cuối báo lượt này có trong app (RET-02).
        J.put(data, "registered", plate != null && (owner != null || det != null && registered(det) && plate.equals(normPlate(J.str(det, "plateNumber")))));
        state = CREATING;
        stateSince = mono();
        createFailures = 0;
        nextCreateAt = 0;
        store.saveSession(sid, state, data, false, "created");
        store.audit("session", sid + " chọn " + pkg.optString("id") + " " + amount + "đ " + method
            + (wf != null ? " quy trình " + wf.optString("code") : ""));
        tick();
        return null;
    }

    private void setState(String to, String note) {
        String from = state;
        state = to;
        stateSince = mono();
        persist(to, note);
        log.info("Phiên " + sid + ": " + from + " -> " + to + (note != null ? " (" + note + ")" : ""));
    }

    private void persist(String st, String note) {
        if (sid != null) store.saveSession(sid, st, data, false, note);
    }

    private void closeSession() {
        if (sid == null) return;
        store.saveSession(sid, state, data, true, "closed");
        lastPackagePlate = null;
        // Chỉ khi khách đã trả tiền. Khách hủy hoặc hết giờ trả tiền thì vẫn được chào lại.
        if (COMPLETED.equals(state) || FAULTED.equals(state) || ABANDONED.equals(state)) { washedAt = mono(); washedPlate = J.str(data, "plateNumber"); }
        long began = parseTime(J.str(data, "createdAt"));
        queueFrom = began > 0 ? began : srv(); queueUntil = mono() + set.anprMaxAgeS * 1000L;
        sid = null; state = null; data = null;
        lastProgressStep = -1;
        if (pendingClockOffset != null) { clockOffsetMs = pendingClockOffset; clockSynced = true; pendingClockOffset = null; }
        if (pendingConfig != null) { applyConfig(pendingConfig, true); pendingConfig = null; }
    }

    private static boolean isTerminal(String s) {
        return COMPLETED.equals(s) || EXPIRED.equals(s) || CANCELLED.equals(s) || FAULTED.equals(s)
            || ABANDONED.equals(s) || ERROR.equals(s);
    }

    private int resultScreenS(String s) {
        if (COMPLETED.equals(s)) return set.doneScreenS;
        if (FAULTED.equals(s) || ABANDONED.equals(s)) return set.failScreenS;
        // Máy chủ đòi hoặc không nhận thông tin chủ xe: giữ màn hình đủ lâu để giao diện đưa khách sang điền (OWNER-05).
        String fr = ERROR.equals(s) && data != null ? J.str(data, "failReason") : null;
        if (fr != null && fr.startsWith("OWNER_")) return set.failScreenS;
        return set.expiredScreenS;
    }

    private void tick() {
        long now = mono();
        if (sid == null) return;

        if (recovering) {
            if (!machineSeen && now - bootMono < set.recoveryWaitS * 1000L) return;
            // Tự rửa cần giờ đáng tin để tính tiếp bộ đếm: chờ thêm vài giây cho lần đồng bộ giờ đầu tiên.
            if (isSelf() && WASHING.equals(state) && !clockSynced && now - bootMono < Math.min(set.recoveryWaitS, 5) * 1000L) return;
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
                // Khách đã đút đủ tiền giấy mà máy chủ chưa kịp xác nhận (mạng chậm): chờ thêm 2 phút rồi mới hủy.
                if (exp > 0 && data.optInt("cashInserted") >= data.optInt("amount")) exp += 120_000L;
                if (exp > 0 && srv() > exp + 3000) { if (!inflightCancel) cancelVisit("payment_timeout"); }
                else if (!inflightPoll && now >= nextPollAt) pollPayment();
                break;
            }
            case PAID:
                if (inflightStart) break;
                if (machine.online && machine.state == MachineStatus.READY) {
                    if (isSelf()) setState(SELF_READY, "chờ khách bấm bắt đầu");
                    else startMachine();
                } else if (now - stateSince > set.paidMachineWaitS * 1000L) fault("machine_unavailable", "Máy không sẵn sàng sau khi khách đã trả tiền");
                break;
            case SELF_READY:
                if (machineFaulted()) fault(machine.state == MachineStatus.ESTOP ? "estop" : "machine_error", "Máy báo lỗi " + machine.errorCode);
                else if (now - stateSince > set.selfStartTimeoutS * 1000L) abandon("start_timeout");
                break;
            case POSITIONING:
                syncWithMachine();
                if (POSITIONING.equals(state) && now - stateSince > set.positioningTimeoutS * 1000L) abandon("positioning_timeout");
                break;
            case WASHING:
                if (isSelf()) { tickSelf(); break; }
                syncWithMachine();
                if (WASHING.equals(state) && !machine.online && now - machineOfflineSince > set.washingOfflineFaultS * 1000L)
                    fault("plc_offline", "Mất kết nối máy rửa khi đang rửa");
                break;
            default:
                if (isTerminal(state) && now - stateSince > resultScreenS(state) * 1000L) closeSession();
        }
        retryPendingCancels();
    }

    private boolean machineFaulted() {
        return machine.online && (machine.state == MachineStatus.FAULT || machine.state == MachineStatus.ESTOP);
    }

    /** Sau khi mất điện/khởi động lại: đối chiếu phiên dở với trạng thái thật của máy. */
    private void recover() {
        switch (state) {
            case PAID:
                if (!isSelf() && data.has("seq") && machine.online && machine.ackSeq == data.optInt("seq")) {
                    setState(POSITIONING, "recovered: PLC đã nhận lệnh trước khi mất điện");
                    syncWithMachine();
                }
                break; // chưa gửi lệnh: luồng PAID bình thường sẽ gửi
            case POSITIONING:
                J.put(data, "recovered", true);
                syncWithMachine();
                break;
            case WASHING:
                J.put(data, "recovered", true);
                if (isSelf()) recoverSelf(); else syncWithMachine();
                break;
            default:
                break; // SELF_READY: thời gian chờ khách bấm Bắt đầu tính lại từ đầu
        }
    }

    /** Mất điện giữa lúc tự rửa (SELF-10): gián đoạn ngắn thì chạy tiếp theo mốc đã lưu, dài thì dừng lượt để khách được ghi credit. */
    private void recoverSelf() {
        long alive = 0;
        try { alive = Long.parseLong(store.getString("alive_at", "0")); } catch (Exception ignored) { }
        long gap = srv() - alive;
        if (alive <= 0 || gap < -5000 || gap > set.selfRecoveryMaxGapS * 1000L || stages() == null) {
            store.audit("recover", sid + " tự rửa gián đoạn " + (alive <= 0 ? "không rõ" : (gap / 1000) + " giây") + ": dừng lượt");
            fault("power_loss", "Kiosk bị gián đoạn khi khách đang tự rửa");
            return;
        }
        store.audit("recover", sid + " tự rửa gián đoạn " + (gap / 1000) + " giây: chạy tiếp");
        persist(state, "recovered");
    }

    // ----- Rửa tự động: theo dõi máy -----
    private void syncWithMachine() {
        if (!machine.online) return;
        long sinceStart = mono() - stateSince;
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
                onMachineStage(machine.step);
            }
        }
    }

    /** Máy báo đang chạy công đoạn thứ `index` của kế hoạch (1..N): ghi lại và báo máy chủ (AUTO-02). */
    private void onMachineStage(int index) {
        JSONArray st = stages();
        if (st == null || index <= 0) return;
        int[] sp = autoSplit(st);
        int pos = sp[0] + index - 1;
        if (pos < sp[0] || pos >= sp[1]) return;
        applyEngine(StageEngine.startStage(st, st.optJSONObject(pos).optInt("sequenceNo"), srv(), StageEngine.SRC_DEVICE));
    }

    private boolean counterAdvanced() {
        int start = data.optInt("counterAtStart", -1);
        return start >= 0 && machine.washCounter >= 0 && machine.washCounter != start;
    }

    private void toWashing() {
        long at = srv();
        J.put(data, "startedAt", iso(at));
        J.put(data, "washStartedMs", at);
        setState(WASHING, null);
        JSONArray st = stages();
        if (st != null) {
            // Công đoạn "đưa xe vào vị trí" xong, công đoạn rửa đầu tiên bắt đầu.
            int[] sp = autoSplit(st);
            if (sp[0] < sp[1]) applyEngineAt(StageEngine.startStage(st, st.optJSONObject(sp[0]).optInt("sequenceNo"), at, StageEngine.SRC_DEVICE));
        }
        emitAt("wash.started", visitId(), "info", null, null,
            J.o("sessionSeq", data.optInt("seq"), "programId", data.optInt("programId"), "optionsMask", data.optInt("optionsMask"),
                "washModel", data.optString("washModel"), "workflowCode", J.str(data, "workflowCode"), "localSessionId", sid), at);
    }

    /** Rửa tự động: máy báo xong là lượt đóng (AUTO-03). */
    private void complete() {
        long at = srv();
        J.put(data, "completedAt", iso(at));
        if (stages() != null) StageEngine.finishAll(stages(), at, StageEngine.SRC_DEVICE);
        setState(COMPLETED, null);
        emitAt("wash.completed", visitId(), "info", null, null,
            J.o("sessionSeq", data.optInt("seq"), "counters", J.o("washes", machine.washCounter),
                "washModel", data.optString("washModel"), "recovered", data.optBoolean("recovered")), at);
        store.audit("session", sid + " rửa xong");
        // Bước xe ra (EXIT-01, EXIT-02): máy giữ HOÀN TẤT tới khi xe rời khoang rồi mới về SẴN SÀNG.
        // Máy không biết xe ra lúc nào (EXIT-03): không theo dõi, không đoán giờ xe ra.
        if (!driver.sensesExit()) {
            store.audit("session", "máy không báo xe ra, không ghi giờ xe ra của lượt " + visitIdOrNull());
        } else if (machine.online && machine.state == MachineStatus.DONE) {
            exitWait = J.o("visitId", visitIdOrNull(), "sid", sid, "since", at);
            store.putString("exit_wait", exitWait.toString());
        } else if (machine.online && machine.state == MachineStatus.READY && !data.optBoolean("recovered")) {
            // Máy về SẴN SÀNG ngay (không giữ HOÀN TẤT): xe vừa rời khoang, ngay lúc kiosk thấy.
            exitWait = J.o("visitId", visitIdOrNull(), "sid", sid, "since", at);
            vehicleExited(at);
        }
    }

    /**
     * Theo dõi xe của lượt vừa rửa xong rời khoang. Chỉ ghi giờ xe ra khi chính kiosk thấy máy chuyển từ HOÀN TẤT sang
     * SẴN SÀNG. Không thấy (mất kết nối, khởi động lại, máy qua trạng thái lỗi) thì bỏ, không đoán giờ.
     */
    private void watchExit(MachineStatus prev, MachineStatus st) {
        if (exitWait == null || !st.online || st.state == MachineStatus.DONE) return;
        if (st.state == MachineStatus.FAULT || st.state == MachineStatus.ESTOP || st.state == MachineStatus.MAINTENANCE) return;
        if (prev.online && prev.state == MachineStatus.DONE && st.state == MachineStatus.READY) vehicleExited(srv());
        else {
            store.audit("session", "không ghi giờ xe ra của lượt " + J.str(exitWait, "visitId") + ": kiosk không thấy máy chuyển từ hoàn tất sang sẵn sàng");
            clearExitWait();
        }
    }

    private void vehicleExited(long at) {
        String vid = J.str(exitWait, "visitId");
        long waited = Math.max(0, (at - exitWait.optLong("since", at)) / 1000);
        if (vid != null) emitAt(EXIT_EVENT, vid, "info", null, "Xe đã ra khỏi khu rửa",
            J.o("source", "machine", "waitedSeconds", waited), at);
        store.audit("session", "xe của lượt " + vid + " đã ra khỏi khoang sau " + waited + " giây");
        if (sid != null && sid.equals(J.str(exitWait, "sid")) && data != null) {
            J.put(data, "exitedAt", iso(at));
            persist(state, "xe đã ra");
        }
        clearExitWait();
    }

    private void clearExitWait() {
        exitWait = null;
        store.putString("exit_wait", "");
    }

    private void fault(String reason, String message) {
        J.put(data, "failReason", reason);
        J.put(data, "errorCode", machine.errorCode);
        setState(FAULTED, reason);
        emit("wash.faulted", visitId(), "error", machine.errorCode > 0 ? Integer.toString(machine.errorCode) : null, message,
            J.o("reason", reason, "sessionSeq", data.optInt("seq"), "washModel", data.optString("washModel"), "localSessionId", sid));
        store.audit("money", sid + " lỗi sau khi đã trả tiền (" + reason + "), máy chủ sẽ ghi credit cho khách");
    }

    private void abandon(String reason) {
        J.put(data, "failReason", reason);
        if (!isSelf() && machine.online && machine.state == MachineStatus.WAITING_POSITION) {
            plc.execute(() -> { try { driver.softStop(store.nextSeq()); } catch (Exception e) { log.warn("Dừng mềm: " + e.getMessage()); } });
        }
        setState(ABANDONED, reason);
        emit("wash.abandoned", visitId(), "warning", null,
            isSelf() ? "Khách đã trả tiền nhưng không bắt đầu tự rửa" : "Khách đã trả tiền nhưng không vào vị trí",
            J.o("reason", reason, "washModel", data.optString("washModel"), "localSessionId", sid));
        store.audit("money", sid + " khách không vào rửa (" + reason + "), máy chủ sẽ ghi credit");
    }

    // =====================================================================
    // Tự rửa: kiosk tự chạy từng công đoạn
    // =====================================================================
    private void beginSelfWash() {
        JSONArray st = stages();
        if (st == null || st.length() == 0) { fault("no_workflow", "Lượt tự rửa không có công đoạn nào"); return; }
        long at = srv();
        J.put(data, "startedAt", iso(at));
        J.put(data, "washStartedMs", at);
        store.putString("alive_at", Long.toString(at));
        setState(WASHING, "khách bấm bắt đầu");
        emitAt("wash.started", visitId(), "info", null, null,
            J.o("washModel", SELF_WASH, "workflowCode", J.str(data, "workflowCode"), "localSessionId", sid), at);
        applyEngine(StageEngine.startSession(st, at));
        store.audit("session", sid + " bắt đầu tự rửa");
    }

    private void tickSelf() {
        long now = mono(), t = srv();
        if (machineFaulted()) { fault(machine.state == MachineStatus.ESTOP ? "estop" : "machine_error", "Máy báo lỗi " + machine.errorCode); return; }
        if (!machine.online && now - machineOfflineSince > set.selfOfflineFaultS * 1000L) {
            fault("plc_offline", "Mất kết nối bộ điều khiển khi khách đang tự rửa");
            return;
        }
        JSONArray st = stages();
        // Tạm dừng quá lâu thì tự chạy tiếp, để khoang không bị giữ mãi (SELF-06).
        JSONObject cur = StageEngine.current(st);
        if (cur != null && cur.has("pausedAt") && t - cur.optLong("pausedAt") > set.pauseMaxS * 1000L)
            applyEngine(StageEngine.resume(st, cur.optInt("sequenceNo"), t, StageEngine.SRC_DEVICE));
        if (!selfWashing()) return;
        applyEngine(StageEngine.advance(st, t));
        if (!selfWashing()) return;
        if (now >= nextAliveAt) { nextAliveAt = now + 2000; store.putString("alive_at", Long.toString(t)); }
        if (!inflightVisit && now >= nextVisitPollAt) pollVisit();
    }

    /** Ghi kết quả của bộ đếm: gửi sự kiện stage.*, lưu phiên, xử lý khi hết quy trình. */
    private void applyEngine(StageEngine.Result r) {
        applyEngineAt(r);
        if (r.outcome != null && selfWashing()) {
            if (StageEngine.OUT_FAULT.equals(r.outcome)) fault("stage_timeout", "Công đoạn " + r.outcomeSeq + " quá giờ");
            else completeSelf(r.outcome);
        }
    }

    private void applyEngineAt(StageEngine.Result r) {
        for (StageEngine.Ev e : r.events) {
            // Việc do nhân viên quyết định trên WashConnect thì máy chủ đã biết: không gửi ngược lại.
            if (StageEngine.SRC_STAFF.equals(e.source)) continue;
            emitAt(e.type, visitId(), "info", null, null,
                J.o("sequenceNo", e.seq, "source", StageEngine.SRC_CUSTOMER.equals(e.source) ? "customer" : "device"), e.at);
        }
        if (r.changed) persist(state, null);
    }

    private void completeSelf(String outcome) {
        long at = srv();
        J.put(data, "completedAt", iso(at));
        J.put(data, "selfOutcome", outcome);
        setState(COMPLETED, outcome);
        emitAt("wash.completed", visitId(), "info", null, null,
            J.o("washModel", SELF_WASH, "outcome", outcome, "endedBy", "staff".equals(outcome) ? "staff" : null,
                "recovered", data.optBoolean("recovered")), at);
        store.audit("session", sid + " tự rửa xong (" + outcome + ")");
    }

    /**
     * Bật đúng chức năng của công đoạn đang chạy, tắt khi công đoạn kết thúc, tạm dừng hoặc lượt đóng (SELF-03).
     * Sau khi khởi động, việc đầu tiên là tắt hết vì chưa biết van nào đang mở (SELF-10).
     */
    private void ensureFunction() {
        if (inflightFn || !machine.online) return;
        JSONArray st = selfWashing() ? stages() : null;
        JSONObject cur = st == null ? null : StageEngine.current(st);
        String want = st == null ? null : StageEngine.desiredFunction(st);
        long t = srv();
        long until = want == null ? 0 : StageEngine.expiryAt(cur);
        if (!fnKnown) {
            // Trạm không bán tự rửa thì không gửi lệnh chức năng nào cả (PLC có thể không biết lệnh này).
            if (!selfCapable && (sid == null || !isSelf())) return;
            sendFunction(null, 0, 0);
            return;
        }
        boolean same = want == null ? appliedFn == null : want.equals(appliedFn);
        // Cùng chức năng nhưng công đoạn kéo dài hơn giới hạn đã gửi (nhân viên gia hạn, hoặc vừa tiếp tục sau tạm dừng): gửi lại.
        if (same && (want == null || appliedFnUntil >= until)) return;
        if (want == null) { sendFunction(null, 0, 0); return; }
        int maxS = (int) Math.max(1, Math.ceil((until - t) / 1000.0)) + set.functionGuardS;
        sendFunction(want, maxS, t + maxS * 1000L - set.functionGuardS * 1000L);
    }

    private void sendFunction(final String fn, final int maxS, final long until) {
        inflightFn = true;
        final int seq = store.nextSeq();
        final String key = sid;
        plc.execute(() -> {
            Exception err = null;
            try { driver.setFunction(fn, maxS, seq); } catch (Exception e) { err = e; }
            final Exception fe = err;
            post(() -> {
                inflightFn = false;
                if (fe == null) {
                    boolean changed = !fnKnown || (fn == null ? appliedFn != null : !fn.equals(appliedFn));
                    fnKnown = true; appliedFn = fn; appliedFnUntil = until; fnFailures = 0;
                    if (changed) store.audit("plc", fn == null ? "Tắt mọi chức năng tự rửa" : "Bật " + fn + " tối đa " + maxS + " giây");
                    return;
                }
                fnFailures++;
                log.warn("Lệnh chức năng " + (fn == null ? "TẮT" : fn) + " thất bại lần " + fnFailures + ": " + fe.getMessage());
                if (fnFailures < set.functionMaxFailures) return;
                fnFailures = 0;
                if (fn != null && key != null && key.equals(sid) && selfWashing()) {
                    fault("function_failed", "Không bật được " + fn + ": " + fe.getMessage());
                } else if (fn == null) {
                    // Không tắt được sau nhiều lần: báo về máy chủ để nhân viên kiểm tra, rồi thôi không gửi dồn dập nữa.
                    fnKnown = true; appliedFn = null; appliedFnUntil = 0;
                    emit("machine.error", visitIdOrNull(), "error", "function_off_failed", "Không gửi được lệnh tắt chức năng tự rửa: " + fe.getMessage(), null);
                    store.audit("plc", "KHÔNG gửi được lệnh tắt chức năng tự rửa: " + fe.getMessage());
                }
            });
        });
    }

    /** Hỏi máy chủ về lượt đang tự rửa, để làm theo nhân viên (SELF-11). Mất mạng thì bỏ qua, kiosk vẫn tự chạy. */
    private void pollVisit() {
        inflightVisit = true;
        final String key = sid, vid = visitId();
        if (vid == null) { inflightVisit = false; nextVisitPollAt = mono() + set.visitPollMs; return; }
        net.execute(() -> {
            JSONObject v = null;
            try { v = backend.getVisit(vid); } catch (ApiException e) { if (!e.isNetwork()) log.warn("Hỏi lượt: " + e.getMessage()); }
            final JSONObject fv = v;
            post(() -> {
                inflightVisit = false;
                nextVisitPollAt = mono() + set.visitPollMs;
                if (fv == null) return;
                backendOk();
                if (key.equals(sid) && selfWashing()) applyServerSteps(fv.optJSONArray("steps"));
            });
        });
    }

    /** Chỉ làm theo máy chủ ở hai việc: nhân viên xác nhận/bỏ qua một công đoạn, và nhân viên gia hạn. */
    private void applyServerSteps(JSONArray remote) {
        JSONArray local = stages();
        if (remote == null || local == null) return;
        boolean extended = false;
        for (int i = 0; i < remote.length() && selfWashing(); i++) {
            JSONObject rs = remote.optJSONObject(i);
            JSONObject ls = rs == null ? null : StageEngine.find(local, rs.optInt("sequenceNo"));
            if (ls == null) continue;
            String rst = rs.optString("status");
            boolean rdone = StageEngine.COMPLETED.equals(rst) || StageEngine.SKIPPED.equals(rst);
            if (rdone && "staff".equals(J.str(rs, "completionSource")) && !StageEngine.isDone(ls)) {
                StageEngine.Result r = StageEngine.complete(local, ls.optInt("sequenceNo"), srv(), StageEngine.SRC_STAFF, StageEngine.SKIPPED.equals(rst));
                if (r.error == null) {
                    store.audit("staff", "Nhân viên " + (StageEngine.SKIPPED.equals(rst) ? "bỏ qua" : "xác nhận") + " công đoạn " + ls.optInt("sequenceNo") + " trên WashConnect");
                    applyEngine(r);
                }
            } else if (StageEngine.isLive(ls) && rs.has("targetSeconds") && StageEngine.extendTo(ls, rs.optDouble("targetSeconds"))) {
                extended = true;
                store.audit("staff", "Nhân viên gia hạn công đoạn " + ls.optInt("sequenceNo") + " lên " + rs.optDouble("targetSeconds") + " giây");
            }
        }
        if (extended && selfWashing()) persist(state, "extended");
    }

    // =====================================================================
    // Tiền mặt
    // =====================================================================
    private JSONObject cashCfg() {
        JSONObject p = config == null ? null : config.optJSONObject("payment");
        return p == null ? null : p.optJSONObject("cash");
    }
    /** Nhân viên xác nhận trên WashConnect. Máy chủ liệt kê cash mà không nói rõ cách nào thì coi là cách này. */
    private boolean cashStaff() { JSONObject c = cashCfg(); return c == null || c.optBoolean("staff"); }
    /** Máy nhận tiền giấy: máy chủ cho phép VÀ thiết bị đã khai báo trên kiosk. */
    private boolean cashAcceptor() { JSONObject c = cashCfg(); return c != null && c.optBoolean("acceptor") && driver.supportsCash(); }

    /** Theo dõi bộ đếm của máy nhận tiền và mở/khóa khe nhận tiền. Chạy mỗi nhịp, kể cả khi không có phiên (CASH-04). */
    private void tickCash() {
        if (!driver.supportsCash()) return;
        if (machine.online && machine.cashPulses >= 0) {
            int cur = machine.cashPulses;
            if (lastCashPulses < 0) { lastCashPulses = cur; store.putString("cash_pulses", Integer.toString(cur)); }
            int delta = (cur - lastCashPulses) & 0xffff;
            if (delta > 0) {
                lastCashPulses = cur;
                store.putString("cash_pulses", Integer.toString(cur));
                // Bộ đếm nhảy bất thường (PLC khởi động lại, đổi module): không coi là tiền.
                if (delta > 2000) store.audit("money", "Bộ đếm máy nhận tiền nhảy " + delta + " xung, bỏ qua");
                else onCashInserted(delta * set.cashPulseValue);
            }
        }
        boolean want = AWAITING_PAYMENT.equals(state) && !recovering && cashAcceptor() && "cash".equals(data.optString("method"));
        if (machine.online && !inflightCashGate && (cashGateOpen == null || cashGateOpen != want)) {
            inflightCashGate = true;
            plc.execute(() -> {
                boolean ok = true;
                try { driver.setCashEnabled(want); } catch (Exception e) { ok = false; log.warn("Mở/khóa máy nhận tiền: " + e.getMessage()); }
                final boolean fok = ok;
                post(() -> { inflightCashGate = false; if (fok) cashGateOpen = want; });
            });
        }
    }

    private void onCashInserted(int amount) {
        String vid = sid == null ? null : visitId();
        if (sid != null && data != null) {
            J.put(data, "cashInserted", data.optInt("cashInserted") + amount);
            J.put(data, "cashNotes", data.optInt("cashNotes") + 1);
            persist(state, "cash +" + amount);
        }
        // Lưu bền trước, gửi sau: sự kiện tiền không bao giờ mất và không gửi trùng (eventId).
        emit("cash.inserted", vid, "info", null, null, J.o("amount", amount, "noteId", UUID.randomUUID().toString()));
        store.audit("money", "Máy nhận tiền: +" + amount + "đ" + (vid != null ? " cho lượt " + vid : " (không có lượt đang chờ)"));
        if (AWAITING_PAYMENT.equals(state)) { nextPollAt = 0; flushOutbox(); }
    }

    // ----- Gọi máy chủ: tạo lượt -----
    private void createVisit() {
        inflightCreate = true;
        final String key = sid;
        final String idemKey = data.optString("createKey", sid);
        final JSONObject body = J.o("packageId", data.optString("packageId"), "optionCodes", data.optJSONArray("optionCodes"),
            "expectedAmount", data.optInt("amount"), "configVersion", configVersion, "localSessionId", sid);
        if (data.has("workflowCode")) J.put(body, "workflowCode", data.optString("workflowCode"));
        if (data.has("vehicleType")) J.put(body, "vehicleType", data.optString("vehicleType"));
        if (data.has("plateNumber")) J.put(body, "plateNumber", data.optString("plateNumber"));
        if (data.has("customerPhone")) J.put(body, "customerPhone", data.optString("customerPhone"));
        if (data.has("plateSource")) J.put(body, "plateSource", data.optString("plateSource"));
        if (data.has("anprEventId")) J.put(body, "anprEventId", data.optString("anprEventId"));
        // Khách bấm "Đồng ý và tiếp tục" ở màn hình thông tin chủ xe: máy chủ tạo khách và xe nếu biển chưa đăng ký.
        if (data.has("ownerName")) J.put(body, "owner", J.o("name", data.optString("ownerName"),
            "phone", data.optString("customerPhone"), "consent", true));
        final String method = data.optString("method", "vietqr");
        final JSONObject read = data.optJSONObject("anprRead") == null ? null : J.copy(data.optJSONObject("anprRead"));
        net.execute(() -> {
            JSONObject visit = null, intent = null;
            ApiException err = null;
            if (read != null) {
                try {
                    String id = J.str(backend.postPlateEvent(read), "eventId");
                    J.put(body, "anprEventId", id);
                    post(() -> { if (key.equals(sid)) { J.put(data, "anprEventId", id); data.remove("anprRead"); persist(state, "anpr_moved"); } });
                } catch (ApiException e) {
                    final boolean network = e.isNetwork();
                    if (!network) {
                        // Không ghi được lần đọc cho khoang này: bán như khách tự gõ biển số.
                        J.put(body, "plateSource", "manual");
                        post(() -> { if (key.equals(sid)) { data.remove("anprRead"); J.put(data, "plateSource", "manual"); persist(state, "anpr_not_moved"); } });
                    } else err = e;
                }
            }
            if (err == null) try {
                visit = backend.createVisit(body, idemKey);
                if (!"vietqr".equals(method)) intent = backend.createPaymentIntent(String.valueOf(visit.opt("id")), method, key + "-" + method);
            } catch (ApiException e) { err = e; }
            final JSONObject v = visit, in = intent;
            final ApiException fe = err;
            post(() -> {
                inflightCreate = false;
                if (!key.equals(sid) || !CREATING.equals(state)) return;
                if (v != null) {
                    backendOk();
                    J.put(data, "visitId", String.valueOf(v.opt("id")));
                    J.put(data, "visitCode", v.optString("code", null));
                    J.put(data, "payment", in != null ? in : v.optJSONObject("payment"));
                    adoptServerWorkflow(v);
                    if (fe != null) {
                        // Tạo lượt được nhưng cách trả đã chọn lỗi: quay về VietQR để khách vẫn trả được
                        J.put(data, "method", "vietqr");
                        showNotice("cash".equals(method) ? "Chưa nhận được tiền mặt lúc này, mời quét mã chuyển khoản"
                            : "Ví này đang lỗi, mời quét mã chuyển khoản ngân hàng");
                    }
                    nextPollAt = mono() + set.paymentPollMs;
                    setState(AWAITING_PAYMENT, "visit " + J.str(data, "visitId"));
                    return;
                }
                if (fe.isNetwork()) {
                    createFailures++;
                    if (createFailures >= 3) { J.put(data, "failReason", "backend_offline"); setState(ERROR, fe.getMessage()); }
                    else nextCreateAt = mono() + 2000;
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
                if ("OWNER_INVALID".equals(fe.code) && data.has("ownerName") && !"required".equals(ownerInfoMode())) {
                    // Không bắt buộc mà máy chủ không nhận thông tin chủ xe: vẫn bán cho khách, chỉ bỏ phần đăng ký.
                    // Bắt buộc thì không bỏ được: lượt dừng ở ERROR để giao diện mời khách điền lại (OWNER-05).
                    data.remove("ownerName");
                    data.remove("ownerConsent");
                    J.put(data, "createKey", data.optString("createKey", sid) + "-noowner");
                    persist(state, "retry_without_owner");
                    store.audit("session", sid + " máy chủ không nhận thông tin chủ xe: " + fe.getMessage());
                    nextCreateAt = 0;
                    return;
                }
                J.put(data, "failReason", fe.code != null ? fe.code : ("HTTP_" + fe.status));
                J.put(data, "failMessage", fe.getMessage());
                if (fe.status == 422) fetchConfig(true); // giá hoặc quy trình đổi: tải lại cấu hình
                setState(ERROR, fe.getMessage());
            });
        });
    }

    /** Máy chủ trả bản chụp quy trình của lượt (steps[]): dùng bản đó thay cho bản lấy từ cấu hình (MODE-02). */
    private void adoptServerWorkflow(JSONObject visit) {
        JSONArray steps = visit.optJSONArray("steps");
        if (steps == null || steps.length() == 0) return;
        J.put(data, "stages", StageEngine.normalizeAll(steps));
        String model = J.str(visit, "washModel");
        if (SELF_WASH.equals(model) || AUTOMATIC_WASH.equals(model)) J.put(data, "washModel", model);
        JSONObject wf = visit.optJSONObject("workflow");
        if (wf != null) {
            J.put(data, "workflowCode", wf.optString("code", data.optString("workflowCode")));
            J.put(data, "workflowVersion", wf.optInt("version", data.optInt("workflowVersion")));
            if (wf.has("name")) J.put(data, "workflowName", wf.optString("name"));
        }
    }

    private void doChangeMethod(String method) {
        if (!AWAITING_PAYMENT.equals(state) || inflightIntent) return;
        if (method == null || method.equals(data.optString("method"))) return;
        if (!methods().contains(method)) return;
        if (data.optInt("cashInserted") > 0) { showNotice("Máy đã nhận tiền giấy nên không đổi cách trả được"); return; }
        inflightIntent = true;
        final String key = sid, vid = visitId();
        net.execute(() -> {
            JSONObject p = null; ApiException err = null;
            try { p = backend.createPaymentIntent(vid, method, UUID.randomUUID().toString()); }
            catch (ApiException e) { err = e; }
            final JSONObject fp = p; final ApiException fe = err;
            post(() -> {
                inflightIntent = false;
                if (!key.equals(sid) || !AWAITING_PAYMENT.equals(state)) return;
                if (fp != null) {
                    backendOk();
                    J.put(fp, "method", fp.optString("method", method));
                    J.put(data, "payment", fp);
                    J.put(data, "method", method);
                    persist(state, "method " + method);
                } else {
                    showNotice(fe.isNetwork() ? "Mất kết nối, mời thử lại"
                        : "CASH_IN_PROGRESS".equals(fe.code) ? "Máy đã nhận tiền giấy nên không đổi cách trả được"
                        : "Phương thức này đang lỗi, mời chọn cách khác");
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
            post(() -> {
                inflightPoll = false;
                nextPollAt = mono() + set.paymentPollMs;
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
        if (r.has("cashReceived") && r.optInt("cashReceived") != data.optInt("cashReceived")) {
            J.put(data, "cashReceived", r.optInt("cashReceived")); // số máy chủ đã ghi, để hiển thị đối chiếu
            if (r.optInt("cashReceived") > 0 && AWAITING_PAYMENT.equals(state)) {
                // Máy chủ đã tự chuyển đơn sang tiền mặt khi nhận tờ đầu tiên.
                J.put(data, "method", "cash");
                JSONObject p = payment();
                J.put(p, "method", "cash"); J.put(p, "qrString", null);
                J.put(data, "payment", p);
            }
            persist(state, "cashReceived " + r.optInt("cashReceived"));
        }
        if ("paid".equals(ps) && AWAITING_PAYMENT.equals(state)) {
            J.put(data, "paidAmount", r.optInt("paidAmount"));
            J.put(data, "paidMethod", J.str(r, "paidMethod"));
            J.put(data, "paidAt", J.str(r, "paidAt"));
            J.put(data, "confirmedBy", J.str(r, "confirmedBy"));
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
            post(() -> {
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
                if (data.optInt("cashInserted") > 0)
                    store.audit("money", sid + " hủy khi máy đã nhận " + data.optInt("cashInserted") + "đ tiền giấy, máy chủ sẽ ghi credit");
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
        long now = mono();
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
            post(() -> store.putString("pending_cancels", left.toString()));
        });
    }

    // ----- Rửa tự động: ra lệnh cho máy -----
    /** Kế hoạch công đoạn gửi cho máy: từng cặp {mã chức năng, số giây} của các công đoạn máy rửa (AUTO-01). */
    private int[][] machinePlan() {
        JSONArray st = stages();
        if (st == null) return null;
        int[] sp = autoSplit(st);
        int[][] plan = new int[sp[1] - sp[0]][];
        for (int i = sp[0]; i < sp[1]; i++) {
            JSONObject s = st.optJSONObject(i);
            plan[i - sp[0]] = new int[]{Functions.code(J.str(s, "deviceFunction")), (int) Math.max(1, Math.round(s.optDouble("targetSeconds")))};
        }
        return plan;
    }

    private void startMachine() {
        inflightStart = true;
        final int seq = store.nextSeq();
        J.put(data, "seq", seq);
        J.put(data, "counterAtStart", machine.washCounter);
        persist(PAID, "gửi lệnh chạy seq " + seq);   // ghi trước khi gửi
        final int[][] plan = machinePlan();
        store.audit("plc", "START program=" + data.optInt("programId") + " options=" + data.optInt("optionsMask") + " seq=" + seq
            + (plan != null ? " kế hoạch " + plan.length + " công đoạn" : ""));
        final String key = sid;
        final int prog = data.optInt("programId", 1), mask = data.optInt("optionsMask"), dur = data.optInt("durationS", 300);
        plc.execute(() -> {
            Exception err = null;
            try { driver.startProgram(prog, mask, seq, dur, plan); } catch (Exception e) { err = e; }
            final Exception fe = err;
            post(() -> {
                inflightStart = false;
                if (!key.equals(sid) || !PAID.equals(state)) return;
                MachineStatus m = driver.status();
                if (fe == null || (m.online && m.ackSeq == seq)) {
                    machine = m;
                    setState(POSITIONING, "PLC đã nhận lệnh");
                    JSONArray st = stages();
                    // Công đoạn đầu (đưa xe vào vị trí) bắt đầu khi máy nhận lệnh.
                    if (st != null && st.length() > 0 && autoSplit(st)[0] > 0)
                        applyEngineAt(StageEngine.startStage(st, st.optJSONObject(0).optInt("sequenceNo"), srv(), StageEngine.SRC_DEVICE));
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
        watchExit(prev, st);
        watchButtons(prev, st);
        if (prev.online && !st.online) {
            machineOfflineSince = mono();
            emit("plc.offline", visitIdOrNull(), "error", null, st.offlineReason, null);
        } else if (!prev.online && st.online && machineSeenOnline) {
            emit("plc.online", visitIdOrNull(), "info", null, null, null);
            // Vừa nối lại: không biết trong lúc mất kết nối bộ điều khiển đã làm gì, gửi lại lệnh chức năng.
            appliedFnUntil = 0;
            if (appliedFn == null) fnKnown = !selfCapable;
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
        if (sid != null && !recovering && !isSelf() && (POSITIONING.equals(state) || WASHING.equals(state))) syncWithMachine();
    }

    /** Số lần bấm mới. Bộ đếm lùi hoặc nhảy xa là bộ điều khiển vừa khởi động lại, không phải khách bấm: bỏ qua. */
    private static int newPresses(int before, int after) {
        if (before < 0 || after < 0) return 0;
        int d = (after - before) & 0xffff;
        return d > 20 ? 0 : d;
    }

    /**
     * Nút bấm tại khoang (BTN-01, BTN-02): khách ở trong khoang không phải quay lại màn hình. Đi đúng con đường của nút trên
     * màn hình, nên cùng một luật: chưa trả tiền thì nút không có tác dụng, chưa đủ thời gian tối thiểu thì chưa sang bước được.
     */
    private void watchButtons(MachineStatus prev, MachineStatus st) {
        if (!set.bayButtons || !prev.online || !st.online || recovering || sid == null || !isSelf()) return;
        boolean go = newPresses(prev.startPresses, st.startPresses) > 0, hold = newPresses(prev.pausePresses, st.pausePresses) > 0;
        if (!go && !hold) return;
        if (SELF_READY.equals(state)) { if (go) beginSelfWash(); return; }
        JSONObject cur = selfCurrent();
        if (cur == null) return;
        int seq = cur.optInt("sequenceNo");
        boolean paused = StageEngine.PAUSED.equals(cur.optString("status"));
        StageEngine.Result r;
        if (paused) r = StageEngine.resume(stages(), seq, srv(), StageEngine.SRC_CUSTOMER);
        else if (hold) r = StageEngine.pause(stages(), seq, srv(), StageEngine.SRC_CUSTOMER);
        else r = StageEngine.complete(stages(), seq, srv(), StageEngine.SRC_CUSTOMER, false);
        if (r.error == null) applyEngine(r);
    }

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
        if (wrongMachine()) return "wrong_machine";   // trả tiền khoang này mà máy khoang khác chạy (LNK-03)
        switch (machine.state) {
            case MachineStatus.READY: break;
            case MachineStatus.FAULT: return "machine_fault";
            case MachineStatus.ESTOP: return "estop";
            case MachineStatus.MAINTENANCE: return "maintenance";
            case MachineStatus.DONE: return "exit_pending";   // xe vừa rửa chưa ra khỏi khoang (EXIT-01)
            default: return "machine_busy";
        }
        if (mono() - lastBackendOk > set.backendOfflineS * 1000L) return "backend_offline";
        if (catalog.length() == 0) return "no_packages";
        if (methods().isEmpty()) return "no_payment_method";
        return null;
    }

    private void backendOk() { lastBackendOk = mono(); }

    // =====================================================================
    // Đồng bộ với máy chủ
    // =====================================================================
    private void heartbeat() {
        if (inflightHeartbeat) return;
        inflightHeartbeat = true;
        String status;
        if (machineFaulted()) status = "error";
        else if (machine.online && machine.state == MachineStatus.MAINTENANCE) status = "maintenance";
        else if (sid != null || (machine.online && machine.state != MachineStatus.READY)) status = "busy";
        else status = "online";
        final JSONObject body = J.o("status", status, "machineState", selfWashing() ? "washing" : machine.heartbeatState(),
            "currentVisitId", idValue(visitIdOrNull()),
            "softwareVersion", set.softwareVersion, "uptimeSeconds", (mono() - bootMono) / 1000,
            "outboxPending", store.outboxCount(), "sentAt", iso(srv()),
            "metrics", J.o("driver", driver.name(), "plcError", machine.errorCode, "salesBlock", salesBlockReason(),
                "function", appliedFn, "clockOffsetMs", clockOffsetMs));
        final long sent = mono();
        net.execute(() -> {
            JSONObject r = null;
            try { r = backend.heartbeat(body); } catch (ApiException e) { log.warn("Heartbeat: " + e.getMessage()); }
            final JSONObject fr = r;
            post(() -> {
                inflightHeartbeat = false;
                if (fr == null) return;
                backendOk();
                syncClock(J.str(fr, "serverTime"), sent);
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
        final long sent = mono();
        net.execute(() -> {
            JSONObject c = null; boolean ok = false;
            try { c = backend.getConfig(ver); ok = true; } catch (ApiException e) { log.warn("Tải cấu hình: " + e.getMessage()); }
            final JSONObject fc = c; final boolean fok = ok;
            post(() -> {
                inflightConfig = false;
                if (!fok) return;
                backendOk();
                if (fc == null) return; // 304 không đổi
                syncClock(J.str(fc, "serverTime"), sent);
                if (sid != null) pendingConfig = fc; // không đổi giá hay quy trình giữa phiên (CFG-02)
                else applyConfig(fc, true);
            });
        });
    }

    private volatile JSONObject station;
    private volatile boolean stationLoaded;
    /** Đã nhận cấu hình của WashConnect ít nhất một lần chưa (kể cả bản lưu trong máy). */
    public boolean configLoaded() { return stationLoaded; }
    /** Cấu hình trạm WashConnect đặt cho khoang này, null nếu không đặt (STC-01). */
    public JSONObject stationConfig() { return station; }

    private void applyConfig(JSONObject c, boolean announce) {
        config = c;
        configVersion = J.str(c, "configVersion");
        saleEnabledServer = c.optBoolean("saleEnabled", true);
        saleDisabledReason = J.str(c, "saleDisabledReason");
        JSONObject st = StationConfig.of(c);
        station = st == null ? null : J.copy(st);
        stationLoaded = true;
        rebuildCatalog();
        store.putString("config", c.toString());
        if (announce) {
            emit("kiosk.config_applied", null, "info", null, null, J.o("configVersion", configVersion));
            log.info("Áp dụng cấu hình " + configVersion + ": " + catalog.length() + " gói, hình thức " + models);
        }
    }

    private void flushOutbox() {
        if (inflightFlush) return;
        final List<JSONObject> evs = store.pendingEvents(50);
        if (evs.isEmpty()) return;
        inflightFlush = true;
        net.execute(() -> {
            JSONArray arr = new JSONArray();
            for (JSONObject e : evs) {
                // Sự kiện do bản cũ xếp hàng có visitId dạng chuỗi: máy chủ chỉ nhận số nguyên.
                Object v = e.opt("visitId");
                if (v instanceof String) J.put(e, "visitId", idValue((String) v));
                arr.put(e);
            }
            JSONArray res = null;
            try { res = backend.postEvents(arr); } catch (ApiException e) {
                if (!e.isNetwork()) log.warn("Gửi sự kiện bị từ chối: " + e.getMessage());
                // Cả lô bị từ chối (400, ví dụ máy chủ chưa biết một loại sự kiện): gửi lại từng sự kiện một,
                // để một sự kiện lỗi không chặn cả hàng đợi (EVT-02).
                if (e.status == 400) res = postOneByOne(evs);
            }
            final JSONArray fr = res;
            post(() -> {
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

    /** Chạy trên luồng mạng. Sự kiện vẫn bị 400 khi gửi một mình thì coi như bị từ chối: ghi nhật ký rồi bỏ, không gửi lại. */
    private JSONArray postOneByOne(List<JSONObject> evs) {
        JSONArray out = new JSONArray();
        for (JSONObject e : evs) {
            try {
                JSONArray r = backend.postEvents(J.arr(e));
                for (int i = 0; i < r.length(); i++) out.put(r.opt(i));
            } catch (ApiException x) {
                if (x.status != 400) break;   // mất mạng hoặc máy chủ lỗi: lần sau gửi lại phần còn lại
                log.warn("Máy chủ không nhận sự kiện " + e.optString("type") + ": " + x.getMessage());
                out.put(J.o("eventId", e.optString("eventId"), "status", "rejected", "error", "INVALID_BODY"));
            }
        }
        return out.length() == 0 ? null : out;
    }

    // ----- ANPR: hỏi biển số camera vừa đọc, chỉ khi kiosk đang rảnh và mở bán -----
    private void fetchAnpr() {
        long now = mono();
        sendPlateRead();
        if (inflightAnpr || sid != null || config == null || now < anprRetryAt) return;
        inflightAnpr = true;
        final int maxAge = now < queueUntil ? Math.max(set.anprMaxAgeS, set.anprQueueS) : set.anprMaxAgeS;
        net.execute(() -> {
            JSONObject d = null; ApiException err = null;
            try { d = backend.getLatestPlate(maxAge); } catch (ApiException e) { err = e; }
            final JSONObject fd = d; final ApiException fe = err;
            post(() -> {
                inflightAnpr = false;
                if (fe != null) {
                    detection = null;
                    // Máy chủ chưa hỗ trợ ANPR: thử lại sau 10 phút, khách vẫn nhập tay được
                    if (!fe.isNetwork() && (fe.status == 404 || fe.status == 501)) anprRetryAt = mono() + 600_000;
                    return;
                }
                backendOk();
                if (sid != null) return;
                offerDetection(fd);
            });
        });
    }

    /** Nhận một lần đọc của máy chủ làm biển số đang chào, trừ khi nó đã dùng rồi hoặc là xe vừa rửa xong. */
    private void offerDetection(JSONObject d) {
        String id = d == null ? null : J.str(d, "eventId"), plate = d == null ? null : normPlate(J.str(d, "plateNumber"));
        if (plate == null || id != null && id.equals(usedAnprEventId) || isServing(plate)) { detection = null; return; }
        if (id != null && id.equals(entranceEventId)) J.put(d, "entrance", true);
        detection = d;
        currentDetection();
    }

    /** Lần đọc giao diện đưa lại, về cùng dạng với lần đọc của máy chủ. */
    private static JSONObject camDetection(JSONObject cam) {
        if (cam == null || J.str(cam, "id") == null || normPlate(J.str(cam, "plateNumber")) == null) return null;
        JSONObject d = J.o("eventId", J.str(cam, "id"), "plateNumber", J.str(cam, "plateNumber"), "capturedAt", J.str(cam, "capturedAt"));
        if (cam.has("confidence")) J.put(d, "confidence", cam.optInt("confidence"));
        if (cam.optBoolean("registered")) J.put(d, "customer", new JSONObject());
        return d;
    }

    /** Gói xe này rửa xong lần gần nhất tại màn hình này (RET-01), null nếu chưa có. Đọc kho một lần cho mỗi biển số. */
    String lastPackageOf(String plate) {
        if (plate == null) return null;
        if (plate.equals(lastPackagePlate)) return lastPackageId;
        lastPackagePlate = plate; lastPackageId = null;
        for (JSONObject x : store.recentSessions(300)) {
            JSONObject d = x.optJSONObject("data");
            if (d == null || !COMPLETED.equals(x.optString("state")) || !plate.equals(J.str(d, "plateNumber"))) continue;
            lastPackageId = J.str(d, "packageId");
            break;
        }
        return lastPackageId;
    }

    /** Biển số còn hiệu lực (chưa quá hạn), hoặc null. */
    private JSONObject currentDetection() {
        if (detection == null) return null;
        long at = parseTime(J.str(detection, "capturedAt"));
        // Xe vào làn lúc khách trước còn đang rửa thì vẫn đứng chờ ở đó: chưa tính là quá hạn.
        boolean queued = mono() < queueUntil && at >= queueFrom && srv() - at <= set.anprQueueS * 1000L;
        if (at > 0 && srv() - at > set.anprMaxAgeS * 1000L && !queued) { detection = null; return null; }
        return detection;
    }

    private void fetchCommands() {
        if (inflightCommands) return;
        inflightCommands = true;
        net.execute(() -> {
            JSONArray cmds = null;
            try { cmds = backend.listCommands(); } catch (ApiException e) { log.warn("Lấy lệnh: " + e.getMessage()); }
            final JSONArray fc = cmds;
            post(() -> {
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
        if (exp > 0 && srv() > exp) { ack(id, "rejected", "Lệnh đã hết hạn"); return; }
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
                    try { driver.startProgram(prog, 0, store.nextSeq(), 0, null); ack(id, "verified", "Đã chạy thử chương trình " + prog); }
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
        emitAt(type, visitId, severity, errorCode, message, d, srv());
    }

    /** at = thời điểm việc đó xảy ra (giờ máy chủ). Máy chủ ghi theo đúng mốc này, nên gửi bù sau khi mất mạng vẫn đúng. */
    private void emitAt(String type, String visitId, String severity, String errorCode, String message, JSONObject d, long at) {
        String id = UUID.randomUUID().toString();
        JSONObject e = J.o("eventId", id, "type", type, "occurredAt", iso(at), "severity", severity);
        if (visitId != null) J.put(e, "visitId", idValue(visitId));
        if (errorCode != null) J.put(e, "errorCode", errorCode);
        if (message != null) J.put(e, "message", message);
        if (d != null) J.put(e, "data", d);
        store.enqueueEvent(id, e);
    }

    // =====================================================================
    // Tiện ích
    // =====================================================================
    private String visitId() { return data == null ? null : J.str(data, "visitId"); }

    /** Mã lượt gửi lên máy chủ là số nguyên (hợp đồng API: visitId kiểu integer). Chuỗi số thì đổi sang số, null giữ null. */
    static Object idValue(String id) {
        if (id == null) return null;
        try { return Long.parseLong(id.trim()); } catch (NumberFormatException e) { return id; }
    }
    private String visitIdOrNull() { return sid == null ? null : visitId(); }
    private JSONObject payment() { JSONObject p = data == null ? null : data.optJSONObject("payment"); return p == null ? new JSONObject() : p; }

    /** Các cách trả tiền đang bật. Tiền mặt chỉ có khi có ít nhất một cách nhận (CASH-01). */
    private List<String> methods() {
        List<String> l = new ArrayList<>();
        JSONObject p = config == null ? null : config.optJSONObject("payment");
        JSONArray m = p == null ? null : p.optJSONArray("methods");
        if (m == null) { if (config != null) l.add("vietqr"); return l; }
        for (int i = 0; i < m.length(); i++) {
            String name = m.optString(i);
            if ("cash".equals(name) && !(cashStaff() || cashAcceptor())) continue;
            l.add(name);
        }
        return l;
    }

    private void showNotice(String text) { notice = text; noticeUntil = mono() + 6000; }

    static long parseTime(String iso) {
        if (iso == null) return 0;
        try { return Instant.parse(iso).toEpochMilli(); } catch (Exception e) { return 0; }
    }

    // =====================================================================
    // Ảnh chụp trạng thái cho giao diện
    // =====================================================================
    private JSONObject buildSnapshot() {
        long now = mono(), t = srv();
        String block = salesBlockReason();
        JSONObject loc = config == null ? null : config.optJSONObject("location");
        JSONObject bay = config == null ? null : config.optJSONObject("bay");
        List<String> methods = methods();
        JSONObject snap = J.o(
            "now", t,
            "demo", backend.isDemo(),
            "version", set.softwareVersion,
            "salesOpen", block == null,
            "blockReason", sid != null ? null : block,
            "saleDisabledReason", saleDisabledReason,
            "stationName", loc == null ? "" : loc.optString("name"),
            "hotline", loc == null ? "" : loc.optString("hotline"),
            "bayName", bay == null ? "" : bay.optString("name"),
            "packages", catalog,
            "models", models,
            "vehicleTypes", vehicleTypes,
            "methods", new JSONArray(methods),
            "cash", J.o("staff", methods.contains("cash") && cashStaff(), "acceptor", methods.contains("cash") && cashAcceptor()),
            "machine", machine.toJson(),
            "backendOnline", now - lastBackendOk < set.backendOfflineS * 1000L,
            "outbox", store.outboxCount(),
            "notice", now < noticeUntil ? notice : null);
        JSONObject det = sid == null ? currentDetection() : null;
        if (det != null) {
            JSONObject cust = det.optJSONObject("customer");
            J.put(snap, "detected", J.o("id", J.str(det, "eventId"), "plateNumber", normPlate(J.str(det, "plateNumber")),
                "displayPlate", det.optString("displayPlate", det.optString("plateNumber")),
                "needsConfirmation", det.optBoolean("needsConfirmation"),
                "registered", cust != null, "confidence", det.optInt("confidence"), "capturedAt", J.str(det, "capturedAt"), "entrance", det.optBoolean("entrance"),
                "customerName", cust == null ? null : J.str(cust, "displayName"),
                // Xe đã đăng ký thì máy chủ biết loại xe: giao diện không phải hỏi lại (VEH-02).
                "vehicleType", det.optJSONObject("vehicle") == null ? null : J.str(det.optJSONObject("vehicle"), "vehicleType"),
                "lastPackageId", lastPackageOf(normPlate(J.str(det, "plateNumber")))));
        }
        J.put(snap, "ownerInfo", ownerInfoMode());
        // Máy chủ có trả biển số camera đọc không (ANPR-08): không thì giao diện mời gõ biển số luôn thay vì chờ camera.
        J.put(snap, "anpr", mono() >= anprRetryAt && !Boolean.FALSE.equals(cameraOk));
        // Khóa thiết bị và bộ điều khiển này thật ra là của khoang nào (LNK-02, LNK-03).
        J.put(snap, "link", J.o("bayId", J.str(bay, "id"), "bayCode", J.str(bay, "code"), "bayName", J.str(bay, "name"), "locationId", J.str(loc, "id"),
            "machineBay", driver.bayCode(), "expectedBay", set.bayNumber));
        if (sid != null) {
            boolean self = isSelf();
            JSONObject s = J.o("id", sid, "state", recovering ? "RECOVERING" : state,
                "washModel", data.optString("washModel", AUTOMATIC_WASH),
                "packageName", data.optString("packageName"), "amount", data.optInt("amount"),
                "method", data.optString("method"), "visitCode", J.str(data, "visitCode"),
                "steps", data.optJSONArray("steps"), "failReason", J.str(data, "failReason"),
                "failMessage", J.str(data, "failMessage"), "errorCode", data.optInt("errorCode"),
                "stateAgeS", (now - stateSince) / 1000,
                "stars", data.optInt("stars", 0), "plateNumber", J.str(data, "plateNumber"), "hasContact", data.has("customerPhone") || data.has("plateNumber"),
                "registered", data.optBoolean("registered"));
            JSONObject p = payment();
            if (p.length() > 0) {
                long exp = parseTime(J.str(p, "expiresAt"));
                J.put(s, "payment", p);
                J.put(s, "expiresInS", exp > 0 ? Math.max(0, (exp - t) / 1000) : -1);
            }
            if (data.optInt("cashInserted") > 0 || "cash".equals(data.optString("method")))
                J.put(s, "cash", J.o("inserted", data.optInt("cashInserted"), "received", data.optInt("cashReceived"),
                    "staff", cashStaff(), "acceptor", cashAcceptor(), "open", Boolean.TRUE.equals(cashGateOpen)));
            JSONArray st = stages();
            int[] sp = st == null ? null : (self ? new int[]{0, st.length()} : autoSplit(st));
            int currentPos = -1;
            if (POSITIONING.equals(state)) {
                J.put(s, "position", machine.position);
                J.put(s, "positioningLeftS", Math.max(0, set.positioningTimeoutS - (now - stateSince) / 1000));
            }
            if (SELF_READY.equals(state)) J.put(s, "selfStartLeftS", Math.max(0, set.selfStartTimeoutS - (now - stateSince) / 1000));
            if (WASHING.equals(state) && self && st != null) {
                JSONObject cur = StageEngine.current(st);
                if (cur != null) {
                    J.put(s, "stage", StageEngine.view(cur, t));
                    for (int i = 0; i < st.length(); i++) if (st.optJSONObject(i) == cur) currentPos = i;
                }
                J.put(s, "remainingS", StageEngine.remainingTotalS(st, t));
            }
            // Máy không báo công đoạn: màn hình chỉ ước tính công đoạn đang chạy, không đánh dấu công đoạn nào đã xong (AUTO-04).
            boolean estimated = false;
            if (WASHING.equals(state) && !self) {
                int index = machine.step;       // số thứ tự công đoạn máy báo (1..N), 0 nếu máy không báo
                int remaining = machine.remainingS;
                if (st != null) {
                    int count = sp[1] - sp[0];
                    if (index <= 0 && count > 0) {
                        // Máy không báo công đoạn: ước lượng theo thời gian đã rửa, chỉ để hiển thị.
                        estimated = true;
                        double el = (t - data.optLong("washStartedMs", t)) / 1000.0, acc = 0, total = 0;
                        index = count;
                        for (int i = sp[0]; i < sp[1]; i++) total += st.optJSONObject(i).optDouble("targetSeconds");
                        for (int i = sp[0]; i < sp[1]; i++) {
                            acc += st.optJSONObject(i).optDouble("targetSeconds");
                            if (el < acc) { index = i - sp[0] + 1; break; }
                        }
                        if (remaining <= 0) remaining = (int) Math.max(0, Math.ceil(total - el));
                    }
                    if (index > 0 && index <= count) currentPos = sp[0] + index - 1;
                }
                J.put(s, "step", index);
                if (estimated) J.put(s, "stepEstimated", true);
                J.put(s, "stepName", currentPos >= 0 ? st.optJSONObject(currentPos).optString("stageName") : legacyStepName(index));
                J.put(s, "remainingS", remaining);
            }
            if (st != null) {
                // Danh sách công đoạn để vẽ thanh tiến trình: done, current, pending.
                JSONArray list = new JSONArray();
                boolean finished = COMPLETED.equals(state);
                for (int i = sp[0]; i < sp[1]; i++) {
                    JSONObject x = st.optJSONObject(i);
                    String mark;
                    if (finished || StageEngine.isDone(x) && (self || currentPos < 0)) mark = "done";
                    else if (i == currentPos) mark = estimated ? "approx" : "current";
                    else if (currentPos >= 0 && i < currentPos && !estimated) mark = "done";
                    else mark = "pending";
                    list.put(J.o("seq", x.optInt("sequenceNo"), "name", x.optString("stageName"),
                        "seconds", (int) Math.round(x.optDouble("targetSeconds")), "mark", mark));
                }
                J.put(s, "stages", list);
            }
            if (isTerminal(state)) J.put(s, "resultLeftS", Math.max(0, resultScreenS(state) - (now - stateSince) / 1000));
            if (COMPLETED.equals(state) && data.has("selfOutcome")) J.put(s, "endedBy", "staff".equals(data.optString("selfOutcome")) ? "staff" : null);
            if (COMPLETED.equals(state) && !self) {
                if (exitWait != null && sid.equals(J.str(exitWait, "sid"))) J.put(s, "exitPending", true);
                if (data.has("exitedAt")) J.put(s, "exited", true);
            }
            J.put(snap, "session", s);
        }
        return snap;
    }

    /** Máy chủ đời cũ không gửi quy trình: tên bước lấy từ danh sách steps của gói theo số thứ tự máy báo. */
    private String legacyStepName(int index) {
        JSONArray steps = data == null ? null : data.optJSONArray("steps");
        return steps != null && index >= 1 && index <= steps.length() ? steps.optString(index - 1) : "";
    }
}
