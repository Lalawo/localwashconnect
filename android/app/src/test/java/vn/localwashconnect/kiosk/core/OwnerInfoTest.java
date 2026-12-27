package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.*;

import java.util.List;
import org.json.JSONObject;
import org.junit.Test;

/**
 * Camera đọc biển số thì không hỏi nhập biển; xe chưa đăng ký thì khách điền thông tin chủ xe.
 * Mã yêu cầu: ANPR-06, ANPR-07, OWNER-01, OWNER-02, OWNER-03, OWNER-05 trong specs/02-yeu-cau.md.
 */
public class OwnerInfoTest extends AgentTestBase {

    private JSONObject waitDetected(Rig r) throws Exception {
        waitFor("kiosk thấy biển số", 6000, () -> r.agent.snapshot().has("detected"));
        return r.agent.snapshot().optJSONObject("detected");
    }

    private void waitAwaiting(Rig r) throws Exception {
        waitFor("chờ trả tiền", 4000, () -> Agent.AWAITING_PAYMENT.equals(state(r.agent)));
    }

    private void cancelAndWaitIdle(Rig r) throws Exception {
        r.agent.customerCancel();
        waitFor("về chờ", 5000, () -> r.agent.snapshot().optJSONObject("session") == null);
    }

    /** ANPR-06, OWNER-01: xe chưa đăng ký, khách điền thông tin chủ xe; lần sau camera đọc lại thì là khách quen. */
    @Test public void unregisteredPlate_ownerInfoSentAndRegistered() throws Exception {
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        assertEquals("mặc định như máy chủ: bắt buộc", "required", r.agent.snapshot().optString("ownerInfo"));
        r.backend.simulateDetection("30A99999", false);
        JSONObject d = waitDetected(r);
        assertFalse(d.optBoolean("registered"));
        assertTrue(d.isNull("customerName"));
        assertEquals("30A-999.99", d.optString("displayPlate"));
        assertFalse(d.optString("id").isEmpty());
        assertFalse(d.optBoolean("needsConfirmation"));

        // Giao diện không hỏi biển số: gửi đúng biển camera đọc, kèm họ tên có dấu và số điện thoại.
        assertNull(r.agent.select("SELF_BASIC", List.of(), "vietqr", "30A99999", "0912 345 678", "Trần Thị  Bình"));
        waitAwaiting(r);
        JSONObject body = r.backend.lastCreateBody;
        assertEquals("anpr", body.optString("plateSource"));
        assertTrue(body.has("anprEventId"));
        assertEquals("0912345678", body.optString("customerPhone"));
        JSONObject owner = body.optJSONObject("owner");
        assertNotNull("có thông tin chủ xe", owner);
        assertEquals("TRAN THI BINH", owner.optString("name"));
        assertEquals("0912345678", owner.optString("phone"));
        assertTrue(owner.optBoolean("consent"));
        assertEquals("máy chủ đã đăng ký xe", "TRAN THI BINH", r.backend.ownerOf("30A99999"));
        cancelAndWaitIdle(r);

        // Lần sau: cùng biển số là khách quen, chỉ thấy tên đã che.
        r.backend.simulateDetection("30A99999", false);
        JSONObject again = waitDetected(r);
        assertTrue(again.optBoolean("registered"));
        assertEquals("TRAN T. B.", again.optString("customerName"));
    }

    /** OWNER-01: khách quen thì không gửi thông tin chủ xe. */
    @Test public void registeredPlate_noOwnerInfo() throws Exception {
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        r.backend.simulateDetection("51K12345", false);
        JSONObject d = waitDetected(r);
        assertTrue(d.optBoolean("registered"));
        assertEquals("NGUYEN V. A.", d.optString("customerName"));
        assertNull(r.agent.select("BASIC", List.of(), "vietqr", "51K12345", null, null));
        waitAwaiting(r);
        assertFalse(r.backend.lastCreateBody.has("owner"));
        assertEquals("anpr", r.backend.lastCreateBody.optString("plateSource"));
    }

    /** OWNER-02: bắt buộc thì chưa điền không chọn được gói; điền rồi thì được. */
    @Test public void requiredMode_blocksUntilOwnerGiven() throws Exception {
        DemoBackend b = new DemoBackend();
        b.ownerInfo = "required";
        Rig r = rig(b, null, null, null);
        waitSalesOpen(r);
        assertEquals("required", r.agent.snapshot().optString("ownerInfo"));
        r.backend.simulateDetection("29C11111", false);
        waitDetected(r);
        assertEquals("Cần họ tên và số điện thoại chủ xe", r.agent.select("BASIC", List.of(), "vietqr", "29C11111", null, ""));
        assertNull("chưa tạo lượt", r.agent.snapshot().optJSONObject("session"));
        assertNull(r.agent.select("BASIC", List.of(), "vietqr", "29C11111", "0987654321", "LE VAN CUONG"));
        waitAwaiting(r);
        assertEquals("LE VAN CUONG", r.backend.lastCreateBody.optJSONObject("owner").optString("name"));
    }

