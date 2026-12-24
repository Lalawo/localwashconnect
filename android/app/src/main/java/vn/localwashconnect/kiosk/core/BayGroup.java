package vn.localwashconnect.kiosk.core;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Các khoang mà một màn hình phục vụ (specs/02-yeu-cau.md, nhóm STA).
 *
 * Mỗi khoang là một Agent riêng với khóa thiết bị, bộ điều khiển và bộ nhớ riêng. Lớp này chỉ giữ danh sách, không trộn dữ liệu:
 * khoang này lỗi, mất kết nối hay khởi động lại thì khoang kia vẫn chạy.
 */
public final class BayGroup {
    public static final int MIN = 2, MAX = 8;

    public static final class Bay {
        public final int no;
        public final String name;
        public final Agent agent;            // null khi khoang không khởi động được
        public final PlcSimulator simulator; // null khi nối máy thật
        public final String error;
        public Bay(int no, String name, Agent agent, PlcSimulator simulator, String error) {
            this.no = no; this.name = name; this.agent = agent; this.simulator = simulator; this.error = error;
        }
        public boolean busy() { return agent != null && agent.snapshot().has("session"); }
    }

    private final List<Bay> bays = new ArrayList<>();

    /** Thêm một khoang, hoặc thay khoang cùng số (sau khi khởi động lại riêng khoang đó). */
    public synchronized void put(Bay b) {
        for (int i = 0; i < bays.size(); i++) if (bays.get(i).no == b.no) { bays.set(i, b); return; }
        bays.add(b);
    }
    public synchronized Bay get(int no) {
        for (Bay b : bays) if (b.no == no) return b;
        return null;
    }
    public synchronized List<Bay> all() { return new ArrayList<>(bays); }

    public boolean anyBusy() {
        for (Bay b : all()) if (b.busy()) return true;
        return false;
    }

    public void stop() { for (Bay b : all()) if (b.agent != null) b.agent.stop(); }

    /** Biển số đã dùng cho lượt ở một khoang thì các khoang khác không chào lại (STA-04). */
    public void releaseDetection(String eventId) { for (Bay b : all()) if (b.agent != null) b.agent.releaseDetection(eventId); }

    /** Trạng thái mọi khoang cho giao diện. Giao diện (station.js) tự gộp thành sơ đồ trạm. */
    public JSONObject snapshot(String version, boolean bayButtons) {
        JSONArray list = new JSONArray();
        for (Bay b : all()) {
            JSONObject s = b.agent == null ? null : J.copy(b.agent.snapshot());
            if (s == null) s = new JSONObject();
            J.put(s, "no", b.no);
            J.put(s, "name", b.name);
            J.put(s, "simulator", b.simulator != null);
            if (b.agent == null) J.put(s, "startError", String.valueOf(b.error));
            list.put(s);
        }
        return J.o("mode", "shared", "version", version, "bayButtons", bayButtons, "bays", list);
    }

    /**
     * Kiểm tra khai báo các khoang trước khi lưu. Trả null nếu dùng được, hoặc câu báo lỗi.
     * Hai khoang không bao giờ được chung khóa thiết bị (lượt ghi nhầm khoang) hay chung bộ điều khiển (khách khoang này trả tiền,
     * máy khoang kia chạy).
     */
    public static String validate(JSONArray bays, int count, boolean demoServer, boolean simulator) {
        if (count < MIN || count > MAX) return "Màn hình dùng chung phục vụ từ " + MIN + " đến " + MAX + " khoang";
        if (bays == null || bays.length() < count) return "Chưa khai báo đủ " + count + " khoang";
        Set<String> tokens = new HashSet<>(), hosts = new HashSet<>();
        for (int i = 0; i < count; i++) {
            JSONObject b = bays.optJSONObject(i);
            if (b == null) return "Khoang " + (i + 1) + ": dữ liệu không hợp lệ";
            if (!demoServer) {
                String t = b.optString("deviceToken").trim();
                if (t.isEmpty()) return "Khoang " + (i + 1) + ": thiếu khóa thiết bị";
                if (!tokens.add(t)) return "Khoang " + (i + 1) + ": khóa thiết bị trùng với khoang khác. Mỗi khoang cần một khóa riêng";
            }
            if (!simulator) {
                String h = b.optString("plcHost").trim().toLowerCase();
                if (h.isEmpty()) return "Khoang " + (i + 1) + ": thiếu địa chỉ IP của bộ điều khiển";
                String port = b.optString("plcPort").trim(), unit = b.optString("plcUnitId").trim();
                if (!hosts.add(h + ":" + (port.isEmpty() ? "502" : port) + "/" + (unit.isEmpty() ? "1" : unit)))
                    return "Khoang " + (i + 1) + ": bộ điều khiển trùng với khoang khác. Mỗi khoang cần một IP (hoặc Unit ID) riêng";
            }
        }
        return null;
    }
}
