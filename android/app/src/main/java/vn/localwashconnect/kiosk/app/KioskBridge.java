package vn.localwashconnect.kiosk.app;

import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

import vn.localwashconnect.kiosk.core.Agent;
import vn.localwashconnect.kiosk.core.BayGroup;
import vn.localwashconnect.kiosk.core.J;
import vn.localwashconnect.kiosk.core.PlcSimulator;
import vn.localwashconnect.kiosk.core.StationLinks;

/** Cầu nối giữa giao diện (JavaScript) và Agent. Mọi chức năng nhân viên đều kiểm tra PIN ở đây. */
public final class KioskBridge {
    private final MainActivity activity;
    private final KioskApp app;
    private int pinFailures = 0;
    private long pinLockedUntil = 0;

    KioskBridge(MainActivity a) { this.activity = a; this.app = (KioskApp) a.getApplication(); }

    /** Mô hình 2: khoang mà các lệnh tiếp theo của giao diện nhắm tới, 0 = chưa khoang nào (đang ở sơ đồ trạm). */
    private volatile int bay = 0;

    private BayGroup.Bay currentBay() { BayGroup g = app.bays(); return g == null ? null : g.get(bay); }
    private Agent agent() {
        if (app.bays() == null) return app.agent();
        BayGroup.Bay b = currentBay();
        return b == null ? null : b.agent;
    }
    private PlcSimulator simulator() {
        if (app.bays() == null) return app.simulator();
        BayGroup.Bay b = currentBay();
        return b == null ? null : b.simulator;
    }

    /** Chọn khoang cho các lệnh tiếp theo (select, cancel, staff...). Trả false nếu khoang không chạy được. */
    @JavascriptInterface public boolean useBay(int no) {
        bay = 0;
        BayGroup g = app.bays();
        if (g == null || no == 0) return no == 0;
        BayGroup.Bay b = g.get(no);
        if (b == null) return false;
        bay = no;
        return b.agent != null;
    }

    /** Biển số vừa dùng để mua lượt ở một khoang: các khoang khác không chào lại xe đó. */
    @JavascriptInterface public void releaseDetection(String eventId) { BayGroup g = app.bays(); if (g != null) g.releaseDetection(eventId); }

    /** Lần camera đọc mà khách sắp mua lượt đang dùng, "" nếu khách tự gõ. Gọi sau useBay và ngay trước select (ANPR-12). */
    @JavascriptInterface public void linkDetection(String json) {
        Agent a = agent();
        JSONObject cam = J.parse(json);
        if (a != null) a.linkDetection(cam, cam != null && app.bays() != null && cam.optInt("bay") != bay);
    }

    /** Bảng liên kết máy chủ, tủ điều khiển, camera của từng khoang (LNK-02). */
    @JavascriptInterface public String links(String pin) { return checkPin(pin) ? app.linksJson().toString() : ""; }

    // ===== Khách hàng =====
    @JavascriptInterface public String snapshot() {
        BayGroup g = app.bays();
        if (app.isConfigured() && g != null) {
            JSONObject all = g.snapshot(app.versionName(), app.bayButtons());
            J.put(all, "deviceOwner", activity.isDeviceOwner());
            return all.toString();
        }
        Agent a = app.agent();
        if (!app.isConfigured()) return J.o("setup", true, "version", app.versionName()).toString();
        if (a == null) return J.o("startError", String.valueOf(app.startError()), "version", app.versionName()).toString();
        JSONObject s = J.copy(a.snapshot());
        if (s == null) s = new JSONObject();
        J.put(s, "simulator", app.simulator() != null);
        J.put(s, "deviceOwner", activity.isDeviceOwner());
        J.put(s, "bayNo", app.prefs().getString("bayNo", ""));
        J.put(s, "bayButtons", app.bayButtons());
        return s.toString();
    }

    /** Bản cũ 6 tham số, giữ cho giao diện đời trước. */
    @JavascriptInterface public String select(String packageId, String optionCodesJson, String method, String plate, String phone, String ownerName) {
        return select(packageId, optionCodesJson, method, plate, phone, ownerName, "");
    }

