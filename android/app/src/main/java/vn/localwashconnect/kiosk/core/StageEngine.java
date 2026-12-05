package vn.localwashconnect.kiosk.core;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Bộ đếm giờ từng công đoạn của một lượt rửa (specs/01, mục "Ai giữ đồng hồ").
 *
 * Cùng công thức và cùng luật với bộ đếm của máy chủ WashConnect (artifacts/api-server/src/lib/washTimer.ts),
 * để kiosk tự chạy được khi mất mạng mà hai bên vẫn ra cùng một lịch sử:
 *   đã chạy  = (lúc tạm dừng hoặc bây giờ) − lúc bắt đầu − tổng thời gian tạm dừng
 *   còn lại  = mục tiêu + gia hạn − đã chạy
 *
 * Các hàm ở đây thuần túy tính trên danh sách công đoạn (JSON) của phiên: không gọi mạng, không gọi máy,
 * không đọc đồng hồ. Thời gian tính bằng mili giây do người gọi đưa vào.
 */
public final class StageEngine {
    private StageEngine() { }

    public static final String PENDING = "pending", RUNNING = "running", PAUSED = "paused", COMPLETED = "completed",
        SKIPPED = "skipped", TIMED_OUT = "timed_out", FAILED = "failed";
    public static final String TIMER = "TIMER", DEVICE = "DEVICE", MANUAL = "MANUAL", TIMER_DEVICE = "TIMER_DEVICE";
    /** Nguồn kết thúc công đoạn. */
    public static final String SRC_TIMER = "timer", SRC_DEVICE = "device", SRC_CUSTOMER = "customer", SRC_STAFF = "staff", SRC_SYSTEM = "system";
    public static final String OUT_COMPLETED = "completed", OUT_END_SESSION = "end_session", OUT_FAULT = "fault";

    /** Một việc đã xảy ra, để Agent gửi thành sự kiện stage.* về máy chủ. */
    public static final class Ev {
        public final String type;   // stage.started | stage.completed | stage.paused | stage.resumed
        public final int seq;
        public final String source; // nguồn nội bộ: timer, device, customer, staff, system
        public final long at;
        Ev(String type, int seq, String source, long at) { this.type = type; this.seq = seq; this.source = source; this.at = at; }
        @Override public String toString() { return type + "#" + seq + "/" + source; }
    }

    public static final class Result {
        public final List<Ev> events = new ArrayList<>();
        public boolean changed;
        /** null khi lượt còn chạy; completed = mọi công đoạn đã xong; end_session, fault = theo timeoutAction. */
        public String outcome;
        /** Mã từ chối (cùng tên với máy chủ), null nếu thao tác được nhận. */
        public String error;
        /** Số thứ tự công đoạn gây ra outcome fault/end_session (0 nếu không có). */
        public int outcomeSeq;
    }

    // ------------------------------------------------------------------
    // Chuẩn hóa cấu hình công đoạn
    // ------------------------------------------------------------------

    /**
     * Tạo bản chụp một công đoạn từ cấu hình (workflows[].stages[]) hoặc từ lượt (DeviceVisit.steps[]).
     * Trường thiếu thì lấy mặc định giống máy chủ. Trạng thái chạy luôn bắt đầu là pending.
     */
    public static JSONObject normalize(JSONObject src, int fallbackSeq) {
        String control = src.optString("controlType", TIMER);
        boolean timerDriven = TIMER.equals(control) || TIMER_DEVICE.equals(control);
        JSONObject s = new JSONObject();
        J.put(s, "sequenceNo", src.optInt("sequenceNo", fallbackSeq));
        J.put(s, "stageCode", src.optString("stageCode", "STAGE_" + fallbackSeq));
        J.put(s, "stageName", src.optString("stageName", src.optString("stageCode", "Công đoạn " + fallbackSeq)));
        J.put(s, "controlType", control);
        String fn = J.str(src, "deviceFunction");
        if (fn != null && !fn.trim().isEmpty()) J.put(s, "deviceFunction", fn.trim().toUpperCase());
        J.put(s, "targetSeconds", Math.max(0, src.optDouble("targetSeconds", 0)));
        J.put(s, "minSeconds", Math.max(0, src.optDouble("minSeconds", 0)));
        J.put(s, "warningBeforeSeconds", Math.max(0, src.optDouble("warningBeforeSeconds", 0)));
        J.put(s, "autoComplete", src.has("autoComplete") ? src.optBoolean("autoComplete") : timerDriven);
        J.put(s, "autoAdvance", !src.has("autoAdvance") || src.optBoolean("autoAdvance"));
        J.put(s, "confirmationBy", src.optString("confirmationBy", "any"));
        J.put(s, "pauseAllowed", src.optBoolean("pauseAllowed", false));
        J.put(s, "timeoutAction", src.optString("timeoutAction", "wait"));
        if (src.has("overtimeLimitSeconds") && !src.isNull("overtimeLimitSeconds"))
            J.put(s, "overtimeLimitSeconds", Math.max(0, src.optDouble("overtimeLimitSeconds", 0)));
        J.put(s, "status", PENDING);
        return s;
    }

