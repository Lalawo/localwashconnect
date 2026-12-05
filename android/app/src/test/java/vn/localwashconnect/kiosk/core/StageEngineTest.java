package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

/** Bộ đếm giờ công đoạn: cùng luật với máy chủ WashConnect (washTimer.ts). Thời gian do kiểm thử đưa vào, không chờ thật. */
public class StageEngineTest {
    static final long T0 = 1_800_000_000_000L;

    static JSONObject stage(int seq, String code, String control, String fn, double target, Object... extra) {
        JSONObject s = J.o("sequenceNo", seq, "stageCode", code, "stageName", code, "controlType", control, "targetSeconds", target);
        if (fn != null) J.put(s, "deviceFunction", fn);
        for (int i = 0; i + 1 < extra.length; i += 2) J.put(s, (String) extra[i], extra[i + 1]);
        return s;
    }

    /** Quy trình tự rửa mẫu: nước 30, xà phòng 20, chà cọ 60 (thủ công), nước 30, xác nhận 10 (thủ công). */
    static JSONArray selfWash() {
        return StageEngine.normalizeAll(J.arr(
            stage(1, "PRE_RINSE", "TIMER_DEVICE", "WATER", 30, "minSeconds", 10, "warningBeforeSeconds", 5, "pauseAllowed", true, "timeoutAction", "advance"),
            stage(2, "FOAM", "TIMER_DEVICE", "FOAM", 20, "minSeconds", 10, "pauseAllowed", true, "timeoutAction", "advance"),
            stage(3, "BRUSH_WASH", "MANUAL", null, 60, "autoComplete", false, "confirmationBy", "customer", "timeoutAction", "advance", "overtimeLimitSeconds", 300),
            stage(4, "FINAL_RINSE", "TIMER_DEVICE", "WATER", 30, "timeoutAction", "advance"),
            stage(5, "COMPLETION_CHECK", "MANUAL", null, 10, "autoComplete", false, "timeoutAction", "advance", "overtimeLimitSeconds", 120)));
    }

    static String status(JSONArray steps, int seq) { return StageEngine.find(steps, seq).optString("status"); }

    static List<String> names(StageEngine.Result r) {
        List<String> l = new ArrayList<>();
        for (StageEngine.Ev e : r.events) l.add(e.toString());
        return l;
    }

    /** SELF-02, SELF-03: công đoạn theo giờ tự kết thúc đúng mốc và tự sang công đoạn sau; chức năng thiết bị đi theo công đoạn. */
    @Test public void timerStages_autoCompleteAndAdvance_atExactMarks() {
        JSONArray s = selfWash();
        StageEngine.Result r = StageEngine.startSession(s, T0);
        assertEquals("[stage.started#1/system]", names(r).toString());
        assertEquals("WATER", StageEngine.desiredFunction(s));

        r = StageEngine.advance(s, T0 + 29_000);
        assertFalse(r.changed);
        assertEquals("warning", StageEngine.phase(StageEngine.find(s, 1), T0 + 26_000));

        // Đọc trễ tận giây 55: công đoạn 1 vẫn được ghi xong đúng giây 30, công đoạn 2 xong đúng giây 50.
        r = StageEngine.advance(s, T0 + 55_000);
        assertEquals("[stage.completed#1/timer, stage.started#2/system, stage.completed#2/timer, stage.started#3/system]", names(r).toString());
        assertEquals(T0 + 30_000, r.events.get(0).at);
        assertEquals(T0 + 50_000, r.events.get(2).at);
        assertEquals(StageEngine.COMPLETED, status(s, 1));
        assertEquals(StageEngine.RUNNING, status(s, 3));
        assertNull("công đoạn thủ công không bật thiết bị", StageEngine.desiredFunction(s));
        assertNull(r.outcome);
    }

    /** SELF-04: công đoạn thủ công chờ khách bấm; quá giờ quá giới hạn thì tự sang công đoạn sau (timeoutAction advance). */
    @Test public void manualStage_waitsForCustomer_thenAdvancesAfterGrace() {
        JSONArray s = selfWash();
        StageEngine.startSession(s, T0);
        StageEngine.advance(s, T0 + 50_000);
        // Hết 60 giây mục tiêu: vẫn chờ, chỉ chuyển pha "quá giờ".
        StageEngine.Result r = StageEngine.advance(s, T0 + 50_000 + 200_000);
        assertEquals(StageEngine.RUNNING, status(s, 3));
        assertEquals("overtime", StageEngine.phase(StageEngine.find(s, 3), T0 + 250_000));
        assertTrue(r.events.isEmpty());
        // Quá 60 + 300 giây: tự sang công đoạn 4, ghi đúng mốc hết giới hạn.
        r = StageEngine.advance(s, T0 + 50_000 + 361_000);
        assertEquals(StageEngine.COMPLETED, status(s, 3));
        assertEquals(StageEngine.RUNNING, status(s, 4));
        assertEquals(T0 + 50_000 + 360_000, r.events.get(0).at);
        assertEquals("WATER", StageEngine.desiredFunction(s));
    }

