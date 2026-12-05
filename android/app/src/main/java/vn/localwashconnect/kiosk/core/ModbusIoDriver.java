package vn.localwashconnect.kiosk.core;

import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Driver cho máy rửa CHỈ có nút bấm / tiếp điểm khô (PLC của hãng không có Modbus).
 * Kiosk nói chuyện với một module I/O Modbus TCP (ví dụ ADAM-6050, ioLogik E1212):
 *  - Relay (coil): mỗi chương trình rửa một relay; đóng 1 xung = "bấm nút chạy chương trình N".
 *  - Ngõ vào số: máy đang chạy, máy lỗi, (tùy chọn) xe đúng vị trí, dừng khẩn.
 * Máy không báo bước rửa, nên thời gian còn lại được ước lượng theo thời lượng gói.
 */
public final class ModbusIoDriver implements MachineDriver {
    public static final class Config {
        public String host = "192.168.1.20";
        public int port = 502, unitId = 1, pollMs = 300, pulseMs = 600;
        public Map<Integer, Integer> programCoils; // programId -> số relay (bắt đầu từ 0)
        public int stopCoil = -1, resetCoil = -1;
        public int inRunning = 0, inFault = 1, inPosition = -1, inEstop = -1;
        public int startTimeoutS = 300, doneHoldS = 8;
    }

    private final Config cfg;
    private final ModbusTcpClient client;
    private final KioskLog log;
    private ScheduledExecutorService exec;
    private Listener listener;
    private volatile MachineStatus status = MachineStatus.offline("Đang kết nối");
    private int code = MachineStatus.READY;
    private long phaseStart = System.currentTimeMillis();
    private int expectedS = 0, ackSeq = 0, washes = 0;

    public ModbusIoDriver(Config cfg, KioskLog log) {
        this.cfg = cfg; this.log = log;
        this.client = new ModbusTcpClient(cfg.host, cfg.port, cfg.unitId, 1500);
    }

    @Override public String name() { return "modbus-io"; }
    @Override public MachineStatus status() { return status; }

    @Override public void start(Listener l) {
        listener = l;
        exec = Executors.newSingleThreadScheduledExecutor(r -> { Thread t = new Thread(r, "modbus-io"); t.setDaemon(true); return t; });
        exec.scheduleWithFixedDelay(this::poll, 0, cfg.pollMs, TimeUnit.MILLISECONDS);
    }
    @Override public void stop() { if (exec != null) exec.shutdownNow(); client.close(); }

    private void set(int c) { if (code != c) { code = c; phaseStart = System.currentTimeMillis(); } }

    private synchronized void poll() {
        MachineStatus next;
        try {
            int n = Math.max(Math.max(cfg.inRunning, cfg.inFault), Math.max(cfg.inPosition, cfg.inEstop)) + 1;
            boolean[] di = client.readDiscreteInputs(0, n);
            boolean running = cfg.inRunning >= 0 && di[cfg.inRunning];
            boolean fault = cfg.inFault >= 0 && di[cfg.inFault];
            boolean estop = cfg.inEstop >= 0 && di[cfg.inEstop];
            Boolean inPos = cfg.inPosition >= 0 ? di[cfg.inPosition] : null;
            double elapsed = (System.currentTimeMillis() - phaseStart) / 1000.0;

            if (estop) set(MachineStatus.ESTOP);
            else if (fault) set(MachineStatus.FAULT);
            else if (code == MachineStatus.ESTOP || code == MachineStatus.FAULT) { /* chờ nhân viên reset */ }
            else if (code == MachineStatus.WAITING_POSITION) {
                if (running) set(MachineStatus.WASHING);
                else if (elapsed > cfg.startTimeoutS) set(MachineStatus.READY);
            } else if (code == MachineStatus.WASHING) {
                if (!running) { washes++; set(MachineStatus.DONE); }
            } else if (code == MachineStatus.DONE) {
                if (elapsed > cfg.doneHoldS) set(MachineStatus.READY);
            } else if (running) set(MachineStatus.WASHING); // có người bấm tay tại tủ

            int remaining = code == MachineStatus.WASHING
                ? Math.max(0, (int) Math.round(expectedS - (System.currentTimeMillis() - phaseStart) / 1000.0)) : 0;
            int pos = inPos == null ? 0 : (inPos ? 2 : 1);
            next = new MachineStatus(true, code, 0, remaining, pos, estop ? 900 : (fault ? 100 : 0), ackSeq, washes, null);
        } catch (Exception e) {
            next = status.asOffline("Mất kết nối module I/O: " + e.getMessage());
        }
        boolean changed = !next.sameAs(status);
        status = next;
        if (changed && listener != null) listener.onStatus(next);
    }

    private void pulse(int coil) throws Exception {
        client.writeCoil(coil, true);
        Thread.sleep(cfg.pulseMs);
        client.writeCoil(coil, false);
    }

    @Override public synchronized void startProgram(int programId, int optionsMask, int seq, int expectedDurationS) throws Exception {
        if (code != MachineStatus.READY) throw new Exception("Máy chưa sẵn sàng");
        Integer coil = cfg.programCoils == null ? null : cfg.programCoils.get(programId);
        if (coil == null) throw new Exception("Chưa khai báo relay cho chương trình " + programId);
        pulse(coil);
        expectedS = expectedDurationS;
        ackSeq = seq;
        set(MachineStatus.WAITING_POSITION);
        log.info("Đã bấm relay " + coil + " cho chương trình " + programId);
    }

    @Override public synchronized void softStop(int seq) throws Exception {
        if (cfg.stopCoil >= 0) pulse(cfg.stopCoil);
        if (code == MachineStatus.WAITING_POSITION) set(MachineStatus.READY);
        ackSeq = seq;
    }

    @Override public synchronized void resetFault(int seq) throws Exception {
        if (cfg.resetCoil >= 0) pulse(cfg.resetCoil);
        set(MachineStatus.READY);
        ackSeq = seq;
    }
}