    /** Chụp cả danh sách công đoạn, sắp theo sequenceNo. */
    public static JSONArray normalizeAll(JSONArray src) {
        List<JSONObject> list = new ArrayList<>();
        if (src != null) for (int i = 0; i < src.length(); i++) {
            JSONObject o = src.optJSONObject(i);
            if (o != null) list.add(normalize(o, i + 1));
        }
        list.sort((a, b) -> Integer.compare(a.optInt("sequenceNo"), b.optInt("sequenceNo")));
        JSONArray out = new JSONArray();
        for (JSONObject o : list) out.put(o);
        return out;
    }

    // ------------------------------------------------------------------
    // Công thức thời gian
    // ------------------------------------------------------------------
    static long ms(double seconds) { return Math.round(seconds * 1000.0); }

    public static long budgetMs(JSONObject s) { return ms(s.optDouble("targetSeconds", 0) + s.optDouble("extendedSeconds", 0)); }

    public static long elapsedMs(JSONObject s, long now) {
        long started = s.optLong("startedAt", 0);
        if (started <= 0) return 0;
        long end = s.has("completedAt") ? s.optLong("completedAt") : (s.has("pausedAt") ? s.optLong("pausedAt") : now);
        return Math.max(0, end - started - s.optLong("pausedMs", 0));
    }

    public static long remainingMs(JSONObject s, long now) { return budgetMs(s) - elapsedMs(s, now); }

    /** Thời điểm hết giờ của công đoạn đang chạy (đã cộng phần tạm dừng). */
    static long expiryAt(JSONObject s) { return s.optLong("startedAt") + budgetMs(s) + s.optLong("pausedMs", 0); }

    static long graceMs(JSONObject s) { return ms(s.optDouble("overtimeLimitSeconds", 0)); }

    public static boolean isDone(JSONObject s) {
        String st = s.optString("status");
        return COMPLETED.equals(st) || SKIPPED.equals(st) || TIMED_OUT.equals(st) || FAILED.equals(st);
    }

    static boolean isLive(JSONObject s) {
        String st = s.optString("status");
        return RUNNING.equals(st) || PAUSED.equals(st);
    }

    /** running | warning | overtime, hoặc null nếu công đoạn không đang chạy. */
    public static String phase(JSONObject s, long now) {
        if (!isLive(s)) return null;
        long remaining = remainingMs(s, now);
        if (remaining <= 0) return "overtime";
        long warn = ms(s.optDouble("warningBeforeSeconds", 0));
        return warn > 0 && remaining <= warn ? "warning" : "running";
    }

    static boolean timerDriven(JSONObject s) {
        String c = s.optString("controlType");
        return TIMER.equals(c) || TIMER_DEVICE.equals(c);
    }

    /** Ai được kết thúc công đoạn bằng tay hoặc bằng tín hiệu. */
    public static boolean sourceAllowed(JSONObject s, String source) {
        if (SRC_SYSTEM.equals(source) || SRC_STAFF.equals(source)) return true;
        String c = s.optString("controlType");
        if (DEVICE.equals(c)) return SRC_DEVICE.equals(source);
        if (MANUAL.equals(c)) {
            if (SRC_DEVICE.equals(source) || SRC_TIMER.equals(source)) return false;
            String by = s.optString("confirmationBy", "any");
            return !"staff".equals(by); // customer hoặc any: khách bấm được
        }
        return true;
    }

    public static boolean canCustomerComplete(JSONObject s, long now) {
        return isLive(s) && sourceAllowed(s, SRC_CUSTOMER)
            && (MANUAL.equals(s.optString("controlType")) || elapsedMs(s, now) >= ms(s.optDouble("minSeconds", 0)));
    }

