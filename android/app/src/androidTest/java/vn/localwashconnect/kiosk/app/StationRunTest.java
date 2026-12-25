package vn.localwashconnect.kiosk.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import android.app.Instrumentation;
import android.content.Intent;
import android.os.ParcelFileDescriptor;

import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.io.FileInputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;

import vn.localwashconnect.kiosk.BuildConfig;
import vn.localwashconnect.kiosk.core.Agent;
import vn.localwashconnect.kiosk.core.BayGroup;
import vn.localwashconnect.kiosk.core.DemoBackend;
import vn.localwashconnect.kiosk.core.FakeWashConnect;
import vn.localwashconnect.kiosk.core.J;

/**
 * Chạy thử từng file APK trên máy Android (APK-02): cài đặt chỉ gõ địa chỉ máy chủ và khóa thiết bị, WashConnect đặt tủ và camera,
 * xe vào làn, trả tiền, tủ giả chạy hết chu trình. Máy rửa giả là tools/plc-simulator.js chạy trên máy chủ của trình giả lập,
 * cổng 1502 (khoang 1) và 1503 (khoang 2). Xem .github/workflows/build-apk.yml.
 */
public class StationRunTest {
    private final Instrumentation in = InstrumentationRegistry.getInstrumentation();
    private final KioskApp app = (KioskApp) in.getTargetContext().getApplicationContext();
    private final boolean shared = "shared".equals(BuildConfig.SCREEN_MODE);

    private static void waitFor(String what, long ms, Supplier<Boolean> ok) throws InterruptedException {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end) { if (ok.get()) return; Thread.sleep(200); }
        fail("Hết giờ chờ: " + what);
    }

    /** Chụp bằng quyền shell để ảnh còn lại sau khi ứng dụng thử bị gỡ. */
    private void shot(String name) throws Exception {
        Thread.sleep(1500);
        try (FileInputStream f = new ParcelFileDescriptor.AutoCloseInputStream(in.getUiAutomation()
            .executeShellCommand("screencap -p /data/local/tmp/" + (shared ? "mohinh2-" : "mohinh1-") + name + ".png"))) {
            while (f.read() >= 0) { /* chờ chụp xong */ }
        }
    }

    private Agent agent(int no) {
        BayGroup g = app.bays();
        if (!shared) return app.agent();
        BayGroup.Bay b = g == null ? null : g.get(no);
        return b == null ? null : b.agent;
    }
    private JSONObject snap(int no) { Agent a = agent(no); return a == null ? new JSONObject() : a.snapshot(); }
    private String state(int no) { JSONObject s = snap(no).optJSONObject("session"); return s == null ? "" : s.optString("state"); }

    @Test public void washConnectConfiguresTheStation_thenACarIsWashed() throws Exception {
        assertEquals("mô hình theo file APK", shared, app.isShared());
        int bays = shared ? 2 : 1, car = bays;   // Mô hình 2: xe vào làn 2
        FakeWashConnect wc = new FakeWashConnect();
        List<DemoBackend> devices = new ArrayList<>();
        JSONArray rows = new JSONArray();
        for (int i = 1; i <= bays; i++) { devices.add(wc.addBay(i, "wcd_thu_" + i)); rows.put(J.o("deviceToken", "wcd_thu_" + i)); }

        in.startActivitySync(new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        shot("1-moi-cai");
        app.saveSettings(J.o("backendUrl", wc.url(), "deviceToken", "wcd_thu_1", "driver", "washconnect", "bayCount", String.valueOf(bays), "bays", rows), "1234");
        for (int i = 1; i <= bays; i++) { int no = i; waitFor("khoang " + no + " nối máy chủ", 20000, () -> agent(no) != null && agent(no).configLoaded()); }
        Thread.sleep(1500);
        assertFalse("chưa có cấu hình tủ thì chưa bán", snap(1).optBoolean("salesOpen"));
        shot("2-cho-cau-hinh");

        // Quản trị đặt cấu hình trạm trên WashConnect.
        for (int i = 1; i <= bays; i++)
            devices.get(i - 1).setStation(J.o("screenMode", BuildConfig.SCREEN_MODE, "driver", "modbus-tcp", "plcHost", "10.0.2.2", "plcPort", 1501 + i,
                "plcUnitId", 1, "camera", "127.0.0.1/" + i));
        for (int i = 1; i <= bays; i++) { int no = i; waitFor("khoang " + no + " mở bán", 90000, () -> snap(no).optBoolean("salesOpen")); }
        assertTrue(app.settingsJson().optJSONArray("managed").length() >= 4);
        shot("3-san-sang");

        // Xe vào làn: camera gửi biển số về màn hình như camera ANPR thật.
        HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:8099/").openConnection();
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        try (OutputStream o = c.getOutputStream()) { o.write(J.o("plate", "51K-123.45", "confidence", 97, "channel", String.valueOf(car)).toString().getBytes("UTF-8")); }
        assertEquals(200, c.getResponseCode());
        waitFor("camera đọc biển số", 15000, () -> snap(car).has("detected") && !snap(car).isNull("detected"));
        if (shared) assertTrue("khoang 1 không nhận xe của làn 2", snap(1).isNull("detected"));
        shot("4-xe-vao-lan");

        assertNull(agent(car).select("BASIC", new ArrayList<>(), "vietqr", "51K12345", null));
        waitFor("hiện mã trả tiền", 15000, () -> Agent.AWAITING_PAYMENT.equals(state(car)));
        shot("5-tra-tien");
        assertTrue(devices.get(car - 1).simulatePayment(devices.get(car - 1).lastVisitId()));
        waitFor("máy đang rửa", 60000, () -> "WASHING".equals(state(car)));
        shot("6-dang-rua");
        if (shared) assertEquals("khoang 1 vẫn trống", "", state(1));
        waitFor("rửa xong", 120000, () -> Agent.COMPLETED.equals(state(car)));
        shot("7-rua-xong");
    }
}
