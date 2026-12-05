package vn.localwashconnect.kiosk.core;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Tiện ích JSON không ném lỗi kiểm tra (checked). */
public final class J {
    private J() { }

    public static JSONObject o(Object... kv) {
        JSONObject o = new JSONObject();
        for (int i = 0; i + 1 < kv.length; i += 2) put(o, (String) kv[i], kv[i + 1]);
        return o;
    }

    public static JSONObject put(JSONObject o, String k, Object v) {
        try { o.put(k, v == null ? JSONObject.NULL : v); } catch (JSONException e) { throw new IllegalArgumentException(e); }
        return o;
    }

    public static JSONObject parse(String s) {
        try { return s == null || s.isEmpty() ? null : new JSONObject(s); } catch (JSONException e) { return null; }
    }

    public static JSONArray arr(Object... items) {
        JSONArray a = new JSONArray();
        for (Object i : items) a.put(i);
        return a;
    }

    public static JSONObject copy(JSONObject o) { return parse(o.toString()); }

    /** Đọc chuỗi, coi JSON null là null (org.json optString trả "null"). */
    public static String str(JSONObject o, String k) {
        if (o == null || !o.has(k) || o.isNull(k)) return null;
        return o.optString(k);
    }
}
