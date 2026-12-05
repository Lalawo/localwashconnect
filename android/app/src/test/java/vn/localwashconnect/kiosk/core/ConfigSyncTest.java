package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Kiosk lấy mọi thứ từ cấu hình của WashConnect: hình thức rửa, gói, quy trình, tên và số giây từng công đoạn.
 * Các kiểm thử ở đây đổi cấu hình trên máy chủ giả rồi xem kiosk có làm theo không.
 */
public class ConfigSyncTest extends AgentTestBase {

    private static List<String> stageNames(JSONObject pkg) {
        List<String> out = new ArrayList<>();
        JSONArray st = pkg.optJSONArray("stages");
        for (int i = 0; st != null && i < st.length(); i++) out.add(st.optJSONObject(i).optString("name"));
        return out;
    }

    /** MODE-01: trạng thái gửi cho giao diện liệt kê các hình thức đang bán; mỗi gói mang hình thức và quy trình của nó. */
    @Test public void bothModels_listedForTheUi_eachPackageCarriesItsWorkflow() throws Exception {
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        JSONObject snap = r.agent.snapshot();
        assertEquals("[\"SELF_WASH\",\"AUTOMATIC_WASH\"]", snap.optJSONArray("models").toString());

        JSONObject self = pkg(r.agent, "SELF_BASIC");
        assertEquals("SELF_WASH", self.optString("washModel"));
        assertEquals("WF-SELF-001", self.optString("workflowCode"));
        assertEquals(Arrays.asList("Xịt nước", "Xịt xà phòng", "Tự lấy cọ chà rửa", "Xịt nước lần cuối", "Xác nhận hoàn thành"), stageNames(self));
        assertEquals(30, self.optJSONArray("stages").optJSONObject(0).optInt("seconds"));
        assertEquals(150, self.optInt("totalSeconds"));

        JSONObject auto = pkg(r.agent, "BASIC");
        assertEquals("AUTOMATIC_WASH", auto.optString("washModel"));
        assertEquals("WF-AUTO-001", auto.optString("workflowCode"));
        // Rửa tự động: chỉ liệt kê các công đoạn máy rửa, không gồm "đưa xe vào vị trí" và "máy báo hoàn tất".
        assertEquals(Arrays.asList("Xịt nước", "Xịt xà phòng", "Chổi quay", "Xịt nước lần cuối"), stageNames(auto));
    }

