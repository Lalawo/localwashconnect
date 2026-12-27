package vn.localwashconnect.kiosk.app;

import android.app.Application;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

import vn.localwashconnect.kiosk.BuildConfig;
import vn.localwashconnect.kiosk.core.Agent;
import vn.localwashconnect.kiosk.core.Backend;
import vn.localwashconnect.kiosk.core.BayGroup;
import vn.localwashconnect.kiosk.core.DemoBackend;
import vn.localwashconnect.kiosk.core.HttpBackend;
import vn.localwashconnect.kiosk.core.J;
import vn.localwashconnect.kiosk.core.KioskLog;
import vn.localwashconnect.kiosk.core.KioskSettings;
import vn.localwashconnect.kiosk.core.MachineDriver;
import vn.localwashconnect.kiosk.core.ModbusIoDriver;
import vn.localwashconnect.kiosk.core.ModbusTcpClient;
import vn.localwashconnect.kiosk.core.PlcSimulator;
import vn.localwashconnect.kiosk.core.RegisterDriver;
import vn.localwashconnect.kiosk.core.StationConfig;
import vn.localwashconnect.kiosk.core.StationLinks;

/** Giữ Agent sống suốt vòng đời tiến trình; đọc cài đặt và dựng driver + kết nối máy chủ. */
public final class KioskApp extends Application {
    static final String TAG = "LocalWashConnect";
    public static final String[] SETTING_KEYS = {"backendUrl", "deviceToken", "driver", "plcHost", "plcPort", "plcUnitId",
        "ioProgramCoils", "ioInRunning", "ioInFault", "ioInPosition", "ioInEstop", "ioStopCoil", "ioResetCoil",
        // Tự rửa và tiền mặt
        "ioFunctionCoils", "cashAcceptor", "cashPulseValue", "ioCashCounterReg", "ioCashCounterHolding", "ioCashEnableCoil",
        // Số khoang (Mô hình 1), số khoang phục vụ và nút bấm tại khoang (Mô hình 2)
        "bayNo", "bayCount", "bayButtons",
        // Camera biển số: của khoang (Mô hình 1), của lối vào chung (Mô hình 2), và cổng nhận trên màn hình này
        "cameraHost", "cameraEntrance", "cameraPort"};

    private Agent agent;
    private SqliteStore store;
    private PlcSimulator simulator;
    private String startError;
    private BayGroup bays;                                  // Mô hình 2; null ở Mô hình 1
    private final Map<Integer, SqliteStore> bayStores = new HashMap<>();
    private DemoBackend demoStation;
    private StationLinks links;                             // camera và bảng liên kết, cả hai mô hình
    private volatile String stationError;                   // cấu hình trạm của WashConnect bị từ chối vì sao
    private ScheduledExecutorService stationSync;

    static final KioskLog LOG = new KioskLog() {
        public void info(String m) { Log.i(TAG, m); }
        public void warn(String m) { Log.w(TAG, m); }
        public void error(String m, Throwable t) { Log.e(TAG, m, t); }
    };

    public SharedPreferences prefs() { return getSharedPreferences("kiosk", Context.MODE_PRIVATE); }
    public boolean isConfigured() { return prefs().getBoolean("configured", false); }
    public synchronized Agent agent() { return agent; }
    public synchronized PlcSimulator simulator() { return simulator; }
    public synchronized String startError() { return startError; }
    /** Các khoang của màn hình dùng chung, hoặc null nếu màn hình này chỉ phục vụ một khoang. */
    public synchronized BayGroup bays() { return bays; }
    /** Mô hình cố định theo file APK: bản mohinh1 là "single", bản mohinh2 là "shared" (APK-01). */
    public boolean isShared() { return "shared".equals(BuildConfig.SCREEN_MODE); }
    public boolean bayButtons() { return "1".equals(cfg("bayButtons")); }

    /** Có khoang nào đang phục vụ khách không. */
    public boolean anyBusy() {
        BayGroup g = bays();
        if (g != null) return g.anyBusy();
        Agent a = agent();
        return a != null && a.snapshot().has("session");
    }

