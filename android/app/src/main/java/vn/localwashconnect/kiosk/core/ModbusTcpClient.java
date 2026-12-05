package vn.localwashconnect.kiosk.core;

import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;

/**
 * Modbus TCP tối giản (không cần thư viện ngoài). Các yêu cầu chạy tuần tự (synchronized),
 * vì nhiều PLC nhỏ không chịu được yêu cầu song song. Tự kết nối lại khi mất kết nối.
 */
public final class ModbusTcpClient implements RegisterIo {
    private final String host;
    private final int port, unitId, timeoutMs;
    private Socket socket;
    private DataInputStream in;
    private OutputStream out;
    private int tid = 0;

    public ModbusTcpClient(String host, int port, int unitId, int timeoutMs) {
        this.host = host; this.port = port; this.unitId = unitId; this.timeoutMs = timeoutMs;
    }

    private void ensureConnected() throws IOException {
        if (socket != null && socket.isConnected() && !socket.isClosed()) return;
        Socket s = new Socket();
        s.connect(new InetSocketAddress(host, port), timeoutMs);
        s.setSoTimeout(timeoutMs);
        s.setTcpNoDelay(true);
        socket = s;
        in = new DataInputStream(s.getInputStream());
        out = s.getOutputStream();
    }

    @Override public synchronized void close() {
        try { if (socket != null) socket.close(); } catch (IOException ignored) { }
        socket = null;
    }

    private synchronized byte[] request(byte[] pdu) throws IOException {
        try {
            ensureConnected();
            tid = (tid + 1) & 0xffff;
            byte[] frame = new byte[7 + pdu.length];
            frame[0] = (byte) (tid >> 8); frame[1] = (byte) tid;
            frame[4] = (byte) ((pdu.length + 1) >> 8); frame[5] = (byte) (pdu.length + 1);
            frame[6] = (byte) unitId;
            System.arraycopy(pdu, 0, frame, 7, pdu.length);
            out.write(frame);
            out.flush();
            while (true) {
                byte[] head = new byte[7];
                in.readFully(head);
                int rtid = ((head[0] & 0xff) << 8) | (head[1] & 0xff);
                int len = ((head[4] & 0xff) << 8) | (head[5] & 0xff);
                if (len < 2 || len > 260) throw new IOException("Khung Modbus không hợp lệ");
                byte[] resp = new byte[len - 1];
                in.readFully(resp);
                if (rtid != tid) continue; // khung cũ trả trễ, bỏ qua
                if ((resp[0] & 0x80) != 0) throw new IOException("PLC trả lỗi Modbus mã " + (resp[1] & 0xff));
                return resp;
            }
        } catch (IOException e) {
            close(); // kết nối lại sạch ở lần sau
            throw e;
        }
    }

    private static byte[] pdu5(int fc, int a, int b) {
        return new byte[]{(byte) fc, (byte) (a >> 8), (byte) a, (byte) (b >> 8), (byte) b};
    }

    private int[] readRegs(int fc, int addr, int count) throws IOException {
        byte[] r = request(pdu5(fc, addr, count));
        if (r.length < 2 + count * 2) throw new IOException("Phản hồi Modbus thiếu dữ liệu");
        int[] v = new int[count];
        for (int i = 0; i < count; i++) v[i] = ((r[2 + i * 2] & 0xff) << 8) | (r[3 + i * 2] & 0xff);
        return v;
    }

    private boolean[] readBits(int fc, int addr, int count) throws IOException {
        byte[] r = request(pdu5(fc, addr, count));
        boolean[] v = new boolean[count];
        for (int i = 0; i < count; i++) v[i] = (r[2 + (i >> 3)] & (1 << (i & 7))) != 0;
        return v;
    }

    public boolean[] readCoils(int addr, int count) throws IOException { return readBits(1, addr, count); }
    public boolean[] readDiscreteInputs(int addr, int count) throws IOException { return readBits(2, addr, count); }
    public int[] readHoldingRegisters(int addr, int count) throws IOException { return readRegs(3, addr, count); }
    @Override public int[] readInputRegisters(int addr, int count) throws IOException { return readRegs(4, addr, count); }

    public void writeCoil(int addr, boolean on) throws IOException { request(pdu5(5, addr, on ? 0xff00 : 0)); }

    @Override public void writeHoldingRegisters(int addr, int[] values) throws IOException {
        if (values.length == 1) { request(pdu5(6, addr, values[0] & 0xffff)); return; }
        byte[] p = new byte[6 + values.length * 2];
        p[0] = 16; p[1] = (byte) (addr >> 8); p[2] = (byte) addr;
        p[3] = (byte) (values.length >> 8); p[4] = (byte) values.length; p[5] = (byte) (values.length * 2);
        for (int i = 0; i < values.length; i++) { p[6 + i * 2] = (byte) (values[i] >> 8); p[7 + i * 2] = (byte) values[i]; }
        request(p);
    }
}