    /**
     * OWNER-05: bắt buộc, khách nhập tay biển số chưa đăng ký (không có camera). Kiosk không biết trước nên máy chủ
     * trả OWNER_REQUIRED; lượt dừng ở màn hình báo lỗi, chưa thu tiền. Điền thông tin chủ xe rồi chọn lại thì được.
     */
    @Test public void requiredMode_manualPlate_serverAsksForOwner() throws Exception {
        DemoBackend b = new DemoBackend();
        b.ownerInfo = "required";
        KioskSettings st = fast();
        st.failScreenS = 60;    // như máy thật: màn hình lỗi chờ lâu hơn màn hình hết hạn
        st.expiredScreenS = 2;
        Rig r = rig(b, null, null, st);
        waitSalesOpen(r);
        assertNull("kiosk không chặn biển nhập tay", r.agent.select("BASIC", List.of(), "vietqr", "60A-555.55", "", ""));
        waitFor("máy chủ báo cần thông tin chủ xe", 4000, () -> {
            JSONObject s = r.agent.snapshot().optJSONObject("session");
            return s != null && "OWNER_REQUIRED".equals(s.optString("failReason"));
        });
        JSONObject s = r.agent.snapshot().optJSONObject("session");
        assertEquals(Agent.ERROR, s.optString("state"));
        assertEquals("60A55555", s.optString("plateNumber"));
        assertFalse("chưa có mã lượt, chưa thu tiền", s.has("payment"));
        assertTrue("đủ thời gian để khách bấm điền thông tin", s.optInt("resultLeftS") > 30);
        r.agent.dismissResult();
        waitFor("về chờ", 4000, () -> r.agent.snapshot().optJSONObject("session") == null);
        assertNull(r.agent.select("BASIC", List.of(), "vietqr", "60A55555", "0933333333", "VO THI HOA"));
        waitAwaiting(r);
        assertEquals("manual", r.backend.lastCreateBody.optString("plateSource"));
        assertEquals("VO THI HOA", r.backend.ownerOf("60A55555"));

        // Lượt không có biển số thì không bị hỏi.
        cancelAndWaitIdle(r);
        assertNull(r.agent.select("BASIC", List.of(), "vietqr", "", "", ""));
        waitAwaiting(r);
        assertFalse(r.backend.lastCreateBody.has("plateNumber"));
    }

    /** OWNER-02: tắt, hoặc máy chủ chưa có trường ownerInfo, thì không gửi thông tin chủ xe dù giao diện có gửi. */
    @Test public void offOrMissing_ownerNotSent() throws Exception {
        for (String mode : new String[]{"off", null}) {
            DemoBackend b = new DemoBackend();
            b.ownerInfo = mode;
            Rig r = rig(b, null, null, null);
            waitSalesOpen(r);
            assertEquals("off", r.agent.snapshot().optString("ownerInfo"));
            r.backend.simulateDetection("30A99999", false);
            waitDetected(r);
            assertNull(r.agent.select("BASIC", List.of(), "vietqr", "30A99999", "0912345678", "TRAN THI BINH"));
            waitAwaiting(r);
            assertFalse("chế độ " + mode, r.backend.lastCreateBody.has("owner"));
            assertEquals("số điện thoại vẫn gửi như trước", "0912345678", r.backend.lastCreateBody.optString("customerPhone"));
            assertNull(r.backend.ownerOf("30A99999"));
        }
    }

    /** OWNER-03: họ tên hoặc số điện thoại sai thì báo ngay, không tạo lượt. */
    @Test public void invalidOwner_rejectedWithReason() throws Exception {
        assertEquals("NGUYEN VAN DUC", Agent.normName("  Nguyễn Văn   Đức "));
        assertEquals("LE THI A", Agent.normName("lê thị a"));
        assertNull(Agent.normName("A"));
        assertNull(Agent.normName("12 34"));
        assertNull(Agent.normName("A".repeat(61)));
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        r.backend.simulateDetection("30A99999", false);
        waitDetected(r);
        assertEquals("Họ tên chủ xe cần từ 2 đến 60 chữ cái", r.agent.select("BASIC", List.of(), "vietqr", "30A99999", "0912345678", "B"));
        assertEquals("Số điện thoại cần đủ 10 số, bắt đầu bằng số 0", r.agent.select("BASIC", List.of(), "vietqr", "30A99999", "12345", "TRAN BINH"));
        assertEquals("Số điện thoại cần đủ 10 số, bắt đầu bằng số 0", r.agent.select("BASIC", List.of(), "vietqr", "30A99999", null, "TRAN BINH"));
        assertNull(r.agent.snapshot().optJSONObject("session"));
        assertTrue("lần đọc biển số vẫn còn để khách sửa rồi thử lại", r.agent.snapshot().has("detected"));
    }

