package vn.localwashconnect.kiosk.app;

import android.app.Application;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.util.Log;

import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

import vn.localwashconnect.kiosk.core.Agent;
import vn.localwashconnect.kiosk.core.Backend;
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

/** Giữ Agent sống suốt vòng đời tiến trình; đọc cài đặt và dựng driver + kết nối máy chủ. */
public final class KioskApp extends Application {
    static final String TAG = "LocalWashConnect";
    public static final String[] SETTING_KEYS = {"backendUrl", "deviceToken", "driver", "plcHost", "plcPort", "plcUnitId",
        "ioProgramCoils", "ioInRunning", "ioInFault", "ioInPosition", "ioInEstop", "ioStopCoil", "ioResetCoil",
        // Tự rửa và tiền mặt
        "ioFunctionCoils", "cashAcceptor", "cashPulseValue", "ioCashCounterReg", "ioCashCounterHolding", "ioCashEnableCoil"};

    private Agent agent;
    private SqliteStore store;
    private PlcSimulator simulator;
    private String startError;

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

    public String versionName() {
        try {
            PackageInfo p = getPackageManager().getPackageInfo(getPackageName(), 0);
            return p.versionName;
        } catch (Exception e) { return "?"; }
    }

    @Override public void onCreate() {
        super.onCreate();
        store = new SqliteStore(this);
        if (isConfigured()) {
            startAgent();
            startService();
        }
    }

    void startService() {
        try { startForegroundService(new Intent(this, AgentService.class)); }
        catch (Exception e) { LOG.warn("Không bật được dịch vụ nền: " + e.getMessage()); }
    }

    public JSONObject settingsJson() {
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
        J.put(o, "configured", isConfigured());
        return o;
    }

    public synchronized void saveSettings(JSONObject s, String newPin) {
        SharedPreferences.Editor e = prefs().edit();
        for (String k : SETTING_KEYS) if (s.has(k)) e.putString(k, s.optString(k).trim());
        if (newPin != null && !newPin.isEmpty()) e.putString("staffPin", newPin);
        e.putBoolean("configured", true);
        e.commit();
        restartAgent();
        startService();
    }

    public boolean checkPin(String pin) {
        String saved = prefs().getString("staffPin", null);
        return saved != null && pin != null && saved.equals(pin);
    }

    public synchronized void restartAgent() {
        if (agent != null) { agent.stop(); agent = null; }
        startAgent();
    }

    private static int toInt(String s, int def) {
        try { return Integer.parseInt(s.trim()); } catch (Exception e) { return def; }
    }

    private synchronized void startAgent() {
        startError = null;
        simulator = null;
        try {
            SharedPreferences p = prefs();
            KioskSettings set = new KioskSettings();
            set.softwareVersion = versionName();

            String url = p.getString("backendUrl", "demo").trim();
            Backend backend = url.isEmpty() || url.equalsIgnoreCase("demo")
                ? new DemoBackend()
                : new HttpBackend(url, p.getString("deviceToken", ""), set.softwareVersion, 10000);

            String kind = p.getString("driver", "simulator");
            boolean cashAcceptor = "1".equals(p.getString("cashAcceptor", "0"));
            // Mỗi xung của máy nhận tiền giấy ứng với bao nhiêu đồng (thường 1.000, 5.000 hoặc 10.000 tùy cách cài máy nhận tiền).
            set.cashPulseValue = Math.max(100, toInt(p.getString("cashPulseValue", "10000"), 10000));
            MachineDriver driver;
            if ("modbus-tcp".equals(kind)) {
                ModbusTcpClient c = new ModbusTcpClient(p.getString("plcHost", ""), toInt(p.getString("plcPort", "502"), 502),
                    toInt(p.getString("plcUnitId", "1"), 1), 1500);
                driver = new RegisterDriver("modbus-tcp", c, 300, 3000, 6000, LOG, cashAcceptor);
            } else if ("modbus-io".equals(kind)) {
                ModbusIoDriver.Config c = new ModbusIoDriver.Config();
                c.host = p.getString("plcHost", "");
                c.port = toInt(p.getString("plcPort", "502"), 502);
                c.unitId = toInt(p.getString("plcUnitId", "1"), 1);
                Map<Integer, Integer> coils = new HashMap<>();
                for (String pair : p.getString("ioProgramCoils", "").split(",")) {
                    String[] kv = pair.split(":");
                    if (kv.length == 2) coils.put(toInt(kv[0], -1), toInt(kv[1], -1));
                }
                c.programCoils = coils;
                c.inRunning = toInt(p.getString("ioInRunning", "0"), 0);
                c.inFault = toInt(p.getString("ioInFault", "1"), 1);
                c.inPosition = toInt(p.getString("ioInPosition", "-1"), -1);
                c.inEstop = toInt(p.getString("ioInEstop", "-1"), -1);
                c.stopCoil = toInt(p.getString("ioStopCoil", "-1"), -1);
                c.resetCoil = toInt(p.getString("ioResetCoil", "-1"), -1);
                // Tự rửa: mỗi chức năng một relay, ví dụ "WATER:4,FOAM:5".
                for (String pair : p.getString("ioFunctionCoils", "").split(",")) {
                    String[] kv = pair.split(":");
                    if (kv.length == 2 && !kv[0].trim().isEmpty() && toInt(kv[1], -1) >= 0)
                        c.functionCoils.put(kv[0].trim().toUpperCase(), toInt(kv[1], -1));
                }
                // Máy nhận tiền giấy nối vào ngõ đếm xung của module (-1 = không có).
                c.cashCounterReg = cashAcceptor ? toInt(p.getString("ioCashCounterReg", "-1"), -1) : -1;
                c.cashCounterHolding = "1".equals(p.getString("ioCashCounterHolding", "0"));
                c.cashEnableCoil = toInt(p.getString("ioCashEnableCoil", "-1"), -1);
                driver = new ModbusIoDriver(c, LOG);
            } else {
                simulator = new PlcSimulator(4, 1); // rửa nhanh gấp 4, riêng lúc xe vào vị trí chạy đúng thời gian thật
                set.cashPulseValue = PlcSimulator.PULSE_VND;
                driver = new RegisterDriver("simulator", simulator, 200, 3000, 6000, LOG, true); // có máy nhận tiền giả lập
            }

            agent = new Agent(backend, driver, store, set, LOG);
            agent.setHooks(() -> {
                Intent i = getPackageManager().getLaunchIntentForPackage(getPackageName());
                if (i != null) { i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK); startActivity(i); }
                Runtime.getRuntime().exit(0);
            });
            agent.start();
            LOG.info("Agent đã chạy: máy chủ=" + (backend.isDemo() ? "demo" : url) + ", driver=" + driver.name());
        } catch (Exception e) {
            startError = e.getMessage();
            LOG.error("Không khởi động được agent", e);
        }
    }
}
