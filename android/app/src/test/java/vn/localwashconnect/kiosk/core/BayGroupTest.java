package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.util.Collections;

/**
 * Mô hình 2: nhiều khoang trên một thiết bị, mỗi khoang một Agent (STA-10, STA-11, STA-12), và nút bấm tại khoang (BTN-01).
 */
public class BayGroupTest extends AgentTestBase {
    private BayGroup.Bay bay(int no, Rig r) { return new BayGroup.Bay(no, "Khoang " + no, r.agent, r.sim, null); }

    private Rig selfRig(DemoBackend b, boolean buttons) {
        b.stageScale = 0.1;
        KioskSettings s = fast();
        s.bayButtons = buttons;
        driverCash = false;
        return rig(b, null, new PlcSimulator(60), s);
    }

    private String buy(Rig r, String pkg) { return r.agent.select(pkg, Collections.emptyList(), "vietqr", null, null); }

    /** STA-10: lượt, tiền và máy của các khoang tách hẳn nhau. */
    @Test public void baysDoNotMix() throws Exception {
        DemoBackend station = new DemoBackend();
        Rig a = selfRig(new DemoBackend(station), false), b = selfRig(new DemoBackend(station), false);
        BayGroup g = new BayGroup();
        g.put(bay(1, a)); g.put(bay(2, b));
        waitSalesOpen(a); waitSalesOpen(b);
        assertFalse(g.anyBusy());
        assertNull(buy(a, "SELF_BASIC"));
        waitState(a, Agent.AWAITING_PAYMENT, 5000);
        assertNull(buy(b, "SELF_PLUS"));
        waitState(b, Agent.AWAITING_PAYMENT, 5000);
        assertTrue(g.anyBusy());
        assertNotEquals("mỗi khách một mã lượt", a.visitId(), b.visitId());
        // Tiền của khoang 2 về: chỉ khoang 2 được rửa.
        assertTrue(b.agent.demoSimulatePayment());
        waitState(b, Agent.SELF_READY, 5000);
        b.agent.selfStart();
        waitFor("khoang 2 mở nước", 5000, () -> "WATER".equals(b.sim.activeFunction()));
        assertEquals(Agent.AWAITING_PAYMENT, state(a.agent));
        assertNull("khoang 1 chưa trả tiền thì không mở nước", a.sim.activeFunction());
        assertEquals(1, a.store.recentSessions(10).size());
        assertEquals(1, b.store.recentSessions(10).size());
        // Khoang 1 đứt dây: khoang 2 vẫn rửa.
        a.io.down = true;
        waitFor("khoang 1 mất kết nối", 5000, () -> !a.agent.snapshot().optJSONObject("machine").optBoolean("online"));
        waitFor("khoang 2 sang công đoạn 2", 10000, () -> b.stageSeq() >= 2 || Agent.COMPLETED.equals(state(b.agent)));
        assertNull(b.agent.staffEndSession());
        waitState(b, Agent.COMPLETED, 5000);
    }

    /** STA-10: trạng thái gửi giao diện có đủ mọi khoang; khoang không khởi động được không làm mất khoang khác. */
    @Test public void snapshotListsEveryBay() throws Exception {
        Rig a = selfRig(new DemoBackend(), false);
        BayGroup g = new BayGroup();
        g.put(bay(1, a)); g.put(new BayGroup.Bay(2, "Khoang 2", null, null, "sai cài đặt"));
        waitSalesOpen(a);
        JSONObject s = g.snapshot("0.1", true);
        assertEquals("shared", s.optString("mode"));
        JSONArray l = s.optJSONArray("bays");
        assertEquals(2, l.length());
        assertTrue(l.optJSONObject(0).optBoolean("salesOpen"));
        assertEquals("sai cài đặt", l.optJSONObject(1).optString("startError"));
        assertFalse("ảnh chụp gốc của Agent không bị sửa", a.agent.snapshot().has("no"));
        // Khởi động lại riêng một khoang: thay đúng khoang đó.
        g.put(new BayGroup.Bay(2, "Khoang 2", a.agent, null, null));
        assertEquals(2, g.all().size());
        assertNotNull(g.get(2).agent);
    }

    /** STA-04: biển số đã dùng cho lượt ở khoang khác thì khoang có camera không chào lại, xe sau vẫn được đọc. */
    @Test public void releasedDetectionIsNotOfferedAgain() throws Exception {
        Rig a = selfRig(new DemoBackend(), false);
        waitSalesOpen(a);
        a.backend.simulateDetection("51K12345", false);
        waitFor("camera đọc", 5000, () -> a.agent.snapshot().has("detected"));
        BayGroup g = new BayGroup();
        g.put(bay(1, a));
        g.releaseDetection(a.agent.snapshot().optJSONObject("detected").optString("id"));
        waitFor("không chào lại", 3000, () -> !a.agent.snapshot().has("detected"));
        Thread.sleep(500);
        assertFalse(a.agent.snapshot().has("detected"));
        a.backend.simulateDetection("30A99999", false);
        waitFor("xe sau vẫn được đọc", 5000, () -> a.agent.snapshot().has("detected"));
    }

