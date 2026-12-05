package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
import org.junit.After;
import org.junit.Test;

import java.io.DataInputStream;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;

/**
 * Máy rửa chỉ có nút bấm, nối qua module I-O (EXIT-03). Máy loại này không tự giữ HOÀN TẤT tới khi xe ra, nên kiosk chỉ
 * ghi giờ xe ra khi có ngõ vào "xe đúng vị trí". Không có ngõ này thì kiosk không đoán giờ xe ra.
 */
public class IoModuleExitTest extends AgentTestBase {
    static final int IN_RUNNING = 0, IN_FAULT = 1, IN_POSITION = 2;
    static final int STANDARD_PROGRAM = 2, STANDARD_RELAY = 1;

    /** Module I-O giả qua Modbus TCP thật: ngõ vào số (FC02) do bài kiểm đặt, relay (FC05) ghi lại các lần đóng. */
    static final class FakeIoModule implements AutoCloseable {
        private final boolean[] inputs = new boolean[8];
        final List<Integer> pressed = Collections.synchronizedList(new ArrayList<>());
        private final ServerSocket ss;

        FakeIoModule() throws Exception {
            ss = new ServerSocket(0);
            Thread t = new Thread(this::serve, "fake-io-module");
            t.setDaemon(true);
            t.start();
        }

        int port() { return ss.getLocalPort(); }
        synchronized void set(int input, boolean on) { inputs[input] = on; }

        private synchronized byte[] readInputs(int addr, int n) {
            int bytes = (n + 7) / 8;
            byte[] r = new byte[2 + bytes];
            r[0] = 2; r[1] = (byte) bytes;
            for (int i = 0; i < n; i++) if (addr + i < inputs.length && inputs[addr + i]) r[2 + (i >> 3)] |= (byte) (1 << (i & 7));
            return r;
        }

        private void serve() {
            while (!ss.isClosed()) {
                try (Socket s = ss.accept()) {
                    DataInputStream in = new DataInputStream(s.getInputStream());
                    OutputStream out = s.getOutputStream();
                    while (true) {
                        byte[] h = new byte[7]; in.readFully(h);
                        int len = ((h[4] & 0xff) << 8) | (h[5] & 0xff);
                        byte[] p = new byte[len - 1]; in.readFully(p);
                        int fc = p[0], addr = ((p[1] & 0xff) << 8) | (p[2] & 0xff), n = ((p[3] & 0xff) << 8) | (p[4] & 0xff);
                        byte[] r;
                        if (fc == 2) r = readInputs(addr, n);
                        else if (fc == 5) {
                            if (n == 0xff00) pressed.add(addr);
                            r = new byte[]{p[0], p[1], p[2], p[3], p[4]};
                        } else r = new byte[]{(byte) (fc | 0x80), 1};
                        h[4] = (byte) ((r.length + 1) >> 8); h[5] = (byte) (r.length + 1);
                        out.write(h); out.write(r); out.flush();
                    }
                } catch (Exception ignored) { }
            }
        }

        @Override public void close() throws Exception { ss.close(); }
    }

    private final List<FakeIoModule> modules = new ArrayList<>();

    @After public void closeModules() throws Exception {
        for (Agent a : agents) a.stop();
        agents.clear();
        for (FakeIoModule m : modules) m.close();
    }

    private Rig ioRig(DemoBackend b, FakeIoModule io, boolean positionSensor) {
        ModbusIoDriver.Config c = new ModbusIoDriver.Config();
        c.host = "127.0.0.1"; c.port = io.port(); c.pollMs = 50; c.pulseMs = 50;
        c.programCoils = new HashMap<>();
        c.programCoils.put(STANDARD_PROGRAM, STANDARD_RELAY);
        c.inRunning = IN_RUNNING; c.inFault = IN_FAULT; c.inPosition = positionSensor ? IN_POSITION : -1;
        c.doneHoldS = 1; c.exitClearS = 1;
        Rig r = new Rig();
        r.backend = b;
        r.store = new RecordingStore();
        r.events = ((RecordingStore) r.store).types;
        r.agent = new Agent(b, new ModbusIoDriver(c, KioskLog.STDOUT), r.store, fast(), KioskLog.STDOUT);
        agents.add(r.agent);
        r.agent.start();
        return r;
    }