    // ------------------------------------------------------------------
    // Tìm công đoạn
    // ------------------------------------------------------------------
    public static JSONObject current(JSONArray steps) {
        for (int i = 0; i < steps.length(); i++) if (isLive(steps.optJSONObject(i))) return steps.optJSONObject(i);
        return null;
    }

    public static JSONObject find(JSONArray steps, int seq) {
        for (int i = 0; i < steps.length(); i++) if (steps.optJSONObject(i).optInt("sequenceNo") == seq) return steps.optJSONObject(i);
        return null;
    }

    static JSONObject nextPending(JSONArray steps, int afterSeq) {
        JSONObject best = null;
        for (int i = 0; i < steps.length(); i++) {
            JSONObject s = steps.optJSONObject(i);
            if (s.optInt("sequenceNo") > afterSeq && PENDING.equals(s.optString("status"))
                && (best == null || s.optInt("sequenceNo") < best.optInt("sequenceNo"))) best = s;
        }
        return best;
    }

    public static boolean allDone(JSONArray steps) {
        if (steps.length() == 0) return false;
        for (int i = 0; i < steps.length(); i++) if (!isDone(steps.optJSONObject(i))) return false;
        return true;
    }

    /** Chức năng thiết bị phải bật lúc này: của công đoạn đang chạy (không tạm dừng), hoặc null. */
    public static String desiredFunction(JSONArray steps) {
        JSONObject c = steps == null ? null : current(steps);
        return c != null && RUNNING.equals(c.optString("status")) ? J.str(c, "deviceFunction") : null;
    }

    // ------------------------------------------------------------------
    // Chuyển trạng thái
    // ------------------------------------------------------------------
    private static void startStep(JSONObject s, long at, String source, Result out) {
        J.put(s, "status", RUNNING);
        J.put(s, "startedAt", at);
        s.remove("pausedAt");
        out.changed = true;
        out.events.add(new Ev("stage.started", s.optInt("sequenceNo"), source, at));
    }

    private static void finishStep(JSONObject s, long at, String source, String status, Result out) {
        if (PAUSED.equals(s.optString("status")) && s.has("pausedAt")) {
            J.put(s, "pausedMs", s.optLong("pausedMs", 0) + Math.max(0, at - s.optLong("pausedAt")));
            s.remove("pausedAt");
        }
        J.put(s, "status", status);
        J.put(s, "completedAt", at);
        J.put(s, "completionSource", source);
        out.changed = true;
        // Công đoạn bị bỏ qua hoặc hết giờ không gửi stage.completed: máy chủ tự đánh dấu khi nhận wash.completed.
        if (COMPLETED.equals(status)) out.events.add(new Ev("stage.completed", s.optInt("sequenceNo"), source, at));
    }

    private static void afterFinish(JSONArray steps, JSONObject s, long at, Result out) {
        if (!s.optBoolean("autoAdvance", true)) return;
        JSONObject next = nextPending(steps, s.optInt("sequenceNo"));
        if (next != null) startStep(next, at, SRC_SYSTEM, out);
    }

    private static void settle(JSONArray steps, Result out) {
        if (out.outcome == null && allDone(steps)) out.outcome = OUT_COMPLETED;
    }

    /** Bắt đầu lượt: chạy công đoạn đầu tiên còn chờ. */
    public static Result startSession(JSONArray steps, long at) {
        Result out = new Result();
        if (current(steps) == null) {
            JSONObject first = nextPending(steps, 0);
            if (first != null) startStep(first, at, SRC_SYSTEM, out);
        }
        settle(steps, out);
        return out;
    }

    /** Đưa đồng hồ tới `now`: tự kết thúc công đoạn theo giờ, áp dụng timeoutAction khi quá giới hạn. */
    public static Result advance(JSONArray steps, long now) { return advance(steps, now, new Result()); }