    /** SELF-04: khách bấm xong công đoạn thủ công bất cứ lúc nào; công đoạn cuối xong thì cả lượt xong. */
    @Test public void customerCompletesManualStages_sessionCompleted() {
        JSONArray s = selfWash();
        StageEngine.startSession(s, T0);
        StageEngine.advance(s, T0 + 50_000);
        StageEngine.Result r = StageEngine.complete(s, 3, T0 + 62_000, StageEngine.SRC_CUSTOMER, false);
        assertNull(r.error);
        assertEquals("[stage.completed#3/customer, stage.started#4/system]", names(r).toString());
        r = StageEngine.advance(s, T0 + 62_000 + 30_000);
        assertEquals(StageEngine.RUNNING, status(s, 5));
        r = StageEngine.complete(s, 5, T0 + 95_000, StageEngine.SRC_CUSTOMER, false);
        assertEquals(StageEngine.OUT_COMPLETED, r.outcome);
        assertTrue(StageEngine.allDone(s));
    }

    /** SELF-05: bấm "Sang bước tiếp" sớm hơn thời gian tối thiểu thì bị từ chối; khách không bấm xong được công đoạn của máy. */
    @Test public void minDuration_and_deviceStage_rules() {
        JSONArray s = selfWash();
        StageEngine.startSession(s, T0);
        StageEngine.Result r = StageEngine.complete(s, 1, T0 + 4_000, StageEngine.SRC_CUSTOMER, false);
        assertEquals("MIN_DURATION_NOT_REACHED", r.error);
        assertFalse(StageEngine.canCustomerComplete(StageEngine.find(s, 1), T0 + 4_000));
        assertEquals(6, StageEngine.view(StageEngine.find(s, 1), T0 + 4_000).optInt("completeInS"));
        assertTrue(StageEngine.canCustomerComplete(StageEngine.find(s, 1), T0 + 10_000));
        r = StageEngine.complete(s, 1, T0 + 12_000, StageEngine.SRC_CUSTOMER, false);
        assertNull(r.error);
        assertEquals(StageEngine.RUNNING, status(s, 2));

        JSONArray auto = StageEngine.normalizeAll(J.arr(stage(1, "ROTATING_BRUSH", "DEVICE", "BRUSH", 40)));
        StageEngine.startSession(auto, T0);
        assertEquals("SOURCE_NOT_ALLOWED", StageEngine.complete(auto, 1, T0 + 50_000, StageEngine.SRC_CUSTOMER, false).error);
        assertFalse(StageEngine.view(StageEngine.find(auto, 1), T0 + 50_000).optBoolean("canComplete"));
        // Quá giờ vẫn chờ tín hiệu của máy (timeoutAction mặc định là wait).
        assertEquals(StageEngine.RUNNING, status(auto, 1));
        assertEquals(StageEngine.OUT_COMPLETED, StageEngine.complete(auto, 1, T0 + 55_000, StageEngine.SRC_DEVICE, false).outcome);
    }

    /** SELF-06: tạm dừng thì đồng hồ đứng và thiết bị tắt; tiếp tục thì chạy nốt phần còn lại. */
    @Test public void pauseResume_keepsRemainingTime() {
        JSONArray s = selfWash();
        StageEngine.startSession(s, T0);
        StageEngine.Result r = StageEngine.pause(s, 1, T0 + 10_000, StageEngine.SRC_CUSTOMER);
        assertNull(r.error);
        assertNull("tạm dừng thì tắt nước", StageEngine.desiredFunction(s));
        assertEquals(20, StageEngine.view(StageEngine.find(s, 1), T0 + 40_000).optInt("remainingS"));
        // Đang tạm dừng thì không tự hết giờ.
        assertFalse(StageEngine.advance(s, T0 + 100_000).changed);
        r = StageEngine.resume(s, 1, T0 + 70_000, StageEngine.SRC_CUSTOMER);
        assertEquals("[stage.resumed#1/customer]", names(r).toString());
        assertEquals("WATER", StageEngine.desiredFunction(s));
        assertFalse(StageEngine.advance(s, T0 + 89_000).changed);
        r = StageEngine.advance(s, T0 + 90_500);
        assertEquals(T0 + 90_000, r.events.get(0).at);
        // Công đoạn không cho tạm dừng thì từ chối.
        StageEngine.advance(s, T0 + 111_000);
        assertEquals("PAUSE_NOT_ALLOWED", StageEngine.pause(s, 3, T0 + 112_000, StageEngine.SRC_CUSTOMER).error);
    }

