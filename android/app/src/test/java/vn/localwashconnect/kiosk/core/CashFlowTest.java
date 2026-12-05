package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

/**
 * Tiền mặt theo hai cách: trả cho nhân viên (nhân viên bấm "Đã thu" trên WashConnect) và máy nhận tiền giấy tại kiosk.
 * Ở cả hai cách, chỉ MÁY CHỦ xác nhận đã trả; kiosk chỉ đếm và báo về.
 */
public class CashFlowTest extends AgentTestBase {

    private static List<JSONObject> cashEvents(DemoBackend b) {
        List<JSONObject> out = new ArrayList<>();
        synchronized (b.received) { for (JSONObject e : b.received) if ("cash.inserted".equals(e.optString("type"))) out.add(e); }
        return out;
    }

    private static boolean hasMethod(Agent a, String m) {
        return a.snapshot().optJSONArray("methods") != null && a.snapshot().optJSONArray("methods").toString().contains("\"" + m + "\"");
    }

    /** CASH-01: cấu hình không có cash thì không hiện tiền mặt và chọn tiền mặt bị từ chối. */
    @Test public void cashNotInConfig_rejected() throws Exception {
        DemoBackend b = new DemoBackend();
        b.cashMethod = false;
        Rig r = rig(b, null, null, null);
        waitSalesOpen(r);
        assertFalse(hasMethod(r.agent, "cash"));
        assertEquals("Phương thức thanh toán chưa bật", r.agent.select("BASIC", List.of(), "cash"));
        assertNull(r.session());
    }

    /** CASH-01: có cash trong cấu hình nhưng không có cách nhận nào (không nhân viên, kiosk không có máy nhận tiền) thì cũng không hiện. */
    @Test public void cashListedButNoWayToCollect_hidden() throws Exception {
        driverCash = false;                         // trạm này không nối máy nhận tiền giấy
        DemoBackend b = new DemoBackend();
        b.cashStaff = false;                        // máy chủ chỉ cho phép máy nhận tiền
        Rig r = rig(b, null, null, null);
        waitSalesOpen(r);
        assertFalse(hasMethod(r.agent, "cash"));
        assertTrue(hasMethod(r.agent, "vietqr"));
        assertEquals("Phương thức thanh toán chưa bật", r.agent.select("BASIC", List.of(), "cash"));
    }