    /** CFG-01: đổi tên và số giây một công đoạn trên WashConnect thì màn hình và bộ đếm của lượt sau đổi theo. */
    @Test public void stageRenamedAndRetimedOnServer_nextSessionUsesIt() throws Exception {
        KioskSettings s = fast();
        s.heartbeatS = 1;                           // heartbeat báo configVersion mới, kiosk tự tải lại
        Rig r = rig(null, null, s);
        waitSalesOpen(r);
        assertEquals("Xịt nước", stageNames(pkg(r.agent, "SELF_BASIC")).get(0));

        r.backend.setStage("WF-SELF-001", 1, "Làm ướt xe", 12);
        waitFor("kiosk tự tải cấu hình mới", 6000, () -> "Làm ướt xe".equals(stageNames(pkg(r.agent, "SELF_BASIC")).get(0)));
        assertEquals(12, pkg(r.agent, "SELF_BASIC").optJSONArray("stages").optJSONObject(0).optInt("seconds"));
        assertEquals(132, pkg(r.agent, "SELF_BASIC").optInt("totalSeconds"));

        assertNull(r.agent.select("SELF_BASIC", List.of(), "vietqr"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        assertTrue(r.agent.demoSimulatePayment());
        waitState(r, Agent.SELF_READY, 5000);
        r.agent.selfStart();
        waitStage(r, 1, 3000);
        assertEquals("Làm ướt xe", r.stage().optString("name"));
        assertEquals(12, r.stage().optInt("targetS"));
        assertNull(r.agent.staffEndSession());
    }

    /** CFG-02: đổi cấu hình giữa lúc đang rửa thì lượt đó vẫn chạy quy trình đã chụp; lượt sau mới dùng cấu hình mới. */
    @Test public void configChangedMidSession_runningSessionKeepsItsSnapshot() throws Exception {
        KioskSettings s = fast();
        s.heartbeatS = 1;
        Rig r = rig(null, null, s);
        waitSalesOpen(r);
        assertNull(r.agent.select("SELF_BASIC", List.of(), "vietqr"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        assertTrue(r.agent.demoSimulatePayment());
        waitState(r, Agent.SELF_READY, 5000);
        r.agent.selfStart();
        waitStage(r, 1, 3000);

        r.backend.setStage("WF-SELF-001", 1, "Tên mới", 5);
        Thread.sleep(2600);                         // đủ để kiosk thấy configVersion mới qua heartbeat và tải về
        assertEquals("Xịt nước", r.stage().optString("name"));
        assertEquals(30, r.stage().optInt("targetS"));
        assertEquals("Xịt nước", stageNames(pkg(r.agent, "SELF_BASIC")).get(0));

        assertNull(r.agent.staffEndSession());
        waitFor("về màn hình chờ", 5000, () -> r.session() == null);
        waitFor("cấu hình mới được áp dụng sau khi lượt đóng", 5000, () -> "Tên mới".equals(stageNames(pkg(r.agent, "SELF_BASIC")).get(0)));
    }

    /** CFG-03, MODE-01: máy chủ đời cũ chưa gửi quy trình: chỉ có rửa tự động, bán và rửa như trước. */
    @Test public void legacyServerWithoutWorkflows_stillSellsAutomaticWash() throws Exception {
        DemoBackend b = new DemoBackend();
        b.legacyConfig = true;
        Rig r = rig(b, null, null, null);
        waitSalesOpen(r);
        JSONObject snap = r.agent.snapshot();
        assertEquals("[\"AUTOMATIC_WASH\"]", snap.optJSONArray("models").toString());   // một hình thức: giao diện bỏ qua bước chọn
        assertFalse(snap.optJSONArray("methods").toString().contains("cash"));
        assertNotNull(pkg(r.agent, "BASIC"));
        assertNull(pkg(r.agent, "SELF_BASIC"));

        assertNull(r.agent.select("BASIC", List.of(), "vietqr"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        assertFalse(r.backend.lastCreateBody.has("workflowCode"));
        assertTrue(r.agent.demoSimulatePayment());
        waitState(r, Agent.WASHING, 8000);
        // Tên bước lấy từ danh sách steps của gói theo số thứ tự máy báo.
        waitFor("tên bước từ gói", 3000, () -> r.session() != null && Arrays.asList("Xịt nước áp lực", "Chà rửa", "Xả sạch", "Sấy khô").contains(r.session().optString("stepName")));
        assertEquals(0, r.sim.receivedPlan().length);          // không có quy trình: máy chạy chương trình có sẵn
        waitState(r, Agent.COMPLETED, 20000);
        assertTrue(r.events.contains("wash.completed"));
    }

    /** CFG-04: gói có công đoạn cần một chức năng mà thiết bị tại trạm không có thì không bán. */
    @Test public void packageNeedingUnknownDeviceFunction_isNotSold() throws Exception {
        DemoBackend b = new DemoBackend();
        b.setStageFunction("WF-SELF-002", 2, "LASER");
        Rig r = rig(b, null, null, null);
        waitSalesOpen(r);
        assertNull(pkg(r.agent, "SELF_PLUS"));
        assertNotNull(pkg(r.agent, "SELF_BASIC"));
        assertEquals("Gói không tồn tại", r.agent.select("SELF_PLUS", List.of(), "vietqr"));
        assertNull(r.session());
    }

    /** MODE-02: kiosk gửi workflowCode của gói và dùng danh sách công đoạn máy chủ trả về làm bản chụp của lượt. */
    @Test public void visitCarriesWorkflowCode_andServerSnapshotWins() throws Exception {
        Rig r = rig(null, null, null);
        waitSalesOpen(r);
        Thread.sleep(1300);                         // qua nhịp heartbeat đầu tiên; nhịp sau cách 30 giây
        r.backend.setStage("WF-SELF-001", 1, "Tên do máy chủ chụp", 7);
        assertNull(r.agent.select("SELF_BASIC", List.of(), "vietqr"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        // Kiosk chưa kịp biết cấu hình vừa đổi: danh sách gói của nó vẫn mang tên cũ.
        assertEquals("Xịt nước", stageNames(pkg(r.agent, "SELF_BASIC")).get(0));
        assertEquals("WF-SELF-001", r.backend.lastCreateBody.optString("workflowCode"));
        assertEquals("SELF_WASH", r.session().optString("washModel"));
        assertTrue(r.agent.demoSimulatePayment());
        waitState(r, Agent.SELF_READY, 5000);
        r.agent.selfStart();
        waitStage(r, 1, 3000);
        assertEquals("Tên do máy chủ chụp", r.stage().optString("name"));
        assertEquals(7, r.stage().optInt("targetS"));
        assertNull(r.agent.staffEndSession());
    }

    /** AUTO-01, AUTO-02, AUTO-03 */
    @Test public void automaticWash_sendsStagePlanToMachine_reportsStages_closesWhenMachineIsDone() throws Exception {
        Rig r = rig(null, new PlcSimulator(40), null);
        waitSalesOpen(r);
        assertNull(r.agent.select("STANDARD", List.of(), "vietqr"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        String vid = r.visitId();
        assertEquals("WF-AUTO-002", r.backend.lastCreateBody.optString("workflowCode"));
        assertTrue(r.agent.demoSimulatePayment());
        waitState(r, Agent.WASHING, 8000);

        // AUTO-01: máy nhận đúng kế hoạch lấy từ quy trình: nước 20 giây, xà phòng 25, chổi quay 70, nước lần cuối 30.
        int[][] plan = r.sim.receivedPlan();
        assertEquals(4, plan.length);
        assertArrayEquals(new int[]{Functions.code("WATER"), 20}, plan[0]);
        assertArrayEquals(new int[]{Functions.code("FOAM"), 25}, plan[1]);
        assertArrayEquals(new int[]{Functions.code("BRUSH"), 70}, plan[2]);
        assertArrayEquals(new int[]{Functions.code("WATER"), 30}, plan[3]);

        // AUTO-03: khách không bấm xong được công đoạn nào của máy.
        assertEquals("STEP_NOT_RUNNING", r.agent.stageDone());
        // AUTO-02: màn hình hiện tên công đoạn theo quy trình.
        JSONObject[] seen = new JSONObject[1];
        waitFor("màn hình hiện Chổi quay", 8000, () -> {
            JSONObject s = r.session();
            if (s == null || !"Chổi quay".equals(s.optString("stepName"))) return false;
            seen[0] = s;
            return true;
        });
        JSONArray list = seen[0].optJSONArray("stages");
        assertEquals(4, list.length());
        assertEquals("done", list.optJSONObject(0).optString("mark"));
        assertEquals("current", list.optJSONObject(2).optString("mark"));
        assertEquals("pending", list.optJSONObject(3).optString("mark"));

        waitState(r, Agent.COMPLETED, 20000);       // máy báo xong là lượt đóng
        waitFor("đẩy hết sự kiện", 5000, () -> r.store.outboxCount() == 0);
        List<String> ev = washEvents(r.backend, vid);
        List<String> started = new ArrayList<>();
        for (String e : ev) if (e.startsWith("stage.started#")) started.add(e);
        assertEquals(ev.toString(), Arrays.asList("stage.started#1/device", "stage.started#2/device", "stage.started#3/device",
            "stage.started#4/device", "stage.started#5/device"), started);
        assertTrue(ev.toString(), ev.indexOf("stage.started#1/device") < ev.indexOf("wash.started"));
        assertEquals("wash.completed", ev.get(ev.size() - 1));
        assertEquals("exited", r.backend.visit(vid).optString("status"));
        JSONArray steps = r.backend.visit(vid).optJSONArray("steps");
        for (int i = 0; i < steps.length(); i++) assertEquals("completed", steps.optJSONObject(i).optString("status"));
    }

    /**
     * AUTO-04: máy không báo công đoạn đang chạy (như máy chỉ có nút bấm). Màn hình chỉ ước tính công đoạn, không đánh dấu
     * công đoạn nào đã xong, và kiosk không báo máy chủ là máy đã sang công đoạn mới khi máy chưa báo.
     */
    @Test public void automaticWash_machineWithoutStageReport_onlyEstimates() throws Exception {
        PlcSimulator sim = new PlcSimulator(40);
        sim.setReportsStage(false);
        Rig r = rig(null, sim, null);
        waitSalesOpen(r);
        assertNull(r.agent.select("STANDARD", List.of(), "vietqr"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        String vid = r.visitId();
        assertTrue(r.agent.demoSimulatePayment());
        waitState(r, Agent.WASHING, 8000);
        int samples = 0;
        long end = System.currentTimeMillis() + 2000;
        while (System.currentTimeMillis() < end) {
            JSONObject s = r.session();
            if (s != null && Agent.WASHING.equals(s.optString("state"))) {
                assertTrue("ghi rõ là ước tính", s.optBoolean("stepEstimated"));
                JSONArray list = s.optJSONArray("stages");
                int approx = 0;
                for (int i = 0; i < list.length(); i++) {
                    String mark = list.optJSONObject(i).optString("mark");
                    assertNotEquals("không đánh dấu xong khi máy chưa báo: " + list, "done", mark);
                    if ("approx".equals(mark)) approx++;
                }
                assertEquals(1, approx);
                samples++;
            }
            Thread.sleep(100);
        }
        assertTrue("đã xem màn hình lúc đang rửa", samples > 3);
        waitState(r, Agent.COMPLETED, 20000);
        JSONArray done = r.session().optJSONArray("stages");
        for (int i = 0; i < done.length(); i++) assertEquals("máy báo xong cả chu trình", "done", done.optJSONObject(i).optString("mark"));
        waitFor("đẩy hết sự kiện", 5000, () -> r.store.outboxCount() == 0);
        List<String> started = new ArrayList<>();
        for (String e : washEvents(r.backend, vid)) if (e.startsWith("stage.started#")) started.add(e);
        assertEquals("chỉ công đoạn đưa xe vào và công đoạn đầu (máy báo bắt đầu rửa)",
            Arrays.asList("stage.started#1/device", "stage.started#2/device"), started);
    }
}
