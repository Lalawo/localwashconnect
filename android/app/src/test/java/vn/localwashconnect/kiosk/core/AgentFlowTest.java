package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import org.json.JSONObject;
import org.junit.After;
import org.junit.Test;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.function.Supplier;

/** Chạy toàn luồng bán hàng với máy chủ giả + PLC giả lập (tăng tốc). */
public class AgentFlowTest {
    private final List<Agent> agents = new ArrayList<>();

    @After public void tearDown() { for (Agent a : agents) a.stop(); }

    static final class Rig {
        DemoBackend backend = new DemoBackend();
        PlcSimulator sim;
        MemoryStore store;
        Agent agent;
        List<String> events = Collections.synchronizedList(new ArrayList<>());
    }

    private Rig rig(MemoryStore store, PlcSimulator sim, KioskSettings s) {
        Rig r = new Rig();
        r.store = store != null ? store : new MemoryStore() {
            @Override public synchronized void enqueueEvent(String id, JSONObject e) {
                super.enqueueEvent(id, e);
                r.events.add(e.optString("type"));
            }
        };
        r.sim = sim != null ? sim : new PlcSimulator(60);
        RegisterDriver d = new RegisterDriver("simulator", r.sim, 50, 2000, 5000, KioskLog.STDOUT);
        r.agent = new Agent(r.backend, d, r.store, s != null ? s : fast(), KioskLog.STDOUT);
        agents.add(r.agent);
        r.agent.start();
        return r;
    }

    static KioskSettings fast() {
        KioskSettings s = new KioskSettings();
        s.paymentPollMs = 100;
        s.tickMs = 50;
        s.outboxFlushMs = 200;
        s.doneScreenS = 1;
        s.failScreenS = 1;
        s.expiredScreenS = 1;
        s.positioningTimeoutS = 3;
        s.recoveryWaitS = 2;
        return s;
    }