    /** CASH-02: trả cho nhân viên: kiosk chờ máy chủ báo đã trả, không tự coi là đã trả. */
    @Test public void cashToStaff_waitsForServerConfirmation() throws Exception {
        driverCash = false;
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        assertTrue(hasMethod(r.agent, "cash"));
        JSONObject cash = r.agent.snapshot().optJSONObject("cash");
        assertTrue(cash.optBoolean("staff"));
        assertFalse(cash.optBoolean("acceptor"));

        assertNull(r.agent.select("BASIC", List.of(), "cash"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        JSONObject s = r.session();
        assertEquals("cash", s.optString("method"));
        assertEquals("cash", s.optJSONObject("payment").optString("method"));
        assertTrue(s.optJSONObject("payment").isNull("qrString"));    // tiền mặt: không có mã QR
        assertTrue(s.optJSONObject("cash").optBoolean("staff"));
        assertNotNull(s.optString("visitCode", null));               // mã lượt để khách đọc cho nhân viên

        Thread.sleep(500);
        assertEquals(Agent.AWAITING_PAYMENT, state(r.agent));        // chưa có xác nhận: vẫn chờ

        assertTrue(r.backend.simulatePayment(r.visitId()));          // nhân viên bấm "Đã thu" trên WashConnect
        waitFor("sang bước rửa", 8000, () -> Agent.POSITIONING.equals(state(r.agent)) || Agent.WASHING.equals(state(r.agent)));
        waitState(r, Agent.COMPLETED, 20000);
        assertEquals("staff", r.backend.visit(r.visitId()).optJSONObject("order").optString("confirmedBy"));
    }

    /** CASH-03: máy nhận tiền giấy: mỗi lần tiền vào gửi một cash.inserted; chỉ sang bước rửa khi máy chủ báo đã trả. */
    @Test public void billAcceptor_reportsEachNote_serverDecidesPaid() throws Exception {
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        assertTrue(r.agent.snapshot().optJSONObject("cash").optBoolean("acceptor"));
        assertFalse(r.sim.cashEnabled());                             // không có phiên: khe nhận tiền khóa

        assertNull(r.agent.select("STANDARD", List.of(), "cash"));   // đơn 70.000 đ
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        waitFor("mở khe nhận tiền", 3000, () -> r.sim.cashEnabled());
        waitFor("màn hình biết khe đã mở", 2000, () -> r.session().optJSONObject("cash").optBoolean("open"));

        assertTrue(r.sim.insertNote(20000));
        waitFor("kiosk đếm 20.000", 3000, () -> r.session().optJSONObject("cash").optInt("inserted") == 20000);
        waitFor("máy chủ ghi 20.000", 3000, () -> r.session().optJSONObject("cash").optInt("received") == 20000);
        assertEquals(Agent.AWAITING_PAYMENT, state(r.agent));

        // Mất mạng đúng lúc khách đút đủ tiền: kiosk đã đếm đủ nhưng KHÔNG tự coi là đã trả.
        r.backend.offline = true;
        assertTrue(r.sim.insertNote(50000));
        waitFor("kiosk đếm 70.000", 3000, () -> r.session().optJSONObject("cash").optInt("inserted") == 70000);
        Thread.sleep(600);
        assertEquals(Agent.AWAITING_PAYMENT, state(r.agent));
        assertTrue(r.store.outboxCount() > 0);

        r.backend.offline = false;                                    // có mạng lại: sự kiện tiền tới máy chủ, máy chủ báo đã trả
        waitFor("sang bước rửa", 8000, () -> Agent.POSITIONING.equals(state(r.agent)) || Agent.WASHING.equals(state(r.agent)));
        waitFor("khóa khe nhận tiền", 3000, () -> !r.sim.cashEnabled());

        List<JSONObject> cash = cashEvents(r.backend);
        assertEquals(2, cash.size());
        assertEquals(20000, cash.get(0).optJSONObject("data").optInt("amount"));
        assertEquals(50000, cash.get(1).optJSONObject("data").optInt("amount"));
        assertEquals(r.visitId(), cash.get(0).optString("visitId"));
        assertNotEquals(cash.get(0).optString("eventId"), cash.get(1).optString("eventId"));
        assertNotEquals(cash.get(0).optJSONObject("data").optString("noteId"), cash.get(1).optJSONObject("data").optString("noteId"));
        JSONObject order = r.backend.visit(r.visitId()).optJSONObject("order");
        assertEquals("cash", order.optString("paidMethod"));
        assertEquals("cash_acceptor", order.optString("confirmedBy"));
        waitState(r, Agent.COMPLETED, 20000);
    }

    /** CASH-03: đút thừa: máy chủ ghi phần thừa thành credit; kiosk vẫn chỉ báo đúng số tiền từng lần. */
    @Test public void billAcceptor_overpayment_reportedToServer() throws Exception {
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        assertNull(r.agent.select("SELF_BASIC", List.of(), "cash"));  // đơn 30.000 đ
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        waitFor("mở khe nhận tiền", 3000, () -> r.sim.cashEnabled());
        assertTrue(r.sim.insertNote(50000));
        waitState(r, Agent.SELF_READY, 8000);
        assertEquals(50000, r.session().optJSONObject("cash").optInt("inserted"));
        assertEquals(30000, r.session().optInt("amount"));
        assertEquals(20000, r.backend.visit(r.visitId()).optInt("_overpayment"));
    }

    /** CASH-04: khe chỉ mở khi đang chờ trả bằng tiền mặt; tiền vào ngoài lúc đó vẫn được báo về để đối soát. */
    @Test public void billAcceptor_gateOnlyOpenWhileAwaitingCash_strayMoneyStillReported() throws Exception {
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        assertFalse(r.sim.insertNote(10000));                         // khe khóa: máy trả lại tờ tiền
        r.sim.forcePulses(2);                                         // xung vẫn tới (đấu sai, hoặc máy không có chân khóa)
        waitFor("báo tiền không gắn lượt", 5000, () -> r.backend.unassignedCash == 20000);
        assertFalse(cashEvents(r.backend).get(0).has("visitId"));

        // Trả bằng QR thì khe vẫn khóa; đổi sang tiền mặt thì mở.
        assertNull(r.agent.select("BASIC", List.of(), "vietqr"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        Thread.sleep(400);
        assertFalse(r.sim.cashEnabled());
        r.agent.changeMethod("cash");
        waitFor("mở khe khi đổi sang tiền mặt", 3000, () -> r.sim.cashEnabled());

        // Đã có tiền giấy trong máy thì không đổi sang cách trả khác được.
        assertTrue(r.sim.insertNote(20000));
        waitFor("kiosk đếm 20.000", 3000, () -> r.session().optJSONObject("cash").optInt("inserted") == 20000);
        r.agent.changeMethod("vietqr");
        Thread.sleep(500);
        assertEquals("cash", r.session().optString("method"));
        assertNotNull(r.agent.snapshot().optString("notice", null));

        r.agent.customerCancel();
        waitState(r, Agent.CANCELLED, 3000);
        waitFor("khóa khe sau khi hủy", 3000, () -> !r.sim.cashEnabled());
    }

    /** CASH-05: hủy khi đã đút một phần tiền: màn hình có số tiền máy đã nhận và mã lượt; máy chủ ghi credit. */
    @Test public void cancelAfterPartialCash_showsAmountReceived_serverCredits() throws Exception {
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        assertNull(r.agent.select("STANDARD", List.of(), "cash"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        waitFor("mở khe nhận tiền", 3000, () -> r.sim.cashEnabled());
        assertTrue(r.sim.insertNote(20000));
        waitFor("máy chủ ghi 20.000", 3000, () -> r.session().optJSONObject("cash").optInt("received") == 20000);

        r.agent.customerCancel();
        waitState(r, Agent.CANCELLED, 3000);
        JSONObject s = r.session();
        assertEquals(20000, s.optJSONObject("cash").optInt("inserted"));
        assertEquals("WC" + r.visitId(), s.optString("visitCode"));
        assertEquals(20000, r.backend.visit(r.visitId()).optInt("_credit"));
    }

    /** CASH-03: bộ đếm xung được lưu bền: khởi động lại không báo trùng tiền đã báo. */
    @Test public void cashCounter_survivesRestart_withoutDoubleReporting() throws Exception {
        RecordingStore store = new RecordingStore();
        PlcSimulator sim = new PlcSimulator(60);
        DemoBackend b = new DemoBackend();
        Rig r1 = rig(b, store, sim, null);
        waitSalesOpen(r1);
        sim.forcePulses(3);
        waitFor("báo 30.000", 5000, () -> b.unassignedCash == 30000);
        waitFor("đẩy hết sự kiện", 3000, () -> store.outboxCount() == 0);
        r1.agent.stop();

        sim.forcePulses(1);                                           // tiền vào trong lúc kiosk tắt: bật lại vẫn được báo
        Rig r2 = rig(b, store, sim, null);
        waitSalesOpen(r2);
        waitFor("báo thêm 10.000", 5000, () -> b.unassignedCash == 40000);
        Thread.sleep(500);
        assertEquals(40000, b.unassignedCash);
        assertEquals(2, cashEvents(b).size());
    }
}