    /**
     * Bớt khoang thì bộ nhớ của khoang cũ không còn được gửi đi nữa. Còn sự kiện chưa gửi (tiền, lượt rửa) thì chưa cho đổi.
     * Trả null nếu đổi được.
     */
    public String unsentBeforeChange(JSONObject s) {
        if (!isConfigured() || "demo".equalsIgnoreCase(prefs().getString("backendUrl", "demo").trim())) return null;
        BayGroup g = bays();
        int left = 0;
        if (g != null) for (BayGroup.Bay b : g.all())
            if (b.no > toInt(s.optString("bayCount"), BayGroup.MIN) && b.agent != null) left += b.agent.store().outboxCount();
        return left == 0 ? null : "Còn " + left + " sự kiện chưa gửi về máy chủ. Chờ có mạng, gửi xong rồi bớt khoang";
    }

    public String versionName() {
        try {
            PackageInfo p = getPackageManager().getPackageInfo(getPackageName(), 0);
            return p.versionName;
        } catch (Exception e) { return "?"; }
    }

    @Override public void onCreate() {
        super.onCreate();
        store = new SqliteStore(this);
        stationSync = Executors.newSingleThreadScheduledExecutor(r -> { Thread t = new Thread(r, "station-sync"); t.setDaemon(true); return t; });
        stationSync.scheduleWithFixedDelay(() -> {
            try { syncStation(); } catch (RuntimeException e) { LOG.error("Lỗi áp dụng cấu hình trạm", e); }
        }, 2, 2, TimeUnit.SECONDS);
        if (isConfigured()) {
            startAgent();
            startService();
        }
    }

    void startService() {
        try { startForegroundService(new Intent(this, AgentService.class)); }
        catch (Exception e) { LOG.warn("Không bật được dịch vụ nền: " + e.getMessage()); }
    }

    // ----- Cấu hình trạm do WashConnect đặt (STC) -----
    /** Cấu hình trạm đang dùng, mỗi khoang một phần tử. Lưu riêng để cài đặt gõ tại máy không bị ghi đè. */
    private List<JSONObject> savedStations() {
        List<JSONObject> out = new ArrayList<>();
        JSONArray a;
        try { a = new JSONArray(prefs().getString("stations", "[]")); } catch (Exception e) { a = new JSONArray(); }
        for (int i = 0; i < a.length(); i++) out.add(a.optJSONObject(i));
        return out;
    }

    /** WashConnect đổi cấu hình trạm thì đợi không còn khách rồi dựng lại kết nối máy và camera (STC-02). */
    private synchronized void syncStation() {
        if (!isConfigured() || isDemoServer()) { stationError = null; return; }
        List<Agent> agents = new ArrayList<>();
        if (bays != null) for (BayGroup.Bay b : bays.all()) agents.add(b.agent); else agents.add(agent);
        List<JSONObject> now = savedStations(), next = new ArrayList<>();
        for (int i = 0; i < agents.size(); i++) {
            Agent a = agents.get(i);
            // Khoang chưa liên lạc được máy chủ thì giữ cấu hình đã có.
            next.add(a != null && a.configLoaded() ? a.stationConfig() : i < now.size() ? now.get(i) : null);
        }
        JSONArray want = new JSONArray(), have = new JSONArray();
        for (int i = 0; i < next.size(); i++) { want.put(next.get(i)); have.put(i < now.size() ? now.get(i) : null); }
        StationConfig.Result r = StationConfig.merge(localSettings(), next);
        if (r.error != null) {
            if (!r.error.equals(stationError)) LOG.warn("Không dùng cấu hình trạm của WashConnect: " + r.error);
            stationError = r.error;
            return;
        }
        stationError = null;
        if (want.toString().equals(have.toString()) || anyBusy()) return;
        prefs().edit().putString("stations", want.toString()).commit();
        LOG.info("Áp dụng cấu hình trạm của WashConnect: " + r.managed);
        restartAgent();
    }

    private String cfg(String key) { return settingsJson().optString(key); }

    /** Cài đặt đang dùng: cài đặt tại máy cộng cấu hình trạm của WashConnect. managed là các ô do WashConnect đặt. */
    public JSONObject settingsJson() {
        JSONObject local = localSettings();
        StationConfig.Result r = StationConfig.merge(local, isDemoServer() ? new ArrayList<>() : savedStations());
        J.put(r.settings, "managed", new JSONArray(r.managed));
        return r.settings;
    }