    /** Bán gói STANDARD, máy chạy rồi dừng như máy thật (ngõ "máy đang chạy" lên 1 rồi về 0). */
    private void washUntilCompleted(Rig r, FakeIoModule io, boolean carOnSensor) throws Exception {
        waitSalesOpen(r);
        assertNull(r.agent.select("STANDARD", List.of(), "vietqr"));
        waitState(r, Agent.AWAITING_PAYMENT, 3000);
        assertTrue(r.agent.demoSimulatePayment());
        waitFor("kiosk bấm relay chạy chương trình", 5000, () -> io.pressed.contains(STANDARD_RELAY));
        if (carOnSensor) io.set(IN_POSITION, true);
        io.set(IN_RUNNING, true);
        waitState(r, Agent.WASHING, 5000);
        io.set(IN_RUNNING, false);
        waitState(r, Agent.COMPLETED, 5000);
    }

    private static List<JSONObject> eventsOf(DemoBackend b, String type) {
        List<JSONObject> out = new ArrayList<>();
        synchronized (b.received) { for (JSONObject e : b.received) if (type.equals(e.optString("type"))) out.add(e); }
        return out;
    }

    /** EXIT-03: không nối cảm biến vị trí thì máy về SẴN SÀNG theo giờ đặt sẵn, kiosk không coi đó là giờ xe ra. */
    @Test public void withoutPositionSensor_noGuessedExitTime() throws Exception {
        DemoBackend b = new DemoBackend();
        FakeIoModule io = new FakeIoModule();
        modules.add(io);
        Rig r = ioRig(b, io, false);
        washUntilCompleted(r, io, false);
        String vid = r.visitId();
        assertFalse("không có cảm biến thì màn hình cảm ơn không chờ xe ra", r.session().optBoolean("exitPending"));

        waitFor("đóng phiên", 8000, () -> r.session() == null);
        waitSalesOpen(r);
        Thread.sleep(500);
        waitFor("đẩy hết sự kiện", 5000, () -> r.store.outboxCount() == 0);
        assertFalse("đã báo rửa xong", eventsOf(b, "wash.completed").isEmpty());
        assertTrue("không đoán giờ xe ra", eventsOf(b, Agent.EXIT_EVENT).isEmpty());
        assertFalse(r.events.contains(Agent.EXIT_EVENT));
        assertEquals(0, b.visit(vid).optInt("_machineExits"));
    }

    /** EXIT-03: có cảm biến vị trí thì chờ xe rời vị trí rồi mới bán lượt mới, và gửi đúng một giờ xe ra. */
    @Test public void withPositionSensor_waitsForCarThenSendsExitTime() throws Exception {
        DemoBackend b = new DemoBackend();
        FakeIoModule io = new FakeIoModule();
        modules.add(io);
        Rig r = ioRig(b, io, true);
        washUntilCompleted(r, io, true);
        String vid = r.visitId();
        assertTrue("màn hình cảm ơn biết xe chưa ra", r.session().optBoolean("exitPending"));

        // Quá thời gian giữ cũ (1 giây) mà xe còn ở vị trí: máy vẫn HOÀN TẤT, kiosk chưa bán.
        Thread.sleep(2000);
        waitFor("đóng phiên", 8000, () -> r.session() == null);
        JSONObject snap = r.agent.snapshot();
        assertFalse(snap.optBoolean("salesOpen"));
        assertEquals("exit_pending", snap.optString("blockReason"));
        assertTrue("xe còn ở vị trí thì chưa có giờ xe ra", eventsOf(b, Agent.EXIT_EVENT).isEmpty());

        io.set(IN_POSITION, false);
        waitSalesOpen(r);
        waitFor("gửi giờ xe ra", 5000, () -> eventsOf(b, Agent.EXIT_EVENT).size() == 1);
        JSONObject e = eventsOf(b, Agent.EXIT_EVENT).get(0);
        assertEquals(vid, e.optString("visitId"));
        assertEquals("machine", e.optJSONObject("data").optString("source"));
        assertTrue("đã chờ ít nhất 2 giây", e.optJSONObject("data").optLong("waitedSeconds") >= 2);
        assertEquals(1, b.visit(vid).optInt("_machineExits"));
        Thread.sleep(500);
        assertEquals("chỉ một lần", 1, eventsOf(b, Agent.EXIT_EVENT).size());
    }
}
