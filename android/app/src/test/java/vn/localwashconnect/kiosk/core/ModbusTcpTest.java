package vn.localwashconnect.kiosk.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.DataInputStream;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;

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
                d.startProgram(2, 1, 77, 0);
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
                try { d.startProgram(1, 0, 78, 0); org.junit.Assert.fail("phải ném lỗi"); } catch (Exception expected) { }
            } finally { d.stop(); }
        }
    }
}
