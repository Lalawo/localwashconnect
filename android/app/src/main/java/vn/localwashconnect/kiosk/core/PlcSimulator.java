package vn.localwashconnect.kiosk.core;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * PLC giả lập theo bảng thanh ghi chuẩn, để chạy thử kiosk khi chưa có máy rửa thật.
 * Dùng với RegisterDriver qua giao diện RegisterIo. Có thể tạo lỗi giả để kiểm tra luồng xử lý.
 *
 * Giả lập cả ba phần của bảng thanh ghi: máy rửa tự động (chạy theo kế hoạch công đoạn kiosk gửi),
 * các chức năng của khoang tự rửa (nước, xà phòng..., tự tắt khi hết số giây tối đa), và máy nhận tiền giấy.
 */
public final class PlcSimulator implements RegisterIo {
    /** Chương trình có sẵn của máy, chỉ dùng khi kiosk không gửi kế hoạch (máy chủ đời cũ): số giây từng bước. */
    private static final int[][] PROGRAMS = {
        {40, 60, 30, 40},
        {40, 30, 70, 30, 50},
        {40, 30, 80, 30, 30, 60},
        {50, 40, 90, 40, 40, 70},
    };
    /** Mỗi xung của máy nhận tiền giả lập ứng với ngần này đồng. */
    public static final int PULSE_VND = 10000;

    private final double speed;
    /** Tốc độ riêng cho giai đoạn xe vào vị trí, để khách kịp đọc hướng dẫn Tiến/Dừng khi chạy thử. */
    private final double positioningSpeed;
    private final int[] hr = new int[RegisterDriver.HR_COUNT];
    private final int[] ir = new int[RegisterDriver.IR_COUNT + 1];
    private int lastSeq = 0;
    private double phaseT = 0, hbT = 0;
    private int[] plan = PROGRAMS[0];          // số giây từng công đoạn
    private int[][] receivedPlan = new int[0][];
    private boolean estop = false;
    private boolean carNeverArrives = false;
    /** false: giả một máy không báo công đoạn đang chạy (thanh ghi STAGE_INDEX luôn 0), như máy chỉ có nút bấm. */
    private volatile boolean reportsStage = true;
    /** true: rửa xong thì xe đứng yên trong khoang, máy giữ HOÀN TẤT tới khi gọi carLeaves(). */
    private volatile boolean holdDone = false;
    private int washes = 0;
    private long lastTick = System.currentTimeMillis();
    // Khoang tự rửa
    private int activeFn = 0;
    private double fnLeftS = 0;
    private int lastKioskHb = 0;
    private double kioskHbAge = 0;
    private final List<String> functionLog = Collections.synchronizedList(new ArrayList<>());
    // Máy nhận tiền giấy
    private int cashPulses = 0;

    public PlcSimulator(double speed) { this(speed, speed); }

    public PlcSimulator(double speed, double positioningSpeed) {
        this.speed = speed; this.positioningSpeed = positioningSpeed; ir[0] = MachineStatus.READY;
    }

    private synchronized void advance() {
        long now = System.currentTimeMillis();
        tick(now - lastTick);
        lastTick = now;
    }

    @Override public synchronized int[] readInputRegisters(int offset, int count) {
        advance();
        int[] r = new int[count];
        System.arraycopy(ir, offset, r, 0, count);
        return r;
    }

    @Override public synchronized void writeHoldingRegisters(int offset, int[] values) {
        advance();
        for (int i = 0; i < values.length; i++) hr[offset + i] = values[i] & 0xffff;
        processCommand();
    }

    @Override public void close() { }

