package vn.localwashconnect.kiosk.core;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Liên kết của trạm (specs/02-yeu-cau.md, nhóm LNK và CAM): mỗi khoang rửa gắn với đúng một khóa thiết bị trên WashConnect,
 * một bộ điều khiển và một camera. Lớp này đưa biển số từ camera về đúng khoang, và tự kiểm tra các liên kết đó còn đúng không.
 */
public final class StationLinks {
    public static final int DEFAULT_PORT = 8099;
    static final long REPEAT_MS = 60_000, HOLD_MS = 600_000, HANDED_MS = 5_000, STALE_MS = 120_000;
    static final int HELD_MAX = 8;

    /** Khai báo của một khoang trong Cài đặt. */
    public static final class BaySpec {
        public final int no;
        public final String name, camera;
        public BaySpec(int no, String name, String camera) { this.no = no; this.name = name; this.camera = camera == null ? "" : camera.trim(); }
    }

    private static final class Cam {
        final String address, ip, channel;
        final int bay;                 // 0 = camera lối vào chung
        volatile long heardAt, readAt; // giờ của thiết bị, 0 = chưa có
        volatile String lastPlate;
        volatile Boolean reachable;    // null = chưa kiểm tra
        volatile int misses;
        PlateRead last; long lastAt;
        Cam(String address, int bay) {
            this.address = address; this.bay = bay;
            int s = address.indexOf('/');
            ip = s < 0 ? address : address.substring(0, s);
            channel = s < 0 ? "" : address.substring(s + 1);
        }
    }

    private final BayGroup group;
    private final List<BaySpec> specs;
    private final List<Cam> cams = new ArrayList<>();
    private final Set<String> seen = java.util.Collections.newSetFromMap(new LinkedHashMap<String, Boolean>() {
        @Override protected boolean removeEldestEntry(Map.Entry<String, Boolean> e) { return size() > 200; }
    });
    private final KioskLog log;
    private final PlateServer server;
    /** Xe ở lối vào chung đang chờ tới lượt, xe tới trước đứng trước. */
    private final java.util.ArrayDeque<Held> held = new java.util.ArrayDeque<>();
    /** Khoang nào đang hỏi máy chủ giúp xe nào ở lối vào. */
    private final Map<Integer, Held> handed = new HashMap<>();
    private static final class Held { final PlateRead read; final long at; Held(PlateRead r, long at) { read = r; this.at = at; } }
    private volatile String strangerIp; private volatile long strangerAt;
    private volatile Thread watcher;

    public StationLinks(BayGroup group, List<BaySpec> specs, String entranceCamera, int port, KioskLog log) {
        this.group = group; this.specs = specs; this.log = log;
        for (BaySpec s : specs) if (!s.camera.isEmpty()) cams.add(new Cam(s.camera, s.no));
        if (entranceCamera != null && !entranceCamera.trim().isEmpty()) cams.add(new Cam(entranceCamera.trim(), 0));
        server = new PlateServer(port, this::onMessage, log);
    }

    /** Trạm không khai báo camera nào thì không mở cổng. */
    public void start() {
        if (cams.isEmpty()) return;
        server.start();
        Thread t = new Thread(() -> {
            int n = 0;
            while (!Thread.currentThread().isInterrupted()) {
                try {
                    if (n++ % 10 == 0) checkCameras();
                    releaseHeld();
                    Thread.sleep(2000);
                } catch (InterruptedException e) { return; }
                catch (RuntimeException e) { log.error("Lỗi theo dõi camera", e); }
            }
        }, "camera-watch");
        t.setDaemon(true);
        watcher = t;
        t.start();
    }

    public void stop() { server.stop(); Thread t = watcher; if (t != null) t.interrupt(); }
    public int port() { return server.port(); }

    // ----- Biển số từ camera về khoang -----
    /** Chỉ nhận từ đúng địa chỉ camera đã khai báo. Kênh chỉ dùng khi một địa chỉ có nhiều camera. */
    private Cam camOf(String ip, String channel) {
        for (Cam c : cams) if (c.ip.equals(ip) && (c.channel.isEmpty() || c.channel.equals(channel))) return c;
        return null;
    }

