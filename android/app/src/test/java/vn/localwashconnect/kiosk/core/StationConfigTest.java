package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;

/** Cấu hình trạm do WashConnect đặt: STC-01 đến STC-06. */
public class StationConfigTest extends AgentTestBase {
    private static JSONObject single() {
        return J.o("screenMode", "single", "backendUrl", "https://wc.example", "deviceToken", "wcd_1", "driver", "washconnect", "plcHost", "192.168.1.10", "plcPort", "502",
            "plcUnitId", "1", "bayNo", "", "cameraHost", "", "cameraPort", "8099", "bays", new JSONArray());
    }
    private static JSONObject shared() {
        JSONObject s = single();
        J.put(s, "screenMode", "shared"); J.put(s, "bayCount", "2");
        J.put(s, "bays", J.arr(J.o("deviceToken", "wcd_1"), J.o("deviceToken", "wcd_2")));
        return s;
    }
    private static JSONObject bay(String plc, String camera) { return J.o("driver", "modbus-tcp", "plcHost", plc, "camera", camera); }

    /** STC-01: WashConnect đặt tủ và camera; mục không đặt giữ theo cài đặt tại máy. */
    @Test public void singleBay_usesWhatWashConnectSets() {
        JSONObject st = J.o("driver", "modbus-tcp", "plcHost", "192.168.1.21", "plcPort", 1502, "camera", "192.168.1.61", "bayNo", 3, "bayButtons", true);
        StationConfig.Result r = StationConfig.merge(single(), Collections.singletonList(st));
        assertNull(r.error);
        assertEquals("modbus-tcp", r.settings.optString("driver"));
        assertEquals("192.168.1.21", r.settings.optString("plcHost"));
        assertEquals("1502", r.settings.optString("plcPort"));
        assertEquals("192.168.1.61", r.settings.optString("cameraHost"));
        assertEquals("3", r.settings.optString("bayNo"));
        assertEquals("1", r.settings.optString("bayButtons"));
        assertEquals("mục không đặt thì giữ nguyên", "1", r.settings.optString("plcUnitId"));
        assertTrue(r.managed.containsAll(Arrays.asList("driver", "plcHost", "plcPort", "cameraHost", "bayNo")));
        assertFalse(r.managed.contains("plcUnitId"));
        JSONObject cfg = J.o("device", J.o("configuration", J.o("kiosk", J.o("station", st))));
        assertEquals(st.toString(), StationConfig.of(cfg).toString());
        assertNull(StationConfig.of(J.o("device", J.o("id", 1))));
    }

    /** STC-01: Mô hình 2, mỗi khoang lấy cấu hình từ đúng thiết bị của khoang đó. */
    @Test public void sharedScreen_eachBayFromItsOwnDevice() {
        StationConfig.Result r = StationConfig.merge(shared(), Arrays.asList(bay("192.168.1.21", "192.168.1.61"), bay("192.168.1.22", "192.168.1.62")));
        assertNull(r.error);
        assertEquals("192.168.1.22", r.settings.optJSONArray("bays").optJSONObject(1).optString("plcHost"));
        assertEquals("192.168.1.61", r.settings.optJSONArray("bays").optJSONObject(0).optString("camera"));
        assertEquals("wcd_2", r.settings.optJSONArray("bays").optJSONObject(1).optString("deviceToken"));
        assertTrue(r.managed.contains("b2_plcHost"));
        // Bớt còn 2 khoang thì cấu hình cũ của khoang 3 không còn tác dụng.
        r = StationConfig.merge(shared(), Arrays.asList(bay("192.168.1.21", ""), bay("192.168.1.22", ""), bay("192.168.1.21", "")));
        assertNull(r.error);
        assertEquals(2, r.settings.optJSONArray("bays").length());
    }

    private static void refused(JSONObject local, String because, JSONObject... st) {
        StationConfig.Result r = StationConfig.merge(local, Arrays.asList(st));
        assertNotNull(because, r.error);
        assertTrue(r.error, r.error.contains(because));
        assertEquals("không áp dụng nửa chừng", local.toString(), r.settings.toString());
        assertTrue(r.managed.isEmpty());
    }