    // ===== Điều khiển thử nghiệm (menu nhân viên ở chế độ thử, và kiểm thử) =====
    public synchronized void injectFault(int code) { setState(MachineStatus.FAULT); ir[4] = code; functionOff("FAULT"); }
    public synchronized void setEstop(boolean on) {
        estop = on;
        if (on) { setState(MachineStatus.ESTOP); ir[4] = 900; functionOff("ESTOP"); }
    }
    public synchronized void setCarNeverArrives(boolean v) { carNeverArrives = v; }
    public void setReportsStage(boolean v) { reportsStage = v; }
    public void setHoldDone(boolean v) { holdDone = v; }
    /** Xe đang đứng trong khoang sau khi rửa xong lái ra: máy về SẴN SÀNG. */
    public synchronized void carLeaves() {
        holdDone = false;
        if (ir[0] == MachineStatus.DONE) { ir[3] = 0; setState(MachineStatus.READY); }
    }

    /** Khách đút một tờ tiền. Trả false nếu khe đang khóa (máy trả lại tờ tiền). */
    public synchronized boolean insertNote(int amountVnd) {
        if (hr[RegisterDriver.HR_CASH_ENABLE] != 1) return false;
        forcePulses(amountVnd / PULSE_VND);
        return true;
    }
    /** Xung đến dù khe đang khóa (đấu sai hoặc máy nhận tiền không có chân khóa). */
    public synchronized void forcePulses(int n) {
        cashPulses = (cashPulses + n) & 0xffff;
        ir[RegisterDriver.IR_CASH] = cashPulses;
    }
    /** Khách bấm nút Bắt đầu / Tiếp tục, hoặc nút Tạm dừng, gắn tại khoang. */
    public synchronized void pressStart() { ir[RegisterDriver.IR_START] = (ir[RegisterDriver.IR_START] + 1) & 0xffff; }
    public synchronized void pressPause() { ir[RegisterDriver.IR_PAUSE] = (ir[RegisterDriver.IR_PAUSE] + 1) & 0xffff; }
    /** PLC mất điện rồi bật lại: các bộ đếm nút về 0. */
    public synchronized void resetButtons() { ir[RegisterDriver.IR_START] = 0; ir[RegisterDriver.IR_PAUSE] = 0; }
    /** Số khoang ghi trong bộ điều khiển (30014). */
    public synchronized void setBayCode(int n) { ir[RegisterDriver.IR_BAY_CODE] = n; }
    public synchronized boolean cashEnabled() { return hr[RegisterDriver.HR_CASH_ENABLE] == 1; }

    /** Nhật ký bật/tắt chức năng tự rửa, ví dụ [WATER, OFF, FOAM, OFF]. */
    public List<String> functionLog() { synchronized (functionLog) { return new ArrayList<>(functionLog); } }
    public synchronized String activeFunction() { return Functions.name(activeFn); }
    /** Kế hoạch công đoạn kiosk gửi ở lệnh chạy gần nhất: từng cặp {mã chức năng, số giây}. */
    public synchronized int[][] receivedPlan() { return receivedPlan; }

    private void setState(int s) { ir[0] = s; phaseT = 0; }

    private void functionOff(String why) {
        if (activeFn != 0) functionLog.add("OFF");
        activeFn = 0; fnLeftS = 0;
        ir[RegisterDriver.IR_FUNCTION] = 0; ir[RegisterDriver.IR_FUNCTION_LEFT] = 0;
    }

