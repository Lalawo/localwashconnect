package vn.localwashconnect.kiosk.core;

/** Đọc/ghi thanh ghi theo kiểu Modbus. offset tính từ 0 (40001 => 0, 30001 => 0). */
public interface RegisterIo {
    int[] readInputRegisters(int offset, int count) throws Exception;
    void writeHoldingRegisters(int offset, int[] values) throws Exception;
    void close();
}