    /** STC-03: cấu hình sai bị từ chối cả gói. */
    @Test public void wrongConfig_isRefusedAsAWhole() {
        refused(shared(), "trùng", bay("192.168.1.21", ""), bay("192.168.1.21", ""));
        refused(shared(), "camera", bay("192.168.1.21", "192.168.1.61"), bay("192.168.1.22", "192.168.1.61"));
        refused(shared(), "khác nhau", bay("192.168.1.21", ""), J.o("driver", "modbus-io", "plcHost", "192.168.1.22"));
        refused(single(), "plcPort", J.o("driver", "modbus-tcp", "plcHost", "192.168.1.21", "plcPort", 70000));
        refused(single(), "plcHost", J.o("driver", "modbus-tcp", "plcHost", "http://x/y"));
        refused(single(), "plcHost", J.o("driver", "modbus-tcp"));
        refused(single(), "driver", J.o("driver", "simulator", "plcHost", "192.168.1.21"));
        refused(single(), "plcHost", J.o("driver", "modbus-tcp", "plcHost", J.o("a", 1)));
    }

    /** STC-05: WashConnect đặt mô hình khác với file APK đang cài. */
    @Test public void otherModel_isRefused() {
        refused(single(), "Mô hình 2", J.o("screenMode", "shared", "driver", "modbus-tcp", "plcHost", "192.168.1.21"));
        refused(shared(), "Mô hình 1", J.o("screenMode", "single", "driver", "modbus-tcp", "plcHost", "192.168.1.21"));
        assertNull(StationConfig.merge(single(), Collections.singletonList(J.o("screenMode", "single", "camera", "192.168.1.61"))).error);
    }

    /** STC-06: chọn "lấy theo WashConnect" mà chưa có cấu hình thì không bán, không bao giờ chạy máy giả lập. */
    @Test public void noStationYet_doesNotSell() throws Exception {
        assertNull(StationConfig.check(single()));
        JSONObject demo = single(); J.put(demo, "backendUrl", "demo");
        assertNotNull(StationConfig.check(demo));
        RegisterDriver d = new RegisterDriver("washconnect", StationConfig.noMachine(), 50, 2000, 5000, KioskLog.STDOUT, false);
        Agent a = new Agent(new DemoBackend(), d, new MemoryStore(), fast(), KioskLog.STDOUT);
        agents.add(a);
        a.start();
        waitFor("nhận cấu hình", 5000, a::configLoaded);
        Thread.sleep(800);
        assertFalse(a.snapshot().optBoolean("salesOpen"));
        assertNotNull(a.select("BASIC", new ArrayList<>(), "vietqr"));
    }

    /** STC-02: quản trị đổi cấu hình trạm thì kiosk nhận bản mới; đang có lượt thì chưa đổi. */
    @Test public void changeOnServer_reachesTheKiosk_notDuringASession() throws Exception {
        KioskSettings s = fast();
        s.heartbeatS = 1;
        Rig r = rig(null, null, s);
        waitSalesOpen(r);
        assertNull(r.agent.stationConfig());
        r.backend.setStation(bay("192.168.1.21", ""));
        waitFor("cấu hình trạm về máy", 6000, () -> r.agent.stationConfig() != null);
        assertEquals("192.168.1.21", r.agent.stationConfig().optString("plcHost"));
        waitSalesOpen(r);
        assertNull(r.agent.select("BASIC", new ArrayList<>(), "vietqr"));
        waitState(r, Agent.AWAITING_PAYMENT, 5000);
        r.backend.setStation(bay("192.168.1.29", ""));
        Thread.sleep(2500);
        assertEquals("đang có khách thì giữ nguyên", "192.168.1.21", r.agent.stationConfig().optString("plcHost"));
        r.agent.customerCancel();
        waitFor("xong lượt mới đổi", 10000, () -> "192.168.1.29".equals(r.agent.stationConfig().optString("plcHost")));
    }
}
