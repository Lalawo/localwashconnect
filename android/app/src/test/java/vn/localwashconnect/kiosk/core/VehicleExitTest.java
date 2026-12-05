package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
import org.junit.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;

/**
 * Bước xe ra khỏi khu rửa sau khi rửa tự động xong (EXIT-01, EXIT-02) và hàng đợi sự kiện không bị một sự kiện lỗi chặn (EVT-02).
 * Máy giả lập giữ HOÀN TẤT tới khi gọi carLeaves(), như PLC thật chỉ về SẴN SÀNG khi xe đã rời khoang.
 */
public class VehicleExitTest extends AgentTestBase {

    private Rig washUntilCompleted(DemoBackend b, MemoryStore store, PlcSimulator sim, KioskSettings s) throws Exception {
        sim.setHoldDone(true);
        Rig r = rig(b, store, sim, s);
        waitSalesOpen(r);
        assertNull(r.agent.select("STANDARD", List.of(), "vietqr"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        assertTrue(r.agent.demoSimulatePayment());
        waitState(r, Agent.COMPLETED, 20000);
        return r;
    }

    private static List<JSONObject> eventsOf(DemoBackend b, String type) {
        List<JSONObject> out = new ArrayList<>();
        synchronized (b.received) { for (JSONObject e : b.received) if (type.equals(e.optString("type"))) out.add(e); }
        return out;
    }

    @Test public void carStaysInBay_salesWaitThenExitTimeSent() throws Exception {
        DemoBackend b = new DemoBackend();
        PlcSimulator sim = new PlcSimulator(60);
        Rig r = washUntilCompleted(b, null, sim, null);
        String vid = r.visitId();
        assertTrue("màn hình rửa xong biết xe chưa ra", r.session().optBoolean("exitPending"));

        // Hết màn hình cảm ơn mà xe vẫn trong khoang: không bán lượt mới, báo rõ lý do.
        waitFor("đóng phiên", 5000, () -> r.session() == null);
        JSONObject snap = r.agent.snapshot();
        assertFalse(snap.optBoolean("salesOpen"));
        assertEquals("exit_pending", snap.optString("blockReason"));
        assertEquals("không select được khi xe cũ chưa ra", "exit_pending", r.agent.select("STANDARD", List.of(), "vietqr"));
        waitFor("đẩy hết sự kiện", 5000, () -> r.store.outboxCount() == 0);
        assertTrue("chưa có giờ xe ra khi xe còn trong khoang", eventsOf(b, Agent.EXIT_EVENT).isEmpty());

        Thread.sleep(1200);
        sim.carLeaves();
        waitSalesOpen(r);
        waitFor("gửi giờ xe ra", 5000, () -> eventsOf(b, Agent.EXIT_EVENT).size() == 1);
        JSONObject e = eventsOf(b, Agent.EXIT_EVENT).get(0);
        assertEquals(vid, e.optString("visitId"));
        assertTrue("visitId là số nguyên theo hợp đồng API", e.opt("visitId") instanceof Number);
        assertEquals("machine", e.optJSONObject("data").optString("source"));
        assertTrue("đã chờ hơn 1 giây", e.optJSONObject("data").optLong("waitedSeconds") >= 1);
        assertEquals("máy chủ nhận", 1, b.visit(vid).optInt("_machineExits"));
        assertEquals(e.optString("occurredAt"), b.visit(vid).optString("exitedAt"));

        // Thứ tự: wash.completed trước, vehicle.exited sau (máy chủ từ chối giờ xe ra của lượt chưa kết thúc).
        List<String> order = new ArrayList<>();
        synchronized (b.received) {
            for (JSONObject x : b.received)
                if (vid.equals(x.optString("visitId")) && (x.optString("type").equals("wash.completed") || x.optString("type").equals(Agent.EXIT_EVENT)))
                    order.add(x.optString("type"));
        }
        assertEquals(Arrays.asList("wash.completed", Agent.EXIT_EVENT), order);
    }

    @Test public void carLeavesDuringThankYouScreen_screenSaysSo() throws Exception {
        KioskSettings s = fast();
        s.doneScreenS = 30;
        DemoBackend b = new DemoBackend();
        PlcSimulator sim = new PlcSimulator(60);
        Rig r = washUntilCompleted(b, null, sim, s);
        assertTrue(r.session().optBoolean("exitPending"));
        assertFalse(r.session().optBoolean("exited"));
        sim.carLeaves();
        waitFor("màn hình biết xe đã ra", 3000, () -> r.session() != null && r.session().optBoolean("exited"));
        assertFalse(r.session().optBoolean("exitPending"));
        waitFor("gửi giờ xe ra", 5000, () -> eventsOf(b, Agent.EXIT_EVENT).size() == 1);
    }

    @Test public void kioskRestartedAfterCarLeft_noGuessedExitTime() throws Exception {
        DemoBackend b = new DemoBackend();
        RecordingStore store = new RecordingStore();
        PlcSimulator sim = new PlcSimulator(60);
        Rig r1 = washUntilCompleted(b, store, sim, null);
        waitFor("đẩy hết sự kiện", 5000, () -> store.outboxCount() == 0);
        r1.agent.stop();                               // kiosk tắt khi xe còn trong khoang
        sim.carLeaves();                               // xe ra lúc kiosk đang tắt: không ai biết giờ chính xác
        Rig r2 = rig(b, store, sim, null);
        waitSalesOpen(r2);
        Thread.sleep(800);
        assertTrue("không đoán giờ xe ra", eventsOf(b, Agent.EXIT_EVENT).isEmpty());
        assertTrue(store.recentAudit(100).stream().anyMatch(a -> a.contains("không ghi giờ xe ra")));
    }

    @Test public void kioskRestartedWhileCarInBay_stillSeesItLeave() throws Exception {
        DemoBackend b = new DemoBackend();
        RecordingStore store = new RecordingStore();
        PlcSimulator sim = new PlcSimulator(60);
        Rig r1 = washUntilCompleted(b, store, sim, null);
        String vid = r1.visitId();
        r1.agent.stop();
        Rig r2 = rig(b, store, sim, null);
        waitFor("biết xe cũ chưa ra sau khi bật lại", 5000, () -> "exit_pending".equals(r2.agent.snapshot().optString("blockReason")));
        sim.carLeaves();
        waitSalesOpen(r2);
        waitFor("gửi giờ xe ra", 5000, () -> eventsOf(b, Agent.EXIT_EVENT).size() == 1);
        assertEquals(vid, eventsOf(b, Agent.EXIT_EVENT).get(0).optString("visitId"));
    }

    @Test public void selfWash_noExitWait() throws Exception {
        DemoBackend b = new DemoBackend();
        b.stageScale = 0.05;
        Rig r = rig(b, null, new PlcSimulator(60), null);
        waitSalesOpen(r);
        assertNull(r.agent.select("SELF_BASIC", List.of(), "vietqr"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        assertTrue(r.agent.demoSimulatePayment());
        waitState(r, Agent.SELF_READY, 5000);
        r.agent.selfStart();
        // Khách bấm xong từng công đoạn cho nhanh (công đoạn chưa cho bấm thì kiosk từ chối, không sao).
        waitFor("tự rửa xong", 20000, () -> {
            if (Agent.COMPLETED.equals(state(r.agent))) return true;
            r.agent.stageDone();
            return false;
        });
        assertFalse(r.session().optBoolean("exitPending"));
        waitFor("đóng phiên", 5000, () -> r.session() == null);
        waitSalesOpen(r);
    }

    @Test public void oldServerRejectsUnknownEvent_queueKeepsFlowing() throws Exception {
        DemoBackend b = new DemoBackend();
        // Máy chủ trước Washconnect 26cd09b: chưa biết vehicle.exited, một sự kiện lạ làm cả lô bị 400.
        b.knownEventTypes = new HashSet<>(Arrays.asList("wash.started", "wash.progress", "wash.completed", "wash.faulted",
            "wash.abandoned", "machine.error", "machine.estop", "machine.recovered", "plc.offline", "plc.online", "kiosk.started",
            "kiosk.offline_resumed", "kiosk.config_applied", "visit.rated", "stage.started", "stage.completed", "stage.paused",
            "stage.resumed", "stage.extended", "cash.inserted"));
        RecordingStore store = new RecordingStore();
        PlcSimulator sim = new PlcSimulator(60);
        Rig r = washUntilCompleted(b, store, sim, null);
        String vid = r.visitId();
        sim.carLeaves();
        waitFor("hàng đợi trống", 8000, () -> store.outboxCount() == 0);
        assertTrue("sự kiện lạ bị bỏ", eventsOf(b, Agent.EXIT_EVENT).isEmpty());
        assertTrue(store.recentAudit(200).stream().anyMatch(a -> a.startsWith("event_rejected")));
        // Sự kiện sau đó vẫn tới máy chủ.
        r.agent.rate(5);
        waitFor("đánh giá tới máy chủ", 5000, () -> !eventsOf(b, "visit.rated").isEmpty());
        assertEquals(vid, eventsOf(b, "wash.completed").get(0).optString("visitId"));
    }
}
