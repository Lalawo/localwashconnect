package vn.localwashconnect.kiosk.core;

import java.text.Normalizer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Biển số xe Việt Nam: đưa về dạng chỉ chữ và số, kiểm tra có đúng kiểu biển không, và viết lại như trên xe. */
public final class PlateText {
    private PlateText() { }

    /** Ô tô và xe máy: 51K12345, 30A1234, 51LD12345, 59X112345 (xe máy có thêm một số trong sê-ri), 59AA12345. */
    private static final Pattern CIVIL = Pattern.compile("\\d{2}[A-Z]{1,2}\\d{4,5}|\\d{2}[A-Z]\\d{6}");
    /** Biển quân đội (TM1234) và biển ngoại giao, nước ngoài (80011NG01). */
    private static final Pattern SPECIAL = Pattern.compile("[A-Z]{2}\\d{4,5}|\\d{5}(NG|NN|QT|CV)\\d{2,3}");
    private static final Pattern DISPLAY = Pattern.compile("(\\d{2})([A-Z]{1,2})(\\d{4,7})");

    /** Chỉ chữ in hoa và số, giống cách máy chủ so biển số. */
    public static String key(String s) {
        if (s == null) return "";
        return Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}", "").replace('đ', 'D').replace('Đ', 'D')
            .toUpperCase(java.util.Locale.ROOT).replaceAll("[^A-Z0-9]", "");
    }

    /** Có đúng kiểu một biển số Việt Nam không. */
    public static boolean wellFormed(String key) { return CIVIL.matcher(key).matches() || SPECIAL.matcher(key).matches(); }

    /** Có thể là biển số: 5 đến 10 ký tự và ít nhất 3 chữ số. Loại các chữ camera gửi khi không đọc được, như "unknown". */
    public static boolean plausible(String key) {
        return key.length() >= 5 && key.length() <= 10 && key.replaceAll("[^0-9]", "").length() >= 3;
    }

    /** 51K12345 thành 51K-123.45, xe máy 59X112345 thành 59X1-123.45 (như máy chủ). */
    public static String display(String plate) {
        String k = key(plate);
        Matcher m = DISPLAY.matcher(k);
        if (!m.matches()) return k;
        String head = m.group(1) + m.group(2), tail = m.group(3);
        if (m.group(2).length() == 1 && tail.length() >= 6) { head += tail.charAt(0); tail = tail.substring(1); }
        if (tail.length() == 5) return head + "-" + tail.substring(0, 3) + "." + tail.substring(3);
        return tail.length() == 4 ? head + "-" + tail : k;
    }
}
