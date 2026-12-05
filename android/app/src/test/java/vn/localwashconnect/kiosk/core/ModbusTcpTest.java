package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.DataInputStream;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/** Kiểm tra khung Modbus TCP với một máy chủ Modbus tối giản bọc PlcSimulator. */
public class ModbusTcpTest {
    static Thread serve(ServerSocket ss, PlcSimulator sim) {
        Thread t = new Thread(() -> {
            try (Socket s = ss.accept()) {
                DataInputStream in = new DataInputStream(s.getInputStream());
                OutputStream out = s.getOutputStream();
                while (true) {
                    byte[] h = new byte[7]; in.readFully(h);
                    int len = ((h[4] & 0xff) << 8) | (h[5] & 0xff);
                    byte[] p = new byte[len - 1]; in.readFully(p);
                    int fc = p[0], addr = ((p[1] & 0xff) << 8) | (p[2] & 0xff), n = ((p[3] & 0xff) << 8) | (p[4] & 0xff);
                    byte[] r;
                    if (fc == 4) {
                        int[] v = sim.readInputRegisters(addr, n);
                        r = new byte[2 + n * 2]; r[0] = 4; r[1] = (byte) (n * 2);
                        for (int i = 0; i < n; i++) { r[2 + i * 2] = (byte) (v[i] >> 8); r[3 + i * 2] = (byte) v[i]; }
                    } else if (fc == 6) {
                        sim.writeHoldingRegisters(addr, new int[]{n});
                        r = new byte[]{p[0], p[1], p[2], p[3], p[4]};
                    } else if (fc == 16) {
                        int[] v = new int[n];
                        for (int i = 0; i < n; i++) v[i] = ((p[6 + i * 2] & 0xff) << 8) | (p[7 + i * 2] & 0xff);
                        sim.writeHoldingRegisters(addr, v);
                        r = new byte[]{p[0], p[1], p[2], p[3], p[4]};
                    } else r = new byte[]{(byte) (fc | 0x80), 1};
                    h[4] = (byte) ((r.length + 1) >> 8); h[5] = (byte) (r.length + 1);
                    out.write(h); out.write(r); out.flush();
                }
            } catch (Exception ignored) { }
        });
        t.setDaemon(true); t.start();
        return t;
    }

    /** PLC-01, PLC-02 */
    @Test public void driverOverRealTcp_startsAndCompletes() throws Exception {
        PlcSimulator sim = new PlcSimulator(80);
        try (ServerSocket ss = new ServerSocket(0)) {
            serve(ss, sim);
            ModbusTcpClient c = new ModbusTcpClient("127.0.0.1", ss.getLocalPort(), 1, 1500);
            RegisterDriver d = new RegisterDriver("modbus-tcp", c, 50, 2000, 5000, KioskLog.STDOUT);
            d.start(st -> { });
            try {
                long end = System.currentTimeMillis() + 3000;
                while (!d.status().online && System.currentTimeMillis() < end) Thread.sleep(20);
                assertTrue(d.status().online);
                assertEquals(MachineStatus.READY, d.status().state);
                d.startProgram(2, 1, 77, 0, null);
                assertEquals(77, d.status().ackSeq);
                end = System.currentTimeMillis() + 15000;
                boolean washed = false;
                while (System.currentTimeMillis() < end) {
                    if (d.status().state == MachineStatus.WASHING) washed = true;
                    if (washed && d.status().state == MachineStatus.READY) break;
                    Thread.sleep(20);
                }
                assertTrue(washed);
                assertEquals(1, d.status().washCounter);
                // Lệnh START khi máy đang lỗi phải bị từ chối (không ACK)
                sim.injectFault(101);
                try { d.startProgram(1, 0, 78, 0, null); org.junit.Assert.fail("phải ném lỗi"); } catch (Exception expected) { }
            } finally { d.stop(); }
        }
    }

    private static void await(String what, long ms, java.util.function.Supplier<Boolean> cond) throws InterruptedException {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end) { if (cond.get()) return; Thread.sleep(20); }
        org.junit.Assert.fail("Hết giờ chờ: " + what);
    }

    /** PLC-04: bảng KẾ HOẠCH công đoạn, lệnh bật chức năng tự rửa kèm số giây tối đa, bộ đếm xung của máy nhận tiền. */
    @Test public void planFunctionAndCashRegisters_overRealTcp() throws Exception {
        PlcSimulator sim = new PlcSimulator(40);
        try (ServerSocket ss = new ServerSocket(0)) {
            serve(ss, sim);
            ModbusTcpClient c = new ModbusTcpClient("127.0.0.1", ss.getLocalPort(), 1, 1500);
            RegisterDriver d = new RegisterDriver("modbus-tcp", c, 40, 2000, 5000, KioskLog.STDOUT, true);
            List<Integer> stages = Collections.synchronizedList(new ArrayList<>());
            d.start(st -> {
                if (st.online && st.state == MachineStatus.WASHING && st.step > 0
                    && (stages.isEmpty() || stages.get(stages.size() - 1) != st.step)) stages.add(st.step);
            });
            try {
                await("PLC online", 3000, () -> d.status().online);

                // Chức năng tự rửa: chỉ một chức năng bật tại một thời điểm.
                d.setFunction("WATER", 30, 90);
                assertEquals("WATER", sim.activeFunction());
                await("kiosk đọc được chức năng đang bật", 2000, () -> d.status().function == Functions.code("WATER"));
                d.setFunction("FOAM", 1, 91);
                assertEquals("FOAM", sim.activeFunction());
                // Kiosk "treo" không gửi lệnh tắt: bộ điều khiển tự tắt khi hết số giây tối đa.
                await("bộ điều khiển tự tắt", 4000, () -> d.status().function == 0);
                assertEquals(Arrays.asList("WATER", "OFF", "FOAM", "OFF"), sim.functionLog());

                // Kế hoạch công đoạn đi trước lệnh chạy; máy chạy đúng kế hoạch và báo số thứ tự công đoạn.
                d.startProgram(1, 0, 92, 0, new int[][]{{1, 20}, {2, 16}, {3, 40}});
                assertEquals(92, d.status().ackSeq);
                int[][] got = sim.receivedPlan();
                assertEquals(3, got.length);
                assertArrayEquals(new int[]{1, 20}, got[0]);
                assertArrayEquals(new int[]{2, 16}, got[1]);
                assertArrayEquals(new int[]{3, 40}, got[2]);
                await("máy rửa xong", 15000, () -> d.status().washCounter == 1);
                assertEquals(Arrays.asList(1, 2, 3), stages);

                // Máy nhận tiền giấy: khe khóa thì không nhận; mở rồi thì mỗi 10.000 đ là một xung ở 30011.
                assertFalse(sim.insertNote(50000));
                d.setCashEnabled(true);
                assertTrue(sim.cashEnabled());
                assertTrue(sim.insertNote(50000));
                await("kiosk đọc được 5 xung", 2000, () -> d.status().cashPulses == 5);
                d.setCashEnabled(false);
                assertFalse(sim.cashEnabled());
            } finally { d.stop(); }
        }
    }
}