    private static JSONObject conf(String token, String host, String unit) {
        return J.o("deviceToken", token, "plcHost", host, "plcPort", "", "plcUnitId", unit);
    }

    /** STA-11: hai khoang không được chung khóa thiết bị hay chung bộ điều khiển. */
    @Test public void validateRejectsSharedTokenOrController() {
        JSONArray ok = new JSONArray().put(conf("wcd_1", "10.0.0.1", "1")).put(conf("wcd_2", "10.0.0.2", "1"));
        assertNull(BayGroup.validate(ok, 2, false, false));
        assertNull("cùng IP, khác Unit ID là hai bộ điều khiển",
            BayGroup.validate(new JSONArray().put(conf("wcd_1", "10.0.0.1", "1")).put(conf("wcd_2", "10.0.0.1", "2")), 2, false, false));
        assertTrue(BayGroup.validate(new JSONArray().put(conf("wcd_1", "10.0.0.1", "1")).put(conf("wcd_1", "10.0.0.2", "1")), 2, false, false).contains("khóa thiết bị trùng"));
        assertTrue("cổng và Unit ID để trống nghĩa là 502 và 1",
            BayGroup.validate(new JSONArray().put(conf("wcd_1", "10.0.0.1", "")).put(conf("wcd_2", " 10.0.0.1 ", "1")), 2, false, false).contains("bộ điều khiển trùng"));
        assertTrue(BayGroup.validate(new JSONArray().put(conf("", "10.0.0.1", "1")).put(conf("wcd_2", "10.0.0.2", "1")), 2, false, false).contains("thiếu khóa"));
        assertNotNull(BayGroup.validate(ok, 1, false, false));
        assertNotNull(BayGroup.validate(ok, 9, false, false));
        assertNotNull(BayGroup.validate(ok, 3, false, false));
        assertNull("chạy thử không cần khóa và IP", BayGroup.validate(new JSONArray().put(conf("", "", "")).put(conf("", "", "")), 2, true, true));
    }

    /** STA-12: lệnh khởi động lại từ xa gọi đúng khoang nhận lệnh. */
    @Test public void remoteRestartOnlyTouchesItsBay() throws Exception {
        Rig a = selfRig(new DemoBackend(), false), b = selfRig(new DemoBackend(), false);
        java.util.concurrent.atomic.AtomicInteger ra = new java.util.concurrent.atomic.AtomicInteger(), rb = new java.util.concurrent.atomic.AtomicInteger();
        a.agent.setHooks(ra::incrementAndGet); b.agent.setHooks(rb::incrementAndGet);
        waitSalesOpen(a);
        a.backend.queueCommand("7", "restart_app");
        waitFor("khoang 1 được khởi động lại", 25000, () -> ra.get() == 1);
        assertEquals(0, rb.get());
    }

    /** BTN-01: nút tại khoang bắt đầu, tạm dừng, chạy tiếp; chưa trả tiền thì không có tác dụng. */
    @Test public void bayButtonsDriveSelfWash() throws Exception {
        Rig r = selfRig(new DemoBackend(), true);
        waitSalesOpen(r);
        assertNull(buy(r, "SELF_BASIC"));
        waitState(r, Agent.AWAITING_PAYMENT, 5000);
        r.sim.pressStart();
        Thread.sleep(400);
        assertEquals("chưa trả tiền", Agent.AWAITING_PAYMENT, state(r.agent));
        r.agent.demoSimulatePayment();
        waitState(r, Agent.SELF_READY, 5000);
        Thread.sleep(300);
        assertEquals("lần bấm trước khi trả tiền không được tính", Agent.SELF_READY, state(r.agent));
        r.sim.pressStart();
        waitState(r, Agent.WASHING, 3000);
        waitFor("mở nước", 3000, () -> "WATER".equals(r.sim.activeFunction()));
        r.sim.pressPause();
        waitFor("tạm dừng thì tắt nước", 3000, () -> r.stage() != null && r.stage().optBoolean("paused") && r.sim.activeFunction() == null);
        r.sim.pressStart();
        waitFor("chạy tiếp", 3000, () -> r.stage() != null && !r.stage().optBoolean("paused"));
    }

    /** BTN-01: bộ điều khiển khởi động lại làm bộ đếm về 0 thì không coi là khách bấm. Không khai báo nút thì bỏ qua hẳn. */
    @Test public void counterResetIsNotAPress() throws Exception {
        Rig r = selfRig(new DemoBackend(), true), off = selfRig(new DemoBackend(), false);
        for (Rig x : new Rig[]{r, off}) {
            waitSalesOpen(x);
            for (int i = 0; i < 5; i++) x.sim.pressStart();
            assertNull(buy(x, "SELF_BASIC"));
            waitState(x, Agent.AWAITING_PAYMENT, 5000);
            x.agent.demoSimulatePayment();
            waitState(x, Agent.SELF_READY, 5000);
        }
        r.sim.resetButtons();
        off.sim.pressStart();
        Thread.sleep(600);
        assertEquals(Agent.SELF_READY, state(r.agent));
        assertEquals(Agent.SELF_READY, state(off.agent));
    }
}