    static Result advance(JSONArray steps, long now, Result out) {
        if (out.outcome != null) return out;
        for (int guard = 0; guard < steps.length() * 2 + 2; guard++) {
            JSONObject s = current(steps);
            if (s == null || !RUNNING.equals(s.optString("status"))) break;
            if (remainingMs(s, now) > 0) break;
            long endAt = expiryAt(s);
            if (timerDriven(s) && s.optBoolean("autoComplete")) {
                finishStep(s, endAt, SRC_TIMER, COMPLETED, out);
                afterFinish(steps, s, endAt, out);
                continue;
            }
            if (!s.has("timeoutAt")) { J.put(s, "timeoutAt", endAt); out.changed = true; }
            long limitAt = endAt + graceMs(s);
            String action = s.optString("timeoutAction", "wait");
            if (now < limitAt || "wait".equals(action)) break;
            if ("advance".equals(action)) {
                finishStep(s, limitAt, SRC_TIMER, COMPLETED, out);
                afterFinish(steps, s, limitAt, out);
                continue;
            }
            if ("fault".equals(action)) {
                finishStep(s, limitAt, SRC_SYSTEM, FAILED, out);
                out.outcome = OUT_FAULT;
                out.outcomeSeq = s.optInt("sequenceNo");
                return out;
            }
            if ("end_session".equals(action)) {
                finishStep(s, limitAt, SRC_SYSTEM, TIMED_OUT, out);
                for (int i = 0; i < steps.length(); i++) {
                    JSONObject rest = steps.optJSONObject(i);
                    if (PENDING.equals(rest.optString("status"))) finishStep(rest, limitAt, SRC_SYSTEM, SKIPPED, out);
                }
                out.outcome = OUT_END_SESSION;
                out.outcomeSeq = s.optInt("sequenceNo");
                return out;
            }
            break;
        }
        settle(steps, out);
        return out;
    }

    private static Result fail(Result out, String error) { out.error = error; return out; }

    /** Khách, máy hoặc nhân viên báo một công đoạn đã xong (skip = bỏ qua, chỉ nhân viên). */
    public static Result complete(JSONArray steps, int seq, long at, String source, boolean skip) {
        Result out = advance(steps, at);
        if (out.outcome != null) return out;
        JSONObject s = find(steps, seq);
        if (s == null) return fail(out, "STEP_NOT_FOUND");
        if (isDone(s)) return out;
        if (PENDING.equals(s.optString("status"))) {
            if (current(steps) != null) return fail(out, "STEP_NOT_RUNNING");
            startStep(s, at, source, out);
        }
        if (!sourceAllowed(s, source)) return fail(out, "SOURCE_NOT_ALLOWED");
        if (!skip && SRC_CUSTOMER.equals(source) && !MANUAL.equals(s.optString("controlType"))
            && elapsedMs(s, at) < ms(s.optDouble("minSeconds", 0))) return fail(out, "MIN_DURATION_NOT_REACHED");
        finishStep(s, at, source, skip ? SKIPPED : COMPLETED, out);
        afterFinish(steps, s, at, out);
        advance(steps, at, out);
        settle(steps, out);
        return out;
    }

    /**
     * Máy báo đã sang công đoạn `seq` (rửa tự động): công đoạn đang chạy trước đó coi như xong,
     * các công đoạn trước chưa hề chạy thì đánh dấu bỏ qua.
     */
    public static Result startStage(JSONArray steps, int seq, long at, String source) {
        Result out = new Result();
        JSONObject s = find(steps, seq);
        if (s == null) return fail(out, "STEP_NOT_FOUND");
        if (isLive(s) || isDone(s)) return out;
        JSONObject running = current(steps);
        if (running != null) {
            if (running.optInt("sequenceNo") < seq && sourceAllowed(running, source)) finishStep(running, at, source, COMPLETED, out);
            else return fail(out, "STEP_NOT_RUNNING");
        }
        for (int i = 0; i < steps.length(); i++) {
            JSONObject p = steps.optJSONObject(i);
            if (PENDING.equals(p.optString("status")) && p.optInt("sequenceNo") < seq) finishStep(p, at, source, SKIPPED, out);
        }
        startStep(s, at, source, out);
        return out;
    }

    public static Result pause(JSONArray steps, int seq, long at, String source) {
        Result out = advance(steps, at);
        if (out.outcome != null) return out;
        JSONObject s = find(steps, seq);
        if (s == null) return fail(out, "STEP_NOT_FOUND");
        if (PAUSED.equals(s.optString("status"))) return out;
        if (!RUNNING.equals(s.optString("status"))) return fail(out, "STEP_NOT_RUNNING");
        if (!s.optBoolean("pauseAllowed") && !SRC_STAFF.equals(source)) return fail(out, "PAUSE_NOT_ALLOWED");
        J.put(s, "status", PAUSED);
        J.put(s, "pausedAt", at);
        out.changed = true;
        out.events.add(new Ev("stage.paused", seq, source, at));
        return out;
    }

