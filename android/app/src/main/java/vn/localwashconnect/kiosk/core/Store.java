package vn.localwashconnect.kiosk.core;

import org.json.JSONObject;
import java.util.List;

/**
 * Lưu trữ bền vững trên thiết bị. Bản Android dùng SQLite; bản kiểm thử dùng bộ nhớ.
 * Mọi chuyển trạng thái phiên được ghi TRƯỚC khi thực hiện, để sau mất điện biết phiên dở ở đâu.
 */
public interface Store {
    String getString(String key, String def);
    void putString(String key, String value);

    /** Số thứ tự lệnh gửi PLC 1..65535, lưu bền để không trùng sau khi khởi động lại. */
    int nextSeq();

    void saveSession(String id, String state, JSONObject data, boolean closed, String note);
    /** Phiên chưa đóng gần nhất (null nếu không có). Trả {id, state, data}. */
    JSONObject openSession();
    List<JSONObject> recentSessions(int limit);

    void enqueueEvent(String eventId, JSONObject event);
    List<JSONObject> pendingEvents(int limit);
    int outboxCount();
    void removeEvent(String eventId);

    void audit(String kind, String detail);
    List<String> recentAudit(int limit);
}
