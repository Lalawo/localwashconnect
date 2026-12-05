package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.util.Arrays;
import java.util.List;

/**
 * Luồng TỰ RỬA chạy trọn vẹn: kiosk tự đếm giờ từng công đoạn, tự bật tắt nước và xà phòng trên PLC giả lập,
 * và báo từng việc về máy chủ giả. Số giây của công đoạn được nhân với một hệ số nhỏ để kiểm thử chạy nhanh.
 *
 * Quy trình mẫu WF-SELF-001: 1 Xịt nước (30 giây, WATER), 2 Xịt xà phòng (20, FOAM), 3 Tự lấy cọ chà rửa (60, thủ công),
 * 4 Xịt nước lần cuối (30, WATER), 5 Xác nhận hoàn thành (10, thủ công).
 */
public class SelfWashFlowTest extends AgentTestBase {

    private Rig selfRig(double scale, KioskSettings s, MemoryStore store, PlcSimulator sim) {
        DemoBackend b = new DemoBackend();
        b.stageScale = scale;
        return rig(b, store, sim, s);
    }

    /** Chọn gói tự rửa, trả tiền (máy chủ giả xác nhận), chờ tới màn hình "Bắt đầu rửa". */
    private void payForSelfWash(Rig r) throws Exception {
        waitSalesOpen(r);
        assertNull(r.agent.select("SELF_BASIC", List.of(), "vietqr"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        assertTrue(r.agent.demoSimulatePayment());
        waitState(r, Agent.SELF_READY, 5000);
    }

    private void startSelfWash(Rig r) throws Exception {
        payForSelfWash(r);
        r.agent.selfStart();
        waitStage(r, 1, 3000);
    }

    private static boolean allStepsCompleted(DemoBackend b, String visitId) {
        JSONObject v = b.visit(visitId);
        JSONArray steps = v == null ? null : v.optJSONArray("steps");
        if (steps == null || steps.length() == 0) return false;
        for (int i = 0; i < steps.length(); i++) if (!"completed".equals(steps.optJSONObject(i).optString("status"))) return false;
        return true;
    }

    /** SELF-01, SELF-02, SELF-03, SELF-07 */
    @Test public void selfWash_happyPath_runsEveryStage_switchesFunctions_reportsEvents() throws Exception {
        Rig r = selfRig(0.04, null, null, null);   // 1,2 giây; 0,8 giây; 2,4 giây; 1,2 giây; 0,4 giây
        payForSelfWash(r);
        String vid = r.visitId();

        // SELF-01: trả tiền xong kiosk CHỜ khách bấm, chưa bật gì và chưa chạy đồng hồ.
        Thread.sleep(400);
        assertEquals(Agent.SELF_READY, state(r.agent));
        assertTrue(r.sim.functionLog().isEmpty());
        assertFalse(r.events.contains("wash.started"));
        assertTrue(r.session().optInt("selfStartLeftS") > 0);

        r.agent.selfStart();
        waitStage(r, 1, 3000);
        assertEquals(Agent.WASHING, state(r.agent));
        assertEquals("Xịt nước", r.stage().optString("name"));
        waitFor("bật nước", 2000, () -> "WATER".equals(r.sim.activeFunction()));

        waitStage(r, 2, 4000);                       // hết giờ thì tự sang công đoạn sau
        assertEquals("Xịt xà phòng", r.stage().optString("name"));
        waitFor("bật xà phòng", 2000, () -> "FOAM".equals(r.sim.activeFunction()));

        waitStage(r, 3, 4000);                       // công đoạn thủ công: tắt hết, chờ khách bấm
        assertEquals("MANUAL", r.stage().optString("controlType"));
        waitFor("tắt hết ở công đoạn thủ công", 2000, () -> r.sim.activeFunction() == null);
        assertTrue(r.stage().optBoolean("canComplete"));
        assertNull(r.agent.stageDone());

        waitStage(r, 4, 3000);
        waitFor("bật nước lần cuối", 2000, () -> "WATER".equals(r.sim.activeFunction()));
        waitStage(r, 5, 4000);
        assertNull(r.agent.stageDone());
        waitState(r, Agent.COMPLETED, 3000);
        waitFor("tắt hết khi lượt xong", 2000, () -> r.sim.activeFunction() == null);

        // SELF-03: đúng chức năng ở đúng công đoạn, không lúc nào hai chức năng cùng bật.
        assertEquals(Arrays.asList("WATER", "OFF", "FOAM", "OFF", "WATER", "OFF"), r.sim.functionLog());
        // Tự rửa không ra lệnh chạy cho máy rửa tự động.
        assertEquals(0, r.sim.receivedPlan().length);

        // SELF-07: máy chủ nhận đủ sự kiện, đúng thứ tự, đúng nguồn.
        waitFor("đẩy hết sự kiện", 5000, () -> r.store.outboxCount() == 0);
        assertEquals(Arrays.asList(
            "wash.started",
            "stage.started#1/device", "stage.completed#1/device",
            "stage.started#2/device", "stage.completed#2/device",
            "stage.started#3/device", "stage.completed#3/customer",
            "stage.started#4/device", "stage.completed#4/device",
            "stage.started#5/device", "stage.completed#5/customer",
            "wash.completed"), washEvents(r.backend, vid));
        assertTrue(allStepsCompleted(r.backend, vid));
        assertEquals("exited", r.backend.visit(vid).optString("status"));

        // SELF-02: công đoạn theo giờ chạy đúng số giây cấu hình (30 giây x 0,04 = 1200 ms), tính theo mốc ghi trong sự kiện.
        assertEquals(1200, eventAt(r.backend, vid, "stage.completed", 1) - eventAt(r.backend, vid, "stage.started", 1));
        assertEquals(800, eventAt(r.backend, vid, "stage.completed", 2) - eventAt(r.backend, vid, "stage.started", 2));
        // Công đoạn sau bắt đầu đúng lúc công đoạn trước kết thúc.
        assertEquals(eventAt(r.backend, vid, "stage.completed", 1), eventAt(r.backend, vid, "stage.started", 2));

        waitFor("về màn hình chờ", 5000, () -> r.session() == null);
        waitSalesOpen(r);
    }

    /** SELF-01: trả tiền rồi không bấm Bắt đầu thì bỏ dở lượt, máy chủ ghi credit. */
    @Test public void selfWash_neverStarted_abandoned_nothingSwitchedOn() throws Exception {
        KioskSettings s = fast();
        s.selfStartTimeoutS = 1;
        Rig r = selfRig(0.04, s, null, null);
        payForSelfWash(r);
        waitState(r, Agent.ABANDONED, 5000);
        assertEquals("start_timeout", r.session().optString("failReason"));
        assertTrue(r.events.contains("wash.abandoned"));
        assertFalse(r.events.contains("wash.started"));
        assertTrue(r.sim.functionLog().isEmpty());
    }

    /** SELF-04: không ai bấm ở công đoạn thủ công thì hết giới hạn kiosk tự sang công đoạn sau, lượt vẫn kết thúc. */
    @Test public void selfWash_nobodyPresses_advancesAfterGrace_andCompletes() throws Exception {
        DemoBackend b = new DemoBackend();
        b.stageScale = 0.01;                                   // 0,3; 0,2; 0,6; 0,3; 0,1 giây
        b.setStageField("WF-SELF-001", 3, "overtimeLimitSeconds", 0.8);
        b.setStageField("WF-SELF-001", 5, "overtimeLimitSeconds", 0.5);
        Rig r = rig(b, null, null, null);
        startSelfWash(r);
        String vid = r.visitId();
        waitState(r, Agent.COMPLETED, 12000);
        waitFor("đẩy hết sự kiện", 5000, () -> r.store.outboxCount() == 0);
        List<String> ev = washEvents(r.backend, vid);
        // Kiosk tự kết thúc công đoạn thủ công khi hết giới hạn: nguồn là device, không phải customer.
        assertTrue(ev.toString(), ev.contains("stage.completed#3/device"));
        assertTrue(ev.toString(), ev.contains("stage.completed#5/device"));
        assertEquals("wash.completed", ev.get(ev.size() - 1));
        // Công đoạn 3: 0,6 giây mục tiêu + 0,8 giây giới hạn quá giờ.
        assertEquals(1400, eventAt(r.backend, vid, "stage.completed", 3) - eventAt(r.backend, vid, "stage.started", 3));
        waitFor("tắt hết", 2000, () -> r.sim.activeFunction() == null);
    }

    /** SELF-05, SELF-06 */
    @Test public void selfWash_minDuration_pause_resume() throws Exception {
        DemoBackend b = new DemoBackend();
        b.stageScale = 0.05;                                   // thời gian tối thiểu của công đoạn 1 và 2: 0,5 giây
        b.setStageField("WF-SELF-001", 1, "targetSeconds", 3.0);
        b.setStageField("WF-SELF-001", 2, "targetSeconds", 4.0);
        Rig r = rig(b, null, null, null);
        startSelfWash(r);
        String vid = r.visitId();
        waitFor("bật nước", 2000, () -> "WATER".equals(r.sim.activeFunction()));

        // SELF-06: tạm dừng thì tắt chức năng và đứng đồng hồ.
        assertTrue(r.stage().optBoolean("canPause"));
        assertNull(r.agent.stagePause());
        waitFor("màn hình báo đang tạm dừng", 2000, () -> r.stage() != null && r.stage().optBoolean("paused"));
        waitFor("tắt nước khi tạm dừng", 2000, () -> r.sim.activeFunction() == null);
        Thread.sleep(900);
        assertEquals(1, r.stageSeq());
        assertTrue(r.stage().optBoolean("paused"));
        assertNull(r.agent.stageResume());
        waitFor("bật nước lại", 2000, () -> "WATER".equals(r.sim.activeFunction()));

        // SELF-05: công đoạn 2 chưa đủ thời gian tối thiểu thì khách chưa bấm xong được.
        waitStage(r, 2, 4000);
        assertFalse(r.stage().optBoolean("canComplete"));
        assertEquals("MIN_DURATION_NOT_REACHED", r.agent.stageDone());
        assertEquals(2, r.stageSeq());
        waitFor("đủ thời gian tối thiểu", 3000, () -> r.stage() != null && r.stage().optInt("seq") == 2 && r.stage().optBoolean("canComplete"));
        assertNull(r.agent.stageDone());
        waitStage(r, 3, 3000);

        // Công đoạn thủ công không cho tạm dừng (cấu hình pauseAllowed = false).
        assertEquals("PAUSE_NOT_ALLOWED", r.agent.stagePause());
        // SELF-12: nhân viên kết thúc lượt tại kiosk.
        assertNull(r.agent.staffEndSession());
        waitState(r, Agent.COMPLETED, 3000);
        assertEquals("staff", r.session().optString("endedBy"));

        waitFor("đẩy hết sự kiện", 5000, () -> r.store.outboxCount() == 0);
        List<String> ev = washEvents(r.backend, vid);
        assertTrue(ev.toString(), ev.contains("stage.paused#1/customer"));
        assertTrue(ev.toString(), ev.contains("stage.resumed#1/customer"));
        assertTrue(ev.toString(), ev.contains("stage.completed#2/customer"));
        // Thời gian còn lại không bị trừ phần đã dừng: tổng thời gian chạy thật của công đoạn 1 vẫn đúng 3000 ms.
        long ran = eventAt(r.backend, vid, "stage.completed", 1) - eventAt(r.backend, vid, "stage.started", 1)
            - (eventAt(r.backend, vid, "stage.resumed", 1) - eventAt(r.backend, vid, "stage.paused", 1));
        assertEquals(3000, ran);
        assertTrue(eventAt(r.backend, vid, "stage.resumed", 1) - eventAt(r.backend, vid, "stage.paused", 1) >= 900);
    }

    /** SELF-06: tạm dừng quá lâu thì kiosk tự chạy tiếp, để khoang không bị giữ mãi. */
    @Test public void selfWash_pauseTooLong_resumesByItself() throws Exception {
        KioskSettings s = fast();
        s.pauseMaxS = 1;
        Rig r = selfRig(0.2, s, null, null);       // công đoạn 1 dài 6 giây
        startSelfWash(r);
        String vid = r.visitId();
        assertNull(r.agent.stagePause());
        waitFor("đang tạm dừng", 2000, () -> r.stage() != null && r.stage().optBoolean("paused"));
        waitFor("tự chạy tiếp", 4000, () -> r.stage() != null && !r.stage().optBoolean("paused"));
        waitFor("bật nước lại", 2000, () -> "WATER".equals(r.sim.activeFunction()));
        assertNull(r.agent.staffEndSession());
        waitState(r, Agent.COMPLETED, 3000);
        waitFor("đẩy hết sự kiện", 5000, () -> r.store.outboxCount() == 0);
        assertTrue(washEvents(r.backend, vid).contains("stage.resumed#1/device"));
    }

    /** SELF-08: mất mạng giữa lúc tự rửa thì kiosk vẫn tự đếm giờ, tự bật tắt thiết bị; có mạng lại thì gửi bù. */
    @Test public void selfWash_serverOffline_keepsRunning_thenSyncs() throws Exception {
        Rig r = selfRig(0.04, null, null, null);
        startSelfWash(r);
        String vid = r.visitId();
        r.backend.offline = true;                  // "rút dây mạng" ngay sau khi bắt đầu

        waitStage(r, 3, 6000);
        assertNull(r.agent.stageDone());
        waitStage(r, 5, 6000);
        assertNull(r.agent.stageDone());
        waitState(r, Agent.COMPLETED, 3000);
        waitFor("tắt hết", 2000, () -> r.sim.activeFunction() == null);
        assertEquals(Arrays.asList("WATER", "OFF", "FOAM", "OFF", "WATER", "OFF"), r.sim.functionLog());
        assertTrue(r.store.outboxCount() > 0);     // sự kiện còn nằm trong hàng đợi
        assertFalse(washEvents(r.backend, vid).contains("wash.completed"));

        r.backend.offline = false;                 // có mạng lại
        waitFor("hàng đợi về 0", 8000, () -> r.store.outboxCount() == 0);
        List<String> ev = washEvents(r.backend, vid);
        assertEquals("wash.completed", ev.get(ev.size() - 1));
        assertEquals(5, count(ev, "stage.completed#"));
        assertTrue(allStepsCompleted(r.backend, vid));
        // Sự kiện gửi bù vẫn mang mốc thời gian lúc việc xảy ra, không phải lúc gửi.
        assertEquals(1200, eventAt(r.backend, vid, "stage.completed", 4) - eventAt(r.backend, vid, "stage.started", 4));
    }

    /** SELF-09: bộ điều khiển báo lỗi giữa lúc tự rửa thì tắt chức năng và dừng lượt. */
    @Test public void selfWash_controllerFault_stopsSession() throws Exception {
        Rig r = selfRig(0.2, null, null, null);
        startSelfWash(r);
        waitFor("bật nước", 2000, () -> "WATER".equals(r.sim.activeFunction()));
        r.sim.injectFault(301);
        waitState(r, Agent.FAULTED, 3000);
        assertEquals("machine_error", r.session().optString("failReason"));
        assertTrue(r.events.contains("wash.faulted"));
        waitFor("tắt nước", 2000, () -> r.sim.activeFunction() == null);
    }

    /** SELF-09: mất kết nối bộ điều khiển quá hạn thì dừng lượt; nối lại thì kiosk gửi lệnh tắt hết. */
    @Test public void selfWash_controllerUnreachable_faults_thenSwitchesOffOnReconnect() throws Exception {
        KioskSettings s = fast();
        s.selfOfflineFaultS = 1;
        Rig r = selfRig(0.2, s, null, null);
        startSelfWash(r);
        waitFor("bật nước", 2000, () -> "WATER".equals(r.sim.activeFunction()));
        r.io.down = true;                          // rút dây tới bộ điều khiển
        waitState(r, Agent.FAULTED, 6000);
        assertEquals("plc_offline", r.session().optString("failReason"));
        assertEquals("WATER", r.sim.activeFunction());   // kiosk chưa với tới được: bộ điều khiển sẽ tự tắt theo số giây tối đa
        r.io.down = false;
        waitFor("tắt nước sau khi nối lại", 5000, () -> r.sim.activeFunction() == null);
    }

    /** SELF-10: mất điện ngắn giữa lúc tự rửa: bật lại thì tắt hết trước, rồi chạy tiếp theo mốc đã lưu và hoàn tất. */
    @Test public void selfWash_restartMidStage_switchesOffFirst_thenContinues() throws Exception {
        RecordingStore store = new RecordingStore();
        PlcSimulator sim = new PlcSimulator(60);
        DemoBackend b = new DemoBackend();
        b.stageScale = 0.1;                        // 3 giây; 2 giây; 6 giây; 3 giây; 1 giây
        Rig r1 = rig(b, store, sim, null);
        startSelfWash(r1);
        String vid = r1.visitId();
        waitFor("bật nước", 2000, () -> "WATER".equals(sim.activeFunction()));
        r1.agent.stop();                           // "mất điện": kiosk tắt, bộ điều khiển vẫn giữ nước đang mở
        assertEquals(Agent.WASHING, store.openSession().optString("state"));
        assertEquals("WATER", sim.activeFunction());

        Rig r2 = rig(b, store, sim, null);
        waitFor("phiên được khôi phục và chạy tiếp", 8000, () -> Agent.WASHING.equals(state(r2.agent)) && r2.stageSeq() > 0);
        // Việc đầu tiên sau khi bật lại là tắt hết.
        List<String> log = sim.functionLog();
        assertEquals("WATER", log.get(0));
        assertEquals("OFF", log.get(1));

        waitStage(r2, 3, 8000);
        assertNull(r2.agent.stageDone());
        waitStage(r2, 5, 6000);
        assertNull(r2.agent.stageDone());
        waitState(r2, Agent.COMPLETED, 3000);
        waitFor("đẩy hết sự kiện", 5000, () -> store.outboxCount() == 0);
        List<String> ev = washEvents(b, vid);
        assertEquals("wash.completed", ev.get(ev.size() - 1));
        // Bộ đếm chạy tiếp theo mốc đã lưu: công đoạn 1 vẫn dài đúng 3000 ms dù kiosk tắt giữa chừng.
        assertEquals(3000, eventAt(b, vid, "stage.completed", 1) - eventAt(b, vid, "stage.started", 1));
        assertEquals(1, count(ev, "stage.started#1"));
        waitFor("tắt hết", 2000, () -> sim.activeFunction() == null);
    }

    /** SELF-10: gián đoạn dài hơn giới hạn thì dừng lượt để máy chủ ghi credit, không chạy tiếp. */
    @Test public void selfWash_longOutage_faultsInsteadOfContinuing() throws Exception {
        KioskSettings s = fast();
        s.selfRecoveryMaxGapS = 1;
        RecordingStore store = new RecordingStore();
        PlcSimulator sim = new PlcSimulator(60);
        DemoBackend b = new DemoBackend();
        b.stageScale = 0.2;
        Rig r1 = rig(b, store, sim, s);
        startSelfWash(r1);
        waitFor("bật nước", 2000, () -> "WATER".equals(sim.activeFunction()));
        r1.agent.stop();
        Thread.sleep(2500);

        Rig r2 = rig(b, store, sim, s);
        waitFor("dừng lượt", 8000, () -> Agent.FAULTED.equals(state(r2.agent)) || store.openSession() == null);
        assertTrue(store.types.contains("wash.faulted"));
        boolean powerLoss = false;
        for (JSONObject sess : store.recentSessions(5))
            if ("power_loss".equals(sess.optJSONObject("data").optString("failReason"))) powerLoss = true;
        assertTrue(powerLoss);
        waitFor("tắt hết", 3000, () -> sim.activeFunction() == null);
    }

    /** SELF-11: nhân viên gia hạn rồi xác nhận một công đoạn trên WashConnect thì kiosk làm theo. */
    @Test public void selfWash_staffExtendsAndCompletesStep_onServer_kioskFollows() throws Exception {
        Rig r = selfRig(0.04, null, null, null);
        startSelfWash(r);
        String vid = r.visitId();
        waitStage(r, 3, 6000);
        assertEquals(2, r.stage().optInt("targetS"));          // 60 giây x 0,04 = 2,4 giây, làm tròn

        assertTrue(r.backend.staffExtendStep(vid, 3, 10));
        waitFor("kiosk nhận gia hạn", 3000, () -> r.stageSeq() == 3 && r.stage().optInt("targetS") == 10);

        assertTrue(r.backend.staffCompleteStep(vid, 3, false));
        waitStage(r, 4, 3000);
        waitStage(r, 5, 4000);
        assertNull(r.agent.stageDone());
        waitState(r, Agent.COMPLETED, 3000);
        waitFor("đẩy hết sự kiện", 5000, () -> r.store.outboxCount() == 0);
        List<String> ev = washEvents(r.backend, vid);
        // Việc nhân viên đã làm trên máy chủ thì kiosk không gửi ngược lại.
        assertEquals(ev.toString(), 0, count(ev, "stage.completed#3"));
        assertTrue(ev.toString(), ev.contains("stage.started#4/device"));
        assertNotNull(r.backend.visit(vid));
    }
}
