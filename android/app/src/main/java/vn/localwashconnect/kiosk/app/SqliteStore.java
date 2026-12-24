package vn.localwashconnect.kiosk.app;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONObject;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import vn.localwashconnect.kiosk.core.J;
import vn.localwashconnect.kiosk.core.Store;

/** Lưu trữ SQLite trên thiết bị: phiên rửa, lịch sử chuyển trạng thái, hàng đợi sự kiện, nhật ký. */
public final class SqliteStore extends SQLiteOpenHelper implements Store {
    /** Mô hình 1: một khoang, một file. */
    public SqliteStore(Context ctx) { this(ctx, "kiosk.db"); }

    /** Mô hình 2: mỗi khoang một file riêng, để lượt, tiền và sự kiện của các khoang không bao giờ lẫn vào nhau. */
    public SqliteStore(Context ctx, String file) {
        super(ctx, file, null, 1);
        setWriteAheadLoggingEnabled(true);
    }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT)");
        db.execSQL("CREATE TABLE sessions (id TEXT PRIMARY KEY, state TEXT NOT NULL, data TEXT NOT NULL, "
            + "created_at TEXT NOT NULL, updated_at TEXT NOT NULL, closed INTEGER NOT NULL DEFAULT 0)");
        db.execSQL("CREATE TABLE transitions (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, "
            + "to_state TEXT NOT NULL, at TEXT NOT NULL, note TEXT)");
        db.execSQL("CREATE TABLE outbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT UNIQUE NOT NULL, body TEXT NOT NULL)");
        db.execSQL("CREATE TABLE audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL, detail TEXT)");
    }

    @Override public void onUpgrade(SQLiteDatabase db, int oldV, int newV) { }

    private static String now() { return Instant.now().toString(); }

    @Override public synchronized String getString(String key, String def) {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT value FROM kv WHERE key = ?", new String[]{key})) {
            return c.moveToFirst() && !c.isNull(0) ? c.getString(0) : def;
        }
    }

    @Override public synchronized void putString(String key, String value) {
        ContentValues v = new ContentValues();
        v.put("key", key); v.put("value", value);
        getWritableDatabase().insertWithOnConflict("kv", null, v, SQLiteDatabase.CONFLICT_REPLACE);
    }

    @Override public synchronized int nextSeq() {
        int s = Integer.parseInt(getString("plc_seq", "0")) % 65535 + 1;
        putString("plc_seq", Integer.toString(s));
        return s;
    }

    @Override public synchronized void saveSession(String id, String state, JSONObject data, boolean closed, String note) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            String t = now();
            ContentValues v = new ContentValues();
            v.put("state", state); v.put("data", data.toString()); v.put("updated_at", t); v.put("closed", closed ? 1 : 0);
            if (db.update("sessions", v, "id = ?", new String[]{id}) == 0) {
                v.put("id", id); v.put("created_at", t);
                db.insertOrThrow("sessions", null, v);
            }
            ContentValues tr = new ContentValues();
            tr.put("session_id", id); tr.put("to_state", state); tr.put("at", t); tr.put("note", note);
            db.insert("transitions", null, tr);
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }

    private static JSONObject row(Cursor c) {
        return J.o("id", c.getString(0), "state", c.getString(1), "data", J.parse(c.getString(2)),
            "createdAt", c.getString(3), "updatedAt", c.getString(4));
    }

    @Override public synchronized JSONObject openSession() {
        try (Cursor c = getReadableDatabase().rawQuery(
            "SELECT id,state,data,created_at,updated_at FROM sessions WHERE closed = 0 ORDER BY created_at DESC LIMIT 1", null)) {
            return c.moveToFirst() ? row(c) : null;
        }
    }

    @Override public synchronized List<JSONObject> recentSessions(int limit) {
        List<JSONObject> l = new ArrayList<>();
        try (Cursor c = getReadableDatabase().rawQuery(
            "SELECT id,state,data,created_at,updated_at FROM sessions ORDER BY created_at DESC LIMIT " + limit, null)) {
            while (c.moveToNext()) l.add(row(c));
        }
        return l;
    }

    @Override public synchronized void enqueueEvent(String eventId, JSONObject event) {
        ContentValues v = new ContentValues();
        v.put("event_id", eventId); v.put("body", event.toString());
        getWritableDatabase().insertWithOnConflict("outbox", null, v, SQLiteDatabase.CONFLICT_IGNORE);
    }

    @Override public synchronized List<JSONObject> pendingEvents(int limit) {
        List<JSONObject> l = new ArrayList<>();
        try (Cursor c = getReadableDatabase().rawQuery("SELECT body FROM outbox ORDER BY seq LIMIT " + limit, null)) {
            while (c.moveToNext()) { JSONObject o = J.parse(c.getString(0)); if (o != null) l.add(o); }
        }
        return l;
    }

    @Override public synchronized int outboxCount() {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT COUNT(*) FROM outbox", null)) {
            return c.moveToFirst() ? c.getInt(0) : 0;
        }
    }

    @Override public synchronized void removeEvent(String eventId) {
        getWritableDatabase().delete("outbox", "event_id = ?", new String[]{eventId});
    }

    @Override public synchronized void audit(String kind, String detail) {
        ContentValues v = new ContentValues();
        v.put("at", now()); v.put("kind", kind); v.put("detail", detail);
        SQLiteDatabase db = getWritableDatabase();
        db.insert("audit", null, v);
        db.execSQL("DELETE FROM audit WHERE id < (SELECT MAX(id) FROM audit) - 20000");
    }

    @Override public synchronized List<String> recentAudit(int limit) {
        List<String> l = new ArrayList<>();
        try (Cursor c = getReadableDatabase().rawQuery("SELECT at,kind,detail FROM audit ORDER BY id DESC LIMIT " + limit, null)) {
            while (c.moveToNext()) l.add(c.getString(0) + "  " + c.getString(1) + "  " + c.getString(2));
        }
        return l;
    }
}
