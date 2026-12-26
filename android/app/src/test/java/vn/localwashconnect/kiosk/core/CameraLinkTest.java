package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Test;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;

/** Camera biển số gửi thẳng về màn hình (CAM), đúng xe đúng khoang (ANPR-11, ANPR-12), và bảng liên kết thiết bị (LNK). */
public class CameraLinkTest extends AgentTestBase {
    private StationLinks links;

    @After public void stopLinks() { if (links != null) links.stop(); }

    private static String hik(String plate, int conf, String uuid) {
        return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<EventNotificationAlert version=\"2.0\" xmlns=\"http://www.hikvision.com/ver20/XMLSchema\">\n"
            + "<ipAddress>192.168.1.64</ipAddress><channelID>1</channelID><dateTime>2020-01-01T00:00:00+07:00</dateTime><eventType>ANPR</eventType>"
            + "<ANPR><licensePlate>" + plate + "</licensePlate><line>1</line><direction>forward</direction><confidenceLevel>" + conf + "</confidenceLevel></ANPR>"
            + "<UUID>" + uuid + "</UUID></EventNotificationAlert>";
    }
    private static String dahua(String plate, String time) {
        return "{\"Picture\":{\"NormalPic\":{\"PicName\":\"a.jpg\",\"Content\":\"/9j/4AAQ{}\"},\"Plate\":{\"PlateNumber\":\"" + plate + "\",\"Confidence\":97},\"SnapInfo\":{\"AccurateTime\":\"" + time + "\"}}}";
    }
    private static byte[] b(String s) { return s.getBytes(StandardCharsets.UTF_8); }