    public static Result resume(JSONArray steps, int seq, long at, String source) {
        Result out = new Result();
        JSONObject s = find(steps, seq);
        if (s == null) return fail(out, "STEP_NOT_FOUND");
        if (RUNNING.equals(s.optString("status"))) return out;
        if (!PAUSED.equals(s.optString("status")) || !s.has("pausedAt")) return fail(out, "STEP_NOT_RUNNING");
        J.put(s, "pausedMs", s.optLong("pausedMs", 0) + Math.max(0, at - s.optLong("pausedAt")));
        s.remove("pausedAt");
        J.put(s, "status", RUNNING);
        out.changed = true;
        out.events.add(new Ev("stage.resumed", seq, source, at));
        advance(steps, at, out);
        return out;
    }

    /** Nhân viên gia hạn trên WashConnect: mục tiêu mới (đã gồm gia hạn) lớn hơn hiện tại thì nhận. */
    public static boolean extendTo(JSONObject s, double newTargetSeconds) {
        double cur = s.optDouble("targetSeconds", 0) + s.optDouble("extendedSeconds", 0);
        if (!isLive(s) || newTargetSeconds <= cur + 0.5) return false;
        J.put(s, "extendedSeconds", newTargetSeconds - s.optDouble("targetSeconds", 0));
        s.remove("timeoutAt");
        return true;
    }

    /** Máy báo xong cả chu trình (hoặc nhân viên kết thúc lượt): đóng mọi công đoạn còn lại. */
    public static Result finishAll(JSONArray steps, long at, String source) {
        Result out = new Result();
        for (int i = 0; i < steps.length(); i++) {
            JSONObject s = steps.optJSONObject(i);
            if (isDone(s)) continue;
            if (s.optLong("startedAt", 0) <= 0) { J.put(s, "status", RUNNING); J.put(s, "startedAt", at); }
            if (PAUSED.equals(s.optString("status")) && s.has("pausedAt")) {
                J.put(s, "pausedMs", s.optLong("pausedMs", 0) + Math.max(0, at - s.optLong("pausedAt")));
                s.remove("pausedAt");
            }
            J.put(s, "status", COMPLETED);
            J.put(s, "completedAt", at);
            J.put(s, "completionSource", source);
            out.changed = true;
        }
        settle(steps, out);
        return out;
    }

    // ------------------------------------------------------------------
    // Số liệu cho màn hình
    // ------------------------------------------------------------------

    /** Tổng số giây mục tiêu của các công đoạn chưa xong (để hiện "còn khoảng ..."). */
    public static int remainingTotalS(JSONArray steps, long now) {
        double total = 0;
        for (int i = 0; i < steps.length(); i++) {
            JSONObject s = steps.optJSONObject(i);
            if (isDone(s)) continue;
            total += isLive(s) ? Math.max(0, remainingMs(s, now)) / 1000.0 : s.optDouble("targetSeconds", 0);
        }
        return (int) Math.ceil(total);
    }

    /** Công đoạn đang chạy, dạng gọn cho giao diện. */
    public static JSONObject view(JSONObject s, long now) {
        long remaining = remainingMs(s, now);
        long minLeft = ms(s.optDouble("minSeconds", 0)) - elapsedMs(s, now);
        boolean manual = MANUAL.equals(s.optString("controlType"));
        long grace = graceMs(s);
        JSONObject v = J.o("seq", s.optInt("sequenceNo"), "code", s.optString("stageCode"), "name", s.optString("stageName"),
            "controlType", s.optString("controlType"), "function", J.str(s, "deviceFunction"), "status", s.optString("status"),
            "targetS", (int) Math.round(budgetMs(s) / 1000.0),
            "remainingS", (int) Math.ceil(Math.max(0, remaining) / 1000.0),
            "overtimeS", remaining < 0 ? (int) (-remaining / 1000) : 0,
            "phase", phase(s, now),
            "canComplete", canCustomerComplete(s, now),
            "completeInS", manual || minLeft <= 0 ? 0 : (int) Math.ceil(minLeft / 1000.0),
            "canPause", RUNNING.equals(s.optString("status")) && s.optBoolean("pauseAllowed"),
            "paused", PAUSED.equals(s.optString("status")),
            "customerCanFinish", sourceAllowed(s, SRC_CUSTOMER));
        // Quá giờ ở công đoạn thủ công: còn bao lâu nữa thì kiosk tự làm theo timeoutAction.
        String action = s.optString("timeoutAction", "wait");
        if (remaining <= 0 && !"wait".equals(action) && RUNNING.equals(s.optString("status")))
            J.put(v, "autoInS", (int) Math.ceil(Math.max(0, remaining + grace) / 1000.0));
        return v;
    }
}
