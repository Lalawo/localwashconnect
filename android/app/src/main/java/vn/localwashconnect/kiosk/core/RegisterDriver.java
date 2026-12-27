package vn.localwashconnect.kiosk.core;

import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Driver dùng bảng thanh ghi chuẩn Washconnect (docs/BANG-THANH-GHI-PLC.md).
 * Chạy được với PLC thật (qua ModbusTcpClient) và PLC giả lập (PlcSimulator).
 *
 * Holding (kiosk ghi): 40001 CMD, 40002 PROGRAM_ID (hoặc mã chức năng), 40003 OPTIONS (hoặc số giây tối đa),
 *                      40004 SESSION_SEQ, 40005 HEARTBEAT_KIOSK, 40006 CASH_ENABLE,
 *                      40011 PLAN_COUNT, 40012.. từng cặp (mã chức năng, số giây) của kế hoạch công đoạn
 * Input (kiosk đọc):   30001 STATE, 30002 STAGE_INDEX, 30003 REMAINING_S, 30004 POSITION, 30005 ERROR_CODE,
 *                      30006 ACK_SEQ, 30007 HEARTBEAT_PLC, 30008 ACTIVE_FUNCTION, 30009 FUNCTION_REMAINING_S,
 *                      30010 WASH_COUNTER, 30011 CASH_PULSES, 30012 START_PRESSES, 30013 PAUSE_PRESSES (nút bấm tại khoang),
 *                      30014 BAY_CODE (số khoang của tủ, đọc riêng mỗi 5 giây, 0 hoặc không có = không kiểm tra)
 */
public class RegisterDriver implements MachineDriver {
    public static final int CMD_NONE = 0, CMD_START = 1, CMD_SOFT_STOP = 2, CMD_RESET_FAULT = 3, CMD_SET_FUNCTION = 4;
    static final int HR_CMD = 0, HR_HEARTBEAT = 4, HR_CASH_ENABLE = 5, HR_PLAN = 10, HR_COUNT = 40;
    /** Số công đoạn tối đa trong một kế hoạch gửi cho PLC. */
    public static final int PLAN_MAX = 12;
    static final int IR_COUNT = 13, IR_ACK = 5, IR_HB_PLC = 6, IR_FUNCTION = 7, IR_FUNCTION_LEFT = 8, IR_COUNTERS = 9, IR_CASH = 10, IR_START = 11, IR_PAUSE = 12, IR_BAY_CODE = 13;

    private final RegisterIo io;
    private final String name;
    private final int pollMs, ackTimeoutMs, plcHbTimeoutMs;
    private final KioskLog log;
    private final boolean cash;
    private ScheduledExecutorService exec;
    private volatile MachineStatus status = MachineStatus.offline("Đang kết nối");
    private Listener listener;
    private int kioskHb = 0;
    private int lastPlcHb = -1;
    private long lastPlcHbChange = System.currentTimeMillis();
    private volatile int bayCode = 0;
    private final Object cmdLock = new Object();

    public RegisterDriver(String name, RegisterIo io, int pollMs, int ackTimeoutMs, int plcHbTimeoutMs, KioskLog log) {
        this(name, io, pollMs, ackTimeoutMs, plcHbTimeoutMs, log, false);
    }

    /** cashAcceptor = true khi có máy nhận tiền giấy nối vào PLC (xung đếm ở 30011, cho phép nhận ở 40006). */
    public RegisterDriver(String name, RegisterIo io, int pollMs, int ackTimeoutMs, int plcHbTimeoutMs, KioskLog log, boolean cashAcceptor) {
        this.name = name; this.io = io; this.pollMs = pollMs; this.ackTimeoutMs = ackTimeoutMs;
        this.plcHbTimeoutMs = plcHbTimeoutMs; this.log = log; this.cash = cashAcceptor;
    }

    @Override public String name() { return name; }
    @Override public int bayCode() { return bayCode; }

    /** Đọc riêng và bỏ qua lỗi: bộ điều khiển đời trước không có thanh ghi 30014 thì mọi thứ khác vẫn chạy. */
    private void readBayCode() {
        if (!status.online) return;
        try { bayCode = io.readInputRegisters(IR_BAY_CODE, 1)[0]; } catch (Exception e) { bayCode = 0; }
    }
    @Override public MachineStatus status() { return status; }