    private static String post(int port, String path, String type, byte[] body, boolean chunked) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:" + port + path).openConnection();
        c.setRequestMethod("POST"); c.setDoOutput(true); c.setConnectTimeout(3000); c.setReadTimeout(5000);
        c.setRequestProperty("Content-Type", type);
        if (chunked) c.setChunkedStreamingMode(1000); else c.setFixedLengthStreamingMode(body.length);
        c.getOutputStream().write(body);
        c.getOutputStream().close();
        if (c.getResponseCode() != 200) return String.valueOf(c.getResponseCode());
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream o = new ByteArrayOutputStream(); int n; byte[] buf = new byte[1000];
            while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
            return o.toString("UTF-8");
        }
    }

    private Rig bayRig(DemoBackend b, int number) {
        KioskSettings s = fast();
        s.bayNumber = number;
        driverCash = false;
        b.ownerInfo = "off";
        return rig(b, null, new PlcSimulator(60), s);
    }
    private static String detected(Rig r) { JSONObject d = r.agent.snapshot().optJSONObject("detected"); return d == null ? null : d.optString("plateNumber"); }
    private static JSONObject cam(Rig r) { return J.copy(r.agent.snapshot().optJSONObject("detected")); }
    private static StationLinks.BaySpec spec(int no, String camera) { return new StationLinks.BaySpec(no, "Khoang " + no, camera); }
    private static BayGroup group(Rig... rs) {
        BayGroup g = new BayGroup();
        for (int i = 0; i < rs.length; i++) g.put(new BayGroup.Bay(i + 1, "Khoang " + (i + 1), rs[i].agent, null, null));
        return g;
    }

    /** CAM-01: bản tin của các hãng về cùng một dạng. */
    @Test public void readsVendorMessages() {
        PlateRead h = CameraMessage.parse("", b(hik("51K-123.45", 98, "u1")));
        assertEquals("51K12345", h.plate); assertEquals(98, h.confidence); assertEquals("u1", h.eventId); assertEquals("1", h.channel);
        PlateRead q = CameraMessage.parse("channelID=1&dateTime=20191228T121448%2B0200&eventType=vehicleDetection&licensePlate=30A99999&confidenceLevel=100", new byte[]{(byte) 0xff, (byte) 0xd8});
        assertEquals("30A99999", q.plate); assertEquals(100, q.confidence);
        PlateRead d = CameraMessage.parse("", b(dahua("59X112345", "2026-12-24 10:00:00")));
        assertEquals("59X112345", d.plate); assertEquals(97, d.confidence);
        PlateRead s = CameraMessage.parse("", b("--x\r\nContent-Disposition: form-data; name=\"json\"\r\n\r\n{\"data\":{\"results\":[{\"plate\":\"51k12345\",\"score\":0.91}],\"timestamp\":\"t\"}}\r\n--x\r\n{ảnh"));
        assertEquals("51K12345", s.plate); assertEquals(91, s.confidence);
        // Không phải biển số
        assertNull(CameraMessage.parse("", b(hik("unknown", 0, "u2"))));
        assertNull(CameraMessage.parse("", b("{\"Active\":\"keepAlive\"}")));
        assertNull(CameraMessage.parse("", b(dahua("", "t"))));
        assertNull(CameraMessage.parse(null, new byte[0]));
        // Không đúng kiểu biển Việt Nam, hoặc camera không báo độ chắc chắn: phải để khách xác nhận.
        assertTrue(CameraMessage.parse("", b(hik("5IK12345", 99, "u3"))).confidence < 90);
        assertTrue(CameraMessage.parse("", b("{\"plate\":\"51K12345\"}")).confidence < 90);
    }

    /** CAM-01: biển ô tô và xe máy viết như trên xe. */
    @Test public void formatsVietnamesePlates() {
        assertEquals("51K-123.45", PlateText.display("51K12345"));
        assertEquals("30A-1234", PlateText.display("30A1234"));
        assertEquals("51LD-123.45", PlateText.display("51LD12345"));
        assertEquals("59X1-123.45", PlateText.display("59x1 123.45"));
        assertEquals("29MD12345", PlateText.key("29-MĐ 123.45"));
        for (String ok : new String[]{"51K12345", "30A1234", "59X112345", "59AA12345", "TM1234", "80011NG01"}) assertTrue(ok, PlateText.wellFormed(ok));
        for (String no : new String[]{"5IK12345", "K12345", "51K123", "123456"}) assertFalse(no, PlateText.wellFormed(no));
    }

    /** CAM-01, CAM-02: bản tin thật qua HTTP (kèm ảnh, chia khúc) tới màn hình, và lượt gửi đúng lần đọc đó. */
    @Test public void cameraToVisitOverHttp() throws Exception {
        Rig r = bayRig(new DemoBackend(), 0);
        waitSalesOpen(r);
        links = new StationLinks(group(r), Collections.singletonList(spec(1, "127.0.0.1")), "", 0, KioskLog.STDOUT);
        links.start();
        byte[] head = b("--b\r\nContent-Disposition: form-data; name=\"anpr.xml\"\r\nContent-Type: application/xml\r\n\r\n" + hik("51K-123.45", 98, "x1") + "\r\n--b\r\nContent-Type: image/jpeg\r\n\r\n");
        byte[] body = Arrays.copyOf(head, head.length + 300_000);
        for (int i = head.length; i < body.length; i++) body[i] = (byte) (i * 31);
        assertEquals("OK", post(links.port(), "/", "multipart/form-data; boundary=b", body, true));
        waitFor("chào khách", 3000, () -> "51K12345".equals(detected(r)));
        JSONObject c = cam(r);
        assertTrue(c.optBoolean("registered")); assertFalse(c.optBoolean("needsConfirmation"));
        // Đồng hồ camera sai (năm 2020) nhưng biển số vẫn dùng được.
        assertTrue(Math.abs(Agent.parseTime(c.optString("capturedAt")) - System.currentTimeMillis()) < 60_000);
        r.agent.linkDetection(c, false);
        assertNull(r.agent.select("SELF_BASIC", Collections.emptyList(), "vietqr", "51K12345", null));
        waitState(r, Agent.AWAITING_PAYMENT, 5000);
        assertEquals("anpr", r.backend.lastCreateBody.optString("plateSource"));
        assertEquals(c.optString("id"), r.backend.lastCreateBody.optString("anprEventId"));
        // Dahua cần đúng câu trả lời này, nếu không sẽ gửi lại mãi.
        assertEquals("{\"Result\": true}", post(links.port(), "/NotificationInfo/KeepAlive", "application/json", b("{}"), false));
        assertEquals("413", post(links.port(), "/", "text/plain", new byte[PlateServer.MAX_BODY + 1], true));
        assertEquals("cổng vẫn sống sau bản tin quá lớn", "OK", post(links.port(), "/", "text/plain", b("x"), false));
    }

    /** CAM-02: mỗi camera về đúng khoang của nó; camera lạ bị bỏ qua và được nêu trong bảng liên kết. */
    @Test public void eachCameraFeedsItsOwnBay() throws Exception {
        DemoBackend st = new DemoBackend();
        Rig a = bayRig(new DemoBackend(st), 1), b = bayRig(new DemoBackend(st), 2);
        waitSalesOpen(a); waitSalesOpen(b);
        links = new StationLinks(group(a, b), Arrays.asList(spec(1, "10.0.0.1/1"), spec(2, "10.0.0.1/2")), "", 0, KioskLog.STDOUT);
        links.onMessage("10.0.0.1", "/", "licensePlate=30A99999&channelID=2&confidenceLevel=99", null);
        waitFor("khoang 2 thấy xe", 3000, () -> "30A99999".equals(detected(b)));
        assertNull(detected(a));
        links.onMessage("10.0.0.9", "/", "licensePlate=51K12345&confidenceLevel=99", null);
        Thread.sleep(400);
        assertNull(detected(a)); assertEquals("30A99999", detected(b));
        assertTrue(links.view("192.168.1.5").optJSONArray("problems").toString().contains("10.0.0.9"));
    }

    /** CAM-03: camera gửi lặp hay xe đứng yên chỉ tính một lần, trừ khi lần sau đọc chắc chắn hơn. */
    @Test public void repeatedReadsCountOnce() throws Exception {
        DemoBackend be = new DemoBackend();
        be.requestLog = Collections.synchronizedList(new java.util.ArrayList<>());
        Rig r = bayRig(be, 1);
        waitSalesOpen(r);
        links = new StationLinks(group(r), Collections.singletonList(spec(1, "10.0.0.1")), "", 0, KioskLog.STDOUT);
        links.onMessage("10.0.0.1", "/", "", b(hik("51K12345", 80, "a")));
        links.onMessage("10.0.0.1", "/", "", b(hik("51K12345", 80, "a")));
        links.onMessage("10.0.0.1", "/", "", b(hik("51K12345", 75, "b")));
        waitFor("đọc lần đầu", 3000, () -> "51K12345".equals(detected(r)));
        assertTrue(cam(r).optBoolean("needsConfirmation"));
        links.onMessage("10.0.0.1", "/", "", b(hik("51K12345", 97, "c")));
        waitFor("đọc rõ hơn", 3000, () -> r.agent.snapshot().has("detected") && !cam(r).optBoolean("needsConfirmation"));
        long sent;
        synchronized (be.requestLog) { sent = be.requestLog.stream().filter(o -> "anprEvent".equals(o.optString("op"))).count(); }
        assertEquals(2, sent);
    }

    /** CAM-03: mất mạng lúc camera đọc thì gửi lại khi có mạng. */
    @Test public void readIsResentAfterOutage() throws Exception {
        Rig r = bayRig(new DemoBackend(), 1);
        waitSalesOpen(r);
        r.backend.offline = true;
        r.agent.onPlateRead(PlateRead.of("51K12345", 98, "z", ""), false);
        Thread.sleep(500);
        assertNull(detected(r));
        r.backend.offline = false;
        waitFor("gửi lại", 3000, () -> "51K12345".equals(detected(r)));
    }

    /** ANPR-12: khách đang chọn gói mà camera đã đọc xe sau: lượt vẫn gắn với lần đọc của khách này. */
    @Test public void nextCarDoesNotStealTheRead() throws Exception {
        Rig r = bayRig(new DemoBackend(), 0);
        waitSalesOpen(r);
        r.agent.onPlateRead(PlateRead.of("51K12345", 98, "1", ""), false);
        waitFor("xe thứ nhất", 3000, () -> "51K12345".equals(detected(r)));
        JSONObject first = cam(r);
        r.agent.onPlateRead(PlateRead.of("30A99999", 98, "2", ""), false);
        waitFor("xe thứ hai", 3000, () -> "30A99999".equals(detected(r)));
        r.agent.linkDetection(first, false);
        assertNull(r.agent.select("SELF_BASIC", Collections.emptyList(), "vietqr", "51K12345", null));
        waitState(r, Agent.AWAITING_PAYMENT, 5000);
        assertEquals(first.optString("id"), r.backend.lastCreateBody.optString("anprEventId"));
        assertEquals("anpr", r.backend.lastCreateBody.optString("plateSource"));
    }

    /** ANPR-12: khách tự gõ biển số thì không lấy nhầm lần đọc của xe khác. */
    @Test public void typedPlateIsNotTiedToAnotherCar() throws Exception {
        Rig r = bayRig(new DemoBackend(), 0);
        waitSalesOpen(r);
        r.agent.onPlateRead(PlateRead.of("30A99999", 98, "2", ""), false);
        waitFor("xe khác", 3000, () -> "30A99999".equals(detected(r)));
        r.agent.linkDetection(null, false);
        assertNull(r.agent.select("SELF_BASIC", Collections.emptyList(), "vietqr", "51A11111", null));
        waitState(r, Agent.AWAITING_PAYMENT, 5000);
        assertEquals("manual", r.backend.lastCreateBody.optString("plateSource"));
        assertFalse(r.backend.lastCreateBody.has("anprEventId"));
    }

    /** CAM-05, ANPR-12: một camera ở lối vào chung; khách chọn khoang 2 thì lần đọc được ghi cho khoang 2. */
    @Test public void entranceCameraFollowsTheChosenBay() throws Exception {
        DemoBackend st = new DemoBackend();
        Rig a = bayRig(new DemoBackend(st), 1), b = bayRig(new DemoBackend(st), 2);
        waitSalesOpen(a); waitSalesOpen(b);
        links = new StationLinks(group(a, b), Arrays.asList(spec(1, ""), spec(2, "")), "10.0.0.7", 0, KioskLog.STDOUT);
        links.onMessage("10.0.0.7", "/", "licensePlate=51K12345&confidenceLevel=99", null);
        waitFor("sảnh thấy xe", 3000, () -> "51K12345".equals(detected(a)));
        JSONObject c = cam(a);
        assertTrue(c.optBoolean("entrance"));
        b.agent.linkDetection(c, true);
        assertNull(b.agent.select("SELF_BASIC", Collections.emptyList(), "vietqr", "51K12345", null));
        waitState(b, Agent.AWAITING_PAYMENT, 5000);
        JSONObject body = b.backend.lastCreateBody;
        assertEquals("anpr", body.optString("plateSource"));
        assertNotNull(J.str(body, "anprEventId"));
        assertNotEquals("lần đọc của khoang 1 máy chủ không nhận cho khoang 2", c.optString("id"), body.optString("anprEventId"));
    }

    /** ANPR-12: không ghi được lần đọc cho khoang đã chọn thì vẫn bán, như khách tự gõ biển số. */
    @Test public void movedReadFailureStillSells() throws Exception {
        Rig r = bayRig(new DemoBackend(), 0);
        waitSalesOpen(r);
        r.backend.anprSupported = false;
        r.agent.linkDetection(J.o("id", "e1", "plateNumber", "51K12345", "registered", true), true);
        assertNull(r.agent.select("SELF_BASIC", Collections.emptyList(), "vietqr", "51K12345", null));
        waitState(r, Agent.AWAITING_PAYMENT, 5000);
        assertEquals("manual", r.backend.lastCreateBody.optString("plateSource"));
        assertFalse(r.backend.lastCreateBody.has("anprEventId"));
    }

    /** ANPR-11: xe vừa rửa xong chạy ra bị camera đọc lại thì không được chào như khách mới; xe khác vẫn được chào. */
    @Test public void leavingCarIsNotGreeted() throws Exception {
        DemoBackend be = new DemoBackend();
        be.stageScale = 0.1;
        Rig r = bayRig(be, 0);
        waitSalesOpen(r);
        assertNull(r.agent.select("SELF_BASIC", Collections.emptyList(), "vietqr", "51K12345", null));
        waitState(r, Agent.AWAITING_PAYMENT, 5000);
        r.agent.demoSimulatePayment();
        waitState(r, Agent.SELF_READY, 5000);
        r.agent.selfStart();
        waitState(r, Agent.WASHING, 5000);
        assertNull(r.agent.staffEndSession());
        waitFor("hết lượt", 8000, () -> state(r.agent) == null);
        r.agent.onPlateRead(PlateRead.of("51K12345", 98, "ra", ""), false);
        be.simulateDetection("51K12345", false);
        Thread.sleep(700);
        assertNull(detected(r));
        r.agent.onPlateRead(PlateRead.of("30A99999", 98, "moi", ""), false);
        waitFor("xe mới", 3000, () -> "30A99999".equals(detected(r)));
    }

    /** CAM-04: camera hỏng thì màn hình mời gõ biển số ngay, không bắt khách chờ. */
    @Test public void deadCameraMeansTypeThePlate() throws Exception {
        Rig r = bayRig(new DemoBackend(), 0);
        waitSalesOpen(r);
        assertTrue(r.agent.snapshot().optBoolean("anpr"));
        r.agent.setCameraOk(false);
        waitFor("mời gõ", 2000, () -> !r.agent.snapshot().optBoolean("anpr"));
        assertTrue(r.agent.snapshot().optBoolean("salesOpen"));
        r.agent.setCameraOk(true);
        waitFor("camera sống lại", 2000, () -> r.agent.snapshot().optBoolean("anpr"));
    }

    /** LNK-01: một camera chỉ thuộc một khoang. */
    @Test public void validateCameras() {
        String[] n = {"Khoang 1", "Khoang 2"}, plc = {"10.0.0.1", "10.0.0.2"};
        assertNull(StationLinks.validate(n, new String[]{"10.0.1.1", "10.0.1.2"}, plc, "10.0.1.3"));
        assertNull(StationLinks.validate(n, new String[]{"", ""}, plc, ""));
        assertNull("hai kênh của một đầu đọc", StationLinks.validate(n, new String[]{"10.0.1.1/1", "10.0.1.1/2"}, plc, ""));
        assertTrue(StationLinks.validate(n, new String[]{"10.0.1.1", " 10.0.1.1 "}, plc, "").contains("camera trùng với Khoang 1"));
        assertTrue(StationLinks.validate(n, new String[]{"10.0.1.1/1", "10.0.1.1"}, plc, "").contains("trùng"));
        assertTrue(StationLinks.validate(n, new String[]{"10.0.1.1", ""}, plc, "10.0.1.1").contains("lối vào"));
        assertTrue(StationLinks.validate(n, new String[]{"10.0.0.2", ""}, plc, "").contains("bộ điều khiển"));
        assertTrue(StationLinks.validate(n, new String[]{"camera1", ""}, plc, "").contains("phải là IP"));
        assertTrue(StationLinks.validate(n, new String[]{"10.0.0.300", ""}, plc, "").contains("phải là IP"));
    }

    /** LNK-03: tủ điều khiển báo là của khoang khác thì khóa bán; tủ không báo số khoang thì vẫn bán. */
    @Test public void wrongControllerBlocksSales() throws Exception {
        PlcSimulator sim = new PlcSimulator(60);
        sim.setBayCode(2);
        KioskSettings s = fast(); s.bayNumber = 1;
        Rig r = rig(new DemoBackend(), null, sim, s);
        waitFor("khóa bán", 5000, () -> "wrong_machine".equals(r.agent.snapshot().optString("blockReason")));
        assertEquals("wrong_machine", r.agent.select("SELF_BASIC", Collections.emptyList(), "vietqr"));
        links = new StationLinks(group(r), Collections.singletonList(spec(1, "")), "", 0, KioskLog.STDOUT);
        assertTrue(links.view(null).optJSONArray("bays").toString().contains("Tủ này báo là của khoang 2"));
        sim.setBayCode(1);
        waitFor("nối đúng thì bán", 8000, () -> r.agent.snapshot().optBoolean("salesOpen"));
    }

    /** LNK-02: bảng liên kết nêu đúng chỗ nối sai với máy chủ. */
    @Test public void linkTableShowsServerMismatch() throws Exception {
        DemoBackend one = new DemoBackend(), two = new DemoBackend();
        one.bayName = "Khoang 2"; two.bayName = "Khoang 2";
        Rig a = bayRig(one, 1), b = bayRig(two, 2);
        waitSalesOpen(a); waitSalesOpen(b);
        links = new StationLinks(group(a, b), Arrays.asList(spec(1, "10.0.0.1"), spec(2, "")), "", 0, KioskLog.STDOUT);
        JSONObject v = links.view("192.168.1.5");
        JSONArray bays = v.optJSONArray("bays");
        assertFalse(bays.optJSONObject(0).optBoolean("ok"));
        assertTrue(bays.optJSONObject(0).toString().contains("không phải Khoang 1"));
        assertTrue(bays.optJSONObject(1).toString(), bays.optJSONObject(1).optBoolean("ok"));
        assertTrue("hai khoang cùng một mã trên máy chủ", v.optJSONArray("problems").toString().contains("cùng trỏ tới một khoang"));
        assertEquals(5, StationLinks.number("Khoang 5", 1));
        assertEquals(1, StationLinks.number("Khu tự rửa", 1));
    }

    /** ANPR-14: xe vào làn khi khách trước đang rửa, chờ lâu hơn hạn thường, vẫn được mời ngay khi khoang trống. */
    @Test public void queuedCarIsGreetedWhenTheBayFrees() throws Exception {
        DemoBackend be = new DemoBackend();
        be.stageScale = 0.1; be.ownerInfo = "off";
        KioskSettings s = fast();
        s.anprMaxAgeS = 2;
        driverCash = false;
        Rig r = rig(be, null, new PlcSimulator(60), s);
        waitSalesOpen(r);
        assertNull(r.agent.select("SELF_BASIC", Collections.emptyList(), "vietqr", "51K12345", null));
        waitState(r, Agent.AWAITING_PAYMENT, 5000);
        r.agent.onPlateRead(PlateRead.of("30A99999", 98, "sau", ""), false);
        Thread.sleep(2600);
        r.agent.demoSimulatePayment();
        waitState(r, Agent.SELF_READY, 5000);
        r.agent.selfStart();
        waitState(r, Agent.WASHING, 5000);
        assertNull(r.agent.staffEndSession());
        waitFor("mời xe đang chờ", 8000, () -> "30A99999".equals(detected(r)));
        waitFor("không ai mua thì hết hạn", 6000, () -> detected(r) == null);
    }

    /** ANPR-14: hai xe vào liền nhau ở lối vào chung đều được giữ; hết chỗ thì xe sau chờ tới khi có khoang. */
    @Test public void entranceKeepsEveryWaitingCar() throws Exception {
        DemoBackend st = new DemoBackend();
        Rig a = bayRig(new DemoBackend(st), 1), b = bayRig(new DemoBackend(st), 2);
        waitSalesOpen(a); waitSalesOpen(b);
        links = new StationLinks(group(a, b), Arrays.asList(spec(1, ""), spec(2, "")), "127.0.0.1", 0, KioskLog.STDOUT);
        links.start();
        for (String p : new String[]{"51K12345", "30A99999", "59X112345"}) links.onMessage("127.0.0.1", "/", "licensePlate=" + p + "&confidenceLevel=99", null);
        waitFor("hai xe đầu", 3000, () -> "51K12345".equals(detected(a)) && "30A99999".equals(detected(b)));
        Thread.sleep(2500);
        assertEquals("xe thứ ba không đẩy xe trước ra", "51K12345", detected(a));
        a.agent.releaseDetection(cam(a).optString("id"));
        waitFor("tới lượt xe thứ ba", 9000, () -> "59X112345".equals(detected(a)));
    }
}
