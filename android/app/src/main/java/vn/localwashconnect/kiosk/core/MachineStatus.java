package vn.localwashconnect.kiosk.core;

import org.json.JSONException;
import org.json.JSONObject;

/** Trạng thái máy rửa đã chuẩn hóa, dùng chung cho mọi driver. */
public final class MachineStatus {
    // Mã STATE theo bảng thanh ghi chuẩn Washconnect (30001)
    public static final int READY = 0, WAITING_POSITION = 1, WASHING = 2, DONE = 3, FAULT = 4, MAINTENANCE = 5, ESTOP = 6;

    public final boolean online;
    public final int state;          // -1 khi offline
    /** Số thứ tự công đoạn máy đang chạy trong kế hoạch kiosk đã gửi (1..N), 0 nếu máy không báo. */
    public final int step;
    public final int remainingS;
    public final int position;       // 0 chưa có xe, 1 tiến lên, 2 dừng đúng, 3 lùi lại
    public final int errorCode;
    public final int ackSeq;
    public final int washCounter;    // -1 nếu máy không có bộ đếm
    /** Mã chức năng tự rửa đang bật (xem Functions), 0 nếu không bật gì. */
    public final int function;
    /** Bộ đếm xung của máy nhận tiền giấy (cộng dồn, quay vòng ở 65536), -1 nếu không có. */
    public final int cashPulses;
    /** Bộ đếm số lần bấm nút Bắt đầu và nút Tạm dừng tại khoang (quay vòng ở 65536), -1 nếu không có (BTN-01). */
    public final int startPresses, pausePresses;
    public final String offlineReason;

    public MachineStatus(boolean online, int state, int step, int remainingS, int position, int errorCode,
                         int ackSeq, int washCounter, int function, int cashPulses, String offlineReason) {
        this(online, state, step, remainingS, position, errorCode, ackSeq, washCounter, function, cashPulses, -1, -1, offlineReason);
    }

    public MachineStatus(boolean online, int state, int step, int remainingS, int position, int errorCode,
                         int ackSeq, int washCounter, int function, int cashPulses, int startPresses, int pausePresses, String offlineReason) {
        this.online = online; this.state = online ? state : -1; this.step = step; this.remainingS = remainingS;
        this.position = position; this.errorCode = errorCode; this.ackSeq = ackSeq; this.washCounter = washCounter;
        this.function = function; this.cashPulses = cashPulses; this.startPresses = startPresses; this.pausePresses = pausePresses;
        this.offlineReason = offlineReason;
    }

    public static MachineStatus offline(String reason) {
        return new MachineStatus(false, -1, 0, 0, 0, 0, 0, -1, 0, -1, reason);
    }

    public MachineStatus asOffline(String reason) {
        return new MachineStatus(false, -1, step, remainingS, position, errorCode, ackSeq, washCounter, function, cashPulses, startPresses, pausePresses, reason);
    }

    public String stateName() {
        if (!online) return "offline";
        switch (state) {
            case READY: return "ready";
            case WAITING_POSITION: return "positioning";
            case WASHING: return "washing";
            case DONE: return "completed";
            case FAULT: return "error";
            case MAINTENANCE: return "maintenance";
            case ESTOP: return "estop";
            default: return "unknown";
        }
    }

    /** Giá trị machineState gửi trong heartbeat (theo hợp đồng API). */
    public String heartbeatState() {
        return online ? stateName() : "plc_offline";
    }

    public JSONObject toJson() {
        JSONObject o = new JSONObject();
        try {
            o.put("online", online).put("state", stateName()).put("stateCode", state).put("step", step)
             .put("remainingS", remainingS).put("position", position).put("errorCode", errorCode)
             .put("ackSeq", ackSeq).put("washCounter", washCounter).put("function", Functions.name(function));
            if (offlineReason != null) o.put("offlineReason", offlineReason);
        } catch (JSONException ignored) { }
        return o;
    }

    public boolean sameAs(MachineStatus o) {
        return o != null && online == o.online && state == o.state && step == o.step && remainingS == o.remainingS
            && position == o.position && errorCode == o.errorCode && ackSeq == o.ackSeq && washCounter == o.washCounter
            && function == o.function && cashPulses == o.cashPulses && startPresses == o.startPresses && pausePresses == o.pausePresses;
    }
}