    /** SELF-04: timeoutAction end_session và fault do kiosk tự áp dụng khi quá giới hạn. */
    @Test public void endSession_and_fault_actions() {
        JSONArray s = StageEngine.normalizeAll(J.arr(
            stage(1, "WAIT", "MANUAL", null, 10, "autoComplete", false, "timeoutAction", "end_session", "overtimeLimitSeconds", 20),
            stage(2, "RINSE", "TIMER_DEVICE", "WATER", 30)));
        StageEngine.startSession(s, T0);
        assertNull(StageEngine.advance(s, T0 + 29_000).outcome);
        StageEngine.Result r = StageEngine.advance(s, T0 + 31_000);
        assertEquals(StageEngine.OUT_END_SESSION, r.outcome);
        assertEquals(StageEngine.TIMED_OUT, status(s, 1));
        assertEquals(StageEngine.SKIPPED, status(s, 2));

        JSONArray f = StageEngine.normalizeAll(J.arr(stage(1, "BRUSH", "DEVICE", "BRUSH", 10, "timeoutAction", "fault", "overtimeLimitSeconds", 5)));
        StageEngine.startSession(f, T0);
        assertNull(StageEngine.advance(f, T0 + 14_000).outcome);
        r = StageEngine.advance(f, T0 + 16_000);
        assertEquals(StageEngine.OUT_FAULT, r.outcome);
        assertEquals(1, r.outcomeSeq);
    }

    /** AUTO-02, AUTO-03: máy báo sang công đoạn n thì công đoạn trước xong; máy báo xong thì đóng mọi công đoạn còn lại. */
    @Test public void automatic_deviceDrivenStages_and_finishAll() {
        JSONArray s = StageEngine.normalizeAll(J.arr(
            stage(1, "VEHICLE_POSITIONING", "DEVICE", null, 30, "autoComplete", false),
            stage(2, "PRE_RINSE", "TIMER_DEVICE", "WATER", 20, "autoComplete", false),
            stage(3, "ROTATING_BRUSH", "DEVICE", "BRUSH", 40, "autoComplete", false),
            stage(4, "MACHINE_COMPLETED", "DEVICE", null, 10, "autoComplete", false)));
        StageEngine.Result r = StageEngine.startStage(s, 1, T0, StageEngine.SRC_DEVICE);
        assertEquals("[stage.started#1/device]", names(r).toString());
        r = StageEngine.startStage(s, 2, T0 + 12_000, StageEngine.SRC_DEVICE);
        assertEquals("[stage.completed#1/device, stage.started#2/device]", names(r).toString());
        // Quá 20 giây mà máy chưa báo: không tự kết thúc, vì máy mới là bên chạy.
        assertFalse(StageEngine.advance(s, T0 + 60_000).events.size() > 0);
        assertEquals(StageEngine.RUNNING, status(s, 2));
        // Máy báo thẳng công đoạn 3, rồi báo xong cả chu trình.
        StageEngine.startStage(s, 3, T0 + 35_000, StageEngine.SRC_DEVICE);
        assertTrue("báo lại công đoạn đang chạy thì bỏ qua", StageEngine.startStage(s, 3, T0 + 36_000, StageEngine.SRC_DEVICE).events.isEmpty());
        r = StageEngine.finishAll(s, T0 + 80_000, StageEngine.SRC_DEVICE);
        assertEquals(StageEngine.OUT_COMPLETED, r.outcome);
        assertEquals(StageEngine.COMPLETED, status(s, 4));
    }

    /** SELF-11: nhân viên gia hạn thì kiosk nhận mục tiêu mới; nhân viên bỏ qua một công đoạn thì sang công đoạn sau. */
    @Test public void staffExtend_and_skip() {
        JSONArray s = selfWash();
        StageEngine.startSession(s, T0);
        assertTrue(StageEngine.extendTo(StageEngine.find(s, 1), 45));
        assertFalse(StageEngine.advance(s, T0 + 40_000).changed);
        assertEquals(StageEngine.COMPLETED, StageEngine.advance(s, T0 + 45_500).events.isEmpty() ? "" : status(s, 1));
        StageEngine.Result r = StageEngine.complete(s, 2, T0 + 50_000, StageEngine.SRC_STAFF, true);
        assertNull(r.error);
        assertEquals(StageEngine.SKIPPED, status(s, 2));
        assertEquals(StageEngine.RUNNING, status(s, 3));
    }

    /** CFG-01: cấu hình thiếu trường thì lấy mặc định giống máy chủ, không có giá trị viết cứng nào về tên hay số giây. */
    @Test public void normalize_defaults() {
        JSONObject s = StageEngine.normalize(J.o("stageCode", "X", "stageName", "Tên do máy chủ đặt", "controlType", "TIMER_DEVICE",
            "deviceFunction", " water ", "targetSeconds", 7), 3);
        assertEquals(3, s.optInt("sequenceNo"));
        assertEquals("Tên do máy chủ đặt", s.optString("stageName"));
        assertEquals("WATER", s.optString("deviceFunction"));
        assertTrue(s.optBoolean("autoComplete"));
        assertTrue(s.optBoolean("autoAdvance"));
        assertEquals("wait", s.optString("timeoutAction"));
        assertEquals(StageEngine.PENDING, s.optString("status"));
        assertFalse(StageEngine.normalize(J.o("controlType", "MANUAL"), 1).optBoolean("autoComplete"));
    }
}
