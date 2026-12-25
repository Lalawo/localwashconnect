package vn.localwashconnect.kiosk.core;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;

/**
 * Cấu hình trạm do WashConnect đặt (specs/02-yeu-cau.md, nhóm STC).
 *
 * Mỗi khoang là một thiết bị trên WashConnect. Trong `configuration.kiosk.station` của thiết bị, quản trị ghi tủ điều khiển, camera...
 * của khoang đó; kiosk nhận qua GET /device/config. Mục nào WashConnect có đặt thì dùng, mục nào không đặt thì lấy theo Cài đặt tại máy.
 * Cấu hình sai thì bỏ cả gói và giữ cấu hình đang chạy, không bao giờ áp dụng nửa chừng.
 */
public final class StationConfig {
    private StationConfig() { }

    /** Lựa chọn trong Cài đặt: chờ WashConnect cho biết cách nối máy. Chưa có thì khoang báo mất kết nối máy và không bán. */
    public static final String DRIVER_REMOTE = "washconnect";

    private static final Pattern HOST = Pattern.compile("[A-Za-z0-9]([A-Za-z0-9.-]{0,61}[A-Za-z0-9])?");
    private static final Pattern DRIVER = Pattern.compile("modbus-tcp|modbus-io");   // máy giả lập chỉ chọn được tại máy
    private static final Pattern BAY_NO = Pattern.compile("[0-9A-Za-z]{0,3}");
    private static final Pattern CAMERA = Pattern.compile("|\\d{1,3}(\\.\\d{1,3}){3}(/\\w{1,8})?");
    private static final Pattern PROGRAMS = Pattern.compile("|\\d{1,3}:\\d{1,4}(,\\d{1,3}:\\d{1,4})*");
    private static final Pattern FUNCTIONS = Pattern.compile("|[A-Za-z_]{1,30}:\\d{1,4}(,[A-Za-z_]{1,30}:\\d{1,4})*");
    private static final Pattern FLAG = Pattern.compile("[01]");

    /** Mục riêng của từng khoang. */
    private static final Map<String, Object> BAY = new LinkedHashMap<>();
    /** Mục chung của màn hình. Mô hình 2: các khoang cùng ghi thì phải ghi giống nhau. */
    private static final Map<String, Object> SCREEN = new LinkedHashMap<>();
    static {
        BAY.put("plcHost", HOST); BAY.put("plcPort", new int[]{1, 65535}); BAY.put("plcUnitId", new int[]{0, 255}); BAY.put("camera", CAMERA);
        SCREEN.put("driver", DRIVER); SCREEN.put("bayButtons", FLAG); SCREEN.put("cameraPort", new int[]{1024, 65535});
        SCREEN.put("ioProgramCoils", PROGRAMS); SCREEN.put("ioFunctionCoils", FUNCTIONS);
        for (String k : new String[]{"ioInRunning", "ioInFault"}) SCREEN.put(k, new int[]{0, 9999});
        for (String k : new String[]{"ioInPosition", "ioInEstop", "ioStopCoil", "ioResetCoil"}) SCREEN.put(k, new int[]{-1, 9999});
    }
    /** Chỉ Mô hình 1: số khoang ghi trên màn hình, máy nhận tiền giấy. */
    private static final Map<String, Object> SINGLE = new LinkedHashMap<>();
    static {
        SINGLE.put("bayNo", BAY_NO); SINGLE.put("cashAcceptor", FLAG); SINGLE.put("cashPulseValue", new int[]{100, 1000000});
        SINGLE.put("ioCashCounterReg", new int[]{-1, 65535}); SINGLE.put("ioCashCounterHolding", FLAG); SINGLE.put("ioCashEnableCoil", new int[]{-1, 9999});
    }

    public static final class Result {
        /** Cài đặt tại máy đã chồng cấu hình của WashConnect lên. Khi có lỗi thì là cài đặt tại máy, không đổi gì. */
        public final JSONObject settings;
        /** Các ô mà WashConnect đang đặt, theo tên ô trong màn hình Cài đặt (plcHost, b2_plcHost...). */
        public final Set<String> managed;
        public final String error;
        Result(JSONObject settings, Set<String> managed, String error) { this.settings = settings; this.managed = managed; this.error = error; }
    }