    /**
     * ownerName: họ tên chủ xe khi khách điền ở màn hình thông tin chủ xe, "" nếu không có.
     * vehicleType: loại xe khách chọn (motorcycle, car, commercial), "" nếu trạm chỉ bán một loại.
     * Giao diện luôn gọi đủ 7 tham số: WebView chọn hàm Java theo số tham số.
     */
    @JavascriptInterface public String select(String packageId, String optionCodesJson, String method, String plate, String phone, String ownerName,
                                              String vehicleType) {
        Agent a = agent();
        if (a == null) return "no_agent";
        List<String> opts = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(optionCodesJson == null ? "[]" : optionCodesJson);
            for (int i = 0; i < arr.length(); i++) opts.add(arr.getString(i));
        } catch (Exception ignored) { }
        String err = a.select(packageId, opts, method, plate, phone, ownerName, vehicleType);
        return err == null ? "" : err;
    }

    @JavascriptInterface public void cancel() { Agent a = agent(); if (a != null) a.customerCancel(); }
    @JavascriptInterface public void changeMethod(String m) { Agent a = agent(); if (a != null) a.changeMethod(m); }
    @JavascriptInterface public void softStop() { Agent a = agent(); if (a != null) a.customerSoftStop(); }
    @JavascriptInterface public void dismiss() { Agent a = agent(); if (a != null) a.dismissResult(); }
    @JavascriptInterface public void rate(int stars) { Agent a = agent(); if (a != null) a.rate(stars); }

    // ----- Tự rửa: khách điều khiển từng công đoạn. Trả "" nếu được nhận, hoặc mã từ chối (ví dụ MIN_DURATION_NOT_REACHED). -----
    @JavascriptInterface public void selfStart() { Agent a = agent(); if (a != null) a.selfStart(); }
    @JavascriptInterface public String stageDone() { Agent a = agent(); return a == null ? "no_agent" : orEmpty(a.stageDone()); }
    @JavascriptInterface public String stagePause() { Agent a = agent(); return a == null ? "no_agent" : orEmpty(a.stagePause()); }
    @JavascriptInterface public String stageResume() { Agent a = agent(); return a == null ? "no_agent" : orEmpty(a.stageResume()); }

    private static String orEmpty(String s) { return s == null ? "" : s; }

    /**
     * CHẾ ĐỘ THỬ: giả lập tiền về. Chỉ chạy khi máy chủ là "demo".
     * Nếu đang nối máy rửa THẬT thì bắt buộc có PIN nhân viên, để khách không rửa miễn phí được.
     */
    @JavascriptInterface public boolean demoPay(String pin) {
        Agent a = agent();
        if (a == null || !a.backend().isDemo()) return false;
        if (simulator() == null && !checkPin(pin)) return false;
        return a.demoSimulatePayment();
    }

    /**
     * CHẾ ĐỘ THỬ (ANPR-10): camera giả lập đọc một biển số, vì chế độ thử không có camera thật. kind: known hoặc new.
     * Agent chỉ làm khi máy chủ là "demo". Không đụng tới tiền nên không cần PIN.
     */
    @JavascriptInterface public boolean demoDetect(String kind) {
        Agent a = agent();
        BayGroup g = app.bays();
        // Ở sơ đồ trạm chưa có khoang nào được chọn: camera giả lập là của khoang đầu tiên chạy được.
        if (a == null && g != null) for (BayGroup.Bay b : g.all()) if (b.agent != null) { a = b.agent; break; }
        return a != null && a.demoSimulateDetection(kind);
    }

    /**
     * CHẾ ĐỘ THỬ: giả lập khách đút một tờ tiền vào máy nhận tiền. Chỉ chạy khi cả máy chủ lẫn máy rửa đều là giả lập,
     * nên không bao giờ tạo ra tiền mặt "ảo" trên máy chủ thật. Trả false nếu khe nhận tiền đang khóa.
     */
    @JavascriptInterface public boolean demoCash(int amount) {
        Agent a = agent();
        PlcSimulator sim = simulator();
        if (a == null || sim == null || !a.backend().isDemo() || amount <= 0) return false;
        return sim.insertNote(amount);
    }

    // ===== Nhân viên =====
    @JavascriptInterface public synchronized boolean checkPin(String pin) {
        long now = System.currentTimeMillis();
        if (now < pinLockedUntil) return false;
        if (app.checkPin(pin)) { pinFailures = 0; return true; }
        if (++pinFailures >= 5) { pinLockedUntil = now + 60_000; pinFailures = 0; }
        return false;
    }

    @JavascriptInterface public String getSettings(String pin) {
        if (app.isConfigured() && !checkPin(pin)) return "";
        return app.settingsJson().toString();
    }

    /** Lần cài đặt đầu tiên không cần PIN cũ; các lần sau phải có. */
    @JavascriptInterface public String saveSettings(String pin, String json, String newPin) {
        if (app.isConfigured() && !checkPin(pin)) return "Sai mã PIN";
        JSONObject s = J.parse(json);
        if (s == null) return "Dữ liệu không hợp lệ";
        if (!app.isConfigured() && (newPin == null || !newPin.matches("[0-9]{4,8}"))) return "Mã PIN phải gồm 4–8 chữ số";
        if (newPin != null && !newPin.isEmpty() && !newPin.matches("[0-9]{4,8}")) return "Mã PIN phải gồm 4–8 chữ số";
        String url = s.optString("backendUrl", "").trim();
        if (!url.equalsIgnoreCase("demo") && !url.matches("https?://.+")) return "Địa chỉ máy chủ phải bắt đầu bằng https:// (hoặc gõ demo để chạy thử)";
        if (!"shared".equals(s.optString("screenMode")) && !url.equalsIgnoreCase("demo") && s.optString("deviceToken", "").trim().isEmpty()) return "Thiếu khóa thiết bị";
        if ("shared".equals(s.optString("screenMode"))) {
            int n;
            try { n = Integer.parseInt(s.optString("bayCount", "0").trim()); } catch (Exception e) { n = 0; }
            String err = BayGroup.validate(s.optJSONArray("bays"), n, url.equalsIgnoreCase("demo"), "simulator".equals(s.optString("driver")));
            if (err != null) return err;
        } else if (!s.optString("bayNo", "").trim().matches("[0-9A-Za-z]{0,3}")) return "Số khoang tối đa 3 ký tự, ví dụ 2 hoặc A1";
        String camErr = checkCameras(s);
        if (camErr != null) return camErr;
        if (app.anyBusy()) return "Đang có lượt rửa, chờ xong rồi lưu";
        String unsent = app.unsentBeforeChange(s);
        if (unsent != null) return unsent;
        bay = 0;
        app.saveSettings(s, newPin);
        return "";
    }

    private static String checkCameras(JSONObject s) {
        String port = s.optString("cameraPort", "").trim();
        int n;
        try { n = port.isEmpty() ? StationLinks.DEFAULT_PORT : Integer.parseInt(port); } catch (NumberFormatException e) { n = 0; }
        if (n < 1024 || n > 65535) return "Cổng nhận biển số phải từ 1024 đến 65535";
        boolean real = !"simulator".equals(s.optString("driver"));
        if (!"shared".equals(s.optString("screenMode")))
            return StationLinks.validate(new String[]{"Camera"}, new String[]{s.optString("cameraHost")}, new String[]{real ? s.optString("plcHost") : ""}, "");
        JSONArray bays = s.optJSONArray("bays");
        int count = bays.length();
        String[] names = new String[count], cams = new String[count], plcs = new String[count];
        for (int i = 0; i < count; i++) {
            JSONObject b = bays.optJSONObject(i);
            names[i] = "Khoang " + (i + 1); cams[i] = b.optString("camera"); plcs[i] = real ? b.optString("plcHost") : "";
        }
        return StationLinks.validate(names, cams, plcs, s.optString("cameraEntrance"));
    }

    @JavascriptInterface public String staff(String pin, String action, String arg) {
        if (!checkPin(pin)) return "Sai mã PIN";
        BayGroup g = app.bays();
        if (g != null && bay == 0) return staffStation(g, action);
        Agent a = agent();
        if (a == null) return "Agent chưa chạy: " + app.startError();
        PlcSimulator sim = simulator();
        String err = null;
        switch (action) {
            case "pause": a.staffSetPaused(true); break;
            case "resume": a.staffSetPaused(false); break;
            case "reload": a.staffReloadConfig(); break;
            case "reset": err = a.staffResetFault(); break;
            case "test":
                int prog;
                try { prog = Integer.parseInt(arg); } catch (Exception e) { return "Số chương trình không hợp lệ"; }
                err = a.staffTestProgram(prog);
                break;
            case "exit": activity.exitKiosk(); break;
            case "relock": activity.relock(); break;
            case "restart": app.restartAgent(); break;
            case "end_session": err = a.staffEndSession(); break;
            case "sim_anpr":          // khách quen
            case "sim_anpr_new":      // xe chưa đăng ký
            case "sim_anpr_unsure":   // camera đọc không chắc chắn
                if (!(a.backend() instanceof vn.localwashconnect.kiosk.core.DemoBackend)) return "Chỉ dùng được ở chế độ thử";
                vn.localwashconnect.kiosk.core.DemoBackend demo = (vn.localwashconnect.kiosk.core.DemoBackend) a.backend();
                if ("sim_anpr".equals(action)) demo.simulateDetection("51K12345", false);
                else if ("sim_anpr_new".equals(action)) demo.simulateDetection("30A99999", false);
                else demo.simulateDetection("51K12845", true);
                break;
            case "sim_fault": if (sim != null) sim.injectFault(205); break;
            case "sim_estop_on": if (sim != null) sim.setEstop(true); break;
            case "sim_estop_off": if (sim != null) sim.setEstop(false); break;
            case "sim_nocar_on": if (sim != null) sim.setCarNeverArrives(true); break;
            case "sim_nocar_off": if (sim != null) sim.setCarNeverArrives(false); break;
            default: return "Không biết lệnh " + action;
        }
        return err == null ? "" : err;
    }

    /** Việc của cả trạm ở màn hình dùng chung (STA-07). */
    private String staffStation(BayGroup g, String action) {
        switch (action) {
            case "pause_all": case "resume_all":
                for (BayGroup.Bay b : g.all()) if (b.agent != null) b.agent.staffSetPaused("pause_all".equals(action));
                return "";
            case "restart":
                if (g.anyBusy()) return "Đang có khoang phục vụ khách, chờ xong rồi khởi động lại";
                app.restartAgent(); return "";
            case "exit": activity.exitKiosk(); return "";
            case "relock": activity.relock(); return "";
            default: return "Hãy mở một khoang trước";
        }
    }

    @JavascriptInterface public String staffInfo(String pin) {
        if (!checkPin(pin)) return "";
        Agent a = agent();
        if (a == null) return J.o("error", String.valueOf(app.startError())).toString();
        JSONArray sessions = new JSONArray();
        for (JSONObject s : a.recentSessions()) {
            JSONObject d = s.optJSONObject("data");
            if (d == null) d = new JSONObject();
            sessions.put(J.o("state", s.optString("state"), "at", d.optString("createdAt"), "package", d.optString("packageName"),
                "amount", d.optInt("amount"), "visitId", J.str(d, "visitId"), "failReason", J.str(d, "failReason"),
                "paidMethod", J.str(d, "paidMethod"), "washModel", J.str(d, "washModel"), "cashInserted", d.optInt("cashInserted")));
        }
        JSONArray audit = new JSONArray();
        for (String l : a.store().recentAudit(60)) audit.put(l);
        return J.o("sessions", sessions, "audit", audit, "driver", a.driver().name(),
            "paused", "1".equals(a.store().getString("paused_local", "0")),
            "pausedRemote", "1".equals(a.store().getString("paused_remote", "0"))).toString();
    }
}
