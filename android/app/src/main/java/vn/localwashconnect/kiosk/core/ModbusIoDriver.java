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
 *
 * Cũng dùng được cho khoang TỰ RỬA: mỗi chức năng (WATER, FOAM...) nối một relay; kiosk đóng relay trong lúc
 * công đoạn chạy. Máy nhận tiền giấy (nếu có) nối ngõ xung vào một bộ đếm của module.
 */
public final class ModbusIoDriver implements MachineDriver {
    public static final class Config {
        public String host = "192.168.1.20";
        public int port = 502, unitId = 1, pollMs = 300, pulseMs = 600;
        public Map<Integer, Integer> programCoils; // programId -> số relay (bắt đầu từ 0)
        public int stopCoil = -1, resetCoil = -1;
        public int inRunning = 0, inFault = 1, inPosition = -1, inEstop = -1;
        public int startTimeoutS = 300, doneHoldS = 8;
        /** Có ngõ vào "xe đúng vị trí": ngõ này báo không còn xe liền ngần ấy giây thì coi là xe đã rời khoang (EXIT-03). */
        public int exitClearS = 2;
        /** Tự rửa: tên chức năng (WATER, FOAM...) -> số relay. */
        public Map<String, Integer> functionCoils = new java.util.HashMap<>();
        /** Máy nhận tiền giấy: địa chỉ thanh ghi đếm xung (-1 = không có), loại thanh ghi, relay cho phép nhận (-1 = không có). */
        public int cashCounterReg = -1, cashEnableCoil = -1;
        public boolean cashCounterHolding = false;
    }

    private final Config cfg;
    private final ModbusTcpClient client;
    private final KioskLog log;
    private ScheduledExecutorService exec;
    private Listener listener;
    private volatile MachineStatus status = MachineStatus.offline("Đang kết nối");
    private int code = MachineStatus.READY;
    private long phaseStart = System.currentTimeMillis();
    private long clearSince = 0;
    private int expectedS = 0, ackSeq = 0, washes = 0;
    private String activeFunction;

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

    private void set(int c) { if (code != c) { code = c; phaseStart = System.currentTimeMillis(); clearSince = 0; } }

    private synchronized void poll() {
        MachineStatus next;
        try {
            int n = Math.max(Math.max(cfg.inRunning, cfg.inFault), Math.max(cfg.inPosition, cfg.inEstop)) + 1;
            // Khoang chỉ có tự rửa có thể không nối ngõ vào nào: vẫn đọc 1 ngõ để biết module còn kết nối.
            boolean[] di = client.readDiscreteInputs(0, Math.max(1, n));
            int cashPulses = -1;
            if (cfg.cashCounterReg >= 0)
                cashPulses = (cfg.cashCounterHolding ? client.readHoldingRegisters(cfg.cashCounterReg, 1) : client.readInputRegisters(cfg.cashCounterReg, 1))[0];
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
                // Có ngõ "xe đúng vị trí": giữ HOÀN TẤT tới khi ngõ này báo không còn xe liền exitClearS giây (xe đã rời khoang).
                // Không có ngõ này: về SẴN SÀNG theo giờ đặt sẵn, và sensesExit() = false để kiosk không coi đó là giờ xe ra.
                if (inPos != null) {
                    long now = System.currentTimeMillis();
                    if (inPos) clearSince = 0;
                    else if (clearSince == 0) clearSince = now;
                    if (clearSince > 0 && now - clearSince >= cfg.exitClearS * 1000L) set(MachineStatus.READY);
                } else if (elapsed > cfg.doneHoldS) set(MachineStatus.READY);
            } else if (running) set(MachineStatus.WASHING); // có người bấm tay tại tủ

            int remaining = code == MachineStatus.WASHING
                ? Math.max(0, (int) Math.round(expectedS - (System.currentTimeMillis() - phaseStart) / 1000.0)) : 0;
            int pos = inPos == null ? 0 : (inPos ? 2 : 1);
            next = new MachineStatus(true, code, 0, remaining, pos, estop ? 900 : (fault ? 100 : 0), ackSeq, washes,
                Functions.code(activeFunction), cashPulses, null);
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

    @Override public synchronized void startProgram(int programId, int optionsMask, int seq, int expectedDurationS, int[][] plan) throws Exception {
        // Máy chỉ có nút bấm: không nhận được kế hoạch công đoạn, thời gian từng công đoạn do máy tự giữ.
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

    /**
     * Tự rửa: tắt mọi relay chức năng khác rồi đóng relay của chức năng cần bật.
     * Module relay không tự đếm giờ: bật "watchdog truyền thông" của module để relay nhả khi kiosk mất kết nối.
     */
    @Override public synchronized void setFunction(String function, int maxSeconds, int seq) throws Exception {
        Integer want = function == null ? null : cfg.functionCoils.get(function.toUpperCase());
        if (function != null && want == null) throw new Exception("Chưa khai báo relay cho chức năng " + function);
        for (Map.Entry<String, Integer> e : cfg.functionCoils.entrySet())
            if (want == null || !e.getValue().equals(want)) client.writeCoil(e.getValue(), false);
        if (want != null) client.writeCoil(want, true);
        activeFunction = function == null ? null : function.toUpperCase();
        ackSeq = seq;
    }

    @Override public boolean supportsFunction(String function) {
        return function != null && cfg.functionCoils.containsKey(function.toUpperCase());
    }

    @Override public boolean supportsCash() { return cfg.cashCounterReg >= 0; }

    /** Chỉ biết xe ra khi có nối ngõ vào "xe đúng vị trí" (EXIT-03). */
    @Override public boolean sensesExit() { return cfg.inPosition >= 0; }

    @Override public synchronized void setCashEnabled(boolean on) throws Exception {
        if (cfg.cashEnableCoil >= 0) client.writeCoil(cfg.cashEnableCoil, on);
    }
}