    static void waitFor(String what, long ms, Supplier<Boolean> cond) throws InterruptedException {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end) { if (cond.get()) return; Thread.sleep(30); }
        fail("Hết giờ chờ: " + what);
    }

    static String state(Agent a) {
        JSONObject s = a.snapshot().optJSONObject("session");
        return s == null ? null : s.optString("state");
    }

    private void waitSalesOpen(Rig r) throws InterruptedException {
        waitFor("mở bán", 5000, () -> r.agent.snapshot().optBoolean("salesOpen"));
    }

    @Test public void happyPath_paid_washed_completed() throws Exception {
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        assertNull(r.agent.select("STANDARD", List.of("UNDERBODY"), "vietqr"));
        waitFor("chờ trả tiền", 3000, () -> Agent.AWAITING_PAYMENT.equals(state(r.agent)));
        JSONObject s = r.agent.snapshot().optJSONObject("session");
        assertEquals(90000, s.optInt("amount"));
        assertTrue(s.optJSONObject("payment").optString("qrString").startsWith("000201"));

        // Kiosk KHÔNG tự coi là đã trả: chờ thêm vẫn là AWAITING_PAYMENT
        Thread.sleep(400);
        assertEquals(Agent.AWAITING_PAYMENT, state(r.agent));

        assertTrue(r.agent.demoSimulatePayment());
        waitFor("đang rửa", 8000, () -> Agent.WASHING.equals(state(r.agent)));
        waitFor("rửa xong", 20000, () -> Agent.COMPLETED.equals(state(r.agent)));
        r.agent.rate(5);
        waitFor("về màn hình chờ", 5000, () -> r.agent.snapshot().optJSONObject("session") == null);
        assertTrue(r.events.contains("wash.started"));
        assertTrue(r.events.contains("wash.completed"));
        assertTrue(r.events.contains("visit.rated"));
        assertEquals("51A12345", Agent.normPlate("51a-123.45"));
        assertNull(Agent.normPhone("12345"));
        waitFor("đẩy hết sự kiện", 3000, () -> r.store.outboxCount() == 0);
    }

    @Test public void walletMethod_switch() throws Exception {
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        assertNull(r.agent.select("BASIC", List.of(), "momo"));
        waitFor("chờ trả tiền", 3000, () -> Agent.AWAITING_PAYMENT.equals(state(r.agent)));
        assertEquals("momo", r.agent.snapshot().optJSONObject("session").optJSONObject("payment").optString("method"));
        r.agent.changeMethod("zalopay");
        waitFor("đổi ví", 3000, () -> "zalopay".equals(r.agent.snapshot().optJSONObject("session").optJSONObject("payment").optString("method")));
        r.agent.customerCancel();
        waitFor("đã hủy", 3000, () -> Agent.CANCELLED.equals(state(r.agent)));
    }

    @Test public void qrExpires_withoutPayment() throws Exception {
        Rig rr = rig(null, null, null);
        rr.backend.qrSeconds = 1;
        waitSalesOpen(rr);
        assertNull(rr.agent.select("BASIC", List.of(), "vietqr"));
        waitFor("hết hạn", 8000, () -> Agent.EXPIRED.equals(state(rr.agent)));
    }

    @Test public void machineFault_duringWash_faulted() throws Exception {
        Rig r = rig(null, new PlcSimulator(5), null);
        waitSalesOpen(r);
        assertNull(r.agent.select("PREMIUM", List.of(), "vietqr"));
        waitFor("chờ trả tiền", 3000, () -> Agent.AWAITING_PAYMENT.equals(state(r.agent)));
        r.agent.demoSimulatePayment();
        waitFor("đang rửa", 8000, () -> Agent.WASHING.equals(state(r.agent)));
        r.sim.injectFault(205);
        waitFor("lỗi", 3000, () -> Agent.FAULTED.equals(state(r.agent)));
        assertTrue(r.events.contains("wash.faulted"));
        assertTrue(r.events.contains("machine.error"));
        // Không mở bán lại khi máy còn lỗi
        waitFor("đóng phiên", 4000, () -> r.agent.snapshot().optJSONObject("session") == null);
        assertEquals("machine_fault", r.agent.snapshot().optString("blockReason"));
        assertNull(r.agent.staffResetFault());
        waitSalesOpen(r);
    }

    @Test public void carNeverArrives_abandoned() throws Exception {
        PlcSimulator sim = new PlcSimulator(60);
        sim.setCarNeverArrives(true);
        Rig r = rig(null, sim, null);
        waitSalesOpen(r);
        assertNull(r.agent.select("BASIC", List.of(), "vietqr"));
        waitFor("chờ trả tiền", 3000, () -> Agent.AWAITING_PAYMENT.equals(state(r.agent)));
        r.agent.demoSimulatePayment();
        waitFor("chờ vào vị trí", 5000, () -> Agent.POSITIONING.equals(state(r.agent)));
        waitFor("bỏ dở", 8000, () -> Agent.ABANDONED.equals(state(r.agent)));
        assertTrue(r.events.contains("wash.abandoned"));
    }

    @Test public void recovery_afterPowerLoss_midWash() throws Exception {
        MemoryStore store = new MemoryStore();
        PlcSimulator sim = new PlcSimulator(12);
        Rig r1 = rig(store, sim, null);
        waitSalesOpen(r1);
        assertNull(r1.agent.select("BASIC", List.of(), "vietqr"));
        waitFor("chờ trả tiền", 3000, () -> Agent.AWAITING_PAYMENT.equals(state(r1.agent)));
        r1.agent.demoSimulatePayment();
        waitFor("đang rửa", 10000, () -> Agent.WASHING.equals(state(r1.agent)));
        // "Mất điện": dừng agent, PLC vẫn chạy tiếp
        r1.agent.stop();
        assertEquals(Agent.WASHING, store.openSession().optString("state"));
        // Khởi động lại với cùng dữ liệu (máy chủ giả mới không biết lượt cũ: sự kiện vẫn nằm trong outbox)
        Rig r2 = rig(store, sim, null);
        waitFor("phiên được khôi phục", 4000, () -> state(r2.agent) != null);
        waitFor("rửa xong sau khôi phục", 30000, () -> Agent.COMPLETED.equals(state(r2.agent)) || r2.agent.snapshot().optJSONObject("session") == null);
    }

    @Test public void vietQr_crc_and_format() {
        assertEquals("29B1", VietQr.crc16("123456789"));
        String q = VietQr.build("970436", "0011001234567", 70000, "WC1001");
        assertTrue(q.startsWith("00020101021238"));
        assertTrue(q.contains("5405" + "70000"));
        assertTrue(q.contains("0806WC1001"));
        assertEquals(VietQr.crc16(q.substring(0, q.length() - 4)), q.substring(q.length() - 4));
    }
}
