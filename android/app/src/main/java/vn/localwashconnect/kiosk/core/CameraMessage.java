package vn.localwashconnect.kiosk.core;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Hiểu bản tin biển số của camera ANPR (specs/02-yeu-cau.md, CAM-01). Việc đọc biển số từ hình là của camera; lớp này chỉ lấy kết quả.
 *
 * - Hikvision: XML EventNotificationAlert (thường nằm trong multipart cùng ảnh), hoặc các tham số trên địa chỉ (licensePlate=...).
 * - Dahua ITSAPI: JSON gửi tới /NotificationInfo/TollgateInfo, biển ở Picture.Plate.PlateNumber.
 * - Phần mềm đọc biển số khác: JSON có plate, plateNumber, licensePlate hoặc rawPlate, hoặc results[0].plate kèm score.
 */
public final class CameraMessage {
    private CameraMessage() { }

    /** Trả null nếu bản tin không có biển số (bản tin giữ kết nối, xe không biển, chuyển động...). */
    public static PlateRead parse(String query, byte[] body) {
        PlateRead r = fromQuery(query == null ? "" : query);
        if (r != null || body == null || body.length == 0) return r;
        String text = new String(body, StandardCharsets.ISO_8859_1);   // giữ nguyên từng byte vì có thể kèm ảnh
        int xml = text.indexOf("<EventNotificationAlert");
        if (xml >= 0) {
            int end = text.indexOf("</EventNotificationAlert>", xml);
            return fromHikvision(utf8(text.substring(xml, end < 0 ? text.length() : end)), param(query, "kenh"));
        }
        for (int i = text.indexOf('{'), tries = 0; i >= 0 && tries < 5; i = text.indexOf('{', i + 1), tries++) {
            try {
                JSONObject o = new JSONObject(new JSONTokener(text.substring(i)));
                return fromJson(o, param(query, "kenh"));
            } catch (Exception | StackOverflowError ignored) { }
        }
        return null;
    }

    private static String utf8(String latin) { return new String(latin.getBytes(StandardCharsets.ISO_8859_1), StandardCharsets.UTF_8); }

    private static String param(String query, String name) {
        if (query == null) return "";
        for (String p : query.split("&")) {
            int eq = p.indexOf('=');
            if (eq > 0 && p.substring(0, eq).equals(name)) {
                try { return URLDecoder.decode(p.substring(eq + 1), "UTF-8"); } catch (Exception e) { return ""; }
            }
        }
        return "";
    }

    private static double number(String s) {
        try { return Double.parseDouble(s.trim()); } catch (Exception e) { return -1; }
    }

    private static String eventId(String own, String plate, String time) {
        if (own != null && !own.trim().isEmpty()) return own.trim();
        return time == null || time.trim().isEmpty() ? null : PlateText.key(plate) + "@" + time.trim();
    }

    private static PlateRead fromQuery(String q) {
        String plate = param(q, "licensePlate");
        if (plate.isEmpty()) return null;
        String ch = param(q, "kenh");
        return PlateRead.of(plate, number(param(q, "confidenceLevel")), eventId(null, plate, param(q, "dateTime")), ch.isEmpty() ? param(q, "channelID") : ch);
    }

    private static String tag(String xml, String name) {
        Matcher m = Pattern.compile("<(?:\\w+:)?" + name + "(?:\\s[^>]*)?>([^<]*)</").matcher(xml);
        return m.find() ? m.group(1).trim() : "";
    }

    private static PlateRead fromHikvision(String xml, String channel) {
        String plate = tag(xml, "licensePlate");
        if (plate.isEmpty()) return null;
        return PlateRead.of(plate, number(tag(xml, "confidenceLevel")), eventId(tag(xml, "UUID"), plate, tag(xml, "dateTime")), channel.isEmpty() ? tag(xml, "channelID") : channel);
    }

    private static String first(JSONObject o, String... names) {
        for (String n : names) { Object v = o.opt(n); if (v instanceof String || v instanceof Number) return String.valueOf(v); }
        return "";
    }

    private static PlateRead fromJson(JSONObject o, String channel) {
        JSONObject pic = o.optJSONObject("Picture");
        if (pic != null) {
            JSONObject p = pic.optJSONObject("Plate"), s = pic.optJSONObject("SnapInfo"), n = pic.optJSONObject("NormalPic");
            if (p == null) return null;
            String plate = first(p, "PlateNumber"), time = s == null ? "" : first(s, "AccurateTime", "SnapTime"), name = n == null ? "" : first(n, "PicName");
            return PlateRead.of(plate, p.optDouble("Confidence", -1), eventId(name.isEmpty() ? null : name + "@" + time, plate, time), channel);
        }
        JSONObject data = o.optJSONObject("data"), src = o;
        JSONArray results = o.optJSONArray("results");
        if (results == null && data != null) results = data.optJSONArray("results");
        if (results != null) { src = results.optJSONObject(0); if (src == null) return null; }
        else if (o.optJSONObject("ANPR") != null) src = o.optJSONObject("ANPR");
        else if (data != null) src = data;
        String plate = first(src, "plateNumber", "licensePlate", "rawPlate", "plate");
        String time = first(src, "capturedAt", "dateTime", "timestamp"), id = first(src, "externalEventId", "eventId", "UUID", "id");
        if (time.isEmpty()) time = first(o, "capturedAt", "dateTime", "timestamp");
        String conf = first(src, "confidence", "confidenceLevel", "score");
        return PlateRead.of(plate, number(conf), eventId(id, plate, time), channel.isEmpty() ? first(o, "channelID", "channel") : channel);
    }
}