    void onMessage(String ip, String path, String query, byte[] body) {
        long now = System.currentTimeMillis();
        for (Cam c : cams) if (c.ip.equals(ip)) c.heardAt = now;
        PlateRead r = CameraMessage.parse(query, body);
        if (r == null) return;
        Cam c = camOf(ip, r.channel);
        if (c == null) { strangerIp = ip + (r.channel.isEmpty() ? "" : "/" + r.channel); strangerAt = now; return; }
        c.lastPlate = r.plate; c.readAt = now;
        synchronized (this) {
            // Camera gửi lại cùng một lần đọc (mạng chập chờn, hoặc cài đặt gửi lặp).
            if (r.eventId != null && !seen.add(c.address + "|" + r.eventId)) return;
            // Xe đứng yên bị đọc nhiều lần: chỉ lấy lại khi lần sau đọc chắc chắn hơn.
            if (c.last != null && c.last.plate.equals(r.plate) && now - c.lastAt < REPEAT_MS && r.confidence <= c.last.confidence) return;
            c.last = r; c.lastAt = now;
        }
        // Xe đang được phục vụ hoặc vừa rửa xong đang chạy ra: không phải khách mới (ANPR-11).
        for (BayGroup.Bay b : group.all()) if (b.agent != null && b.agent.isServing(r.plate)) return;
        if (c.bay != 0) {
            BayGroup.Bay b = group.get(c.bay);
            if (b != null && b.agent != null) b.agent.onPlateRead(r, false);
            return;
        }
        synchronized (this) {
            for (java.util.Iterator<Held> i = held.iterator(); i.hasNext(); ) if (i.next().read.plate.equals(r.plate)) i.remove();
            if (toFreeBay(r)) return;
            while (held.size() >= HELD_MAX) held.removeFirst();
            held.addLast(new Held(r, now));
        }
    }

    /**
     * Camera lối vào chung: một khoang trống hỏi máy chủ giúp. Khách chọn khoang nào thì lần đọc chuyển sang khoang đó.
     * Mỗi khoang chỉ giữ một xe, để nhiều xe vào liền nhau đều được mời (ANPR-14).
     */
    private synchronized boolean toFreeBay(PlateRead r) {
        long now = System.currentTimeMillis();
        BayGroup.Bay pick = null, oldest = null;
        long oldestAt = Long.MAX_VALUE;
        for (BayGroup.Bay b : group.all()) {
            JSONObject snap = b.agent == null ? null : b.agent.snapshot();
            if (snap == null || !snap.optBoolean("salesOpen")) continue;
            Held h = handed.get(b.no);
            JSONObject d = snap.optJSONObject("detected");
            if (h != null && h.read.plate.equals(r.plate) && (d != null || now - h.at < HANDED_MS)) { pick = b; break; }   // đọc lại rõ hơn: vẫn khoang đó
            if (d == null && (h == null || now - h.at >= HANDED_MS)) { if (pick == null) pick = b; }
            // Xe được mời đã lâu mà không ai mua, có thể đã đi: nhường chỗ cho xe sau.
            else if (h != null && d != null && d.optBoolean("entrance") && now - h.at > STALE_MS && h.at < oldestAt) { oldest = b; oldestAt = h.at; }
        }
        if (pick == null) pick = oldest;
        if (pick == null) return false;
        handed.put(pick.no, new Held(r, now));
        pick.agent.onPlateRead(r, true);
        return true;
    }

    private synchronized void releaseHeld() {
        long now = System.currentTimeMillis();
        while (!held.isEmpty() && now - held.peekFirst().at > HOLD_MS) held.removeFirst();
        while (!held.isEmpty() && toFreeBay(held.peekFirst().read)) held.removeFirst();
    }

    // ----- Camera còn sống không -----
    private void checkCameras() {
        for (Cam c : cams) {
            boolean ok = System.currentTimeMillis() - c.heardAt < 60_000 || reach(c.ip);
            c.misses = ok ? 0 : c.misses + 1;
            if (ok) c.reachable = true; else if (c.misses >= 2) c.reachable = false;
        }
        Boolean entrance = null;
        for (Cam c : cams) if (c.bay == 0) entrance = c.reachable;
        for (BayGroup.Bay b : group.all()) {
            if (b.agent == null) continue;
            Boolean own = null;
            for (Cam c : cams) if (c.bay == b.no) own = c.reachable;
            // Còn một camera nhìn thấy xe của khoang này thì vẫn chờ camera; hỏng hết thì mời khách gõ biển số ngay (CAM-04).
            b.agent.setCameraOk(Boolean.TRUE.equals(own) || Boolean.TRUE.equals(entrance) ? Boolean.TRUE : own != null ? own : entrance);
        }
    }