    /** Phần cấu hình trạm trong trả lời của GET /device/config, null nếu WashConnect không đặt. */
    public static JSONObject of(JSONObject config) {
        JSONObject d = config == null ? null : config.optJSONObject("device");
        JSONObject c = d == null ? null : d.optJSONObject("configuration");
        JSONObject k = c == null ? null : c.optJSONObject("kiosk");
        return k == null ? null : k.optJSONObject("station");
    }

    /** Chưa biết nối vào tủ nào: máy luôn ở trạng thái mất kết nối nên khoang không bán. Không bao giờ thay bằng máy giả lập. */
    public static RegisterIo noMachine() {
        return new RegisterIo() {
            private java.io.IOException none() { return new java.io.IOException("WashConnect chưa đặt cấu hình tủ điều khiển cho khoang này"); }
            @Override public int[] readInputRegisters(int offset, int count) throws java.io.IOException { throw none(); }
            @Override public void writeHoldingRegisters(int offset, int[] values) throws java.io.IOException { throw none(); }
            @Override public void close() { }
        };
    }

    /** stations: cấu hình trạm của từng khoang theo thứ tự (Mô hình 1 chỉ có một), phần tử null nếu khoang đó không được đặt. */
    public static Result merge(JSONObject local, List<JSONObject> stations) {
        boolean shared = isShared(local);
        JSONObject out = J.copy(local);
        Set<String> managed = new TreeSet<>();
        Map<String, Integer> from = new HashMap<>();
        JSONArray bays = out.optJSONArray("bays");
        if (shared && bays == null) J.put(out, "bays", bays = new JSONArray());
        try {
            int max = shared ? Math.min(stations.size(), bayCount(local)) : Math.min(1, stations.size());
            for (int i = 0; i < max; i++) {
                JSONObject s = stations.get(i);
                if (s == null) continue;
                String who = shared ? "Khoang " + (i + 1) + ": " : "";
                String model = J.str(s, "screenMode");
                if (model != null && !model.equals(shared ? "shared" : "single"))
                    throw new IllegalArgumentException(who + "WashConnect đặt màn hình này là Mô hình " + ("shared".equals(model) ? 2 : 1) + ", nhưng máy đang cài bản Mô hình " + (shared ? 2 : 1));
                JSONObject bay = out;
                if (shared) {
                    while (bays.length() <= i) bays.put(new JSONObject());
                    bay = bays.optJSONObject(i);
                    if (bay == null) bays.put(i, bay = new JSONObject());
                }
                for (Map.Entry<String, Object> e : BAY.entrySet()) {
                    String v = value(s, e, who);
                    if (v == null) continue;
                    String key = !shared && e.getKey().equals("camera") ? "cameraHost" : e.getKey();
                    J.put(bay, key, v);
                    managed.add(shared ? "b" + (i + 1) + "_" + key : key);
                }
                for (Map.Entry<String, Object> e : SCREEN.entrySet()) common(out, s, e, i, who, from, managed);
                if (shared) common(out, s, new java.util.AbstractMap.SimpleEntry<String, Object>("cameraEntrance", CAMERA), i, who, from, managed);
                else for (Map.Entry<String, Object> e : SINGLE.entrySet()) common(out, s, e, i, who, from, managed);
                // Đổi cách nối máy mà không cho biết tủ nào thì sẽ dùng nhầm địa chỉ cũ.
                if (s.has("driver") && !s.has("plcHost")) throw new IllegalArgumentException(who + "có driver nhưng thiếu plcHost (địa chỉ tủ điều khiển)");
            }
            String err = managed.isEmpty() ? null : check(out);
            if (err != null) throw new IllegalArgumentException(err);
            return new Result(out, managed, null);
        } catch (IllegalArgumentException | org.json.JSONException e) {
            return new Result(J.copy(local), new TreeSet<>(), e.getMessage());
        }
    }

