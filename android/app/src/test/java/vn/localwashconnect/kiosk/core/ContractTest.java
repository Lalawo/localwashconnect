package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Đối chiếu mọi yêu cầu kiosk gửi máy chủ với hợp đồng API thiết bị của WashConnect (API-01).
 * Máy chủ thật kiểm tra thân yêu cầu bằng zod: sai kiểu một trường là cả yêu cầu bị 400. Các luật dưới đây chép từ
 * lib/api-zod của WashConnect (commit 26cd09b). Chạy với -Dcontract.out=tệp.jsonl để xuất các yêu cầu đã ghi,
 * rồi kiểm bằng chính zod của máy chủ: node tools/check-contract.mjs &lt;washconnect&gt; tệp.jsonl
 */
public class ContractTest extends AgentTestBase {
    static final Set<String> EVENT_TYPES = new HashSet<>(Arrays.asList("wash.started", "wash.progress", "wash.completed",
        "wash.faulted", "wash.abandoned", "machine.error", "machine.estop", "machine.recovered", "plc.offline", "plc.online",
        "kiosk.started", "kiosk.offline_resumed", "kiosk.config_applied", "visit.rated", "stage.started", "stage.completed",
        "stage.paused", "stage.resumed", "stage.extended", "cash.inserted", "vehicle.exited"));
    static final Pattern UUID = Pattern.compile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", Pattern.CASE_INSENSITIVE);
    static final Pattern ISO = Pattern.compile("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$");