    private void processCommand() {
        int cmd = hr[0], seq = hr[3];
        if (cmd == RegisterDriver.CMD_NONE || seq == lastSeq) return;
        int st = ir[0];
        if (cmd == RegisterDriver.CMD_START) {
            if (st != MachineStatus.READY || estop || activeFn != 0) return; // từ chối: không ACK
            int n = Math.min(hr[RegisterDriver.HR_PLAN], RegisterDriver.PLAN_MAX);
            if (n > 0) {
                plan = new int[n];
                receivedPlan = new int[n][];
                for (int i = 0; i < n; i++) {
                    int fn = hr[RegisterDriver.HR_PLAN + 1 + i * 2], sec = hr[RegisterDriver.HR_PLAN + 2 + i * 2];
                    receivedPlan[i] = new int[]{fn, sec};
                    plan[i] = Math.max(1, sec);
                }
                // Tùy chọn của gói (bit ở 40003) do máy tự làm thêm trong công đoạn đầu và cuối.
                if ((hr[2] & 1) != 0) plan[0] += 40;
                if ((hr[2] & 2) != 0) plan[n - 1] += 30;
            } else {
                int p = hr[1];
                plan = PROGRAMS[(p >= 1 && p <= PROGRAMS.length) ? p - 1 : 0].clone();
                receivedPlan = new int[0][];
                if ((hr[2] & 1) != 0) plan[0] += 40;                 // rửa gầm
                if ((hr[2] & 2) != 0) plan[plan.length - 1] += 30;   // sấy kỹ
            }
            ir[4] = 0; ir[3] = 0;
            setState(MachineStatus.WAITING_POSITION);
        } else if (cmd == RegisterDriver.CMD_SOFT_STOP) {
            if (st == MachineStatus.WASHING) finishWash();
            else if (st == MachineStatus.WAITING_POSITION) { ir[3] = 0; setState(MachineStatus.READY); }
        } else if (cmd == RegisterDriver.CMD_RESET_FAULT) {
            if (st == MachineStatus.FAULT || (st == MachineStatus.ESTOP && !estop)) { ir[4] = 0; ir[3] = 0; setState(MachineStatus.READY); }
        } else if (cmd == RegisterDriver.CMD_SET_FUNCTION) {
            int fn = hr[1];
            if (fn == 0) functionOff("CMD");
            else {
                // Chỉ bật khi máy rửa tự động đang đứng yên và không có lỗi; từ chối thì không ACK.
                if (st != MachineStatus.READY || estop || Functions.name(fn) == null) return;
                if (activeFn != fn) { if (activeFn != 0) functionLog.add("OFF"); functionLog.add(Functions.name(fn)); }
                activeFn = fn;
                fnLeftS = Math.max(1, hr[2]);
                ir[RegisterDriver.IR_FUNCTION] = fn;
            }
        }
        lastSeq = seq;
        ir[RegisterDriver.IR_ACK] = seq;
    }

    private void finishWash() { washes++; ir[1] = 0; ir[2] = 0; setState(MachineStatus.DONE); }

    private void tick(long dtMs) {
        double dt = dtMs / 1000.0;
        hbT += dt;
        if (hbT >= 1) { hbT = 0; ir[RegisterDriver.IR_HB_PLC] = (ir[RegisterDriver.IR_HB_PLC] + 1) & 0xffff; }
        if (hr[RegisterDriver.HR_HEARTBEAT] != lastKioskHb) { lastKioskHb = hr[RegisterDriver.HR_HEARTBEAT]; kioskHbAge = 0; }
        else kioskHbAge += dt;

        // Khoang tự rửa: tự tắt khi hết số giây tối đa, hoặc khi kiosk im lặng quá 10 giây (an toàn).
        if (activeFn != 0) {
            fnLeftS -= dt;
            if (fnLeftS <= 0 || kioskHbAge > 10) functionOff("AUTO");
            else ir[RegisterDriver.IR_FUNCTION_LEFT] = (int) Math.ceil(fnLeftS);
        }

        int st = ir[0];
        phaseT += dt * (st == MachineStatus.WAITING_POSITION ? positioningSpeed : speed);
        if (st == MachineStatus.WAITING_POSITION && !carNeverArrives) {
            if (phaseT > 3) ir[3] = 1;
            if (phaseT > 7) ir[3] = 2;
            if (phaseT > 9) setState(MachineStatus.WASHING);
        } else if (st == MachineStatus.WASHING) {
            double t = phaseT, total = 0;
            int index = plan.length;
            for (int s : plan) total += s;
            for (int i = 0; i < plan.length; i++) { if (t < plan[i]) { index = i + 1; break; } t -= plan[i]; }
            if (phaseT >= total) { finishWash(); return; }
            ir[1] = reportsStage ? index : 0;
            ir[2] = (int) Math.ceil(total - phaseT);
        } else if (st == MachineStatus.DONE && phaseT > 8 && !holdDone) {
            ir[3] = 0; setState(MachineStatus.READY);
        }
        ir[RegisterDriver.IR_COUNTERS] = washes & 0xffff;
    }
}