    @Override public void start(Listener l) {
        this.listener = l;
        exec = Executors.newScheduledThreadPool(2, r -> { Thread t = new Thread(r, "plc-" + name); t.setDaemon(true); return t; });
        exec.scheduleWithFixedDelay(this::poll, 0, pollMs, TimeUnit.MILLISECONDS);
        exec.scheduleWithFixedDelay(this::readBayCode, 500, 5000, TimeUnit.MILLISECONDS);
        exec.scheduleWithFixedDelay(() -> {
            kioskHb = (kioskHb + 1) & 0xffff;
            try { io.writeHoldingRegisters(HR_HEARTBEAT, new int[]{kioskHb}); } catch (Exception ignored) { }
        }, 1000, 1000, TimeUnit.MILLISECONDS);
    }

    @Override public void stop() {
        if (exec != null) exec.shutdownNow();
        io.close();
    }

    void poll() {
        MachineStatus next;
        try {
            int[] r = io.readInputRegisters(0, IR_COUNT);
            long now = System.currentTimeMillis();
            if (r[IR_HB_PLC] != lastPlcHb) { lastPlcHb = r[IR_HB_PLC]; lastPlcHbChange = now; }
            boolean hbOk = now - lastPlcHbChange < plcHbTimeoutMs;
            next = new MachineStatus(true, r[0], r[1], r[2], r[3], r[4], r[IR_ACK], r[IR_COUNTERS], r[IR_FUNCTION],
                cash ? r[IR_CASH] : -1, r[IR_START], r[IR_PAUSE], null);
            if (!hbOk) next = next.asOffline("PLC không tăng heartbeat (30007)");
        } catch (Exception e) {
            next = status.asOffline("Mất kết nối PLC: " + e.getMessage());
        }
        boolean changed = !next.sameAs(status);
        status = next;
        if (changed && listener != null) listener.onStatus(next);
    }

    /** Ghi lệnh rồi chờ ACK_SEQ == seq. Không gửi lại mù khi hết giờ. */
    void sendCommand(int cmd, int arg1, int arg2, int seq) throws Exception {
        if (seq <= 0) throw new IllegalArgumentException("Thiếu SESSION_SEQ");
        synchronized (cmdLock) {
            io.writeHoldingRegisters(HR_CMD, new int[]{cmd, arg1, arg2, seq});
            long deadline = System.currentTimeMillis() + ackTimeoutMs;
            boolean acked = false;
            while (System.currentTimeMillis() < deadline) {
                Thread.sleep(Math.min(150, pollMs));
                try {
                    if (io.readInputRegisters(IR_ACK, 1)[0] == seq) { acked = true; break; }
                } catch (Exception ignored) { }
            }
            // Trả CMD về 0 dù có ACK hay không, để PLC không xử lý lại
            try { io.writeHoldingRegisters(HR_CMD, new int[]{CMD_NONE}); } catch (Exception ignored) { }
            if (!acked) throw new Exception("PLC không xác nhận lệnh " + cmd + " (seq " + seq + ") trong " + ackTimeoutMs + " ms");
            log.info("PLC đã nhận lệnh " + cmd + " seq=" + seq);
        }
        poll();
    }

    @Override public void startProgram(int programId, int optionsMask, int seq, int expectedDurationS, int[][] plan) throws Exception {
        // Ghi kế hoạch công đoạn TRƯỚC lệnh chạy. Không có kế hoạch thì ghi 0 để PLC dùng chương trình có sẵn.
        int n = plan == null ? 0 : Math.min(plan.length, PLAN_MAX);
        int[] regs = new int[1 + n * 2];
        regs[0] = n;
        for (int i = 0; i < n; i++) {
            regs[1 + i * 2] = plan[i][0] & 0xffff;
            regs[2 + i * 2] = Math.max(0, Math.min(65535, plan[i][1]));
        }
        synchronized (cmdLock) { io.writeHoldingRegisters(HR_PLAN, regs); }
        sendCommand(CMD_START, programId, optionsMask, seq);
    }
    @Override public void softStop(int seq) throws Exception { sendCommand(CMD_SOFT_STOP, 0, 0, seq); }
    @Override public void resetFault(int seq) throws Exception { sendCommand(CMD_RESET_FAULT, 0, 0, seq); }

    @Override public void setFunction(String function, int maxSeconds, int seq) throws Exception {
        int code = Functions.code(function);
        if (function != null && code == 0) throw new Exception("Kiosk không biết chức năng " + function);
        sendCommand(CMD_SET_FUNCTION, code, code == 0 ? 0 : Math.max(1, Math.min(65535, maxSeconds)), seq);
    }

    @Override public boolean supportsFunction(String function) { return Functions.known(function); }
    @Override public boolean supportsCash() { return cash; }

    @Override public void setCashEnabled(boolean on) throws Exception {
        if (!cash) return;
        synchronized (cmdLock) { io.writeHoldingRegisters(HR_CASH_ENABLE, new int[]{on ? 1 : 0}); }
    }
}
