package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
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
        s.anprPollMs = 150;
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
        waitFor("mở bán", 10000, () -> r.agent.snapshot().optBoolean("salesOpen"));
    }

    /** SALE-01, PAY-01, WASH-01, WASH-02, WASH-05, EVT-01, RATE-01 */
    @Test public void happyPath_paid_washed_completed() throws Exception {
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        assertNull(r.agent.select("STANDARD", List.of("UNDERBODY"), "vietqr"));
        waitFor("chờ trả tiền", 3000, () -> Agent.AWAITING_PAYMENT.equals(state(r.agent)));
        JSONObject s = r.agent.snapshot().optJSONObject("session");
        assertEquals(90000, s.optInt("amount"));
        // PAY-08: ở chế độ thử, mã QR chỉ là chữ mẫu, không phải mã chuyển khoản VietQR thật.
        String demoQr = s.optJSONObject("payment").optString("qrString");
        assertTrue(demoQr, demoQr.startsWith(DemoBackend.DEMO_QR_PREFIX));
        assertFalse(demoQr, demoQr.startsWith("000201"));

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

    /** PAY-03, PAY-05 */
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

    /** PAY-02 */
    @Test public void qrExpires_withoutPayment() throws Exception {
        Rig rr = rig(null, null, null);
        rr.backend.qrSeconds = 1;
        waitSalesOpen(rr);
        assertNull(rr.agent.select("BASIC", List.of(), "vietqr"));
        waitFor("hết hạn", 8000, () -> Agent.EXPIRED.equals(state(rr.agent)));
    }

    /** WASH-03, SALE-02, OPS-03 */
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

    /** WASH-04 */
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

    /** REC-01 */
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

    /** ANPR-01, ANPR-02, ANPR-04 */
    @Test public void anpr_detectedPlate_prefilled_and_linkedToVisit() throws Exception {
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        r.backend.simulateDetection("51K12345", "Anh N*** V** A");
        waitFor("kiosk thấy biển số", 6000, () -> r.agent.snapshot().has("detected"));
        JSONObject d = r.agent.snapshot().optJSONObject("detected");
        assertEquals("51K12345", d.optString("plateNumber"));
        assertEquals("Anh N*** V** A", d.optString("customerName"));
        // Khách giữ nguyên biển số camera đọc
        assertNull(r.agent.select("BASIC", List.of(), "vietqr", "51K12345", null));
        waitFor("chờ trả tiền", 3000, () -> Agent.AWAITING_PAYMENT.equals(state(r.agent)));
        assertEquals("anpr", r.backend.lastCreateBody.optString("plateSource"));
        assertTrue(r.backend.lastCreateBody.has("anprEventId"));
        r.agent.customerCancel();
        waitFor("về chờ", 5000, () -> r.agent.snapshot().optJSONObject("session") == null);
        // Biển số đã dùng không hiện lại cho xe sau
        Thread.sleep(400);
        assertTrue(!r.agent.snapshot().has("detected"));
    }

    /** ANPR-02: khách sửa biển số camera đọc sai */
    @Test public void anpr_correctedByCustomer() throws Exception {
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        r.backend.simulateDetection("51K12345", null);
        waitFor("kiosk thấy biển số", 6000, () -> r.agent.snapshot().has("detected"));
        assertNull(r.agent.select("BASIC", List.of(), "vietqr", "51K12346", "0901234567"));
        waitFor("chờ trả tiền", 3000, () -> Agent.AWAITING_PAYMENT.equals(state(r.agent)));
        assertEquals("anpr_corrected", r.backend.lastCreateBody.optString("plateSource"));
        assertEquals("51K12346", r.backend.lastCreateBody.optString("plateNumber"));
        assertEquals("0901234567", r.backend.lastCreateBody.optString("customerPhone"));
    }

    /** ANPR-03: máy chủ chưa có ANPR thì vẫn bán, khách nhập tay */
    @Test public void anpr_unsupported_fallsBackToManual() throws Exception {
        Rig r = rig(null, null, null);
        r.backend.anprSupported = false;
        waitSalesOpen(r);
        Thread.sleep(300);
        assertTrue(!r.agent.snapshot().has("detected"));
        assertNull(r.agent.select("BASIC", List.of(), "vietqr", "30A99999", null));
        waitFor("chờ trả tiền", 3000, () -> Agent.AWAITING_PAYMENT.equals(state(r.agent)));
        assertEquals("manual", r.backend.lastCreateBody.optString("plateSource"));
        assertTrue(!r.backend.lastCreateBody.has("anprEventId"));
    }

    /** PAY-04: khách bấm hủy đúng lúc tiền vừa về thì vẫn được rửa */
    @Test public void cancelRace_alreadyPaid_continuesToWash() throws Exception {
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        assertNull(r.agent.select("BASIC", List.of(), "vietqr"));
        waitFor("chờ trả tiền", 3000, () -> Agent.AWAITING_PAYMENT.equals(state(r.agent)));
        String vid = r.backend.lastVisitId();
        assertTrue(r.backend.simulatePayment(vid));
        r.agent.customerCancel();
        waitFor("vẫn rửa", 8000, () -> Agent.WASHING.equals(state(r.agent)) || Agent.POSITIONING.equals(state(r.agent)) || Agent.PAID.equals(state(r.agent)));
        waitFor("rửa xong", 20000, () -> Agent.COMPLETED.equals(state(r.agent)));
    }

    /** SALE-02, OPS-02: lệnh tạm ngưng từ xa chặn bán, lệnh mở bán cho bán lại */
    @Test public void remotePause_blocksSales_thenResume() throws Exception {
        KioskSettings s = fast();
        s.commandsPollS = 1;
        Rig r = rig(null, null, s);
        waitSalesOpen(r);
        r.backend.queueCommand("c1", "pause_sales");
        waitFor("tạm ngưng", 8000, () -> "paused".equals(r.agent.snapshot().optString("blockReason")));
        assertEquals("paused", r.agent.select("BASIC", List.of(), "vietqr"));
        assertTrue(r.backend.acks.contains("c1:verified"));
        r.backend.queueCommand("c2", "resume_sales");
        waitSalesOpen(r);
    }

    /** PAY-06 */
    @Test public void vietQr_crc_and_format() {
        assertEquals("29B1", VietQr.crc16("123456789"));
        String q = VietQr.build("970436", "0011001234567", 70000, "WC1001");
        assertTrue(q.startsWith("00020101021238"));
        assertTrue(q.contains("5405" + "70000"));
        assertTrue(q.contains("0806WC1001"));
        assertEquals(VietQr.crc16(q.substring(0, q.length() - 4)), q.substring(q.length() - 4));
    }
}