    private static void common(JSONObject out, JSONObject s, Map.Entry<String, Object> e, int i, String who, Map<String, Integer> from, Set<String> managed) {
        String v = value(s, e, who), k = e.getKey();
        if (v == null) return;
        Integer first = from.get(k);
        if (first != null && !v.equals(out.optString(k)))
            throw new IllegalArgumentException("Khoang " + (first + 1) + " và Khoang " + (i + 1) + " đặt khác nhau mục " + k + ". Mục này dùng chung cho cả màn hình");
        if (first == null) from.put(k, i);
        J.put(out, k, v);
        managed.add(k);
    }

    /** Giá trị đã kiểm tra, dạng chữ như trong Cài đặt. null nếu WashConnect không đặt mục này. */
    private static String value(JSONObject s, Map.Entry<String, Object> rule, String who) {
        String k = rule.getKey();
        if (!s.has(k) || s.isNull(k)) return null;
        Object raw = s.opt(k);
        String v = raw instanceof Boolean ? ((Boolean) raw ? "1" : "0") : raw instanceof Number || raw instanceof String ? String.valueOf(raw).trim() : "?";
        boolean ok;
        if (rule.getValue() instanceof int[]) {
            int[] r = (int[]) rule.getValue();
            try { int n = Integer.parseInt(v); ok = n >= r[0] && n <= r[1]; } catch (NumberFormatException e) { ok = false; }
        } else ok = ((Pattern) rule.getValue()).matcher(v).matches();
        if (!ok) throw new IllegalArgumentException(who + "giá trị của " + k + " không dùng được: " + (v.length() > 40 ? v.substring(0, 40) : v));
        return v;
    }

    private static int bayCount(JSONObject s) {
        try { return Integer.parseInt(s.optString("bayCount", "0").trim()); } catch (NumberFormatException e) { return 0; }
    }
    private static boolean isShared(JSONObject s) { return "shared".equals(s.optString("screenMode")); }
    private static boolean isDemo(JSONObject s) { String u = s.optString("backendUrl").trim(); return u.isEmpty() || u.equalsIgnoreCase("demo"); }

    /** Kiểm tra bộ cài đặt trước khi dùng, dù nhân viên gõ hay WashConnect gửi. Trả null nếu dùng được. */
    public static String check(JSONObject s) {
        String driver = s.optString("driver", "simulator");
        boolean noPlc = "simulator".equals(driver) || DRIVER_REMOTE.equals(driver);
        if (DRIVER_REMOTE.equals(driver) && isDemo(s)) return "Chạy thử với demo thì chọn máy giả lập, vì không có WashConnect để lấy cấu hình";
        if (isShared(s)) {
            String err = BayGroup.validate(s.optJSONArray("bays"), bayCount(s), isDemo(s), noPlc);
            if (err != null) return err;
        } else if (!BAY_NO.matcher(s.optString("bayNo").trim()).matches()) return "Số khoang tối đa 3 ký tự, ví dụ 2 hoặc A1";
        String port = s.optString("cameraPort", "").trim();
        int p;
        try { p = port.isEmpty() ? StationLinks.DEFAULT_PORT : Integer.parseInt(port); } catch (NumberFormatException e) { p = 0; }
        if (p < 1024 || p > 65535) return "Cổng nhận biển số phải từ 1024 đến 65535";
        if (!isShared(s))
            return StationLinks.validate(new String[]{"Camera"}, new String[]{s.optString("cameraHost")}, new String[]{noPlc ? "" : s.optString("plcHost")}, "");
        JSONArray bays = s.optJSONArray("bays");
        int count = Math.min(bays.length(), bayCount(s));
        String[] names = new String[count], cams = new String[count], plcs = new String[count];
        for (int i = 0; i < count; i++) {
            JSONObject b = bays.optJSONObject(i);
            if (b == null) b = new JSONObject();
            names[i] = "Khoang " + (i + 1); cams[i] = b.optString("camera"); plcs[i] = noPlc ? "" : b.optString("plcHost");
        }
        return StationLinks.validate(names, cams, plcs, s.optString("cameraEntrance"));
    }
}