    private JSONObject localSettings() {
        SharedPreferences p = prefs();
        JSONObject o = new JSONObject();
        J.put(o, "backendUrl", p.getString("backendUrl", "demo"));
        J.put(o, "deviceToken", p.getString("deviceToken", ""));
        J.put(o, "driver", p.getString("driver", "simulator"));
        J.put(o, "plcHost", p.getString("plcHost", "192.168.1.10"));
        J.put(o, "plcPort", p.getString("plcPort", "502"));
        J.put(o, "plcUnitId", p.getString("plcUnitId", "1"));
        J.put(o, "ioProgramCoils", p.getString("ioProgramCoils", "1:0,2:1,3:2,4:3"));
        J.put(o, "ioInRunning", p.getString("ioInRunning", "0"));
        J.put(o, "ioInFault", p.getString("ioInFault", "1"));
        J.put(o, "ioInPosition", p.getString("ioInPosition", "-1"));
        J.put(o, "ioInEstop", p.getString("ioInEstop", "-1"));
        J.put(o, "ioStopCoil", p.getString("ioStopCoil", "-1"));
        J.put(o, "ioResetCoil", p.getString("ioResetCoil", "-1"));
        J.put(o, "ioFunctionCoils", p.getString("ioFunctionCoils", ""));
        J.put(o, "cashAcceptor", p.getString("cashAcceptor", "0"));
        J.put(o, "cashPulseValue", p.getString("cashPulseValue", "10000"));
        J.put(o, "ioCashCounterReg", p.getString("ioCashCounterReg", "-1"));
        J.put(o, "ioCashCounterHolding", p.getString("ioCashCounterHolding", "0"));
        J.put(o, "ioCashEnableCoil", p.getString("ioCashEnableCoil", "-1"));
        J.put(o, "screenMode", BuildConfig.SCREEN_MODE);
        J.put(o, "bayNo", p.getString("bayNo", ""));
        J.put(o, "bayCount", p.getString("bayCount", "2"));
        J.put(o, "bayButtons", p.getString("bayButtons", "0"));
        J.put(o, "cameraHost", p.getString("cameraHost", ""));
        J.put(o, "cameraEntrance", p.getString("cameraEntrance", ""));
        J.put(o, "cameraPort", p.getString("cameraPort", String.valueOf(StationLinks.DEFAULT_PORT)));
        JSONArray rows;
        try { rows = new JSONArray(p.getString("bays", "[]")); } catch (Exception e) { rows = new JSONArray(); }
        J.put(o, "bays", rows);
        J.put(o, "configured", isConfigured());
        return o;
    }

    private JSONArray bayConfigs() {
        JSONArray a = settingsJson().optJSONArray("bays");
        return a == null ? new JSONArray() : a;
    }

    public synchronized void saveSettings(JSONObject s, String newPin) {
        SharedPreferences.Editor e = prefs().edit();
        JSONObject local = localSettings();
        JSONArray m = settingsJson().optJSONArray("managed");
        List<String> managed = new ArrayList<>();
        for (int i = 0; m != null && i < m.length(); i++) managed.add(m.optString(i));
        // Ô do WashConnect đặt thì giữ nguyên giá trị đã gõ tại máy trước đó.
        for (String k : SETTING_KEYS) if (s.has(k) && !managed.contains(k)) e.putString(k, s.optString(k).trim());
        JSONArray rows = s.optJSONArray("bays"), old = local.optJSONArray("bays");
        if (isShared() && rows != null) {
            for (String k : managed) {
                if (!k.matches("b[0-9]_.*")) continue;
                int i = k.charAt(1) - '1';
                JSONObject row = rows.optJSONObject(i), was = old == null ? null : old.optJSONObject(i);
                if (row != null) J.put(row, k.substring(3), was == null ? "" : was.optString(k.substring(3)));
            }
            e.putString("bays", rows.toString());
        }
        // Đổi khóa thiết bị hoặc máy chủ: cấu hình cũ là của khoang khác, không được dùng lại cho khóa mới.
        if (!keysOf(local).equals(keysOf(s))) {
            e.remove("stations");
            stopAgents();
            store.putString("config", "");
            for (int no = 1; isShared() && no <= BayGroup.MAX; no++) bayStore(no).putString("config", "");
        }
        if (newPin != null && !newPin.isEmpty()) e.putString("staffPin", newPin);
        e.putBoolean("configured", true);
        e.commit();
        restartAgent();
        startService();
    }

