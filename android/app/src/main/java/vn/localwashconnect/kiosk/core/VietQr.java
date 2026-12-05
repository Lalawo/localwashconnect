package vn.localwashconnect.kiosk.core;

import java.nio.charset.StandardCharsets;

/** Tạo chuỗi VietQR (chuẩn EMVCo/NAPAS) có số tiền và nội dung cố định. */
public final class VietQr {
    private VietQr() { }

    private static String tlv(String id, String value) {
        int len = value.getBytes(StandardCharsets.UTF_8).length;
        return id + (len < 10 ? "0" : "") + len + value;
    }

    public static String build(String bankBin, String accountNo, long amount, String content) {
        String acc = tlv("00", "A000000727") + tlv("01", tlv("00", bankBin) + tlv("01", accountNo)) + tlv("02", "QRIBFTTA");
        StringBuilder sb = new StringBuilder();
        sb.append(tlv("00", "01")).append(tlv("01", "12")).append(tlv("38", acc)).append(tlv("53", "704"));
        if (amount > 0) sb.append(tlv("54", Long.toString(amount)));
        sb.append(tlv("58", "VN"));
        if (content != null && !content.isEmpty()) sb.append(tlv("62", tlv("08", content)));
        sb.append("6304");
        return sb + crc16(sb.toString());
    }

    /** CRC-16/CCITT-FALSE, in hoa 4 ký tự hex. */
    public static String crc16(String s) {
        int crc = 0xFFFF;
        for (byte b : s.getBytes(StandardCharsets.UTF_8)) {
            crc ^= (b & 0xff) << 8;
            for (int i = 0; i < 8; i++) crc = (crc & 0x8000) != 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
        }
        return String.format("%04X", crc);
    }
}