    static boolean reach(String ip) {
        for (int p : new int[]{80, 554, 443}) {
            try (Socket s = new Socket()) { s.connect(new InetSocketAddress(ip, p), 800); return true; }
            catch (java.net.ConnectException e) { if (String.valueOf(e.getMessage()).toLowerCase(java.util.Locale.ROOT).contains("refused")) return true; }
            catch (Exception ignored) { }
        }
        try { return InetAddress.getByName(ip).isReachable(800); } catch (Exception e) { return false; }
    }

    // ----- Bảng liên kết cho nhân viên và người lắp đặt -----
    /** Số khoang ghi trong tên ("Khoang 5" là 5), không có thì là số thứ tự. */
    public static int number(String name, int no) { int n = lastNumber(name); return n > 0 ? n : no; }

    private static int lastNumber(String s) {
        Matcher m = Pattern.compile("(\\d{1,4})\\D*$").matcher(s == null ? "" : s);
        return m.find() ? Integer.parseInt(m.group(1)) : 0;
    }

    private static JSONObject item(String part, String level, String text) { return J.o("part", part, "level", level, "text", text); }

    private static String ago(long at) {
        long s = Math.max(0, (System.currentTimeMillis() - at) / 1000);
        return s < 60 ? s + " giây trước" : s < 3600 ? s / 60 + " phút trước" : s / 3600 + " giờ trước";
    }

    private JSONObject cameraItem(Cam c, String prefix) {
        String at = prefix + c.address;
        if (Boolean.FALSE.equals(c.reachable)) return item("Camera", "bad", at + ": không liên lạc được");
        if (c.readAt > 0) return item("Camera", "ok", at + ": đọc " + PlateText.display(c.lastPlate) + " " + ago(c.readAt));
        if (c.heardAt > 0) return item("Camera", "warn", at + ": đã kết nối, chưa đọc biển số nào");
        return item("Camera", "warn", at + ": chưa gửi gì về màn hình này");
    }