    private String keysOf(JSONObject s) {
        StringBuilder b = new StringBuilder(s.optString("backendUrl").trim()).append('|');
        if (!isShared()) return b.append(s.optString("deviceToken").trim()).toString();
        JSONArray rows = s.optJSONArray("bays");
        for (int i = 0; rows != null && i < rows.length(); i++) {
            JSONObject r = rows.optJSONObject(i);
            b.append(r == null ? "" : r.optString("deviceToken").trim()).append('|');
        }
        return b.toString();
    }

    public boolean checkPin(String pin) {
        String saved = prefs().getString("staffPin", null);
        return saved != null && pin != null && saved.equals(pin);
    }

    public synchronized void restartAgent() {
        stopAgents();
        startAgent();
    }

    private void stopAgents() {
        if (links != null) { links.stop(); links = null; }
        if (agent != null) { agent.stop(); agent = null; }
        if (bays != null) { bays.stop(); bays = null; }
    }

    private SqliteStore bayStore(int no) {
        SqliteStore st = bayStores.get(no);
        if (st == null) { st = new SqliteStore(this, "kiosk-khoang" + no + ".db"); bayStores.put(no, st); }
        return st;
    }

    private static int toInt(String s, int def) {
        try { return Integer.parseInt(s.trim()); } catch (Exception e) { return def; }
    }