    /** ANPR-07: camera đọc không chắc chắn, khách sửa biển số rồi điền thông tin chủ xe. */
    @Test public void unsurePlate_correctedByCustomer() throws Exception {
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        r.backend.simulateDetection("51K12845", true);
        JSONObject d = waitDetected(r);
        assertTrue(d.optBoolean("needsConfirmation"));
        assertNull(r.agent.select("BASIC", List.of(), "vietqr", "51K-128.46", "0912345678", "PHAM MINH"));
        waitAwaiting(r);
        assertEquals("anpr_corrected", r.backend.lastCreateBody.optString("plateSource"));
        assertEquals("51K12846", r.backend.lastCreateBody.optString("plateNumber"));
        assertEquals("PHAM MINH", r.backend.ownerOf("51K12846"));
        assertNull("biển camera đọc sai không bị gắn chủ", r.backend.ownerOf("51K12845"));
    }

    /** OWNER-01: không bắt buộc mà máy chủ không nhận thông tin chủ xe thì kiosk vẫn bán, chỉ bỏ phần đăng ký. */
    @Test public void serverRejectsOwner_saleStillGoesThrough() throws Exception {
        DemoBackend b = new DemoBackend();
        b.ownerInfo = "optional";
        b.rejectOwner = true;
        Rig r = rig(b, null, null, null);
        waitSalesOpen(r);
        r.backend.simulateDetection("30A99999", false);
        waitDetected(r);
        assertNull(r.agent.select("BASIC", List.of(), "vietqr", "30A99999", "0912345678", "TRAN THI BINH"));
        waitAwaiting(r);
        assertFalse(r.backend.lastCreateBody.has("owner"));
        assertEquals("0912345678", r.backend.lastCreateBody.optString("customerPhone"));
    }

    /** OWNER-05: bắt buộc mà máy chủ không nhận thông tin chủ xe: không bỏ qua được, lượt dừng để khách điền lại. */
    @Test public void requiredMode_serverRejectsOwner_customerAskedAgain() throws Exception {
        DemoBackend b = new DemoBackend();
        b.rejectOwner = true;
        KioskSettings st = fast();
        st.failScreenS = 60;
        Rig r = rig(b, null, null, st);
        waitSalesOpen(r);
        r.backend.simulateDetection("30A99999", false);
        waitDetected(r);
        assertNull(r.agent.select("BASIC", List.of(), "vietqr", "30A99999", "0912345678", "TRAN THI BINH"));
        waitFor("máy chủ không nhận thông tin chủ xe", 4000, () -> {
            JSONObject s = r.agent.snapshot().optJSONObject("session");
            return s != null && "OWNER_INVALID".equals(s.optString("failReason"));
        });
        JSONObject s = r.agent.snapshot().optJSONObject("session");
        assertEquals(Agent.ERROR, s.optString("state"));
        assertFalse("chưa có mã thanh toán", s.has("payment"));
        assertTrue(s.optInt("resultLeftS") > 30);
        assertTrue("đã gửi kèm thông tin chủ xe", r.backend.lastCreateBody.has("owner"));
    }

    /** RET-01, RET-02, RET-03: khách chưa có app rửa bình thường; khách có app rửa xong thì lần sau được mời gói cũ. */
    @Test public void returningCustomer_lastPackageOffered() throws Exception {
        Rig r = rig(new DemoBackend().walkIns(), null, null, fast());
        waitSalesOpen(r);
        r.backend.simulateDetection("30A99999", false);
        assertTrue("chưa rửa lần nào", waitDetected(r).isNull("lastPackageId"));
        assertNull("không bắt điền họ tên", r.agent.select("BASIC", List.of(), "vietqr", "30A99999", null, null));
        waitAwaiting(r);
        assertFalse(r.agent.snapshot().optJSONObject("session").optBoolean("registered"));
        cancelAndWaitIdle(r);

        r.backend.simulateDetection("51K12345", false);
        waitFor("thấy khách có app", 6000, () -> r.agent.snapshot().has("detected") && "51K12345".equals(r.agent.snapshot().optJSONObject("detected").optString("plateNumber")));
        assertTrue(waitDetected(r).isNull("lastPackageId"));
        assertNull(r.agent.select("BASIC", List.of(), "vietqr", "51K12345", null, null));
        waitAwaiting(r);
        assertTrue("lượt gắn với khách có app", r.agent.snapshot().optJSONObject("session").optBoolean("registered"));
        assertTrue(r.agent.demoSimulatePayment());
        waitFor("rửa xong và về chờ", 40000, () -> r.agent.recentSessions().stream().anyMatch(x -> Agent.COMPLETED.equals(x.optString("state")) && x.optBoolean("closed"))
            && r.agent.snapshot().optJSONObject("session") == null);
        // Biển vừa rửa không được mời lại ngay (ANPR-14), nên hỏi thẳng kho lượt rửa.
        assertEquals("BASIC", r.agent.lastPackageOf("51K12345"));
        assertNull("lượt bị hủy không tính", r.agent.lastPackageOf("30A99999"));
    }
}
