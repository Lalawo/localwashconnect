package vn.localwashconnect.kiosk.core;

/**
 * PLC giả lập theo bảng thanh ghi chuẩn, để chạy thử kiosk khi chưa có máy rửa thật.
 * Dùng với RegisterDriver qua giao diện RegisterIo. Có thể tạo lỗi giả để kiểm tra luồng xử lý.
 */
public final class PlcSimulator implements RegisterIo {
    private static final int[][][] PROGRAMS = {
        {{1, 40}, {3, 60}, {4, 30}, {6, 40}},
        {{1, 40}, {2, 30}, {3, 70}, {4, 30}, {6, 50}},
        {{1, 40}, {2, 30}, {3, 80}, {4, 30}, {5, 30}, {6, 60}},
        {{1, 50}, {2, 40}, {3, 90}, {4, 40}, {5, 40}, {6, 70}},
    };

    private final double speed;
    /** Tốc độ riêng cho giai đoạn xe vào vị trí, để khách kịp đọc hướng dẫn Tiến/Dừng khi chạy thử. */
    private final double positioningSpeed;
    private final int[] hr = new int[8];
    private final int[] ir = new int[RegisterDriver.IR_COUNT];
    private int lastSeq = 0;
    private double phaseT = 0, hbT = 0;
    private int[][] plan = PROGRAMS[0];
    private boolean estop = false;
    private boolean carNeverArrives = false;
    private int washes = 0;
    private long lastTick = System.currentTimeMillis();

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

    // ===== Điều khiển thử nghiệm (menu nhân viên ở chế độ thử) =====
    public synchronized void injectFault(int code) { setState(MachineStatus.FAULT); ir[4] = code; }
    public synchronized void setEstop(boolean on) {
        estop = on;
        if (on) { setState(MachineStatus.ESTOP); ir[4] = 900; }
    }
    public synchronized void setCarNeverArrives(boolean v) { carNeverArrives = v; }

    private void setState(int s) { ir[0] = s; phaseT = 0; }

    private void processCommand() {
        int cmd = hr[0], seq = hr[3];
        if (cmd == RegisterDriver.CMD_NONE || seq == lastSeq) return;
        int st = ir[0];
        if (cmd == RegisterDriver.CMD_START) {
            if (st != MachineStatus.READY || estop) return; // từ chối: không ACK
            int p = hr[1];
            plan = PROGRAMS[(p >= 1 && p <= PROGRAMS.length) ? p - 1 : 0];
            if ((hr[2] & 1) != 0) { // rửa gầm
                int[][] n = new int[plan.length + 1][];
                n[0] = plan[0]; n[1] = new int[]{7, 40};
                System.arraycopy(plan, 1, n, 2, plan.length - 1);
                plan = n;
            }
            ir[4] = 0; ir[3] = 0;
            setState(MachineStatus.WAITING_POSITION);
        } else if (cmd == RegisterDriver.CMD_SOFT_STOP) {
            if (st == MachineStatus.WASHING) finishWash();
            else if (st == MachineStatus.WAITING_POSITION) { ir[3] = 0; setState(MachineStatus.READY); }
        } else if (cmd == RegisterDriver.CMD_RESET_FAULT) {
            if (st == MachineStatus.FAULT || (st == MachineStatus.ESTOP && !estop)) { ir[4] = 0; ir[3] = 0; setState(MachineStatus.READY); }
        }
        lastSeq = seq;
        ir[RegisterDriver.IR_ACK] = seq;
    }

    private void finishWash() { washes++; ir[1] = 0; ir[2] = 0; setState(MachineStatus.DONE); }

    private void tick(long dtMs) {
        hbT += dtMs / 1000.0;
        if (hbT >= 1) { hbT = 0; ir[RegisterDriver.IR_HB_PLC] = (ir[RegisterDriver.IR_HB_PLC] + 1) & 0xffff; }
        int st = ir[0];
        phaseT += dtMs / 1000.0 * (st == MachineStatus.WAITING_POSITION ? positioningSpeed : speed);
        if (st == MachineStatus.WAITING_POSITION && !carNeverArrives) {
            if (phaseT > 3) ir[3] = 1;
            if (phaseT > 7) ir[3] = 2;
            if (phaseT > 9) setState(MachineStatus.WASHING);
        } else if (st == MachineStatus.WASHING) {
            double t = phaseT, total = 0;
            int step = 0;
            for (int[] s : plan) total += s[1];
            for (int[] s : plan) { if (t < s[1]) { step = s[0]; break; } t -= s[1]; }
            if (phaseT >= total) { finishWash(); return; }
            ir[1] = step;
            ir[2] = (int) Math.ceil(total - phaseT);
        } else if (st == MachineStatus.DONE && phaseT > 8) {
            ir[3] = 0; setState(MachineStatus.READY);
        }
        ir[RegisterDriver.IR_COUNTERS] = washes & 0xffff;
    }
}
