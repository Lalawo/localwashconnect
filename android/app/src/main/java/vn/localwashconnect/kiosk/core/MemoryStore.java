package vn.localwashconnect.kiosk.core;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Store trong bộ nhớ (dùng cho kiểm thử). */
public class MemoryStore implements Store {
    private final Map<String, String> kv = new HashMap<>();
    private final LinkedHashMap<String, JSONObject> sessions = new LinkedHashMap<>();
    private final LinkedHashMap<String, JSONObject> outbox = new LinkedHashMap<>();
    private final List<String> audit = new ArrayList<>();
    public final List<String> transitions = new ArrayList<>();

    public synchronized String getString(String k, String d) { return kv.getOrDefault(k, d); }
    public synchronized void putString(String k, String v) { kv.put(k, v); }
    public synchronized int nextSeq() {
        int s = Integer.parseInt(getString("plc_seq", "0")) % 65535 + 1;
        putString("plc_seq", Integer.toString(s));
        return s;
    }
    public synchronized void saveSession(String id, String state, JSONObject data, boolean closed, String note) {
        try {
            sessions.remove(id);
            sessions.put(id, new JSONObject().put("id", id).put("state", state).put("data", new JSONObject(data.toString())).put("closed", closed));
            transitions.add(state);
        } catch (JSONException e) { throw new RuntimeException(e); }
    }
    public synchronized JSONObject openSession() {
        JSONObject last = null;
        for (JSONObject s : sessions.values()) if (!s.optBoolean("closed")) last = s;
        return last;
    }
    public synchronized List<JSONObject> recentSessions(int limit) {
        List<JSONObject> l = new ArrayList<>(sessions.values());
        java.util.Collections.reverse(l);
        return l.subList(0, Math.min(limit, l.size()));
    }
    public synchronized void enqueueEvent(String id, JSONObject e) { outbox.putIfAbsent(id, e); }
    public synchronized List<JSONObject> pendingEvents(int limit) {
        List<JSONObject> l = new ArrayList<>();
        for (JSONObject e : outbox.values()) { if (l.size() >= limit) break; l.add(e); }
        return l;
    }
    public synchronized int outboxCount() { return outbox.size(); }
    public synchronized void removeEvent(String id) { outbox.remove(id); }
    public synchronized void audit(String kind, String detail) { audit.add(kind + " " + detail); }
    public synchronized List<String> recentAudit(int limit) { return new ArrayList<>(audit); }
}