    private synchronized void startAgent() {
        startError = null;
        simulator = null;
        if (isShared()) { startBays(); startLinks(); return; }
        try {
            JSONObject p = settingsJson();
            PlcSimulator[] sim = new PlcSimulator[1];
            agent = build(isDemoServer() ? new DemoBackend().walkIns() : null, p.optString("deviceToken", ""), p.optString("plcHost", ""),
                p.optString("plcPort", "502"), p.optString("plcUnitId", "1"), "1".equals(p.optString("cashAcceptor", "0")), true, singleNumber(), store, sim);
            simulator = sim[0];
            agent.setHooks(() -> {
                Intent i = getPackageManager().getLaunchIntentForPackage(getPackageName());
                if (i != null) { i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK); startActivity(i); }
                Runtime.getRuntime().exit(0);
            });
            agent.start();
            startLinks();
            LOG.info("Agent đã chạy: máy chủ=" + (isDemoServer() ? "demo" : p.optString("backendUrl", "")) + ", driver=" + agent.driver().name());
        } catch (Exception e) {
            startError = e.getMessage();
            LOG.error("Không khởi động được agent", e);
        }
    }

    /** Mô hình 1: số khoang ghi trong Cài đặt, 0 nếu để trống hoặc không phải số (khi đó không so số khoang). */
    private int singleNumber() { return StationLinks.number(cfg("bayNo"), 0); }

    // ----- Liên kết camera, tủ điều khiển và khóa thiết bị theo khoang -----
    private void startLinks() {
        JSONObject p = settingsJson();
        List<StationLinks.BaySpec> specs = new ArrayList<>();
        BayGroup g = bays;
        String entrance = "";
        if (g != null) {
            for (BayGroup.Bay b : g.all()) {
                JSONObject c = bayConfigs().optJSONObject(b.no - 1);
                specs.add(new StationLinks.BaySpec(b.no, b.name, c == null ? "" : c.optString("camera")));
            }
            entrance = p.optString("cameraEntrance", "");
        } else {
            g = new BayGroup();
            String no = p.optString("bayNo", "").trim(), name = no.isEmpty() ? "Khoang này" : "Khoang " + no;
            g.put(new BayGroup.Bay(singleNumber(), name, agent, simulator, null));
            specs.add(new StationLinks.BaySpec(singleNumber(), name, p.optString("cameraHost", "")));
        }
        links = new StationLinks(g, specs, entrance, toInt(p.optString("cameraPort", ""), StationLinks.DEFAULT_PORT), LOG);
        links.start();
    }

    /** Bảng liên kết cho nhân viên và người lắp đặt (LNK-02). */
    public JSONObject linksJson() {
        StationLinks l;
        synchronized (this) { l = links; }
        JSONObject v = l == null ? new JSONObject() : l.view(localIp());
        JSONArray m = settingsJson().optJSONArray("managed");
        J.put(v, "station", m != null && m.length() > 0 ? "WashConnect đang đặt cấu hình trạm (" + m.length() + " mục)" : "Cấu hình trạm đang lấy theo Cài đặt tại máy này");
        if (stationError != null && v.optJSONArray("problems") != null) v.optJSONArray("problems").put("Không dùng được cấu hình trạm của WashConnect. " + stationError);
        return v;
    }

    /** Địa chỉ của màn hình trong mạng nội bộ, để điền vào camera. Trả null nếu chưa có mạng. */
    private static String localIp() {
        String any = null;
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback()) continue;
                for (InetAddress a : Collections.list(n.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || !a.isSiteLocalAddress()) continue;
                    if (n.getName().startsWith("eth")) return a.getHostAddress();   // có dây thì ưu tiên hơn Wi-Fi
                    any = a.getHostAddress();
                }
            }
        } catch (Exception e) { LOG.warn("Không đọc được địa chỉ mạng: " + e.getMessage()); }
        return any;
    }

    private boolean isDemoServer() {
        String url = prefs().getString("backendUrl", "demo").trim();
        return url.isEmpty() || url.equalsIgnoreCase("demo");
    }

    // ----- Mô hình 2: mỗi khoang một Agent -----
    private void startBays() {
        bays = new BayGroup();
        demoStation = isDemoServer() ? new DemoBackend() : null;
        int n = Math.max(BayGroup.MIN, Math.min(BayGroup.MAX, toInt(cfg("bayCount"), BayGroup.MIN)));
        for (int no = 1; no <= n; no++) bays.put(startBay(no, n));
    }

    private BayGroup.Bay startBay(int no, int count) {
        JSONObject c = bayConfigs().optJSONObject(no - 1);
        if (c == null) c = new JSONObject();
        String name = c.optString("name").trim();
        if (name.isEmpty()) name = "Khoang " + no;
        try {
            SqliteStore st = bayStore(no);
            DemoBackend demo = null;
            if (demoStation != null) {
                demo = new DemoBackend(demoStation).walkIns();
                demo.bayName = name;
                // Trạm thử toàn giả lập: khoang cuối là rửa tự động, các khoang còn lại là tự rửa.
                if ("simulator".equals(cfg("driver"))) demo.onlyModel = no == count ? Agent.AUTOMATIC_WASH : Agent.SELF_WASH;
            }
            PlcSimulator[] sim = new PlcSimulator[1];
            // Máy nhận tiền giấy là của màn hình, không của khoang nào: chưa dùng ở màn hình chung (STA-08).
            Agent a = build(demo, c.optString("deviceToken").trim(), c.optString("plcHost").trim(), c.optString("plcPort", "502"), c.optString("plcUnitId", "1"),
                false, false, StationLinks.number(name, no), st, sim);
            // Lệnh khởi động lại từ xa chỉ khởi động lại đúng khoang đó: thoát cả ứng dụng sẽ cắt ngang khách ở khoang khác.
            a.setHooks(() -> new Thread(() -> restartBay(no, a), "restart-bay-" + no).start());
            a.start();
            LOG.info(name + " đã chạy, driver=" + a.driver().name());
            return new BayGroup.Bay(no, name, a, sim[0], null);
        } catch (Exception e) {
            LOG.error("Không khởi động được " + name, e);
            return new BayGroup.Bay(no, name, null, null, e.getMessage());
        }
    }

    /** Lượt rửa đã lưu trong bộ nhớ của khoang nên có khách vừa vào đúng lúc này thì Agent mới vẫn làm tiếp lượt đó. */
    private synchronized void restartBay(int no, Agent old) {
        BayGroup.Bay b = bays == null ? null : bays.get(no);
        if (b == null || b.agent != old) return;
        old.stop();
        bays.put(startBay(no, bays.all().size()));
    }

    /** Dựng một Agent cho một khoang. demo khác null: dùng máy chủ thử đó. sim[0] nhận máy giả lập nếu có. */
    private Agent build(DemoBackend demo, String token, String host, String port, String unit, boolean cashAcceptor, boolean simCash,
                        int number, SqliteStore st, PlcSimulator[] sim) {
        JSONObject p = settingsJson();
        boolean shared = isShared();
        KioskSettings set = new KioskSettings();
        set.softwareVersion = versionName();
        set.bayButtons = bayButtons();
        set.bayNumber = number;
        // Màn hình dùng chung có thể đang bận với khách khoang khác: xe đã vào làn được chờ lâu hơn (ANPR-14).
        if (shared) set.anprMaxAgeS = 600;
        Backend backend = demo != null ? demo : new HttpBackend(p.optString("backendUrl", "").trim(), token, set.softwareVersion, 10000);
        String kind = p.optString("driver", "simulator");
        // Mỗi xung của máy nhận tiền giấy ứng với bao nhiêu đồng (thường 1.000, 5.000 hoặc 10.000 tùy cách cài máy nhận tiền).
        set.cashPulseValue = Math.max(100, toInt(p.optString("cashPulseValue", "10000"), 10000));
        MachineDriver driver;
        if ("modbus-tcp".equals(kind)) {
            ModbusTcpClient c = new ModbusTcpClient(host, toInt(port, 502), toInt(unit, 1), 1500);
            driver = new RegisterDriver("modbus-tcp", c, 300, 3000, 6000, LOG, cashAcceptor);
        } else if ("modbus-io".equals(kind)) {
            ModbusIoDriver.Config c = new ModbusIoDriver.Config();
            c.host = host;
            c.port = toInt(port, 502);
            c.unitId = toInt(unit, 1);
            Map<Integer, Integer> coils = new HashMap<>();
            for (String pair : p.optString("ioProgramCoils", "").split(",")) {
                String[] kv = pair.split(":");
                if (kv.length == 2) coils.put(toInt(kv[0], -1), toInt(kv[1], -1));
            }
            c.programCoils = coils;
            c.inRunning = toInt(p.optString("ioInRunning", "0"), 0);
            c.inFault = toInt(p.optString("ioInFault", "1"), 1);
            c.inPosition = toInt(p.optString("ioInPosition", "-1"), -1);
            c.inEstop = toInt(p.optString("ioInEstop", "-1"), -1);
            c.stopCoil = toInt(p.optString("ioStopCoil", "-1"), -1);
            c.resetCoil = toInt(p.optString("ioResetCoil", "-1"), -1);
            // Tự rửa: mỗi chức năng một relay, ví dụ "WATER:4,FOAM:5".
            for (String pair : p.optString("ioFunctionCoils", "").split(",")) {
                String[] kv = pair.split(":");
                if (kv.length == 2 && !kv[0].trim().isEmpty() && toInt(kv[1], -1) >= 0)
                    c.functionCoils.put(kv[0].trim().toUpperCase(), toInt(kv[1], -1));
            }
            // Máy nhận tiền giấy nối vào ngõ đếm xung của module (-1 = không có).
            c.cashCounterReg = cashAcceptor ? toInt(p.optString("ioCashCounterReg", "-1"), -1) : -1;
            c.cashCounterHolding = "1".equals(p.optString("ioCashCounterHolding", "0"));
            c.cashEnableCoil = shared ? -1 : toInt(p.optString("ioCashEnableCoil", "-1"), -1);
            driver = new ModbusIoDriver(c, LOG);
        } else if (StationConfig.DRIVER_REMOTE.equals(kind)) {
            driver = new RegisterDriver(kind, StationConfig.noMachine(), 1000, 3000, 6000, LOG, false);
        } else {
            sim[0] = new PlcSimulator(4, 1); // rửa nhanh gấp 4, riêng lúc xe vào vị trí chạy đúng thời gian thật
            set.cashPulseValue = PlcSimulator.PULSE_VND;
            driver = new RegisterDriver("simulator", sim[0], 200, 3000, 6000, LOG, simCash);
        }
        return new Agent(backend, driver, st, set, LOG);
    }
}
