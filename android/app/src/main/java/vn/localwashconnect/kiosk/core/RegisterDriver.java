package vn.localwashconnect.kiosk.core;

import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Driver dùng bảng thanh ghi chuẩn Washconnect (docs/BANG-THANH-GHI-PLC.md).
 * Chạy được với PLC thật (qua ModbusTcpClient) và PLC giả lập (PlcSimulator).
 *
 * Holding (kiosk ghi): 40001 CMD, 40002 PROGRAM_ID, 40003 OPTIONS, 40004 SESSION_SEQ, 40005 HEARTBEAT_KIOSK
 * Input (kiosk đọc):   30001 STATE, 30002 STEP, 30003 REMAINING_S, 30004 POSITION, 30005 ERROR_CODE,
 *                      30006 ACK_SEQ, 30007 HEARTBEAT_PLC, 30010.. COUNTERS
 */
public class RegisterDriver implements MachineDriver {
    public static final int CMD_NONE = 0, CMD_START = 1, CMD_SOFT_STOP = 2, CMD_RESET_FAULT = 3;
    static final int HR_CMD = 0, HR_HEARTBEAT = 4;
    static final int IR_COUNT = 13, IR_ACK = 5, IR_HB_PLC = 6, IR_COUNTERS = 9;

    private final RegisterIo io;
    private final String name;
    private final int pollMs, ackTimeoutMs, plcHbTimeoutMs;
    private final KioskLog log;
    private ScheduledExecutorService exec;
    private volatile MachineStatus status = MachineStatus.offline("Đang kết nối");
    private Listener listener;
    private int kioskHb = 0;
    private int lastPlcHb = -1;
    private long lastPlcHbChange = System.currentTimeMillis();
    private final Object cmdLock = new Object();

    public RegisterDriver(String name, RegisterIo io, int pollMs, int ackTimeoutMs, int plcHbTimeoutMs, KioskLog log) {
        this.name = name; this.io = io; this.pollMs = pollMs; this.ackTimeoutMs = ackTimeoutMs;
        this.plcHbTimeoutMs = plcHbTimeoutMs; this.log = log;
    }

    @Override public String name() { return name; }
    @Override public MachineStatus status() { return status; }

    @Override public void start(Listener l) {
        this.listener = l;
        exec = Executors.newScheduledThreadPool(2, r -> { Thread t = new Thread(r, "plc-" + name); t.setDaemon(true); return t; });
        exec.scheduleWithFixedDelay(this::poll, 0, pollMs, TimeUnit.MILLISECONDS);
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
            next = new MachineStatus(true, r[0], r[1], r[2], r[3], r[4], r[IR_ACK], r[IR_COUNTERS], null);
            if (!hbOk) next = next.asOffline("PLC không tăng heartbeat (30007)");
        } catch (Exception e) {
            next = status.asOffline("Mất kết nối PLC: " + e.getMessage());
        }
        boolean changed = !next.sameAs(status);
        status = next;
        if (changed && listener != null) listener.onStatus(next);
    }

    /** Ghi lệnh rồi chờ ACK_SEQ == seq. Không gửi lại mù khi hết giờ. */
    void sendCommand(int cmd, int programId, int options, int seq) throws Exception {
        if (seq <= 0) throw new IllegalArgumentException("Thiếu SESSION_SEQ");
        synchronized (cmdLock) {
            io.writeHoldingRegisters(HR_CMD, new int[]{cmd, programId, options, seq});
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

    @Override public void startProgram(int programId, int optionsMask, int seq, int expectedDurationS) throws Exception {
        sendCommand(CMD_START, programId, optionsMask, seq);
    }
    @Override public void softStop(int seq) throws Exception { sendCommand(CMD_SOFT_STOP, 0, 0, seq); }
    @Override public void resetFault(int seq) throws Exception { sendCommand(CMD_RESET_FAULT, 0, 0, seq); }
}