    /** level: ok, warn (chưa đủ thông tin), bad (nối sai hoặc mất kết nối). */
    public JSONObject view(String kioskIp) {
        JSONArray bays = new JSONArray(), problems = new JSONArray();
        Map<String, String> serverBays = new HashMap<>();
        Set<String> stations = new HashSet<>();
        Cam entrance = null;
        for (Cam c : cams) if (c.bay == 0) entrance = c;
        for (BaySpec s : specs) {
            BayGroup.Bay b = group.get(s.no);
            JSONArray items = new JSONArray();
            if (b == null || b.agent == null) {
                items.put(item("Phần mềm", "bad", b == null ? "Khoang chưa chạy" : String.valueOf(b.error)));
            } else {
                JSONObject snap = b.agent.snapshot(), link = snap.optJSONObject("link"), m = snap.optJSONObject("machine");
                if (link == null) link = new JSONObject();
                String id = J.str(link, "bayId"), bayName = J.str(link, "bayName"), code = J.str(link, "bayCode"), st = J.str(link, "locationId");
                int want = number(s.name, s.no), have = lastNumber(code) > 0 ? lastNumber(code) : lastNumber(bayName);
                String label = (bayName == null || bayName.isEmpty() ? "" : bayName) + (code == null || code.isEmpty() ? "" : " (" + code + ")");
                if (!snap.optBoolean("backendOnline")) items.put(item("Máy chủ", "bad", "Mất kết nối WashConnect"));
                else if (id == null) items.put(item("Máy chủ", "bad", "Khóa thiết bị này chưa được gắn với khoang nào trên WashConnect"));
                else if (want > 0 && have > 0 && want != have) items.put(item("Máy chủ", "bad", "Khóa thiết bị này là của " + label + " trên WashConnect, không phải " + s.name));
                else items.put(item("Máy chủ", "ok", label));
                if (id != null) {
                    String other = serverBays.put(id, s.name);
                    if (other != null) problems.put(other + " và " + s.name + " đang cùng trỏ tới một khoang trên WashConnect: " + label);
                }
                if (st != null) stations.add(st);
                int plc = link.optInt("machineBay");
                if (b.simulator != null) items.put(item("Tủ điều khiển", "warn", "Máy giả lập, chưa nối máy thật"));
                else if (m == null || !m.optBoolean("online")) items.put(item("Tủ điều khiển", "bad", m == null || J.str(m, "offlineReason") == null ? "Mất kết nối" : J.str(m, "offlineReason")));
                else if (plc > 0 && link.optInt("expectedBay") > 0 && plc != link.optInt("expectedBay"))
                    items.put(item("Tủ điều khiển", "bad", "Tủ này báo là của khoang " + plc + ". Đã khóa bán để không chạy nhầm máy"));
                else if (plc > 0) items.put(item("Tủ điều khiển", "ok", "Đúng khoang " + plc));
                else items.put(item("Tủ điều khiển", "warn", "Đã kết nối. Tủ không báo số khoang, hãy chạy thử để nhìn đúng máy chạy"));
            }
            Cam own = null;
            for (Cam c : cams) if (c.bay == s.no) own = c;
            if (own != null) items.put(cameraItem(own, ""));
            else if (entrance != null) items.put(cameraItem(entrance, "Lối vào chung, "));
            else items.put(item("Camera", "warn", "Chưa khai báo camera, khách tự gõ biển số"));
            boolean bad = false;
            for (int i = 0; i < items.length(); i++) if ("bad".equals(items.optJSONObject(i).optString("level"))) bad = true;
            bays.put(J.o("no", s.no, "name", s.name, "ok", !bad, "items", items));
        }
        if (stations.size() > 1) problems.put("Các khóa thiết bị thuộc " + stations.size() + " trạm khác nhau. Mọi khoang của một màn hình phải cùng một trạm");
        if (server.error() != null) problems.put(server.error());
        if (strangerIp != null) problems.put("Thiết bị " + strangerIp + " có gửi biển số (" + ago(strangerAt) + ") nhưng chưa khai báo cho khoang nào nên bị bỏ qua");
        return J.o("bays", bays, "problems", problems, "cameraUrl", server.port() == 0 ? null : "http://" + (kioskIp == null ? "<IP màn hình>" : kioskIp) + ":" + server.port() + "/");
    }

    // ----- Kiểm tra khai báo trước khi lưu -----
    private static final Pattern ADDRESS = Pattern.compile("(\\d{1,3}(?:\\.\\d{1,3}){3})(?:/(\\w{1,8}))?");

    /**
     * Mỗi camera chỉ thuộc một khoang, và không trùng địa chỉ với bộ điều khiển (LNK-01). Trả null nếu dùng được.
     * names, cameras, controllers cùng thứ tự khoang; entrance là camera lối vào chung, "" nếu không có.
     */
    public static String validate(String[] names, String[] cameras, String[] controllers, String entrance) {
        Map<String, String> used = new LinkedHashMap<>();
        Set<String> plc = new HashSet<>();
        for (String c : controllers) if (c != null && !c.trim().isEmpty()) plc.add(c.trim());
        for (int i = 0; i <= cameras.length; i++) {
            String a = i < cameras.length ? cameras[i] : entrance, who = i < cameras.length ? names[i] : "Camera lối vào";
            a = a == null ? "" : a.trim();
            if (a.isEmpty()) continue;
            Matcher m = ADDRESS.matcher(a);
            boolean ok = m.matches();
            if (ok) for (String n : m.group(1).split("\\.")) if (Integer.parseInt(n) > 255) ok = false;
            if (!ok) return who + ": địa chỉ camera phải là IP, ví dụ 192.168.1.64, hoặc 192.168.1.64/2 nếu một IP có nhiều camera";
            if (plc.contains(m.group(1))) return who + ": địa chỉ camera trùng với địa chỉ bộ điều khiển";
            for (Map.Entry<String, String> e : used.entrySet()) {
                boolean sameIp = e.getKey().split("/")[0].equals(m.group(1));
                // Một IP dùng cho hai khoang chỉ được khi cả hai đều ghi kênh, và kênh khác nhau.
                if (sameIp && (e.getKey().equals(a) || !e.getKey().contains("/") || m.group(2) == null))
                    return who + ": camera trùng với " + e.getValue() + ". Mỗi camera chỉ được gắn với một khoang";
            }
            used.put(a, who);
        }
        return null;
    }
}