    @Test public void everyRequestMatchesDeviceApiContract() throws Exception {
        DemoBackend b = new DemoBackend();
        b.stageScale = 0.05;
        List<JSONObject> log = Collections.synchronizedList(new ArrayList<>());
        b.requestLog = log;
        KioskSettings s = fast();
        s.heartbeatS = 1;
        s.commandsPollS = 1;
        PlcSimulator sim = new PlcSimulator(60);
        sim.setHoldDone(true);
        Rig r = rig(b, null, sim, s);
        waitSalesOpen(r);

        // 1. Camera đọc biển xe chưa đăng ký, khách điền chủ xe, rửa tự động, đánh giá, xe ra.
        r.agent.onPlateRead(PlateRead.of("30A-999.99", 97, "cam-1", ""), false);   // đường thật: camera gửi về màn hình
        waitFor("kiosk thấy biển số", 3000, () -> r.agent.snapshot().optJSONObject("detected") != null);
        assertNull(r.agent.select("STANDARD", List.of("UNDERBODY"), "vietqr", "30A99999", "0912345678", "TRAN THI BINH"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        assertTrue(r.agent.demoSimulatePayment());
        waitState(r, Agent.WASHING, 8000);
        Thread.sleep(1500);                                   // có heartbeat lúc đang rửa
        waitState(r, Agent.COMPLETED, 20000);
        r.agent.rate(4);
        sim.carLeaves();
        waitFor("đóng phiên", 5000, () -> r.session() == null);
        waitSalesOpen(r);

        // 2. Khách hủy lúc chờ trả tiền (biển nhập tay của khách quen).
        assertNull(r.agent.select("BASIC", List.of(), "vietqr", "51K12345", null, null));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        r.agent.customerCancel();
        waitFor("đóng phiên", 5000, () -> r.session() == null);
        waitSalesOpen(r);

        // 3. Tiền mặt qua máy nhận tiền, rồi tự rửa có công đoạn khách bấm xong.
        assertNull(r.agent.select("SELF_BASIC", List.of(), "cash"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        Thread.sleep(400);
        assertTrue(sim.insertNote(20000));
        assertTrue(sim.insertNote(10000));
        waitState(r, Agent.SELF_READY, 8000);
        r.agent.selfStart();
        waitFor("tự rửa xong", 20000, () -> {
            if (Agent.COMPLETED.equals(state(r.agent))) return true;
            r.agent.stageDone();
            return false;
        });
        waitFor("đóng phiên", 5000, () -> r.session() == null);

        // 4. Lệnh từ xa: tạm ngưng rồi mở bán.
        b.queueCommand(java.util.UUID.randomUUID().toString(), "pause_sales");
        waitFor("tạm ngưng", 5000, () -> "paused".equals(r.agent.snapshot().optString("blockReason")));
        b.queueCommand(java.util.UUID.randomUUID().toString(), "resume_sales");
        waitSalesOpen(r);
        waitFor("đẩy hết sự kiện", 5000, () -> r.store.outboxCount() == 0);
        Thread.sleep(1200);

        List<JSONObject> reqs;
        synchronized (log) { reqs = new ArrayList<>(log); }
        String out = System.getProperty("contract.out");
        if (out != null) {
            try (Writer w = new OutputStreamWriter(new FileOutputStream(new File(out)), StandardCharsets.UTF_8)) {
                for (JSONObject q : reqs) w.write(q.toString() + "\n");
            }
        }

        Set<String> seenOps = new HashSet<>(), seenTypes = new HashSet<>();
        List<String> problems = new ArrayList<>();
        for (JSONObject q : reqs) {
            String op = q.optString("op");
            seenOps.add(op);
            JSONObject body = q.optJSONObject("body");
            switch (op) {
                case "heartbeat": checkHeartbeat(body, problems); break;
                case "createVisit": checkCreateVisit(body, problems); break;
                case "events":
                    JSONArray evs = body.optJSONArray("events");
                    if (evs.length() < 1 || evs.length() > 100) problems.add("events: 1..100 sự kiện, có " + evs.length());
                    for (int i = 0; i < evs.length(); i++) { seenTypes.add(evs.optJSONObject(i).optString("type")); checkEvent(evs.optJSONObject(i), problems); }
                    break;
                case "cancelVisit": enumField(body, "reason", true, problems, "payment_timeout", "customer_cancelled", "machine_unavailable"); break;
                case "paymentIntent": enumField(body, "method", false, problems, "vietqr", "momo", "zalopay", "vnpay", "cash"); break;
                case "ackCommand":
                    enumField(body, "status", false, problems, "acknowledged", "verified", "failed", "rejected");
                    if (body.has("message") && !body.isNull("message") && body.optString("message").length() > 500) problems.add("ack: message > 500");
                    if (body.has("message") && body.isNull("message")) problems.add("ack: message null (máy chủ chỉ nhận chuỗi hoặc bỏ trường)");
                    break;
                case "anprEvent":
                    if (body.optString("externalEventId").isEmpty() || body.optString("externalEventId").length() > 100) problems.add("anprEvent: externalEventId 1..100");
                    if (body.optString("rawPlate").isEmpty() || body.optString("rawPlate").length() > 32) problems.add("anprEvent: rawPlate 1..32");
                    if (body.optInt("confidence", -1) < 0 || body.optInt("confidence") > 100) problems.add("anprEvent: confidence 0..100");
                    if (Agent.parseTime(body.optString("capturedAt")) <= 0) problems.add("anprEvent: capturedAt");
                    enumField(body, "direction", false, problems, "entry", "exit");
                    break;
                case "anprLatest":
                    int age = body.optInt("maxAgeSeconds");
                    if (age < 10 || age > 900) problems.add("anpr: maxAgeSeconds ngoài 10..900: " + age);
                    break;
                default: problems.add("yêu cầu lạ: " + op);
            }
        }
        if (!problems.isEmpty()) fail("Sai hợp đồng API:\n" + String.join("\n", new ArrayList<>(new java.util.LinkedHashSet<>(problems))));
        assertTrue("đã thử đủ các loại yêu cầu: " + seenOps,
            seenOps.containsAll(Arrays.asList("heartbeat", "createVisit", "events", "cancelVisit", "paymentIntent", "ackCommand", "anprLatest", "anprEvent")));
        assertTrue("đã thử các sự kiện chính: " + seenTypes, seenTypes.containsAll(Arrays.asList("wash.started", "wash.completed",
            "stage.started", "stage.completed", "visit.rated", "cash.inserted", "vehicle.exited", "kiosk.started")));
    }

    // ----- luật chép từ zod của máy chủ -----

    private static void checkEvent(JSONObject e, List<String> p) {
        String t = e.optString("type");
        String w = "sự kiện " + t + ": ";
        allowOnly(e, p, w, "eventId", "type", "occurredAt", "visitId", "severity", "errorCode", "message", "data");
        if (!UUID.matcher(e.optString("eventId")).matches()) p.add(w + "eventId không phải UUID");
        if (!EVENT_TYPES.contains(t)) p.add(w + "loại sự kiện máy chủ không biết");
        if (!ISO.matcher(e.optString("occurredAt")).matches()) p.add(w + "occurredAt không phải giờ ISO");
        if (e.has("visitId") && !e.isNull("visitId") && !isInt(e.opt("visitId"))) p.add(w + "visitId phải là số nguyên, đang là " + e.opt("visitId").getClass().getSimpleName());
        enumField(e, "severity", false, p, "info", "warning", "error", "critical");
        if (e.has("errorCode") && !e.isNull("errorCode") && (!(e.opt("errorCode") instanceof String) || e.optString("errorCode").length() > 80)) p.add(w + "errorCode phải là chuỗi ≤ 80");
        if (e.has("message") && !e.isNull("message") && (!(e.opt("message") instanceof String) || e.optString("message").length() > 500)) p.add(w + "message phải là chuỗi ≤ 500");
        if (e.has("data") && !(e.opt("data") instanceof JSONObject)) p.add(w + "data phải là đối tượng (không được null)");
    }

    private static void checkHeartbeat(JSONObject h, List<String> p) {
        String w = "heartbeat: ";
        allowOnly(h, p, w, "status", "machineState", "currentVisitId", "softwareVersion", "firmwareVersion", "uptimeSeconds", "outboxPending", "metrics", "sentAt");
        enumField(h, "status", false, p, "online", "busy", "error", "maintenance");
        enumField(h, "machineState", true, p, "ready", "positioning", "washing", "completed", "error", "maintenance", "estop", "plc_offline");
        if (h.has("currentVisitId") && !h.isNull("currentVisitId") && !isInt(h.opt("currentVisitId"))) p.add(w + "currentVisitId phải là số nguyên");
        if (h.has("softwareVersion") && h.optString("softwareVersion").length() > 80) p.add(w + "softwareVersion > 80");
        if (h.has("uptimeSeconds") && (!(h.opt("uptimeSeconds") instanceof Number) || h.optLong("uptimeSeconds") < 0)) p.add(w + "uptimeSeconds");
        if (h.has("outboxPending") && (!(h.opt("outboxPending") instanceof Number) || h.optLong("outboxPending") < 0)) p.add(w + "outboxPending");
        if (h.has("metrics") && !(h.opt("metrics") instanceof JSONObject)) p.add(w + "metrics phải là đối tượng");
        if (h.has("sentAt") && !ISO.matcher(h.optString("sentAt")).matches()) p.add(w + "sentAt không phải giờ ISO");
    }

    private static void checkCreateVisit(JSONObject v, List<String> p) {
        String w = "tạo lượt: ";
        allowOnly(v, p, w, "packageId", "optionCodes", "expectedAmount", "vehicleType", "plateNumber", "customerPhone", "configVersion",
            "localSessionId", "workflowCode", "owner", "anprEventId", "plateSource");
        String pk = v.optString("packageId", "");
        if (!(v.opt("packageId") instanceof String) || pk.isEmpty() || pk.length() > 80) p.add(w + "packageId phải là chuỗi 1..80");
        if (v.has("optionCodes")) {
            Object oc = v.opt("optionCodes");
            if (!(oc instanceof JSONArray)) p.add(w + "optionCodes phải là mảng (không được null)");
            else if (((JSONArray) oc).length() > 16) p.add(w + "optionCodes > 16");
        }
        if (!(v.opt("expectedAmount") instanceof Number) || v.optDouble("expectedAmount") < 0) p.add(w + "expectedAmount phải là số ≥ 0");
        enumField(v, "vehicleType", true, p, "motorcycle", "car", "commercial");
        nullableString(v, "plateNumber", 20, p, w);
        nullableString(v, "customerPhone", 20, p, w);
        optionalString(v, "configVersion", 80, p, w);
        optionalString(v, "localSessionId", 100, p, w);
        optionalString(v, "workflowCode", 50, p, w);
        if (v.has("owner")) {
            JSONObject o = v.optJSONObject("owner");
            if (o == null) p.add(w + "owner phải là đối tượng");
            else {
                String n = o.optString("name", "");
                if (n.length() < 2 || n.length() > 60) p.add(w + "owner.name 2..60");
                if (!o.optString("phone", "").matches("^0[0-9]{9}$")) p.add(w + "owner.phone sai mẫu 0xxxxxxxxx");
                if (!(o.opt("consent") instanceof Boolean)) p.add(w + "owner.consent phải là true/false");
            }
        }
        if (v.has("anprEventId") && !v.isNull("anprEventId") && !UUID.matcher(v.optString("anprEventId")).matches()) p.add(w + "anprEventId không phải UUID");
        enumField(v, "plateSource", true, p, "anpr", "anpr_corrected", "manual");
    }

    // ----- tiện ích -----

    private static boolean isInt(Object o) {
        return (o instanceof Integer || o instanceof Long) || (o instanceof Number && ((Number) o).doubleValue() == Math.rint(((Number) o).doubleValue()));
    }

    /** Trường enum: optional = được bỏ trường; null chỉ hợp lệ khi máy chủ khai báo nullish (không có ở các trường này). */
    private static void enumField(JSONObject o, String k, boolean optional, List<String> p, String... allowed) {
        if (!o.has(k)) { if (!optional && !"severity".equals(k)) p.add(k + ": thiếu trường bắt buộc"); return; }
        Object v = o.opt(k);
        if (!(v instanceof String) || !Arrays.asList(allowed).contains(v)) p.add(k + ": giá trị " + v + " không thuộc " + Arrays.toString(allowed));
    }

    private static void nullableString(JSONObject o, String k, int max, List<String> p, String w) {
        if (!o.has(k) || o.isNull(k)) return;
        if (!(o.opt(k) instanceof String) || o.optString(k).length() > max) p.add(w + k + " phải là chuỗi ≤ " + max);
    }

    /** .optional() của zod: được bỏ trường nhưng không được gửi null. */
    private static void optionalString(JSONObject o, String k, int max, List<String> p, String w) {
        if (!o.has(k)) return;
        if (o.isNull(k)) { p.add(w + k + " không được null (bỏ trường nếu không có)"); return; }
        if (!(o.opt(k) instanceof String) || o.optString(k).length() > max) p.add(w + k + " phải là chuỗi ≤ " + max);
    }

    /** zod object mặc định bỏ qua trường lạ, nhưng trường lạ thường là gõ sai tên: báo để xem lại. */
    private static void allowOnly(JSONObject o, List<String> p, String w, String... keys) {
        List<String> ok = Arrays.asList(keys);
        for (Iterator<String> it = o.keys(); it.hasNext(); ) { String k = it.next(); if (!ok.contains(k)) p.add(w + "trường lạ " + k); }
    }

    @Test public void idValue_numericStringsBecomeIntegers() {
        assertEquals(1001L, Agent.idValue("1001"));
        assertNull(Agent.idValue(null));
        assertEquals("abc", Agent.idValue("abc"));
    }
}
